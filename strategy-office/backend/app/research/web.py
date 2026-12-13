"""출처 기반 웹 리서치.

1순위: Claude web_search 서버도구(실제 웹 검색, 검색 1회 $0.01 + 토큰). 설정에서 끌 수 있다.
2순위: 공개 RSS(Google News 검색 RSS 등) 수집 후 LLM 종합.
모든 출처는 sources 테이블에 URL·작성일·사건일·수집일·신뢰도로 저장된다.
"""
from __future__ import annotations

import email.utils
import hashlib
import re
import time
import urllib.parse
import xml.etree.ElementTree as ET
from dataclasses import dataclass

import httpx
from sqlalchemy.orm import Session

from .. import appsettings
from ..agents import runs
from ..agents.guard import wrap_untrusted
from ..agents.prompts import system_for
from ..llm.base import LLMRequest
from ..llm.router import LLMRouter
from ..models import Source
from .reliability import assess

UA = "PersonalAIStrategyOffice/0.1 (+local research client)"

RESEARCH_SCHEMA = """{
 "summary": "핵심 요약 3~5문장 (사업적 의미 중심)",
 "findings": [{"claim": "발견 사항", "type": "fact | estimate", "basis": "근거/산출 방식",
               "source_urls": ["근거 URL"], "event_date": "실제 사건 발생일 YYYY-MM-DD 또는 null"}],
 "implications": ["스토리타코 관점 시사점·기회·리스크"]
}"""


@dataclass
class FeedItem:
    title: str
    url: str
    published: str | None
    publisher: str
    snippet: str = ""

    @property
    def hash(self) -> str:
        return hashlib.sha1(self.url.encode()).hexdigest()[:16]


def _iso(pub: str | None) -> str | None:
    if not pub:
        return None
    try:
        return email.utils.parsedate_to_datetime(pub).date().isoformat()
    except (TypeError, ValueError):
        return pub[:40]


def fetch_rss(url: str, limit: int = 15, timeout: float = 20) -> list[FeedItem]:
    for attempt in range(3):  # 429/5xx 는 잠깐 쉬고 재시도
        r = httpx.get(url, headers={"User-Agent": UA}, timeout=timeout, follow_redirects=True)
        if r.status_code not in (429, 500, 502, 503) or attempt == 2:
            break
        time.sleep(min(10.0, 3.0 * (attempt + 1)))
    r.raise_for_status()
    root = ET.fromstring(r.content)
    items: list[FeedItem] = []
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        if not link:
            continue
        src = it.find("source")
        publisher = (src.text or "").strip() if src is not None and src.text else urllib.parse.urlparse(link).netloc
        desc = (it.findtext("description") or "")
        items.append(FeedItem(title=title, url=link, published=_iso(it.findtext("pubDate")), publisher=publisher,
                              snippet=_strip_html(desc)[:300]))
        if len(items) >= limit:
            break
    if not items:  # Atom
        ns = {"a": "http://www.w3.org/2005/Atom"}
        for e in root.findall("a:entry", ns)[:limit]:
            link_el = e.find("a:link", ns)
            link = link_el.get("href") if link_el is not None else ""
            items.append(FeedItem(title=(e.findtext("a:title", "", ns) or "").strip(), url=link,
                                  published=(e.findtext("a:updated", "", ns) or "")[:10] or None,
                                  publisher=urllib.parse.urlparse(link).netloc))
    return items


def _strip_html(s: str) -> str:
    import re
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s)).strip()


def google_news_rss(query: str, lang: str = "ko") -> str:
    q = urllib.parse.quote(query)
    if lang == "ko":
        return f"https://news.google.com/rss/search?q={q}&hl=ko&gl=KR&ceid=KR:ko"
    return f"https://news.google.com/rss/search?q={q}&hl=en-US&gl=US&ceid=US:en"


def save_source(db: Session, *, url: str, title: str, publisher: str = "", published_at: str | None = None,
                event_date: str | None = None, snippet: str = "", provider: str = "", run_id: int | None = None,
                project_id: int | None = None) -> Source:
    rel, why = assess(url, publisher)
    s = Source(url=url[:1000], title=title[:500], publisher=publisher[:200], published_at=published_at,
               event_date=event_date, snippet=snippet, provider=provider, reliability=rel, reliability_reason=why,
               run_id=run_id, project_id=project_id)
    db.add(s)
    db.flush()
    return s


def research(db: Session, query: str, *, project_id: int | None = None, parent_run_id: int | None = None,
             context_text: str = "", force_method: str | None = None) -> dict:
    cfg = appsettings.get(db, "research") or {}
    router = LLMRouter(db)
    route = router.resolve("research")
    method = force_method or ("web_search" if cfg.get("web_search_enabled") and route.provider == "anthropic" else "rss")
    run = runs.start(db, "research", "market", f"리서치: {query[:120]}", input_text=query, project_id=project_id,
                     parent_run_id=parent_run_id)
    try:
        if method == "web_search":
            result = _via_web_search(db, router, query, context_text, run.id, project_id, int(cfg.get("max_searches", 5)))
        else:
            result = _via_rss(db, router, query, context_text, run.id, project_id)
        result["method"] = method
        runs.finish(db, run, output=result.get("summary", ""), output_json=result)
        return {**result, "run_id": run.id}
    except Exception as e:
        runs.finish(db, run, status="failed", error=str(e))
        raise


def _attach_event_dates(db: Session, findings: list[dict], sources: list[Source]) -> None:
    by_url = {s.url: s for s in sources}
    for f in findings:
        for u in f.get("source_urls") or []:
            s = by_url.get(u)
            if s and f.get("event_date") and not s.event_date:
                s.event_date = str(f["event_date"])[:40]
    db.commit()


def _via_web_search(db: Session, router: LLMRouter, query: str, context_text: str, run_id: int,
                    project_id: int | None, max_searches: int) -> dict:
    prompt = (f"다음 주제를 웹에서 조사하라: {query}\n"
              "가능하면 1차 출처(공식 발표, 기업 공시, 정부 공고, 신뢰할 수 있는 데이터)를 우선하고, "
              "각 발견 사항에 근거 URL과 실제 사건 발생일을 붙여라. 시장 규모·매출 추정은 사실과 추정을 구분하고 산출 근거를 적어라.\n"
              f"최종 답은 아래 스키마의 JSON 하나로만 출력:\n{RESEARCH_SCHEMA}\n")
    if context_text:
        prompt += f"\n참고(프로젝트 맥락):\n{context_text[:6000]}"
    data, resp = router.complete_json(
        LLMRequest(system=system_for("market"), messages=[{"role": "user", "content": prompt}], purpose="research",
                   max_tokens=12000, web_search=True, max_searches=max_searches, task="research"),
        run_id=run_id, data_scope={"chars": len(prompt), "web_query": query})
    runs.account(db, db.get(runs.AgentRun, run_id), resp)
    seen, saved = set(), []
    urls_in_findings = {u for f in data.get("findings", []) for u in (f.get("source_urls") or [])}
    for w in resp.web_results:
        if w.url in seen:
            continue
        seen.add(w.url)
        saved.append(save_source(db, url=w.url, title=w.title, published_at=w.page_age, provider="claude_web_search",
                                 run_id=run_id, project_id=project_id,
                                 publisher=urllib.parse.urlparse(w.url).netloc))
    for u in urls_in_findings - seen:  # 모델이 인용했지만 검색결과 목록에 없던 URL은 '미검증'으로 저장
        s = save_source(db, url=u, title="(검색결과 목록에 없는 URL — 확인 필요)", provider="model_cited",
                        run_id=run_id, project_id=project_id, publisher=urllib.parse.urlparse(u).netloc)
        s.reliability, s.reliability_reason = "low", "웹검색 결과 목록에서 확인되지 않은 URL"
        saved.append(s)
    db.commit()
    _attach_event_dates(db, data.get("findings", []), saved)
    data["source_ids"] = [s.id for s in saved]
    data["web_searches"] = resp.web_searches
    data["_meta"] = {"provider": resp.provider, "model": resp.model, "mock": resp.is_mock}
    return data


def _via_rss(db: Session, router: LLMRouter, query: str, context_text: str, run_id: int,
             project_id: int | None) -> dict:
    items: list[FeedItem] = []
    errors = []
    for lang in ("ko", "en"):
        try:
            items += fetch_rss(google_news_rss(query, lang), limit=10)
        except Exception as e:  # noqa: BLE001
            errors.append(f"{lang}: {e}")
    if not items:  # 긴 문장형 질의는 뉴스 검색에서 0건이 잦다 → 핵심어 3개로 줄여 한 번 더
        short = " ".join(re.sub(r"[()\[\]{}·,.:;!?\"']", " ", query).split()[:3])
        if short and short != query:
            for lang in ("ko", "en"):
                try:
                    items += fetch_rss(google_news_rss(short, lang), limit=10)
                except Exception as e:  # noqa: BLE001
                    errors.append(f"{lang}/short: {e}")
    if not items:
        raise RuntimeError(f"RSS 수집 결과 없음 ({'; '.join(errors) or '검색 결과 0건'})")
    saved = [save_source(db, url=i.url, title=i.title, publisher=i.publisher, published_at=i.published,
                         snippet=i.snippet, provider="google_news_rss", run_id=run_id, project_id=project_id)
             for i in items]
    db.commit()
    listing = "\n".join(f"- {s.title} | {s.publisher} | 작성일 {s.published_at or '?'} | {s.url}" for s in saved)
    prompt = (f"주제: {query}\n아래는 공개 RSS로 수집한 기사 목록(제목·매체·작성일·URL)이다. 본문은 없으므로 제목에서 확인되는 "
              "사실만 사실로 쓰고 나머지는 추정으로 표시하라. 각 발견 사항에 근거 URL을 붙여라.\n"
              f"{wrap_untrusted(listing, 'rss')}\n스키마:\n{RESEARCH_SCHEMA}")
    if context_text:
        prompt += f"\n참고(프로젝트 맥락):\n{context_text[:6000]}"
    data, resp = router.complete_json(
        LLMRequest(system=system_for("market"), messages=[{"role": "user", "content": prompt}], purpose="research",
                   max_tokens=8000, task="research"),
        run_id=run_id, data_scope={"chars": len(prompt), "web_query": query})
    runs.account(db, db.get(runs.AgentRun, run_id), resp)
    _attach_event_dates(db, data.get("findings", []), saved)
    data["source_ids"] = [s.id for s in saved]
    data["rss_errors"] = errors
    data["_meta"] = {"provider": resp.provider, "model": resp.model, "mock": resp.is_mock}
    return data
