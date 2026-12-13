"""잡 핸들러. 각 핸들러는 (db, job, ctx) 를 받아 결과 dict 를 돌려준다."""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Callable
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from .. import appsettings
from ..agents.analysis import analyze_document
from ..agents.chief import execute_plan
from ..agents.guard import wrap_untrusted
from ..agents.prompts import system_for
from ..audit import notify
from ..config import settings as env
from ..llm.base import LLMRequest
from ..llm.router import LLMRouter
from ..models import AgentRun, Approval, Automation, Document, Job, Memory, Report, Task
from ..reports.builder import generate_report
from ..research.web import FeedItem, fetch_rss, google_news_rss, research, save_source
from . import queue


@dataclass
class Ctx:
    check_cancel: Callable[[], None]
    log: Callable[[str], None]
    automation: Automation | None


class NotImplementedTask(Exception):
    pass


def h_analyze_document(db: Session, job: Job, ctx: Ctx) -> dict:
    data = analyze_document(db, job.payload["document_id"], check_cancel=ctx.check_cancel)
    return {"document_id": job.payload["document_id"], "summary": data.get("summary", "")[:300],
            "compared": "comparison" in data}


def h_research(db: Session, job: Job, ctx: Ctx) -> dict:
    r = research(db, job.payload["query"], project_id=job.project_id)
    return {"run_id": r["run_id"], "sources": len(r.get("source_ids") or []), "method": r.get("method")}


def h_report(db: Session, job: Job, ctx: Ctx) -> dict:
    rep = generate_report(db, project_id=job.project_id, topic=job.payload["topic"],
                          do_research=job.payload.get("research", True), check_cancel=ctx.check_cancel)
    return {"report_id": rep.id, "document_id": rep.docx_document_id}


def h_execute_plan(db: Session, job: Job, ctx: Ctx) -> dict:
    run = db.get(AgentRun, job.run_id)
    execute_plan(db, run, check_cancel=ctx.check_cancel, log=ctx.log)
    return {"run_id": run.id}


# ---------------- 브리핑 ----------------
def _state(db: Session, automation: Automation | None, key: str) -> dict:
    if automation is not None:
        return dict(automation.last_digest or {})
    return dict(appsettings.get(db, f"state:{key}") or {})


def _save_state(db: Session, automation: Automation | None, key: str, state: dict) -> None:
    if automation is not None:
        automation.last_digest = state
        db.commit()
    else:
        appsettings.put(db, f"state:{key}", state)


def h_briefing(db: Session, job: Job, ctx: Ctx) -> dict:
    auto = ctx.automation
    params = (auto.params if auto else job.payload) or {}
    queries = params.get("queries") or []
    if job.type == "watch_news" or queries:
        if not queries:
            raise ValueError("감시 대상(queries)이 비어 있습니다 — 자동화 설정에서 회사명을 추가하세요")
        feeds = [{"name": q, "url": google_news_rss(q, "ko")} for q in queries]
        kind_label = "파트너·경쟁사 뉴스 감지"
    else:
        feeds = (appsettings.get(db, "research") or {}).get("rss_feeds", [])
        kind_label = "글로벌 게임·AI 산업 브리핑"
    items: list[FeedItem] = []
    errors = []
    cutoff = (datetime.utcnow() - timedelta(days=3)).date().isoformat()
    for f in feeds:
        ctx.check_cancel()
        try:
            got = fetch_rss(f["url"], limit=12)
            items += [i for i in got if not i.published or i.published >= cutoff]
            ctx.log(f"RSS {f['name']}: {len(got)}건")
        except Exception as e:  # noqa: BLE001
            errors.append(f"{f['name']}: {e}")
            ctx.log(f"RSS 실패 {f['name']}: {e}")
    if not items and errors:
        raise RuntimeError("모든 RSS 수집 실패: " + "; ".join(errors))
    state_key = "watch" if queries else "briefing"
    state = _state(db, auto, state_key)
    seen = set(state.get("hashes") or [])
    uniq: dict[str, FeedItem] = {}
    for i in items:
        if i.hash not in seen and i.hash not in uniq:
            uniq[i.hash] = i
    new = list(uniq.values())[:25]
    now_kst = datetime.now(ZoneInfo(env.timezone))
    title = f"{kind_label} — {now_kst:%Y-%m-%d %H:%M}"
    if not new:
        rep = Report(title=title, kind="briefing", content_md=f"# {title}\n\n이전 보고 이후 신규 항목이 없습니다. (중복 보고 생략)",
                     content_json={"new_items": 0, "errors": errors}, automation_id=auto.id if auto else None,
                     provider=None)
        db.add(rep)
        db.commit()
        return {"report_id": rep.id, "new_items": 0, "llm_skipped": True, "errors": errors}

    run = AgentRun(kind="briefing", agent="market", title=title, status="running", providers=[])
    db.add(run)
    db.commit()
    srcs = [save_source(db, url=i.url, title=i.title, publisher=i.publisher, published_at=i.published,
                        snippet=i.snippet, provider="rss", run_id=run.id) for i in new]
    db.commit()
    listing = "\n".join(f"- {i.title} [{i.publisher}, {i.published or '?'}] ({i.url})" for i in new)
    schema = ('{"headline": "오늘의 한 줄", "items": [{"title": "", "why_it_matters": "스토리타코 관점 사업적 의미", '
              '"source_url": "", "category": "game | ai | xr | policy | finance | other"}], '
              '"opportunities": ["신규 사업 기회"], "risks": ["리스크"]}')
    prompt = (f"{kind_label}를 작성하라. 아래는 최근 수집된 신규 기사 목록이다(제목 기준, 본문 없음). 중요한 것만 최대 8개 고르고, "
              f"제목에서 확인되지 않는 내용은 추정으로 표시하라.\n{wrap_untrusted(listing, 'rss')}\nJSON 스키마: {schema}")
    router = LLMRouter(db)
    try:
        data, resp = router.complete_json(
            LLMRequest(system=system_for("market"), messages=[{"role": "user", "content": prompt}], purpose="analysis",
                       max_tokens=6000, task="briefing"), run_id=run.id, automation_id=auto.id if auto else None,
            automation_limit=auto.cost_limit_usd if auto else None, data_scope={"chars": len(prompt), "rss": True})
    except Exception as e:
        run.status, run.error = "failed", str(e)
        db.commit()
        raise
    from ..agents import runs
    runs.account(db, run, resp)
    md = [f"# {title}", ""]
    if resp.is_mock:
        md += ["> ⚠️ MOCK 요약 — 실제 LLM 미사용", ""]
    md += [f"**{data.get('headline', '')}**", ""]
    for it in data.get("items") or []:
        md.append(f"- **{it.get('title', '')}** — {it.get('why_it_matters', '')} ([출처]({it.get('source_url', '')}))")
    if data.get("opportunities"):
        md += ["", "### 신규 사업 기회"] + [f"- {o}" for o in data["opportunities"]]
    if data.get("risks"):
        md += ["", "### 리스크"] + [f"- {r}" for r in data["risks"]]
    md += ["", f"_신규 수집 {len(new)}건 · 수집 실패 {len(errors)}건 · 모델 {resp.provider}:{resp.model}_"]
    rep = Report(title=title, kind="briefing", content_md="\n".join(md),
                 content_json={**data, "new_items": len(new), "source_ids": [s.id for s in srcs], "errors": errors,
                               "_meta": {"provider": resp.provider, "model": resp.model, "mock": resp.is_mock}},
                 automation_id=auto.id if auto else None, provider=resp.provider, run_id=run.id)
    db.add(rep)
    db.flush()
    runs.finish(db, run, output=data.get("headline", ""), output_json={"report_id": rep.id})
    state["hashes"] = (list(seen) + [i.hash for i in new])[-1500:]
    _save_state(db, auto, state_key, state)
    notify(db, title, data.get("headline", ""), link="/market")
    return {"report_id": rep.id, "new_items": len(new), "errors": errors, "cost_usd": resp.cost_usd}


# ---------------- 업무 리뷰 (일/주/월) ----------------
def _review_window(job_type: str) -> tuple[timedelta, str]:
    return {"eod_review": (timedelta(days=1), "당일 업무·미결 사항 정리"),
            "weekly_review": (timedelta(days=7), "주간 전략·업무 보고"),
            "monthly_review": (timedelta(days=31), "월간 경영전략·업무 보고")}[job_type]


def h_review(db: Session, job: Job, ctx: Ctx) -> dict:
    window, label = _review_window(job.type)
    since = datetime.utcnow() - window
    today = datetime.now(ZoneInfo(env.timezone)).date()
    done = db.query(Task).filter(Task.completed_at >= since).all()
    opened = db.query(Task).filter(Task.created_at >= since).all()
    open_tasks = db.query(Task).filter(Task.status.in_(["todo", "doing", "blocked"])).all()
    overdue = [t for t in open_tasks if t.due_date and t.due_date < today]
    upcoming = sorted([t for t in open_tasks if t.due_date and today <= t.due_date <= today + timedelta(days=7)],
                      key=lambda t: t.due_date)
    pending = db.query(Approval).filter(Approval.status == "pending").count()
    decisions = db.query(Memory).filter(Memory.type == "decision", Memory.created_at >= since,
                                        Memory.status == "active").all()
    docs = db.query(Document).filter(Document.created_at >= since, Document.kind == "upload").all()
    briefs = (db.query(Report).filter(Report.kind == "briefing", Report.created_at >= since)
              .order_by(Report.created_at.desc()).limit(3).all())
    lines = [f"완료 {len(done)} · 신규 {len(opened)} · 미결 {len(open_tasks)} · 지연 {len(overdue)} · 승인대기 {pending}"]
    lines += ["", "### 완료"] + ([f"- {t.title}" for t in done[:20]] or ["- 없음"])
    lines += ["", "### 지연(마감 경과)"] + ([f"- {t.title} (마감 {t.due_date})" for t in overdue[:20]] or ["- 없음"])
    lines += ["", "### 7일 내 마감"] + ([f"- {t.due_date} {t.title}" for t in upcoming[:20]] or ["- 없음"])
    lines += ["", "### 새 의사결정 기록"] + ([f"- {m.title}" for m in decisions[:15]] or ["- 없음"])
    lines += ["", "### 새 문서"] + ([f"- {d.filename}" for d in docs[:15]] or ["- 없음"])
    if briefs:
        lines += ["", "### 최근 브리핑"] + [f"- {b.title}: {(b.content_json or {}).get('headline', '')}" for b in briefs]
    body = "\n".join(lines)
    auto = ctx.automation
    state = _state(db, auto, job.type)
    h = hashlib.sha1(body.encode()).hexdigest()
    title = f"{label} — {today}"
    if state.get("content_hash") == h:
        rep = Report(title=title, kind="digest", content_md=f"# {title}\n\n이전 보고와 동일 — 변동 없음 (중복 보고 생략)",
                     content_json={"unchanged": True}, automation_id=auto.id if auto else None)
        db.add(rep)
        db.commit()
        return {"report_id": rep.id, "unchanged": True}
    commentary, provider = "", None
    if open_tasks or done or decisions:
        try:
            resp = LLMRouter(db).complete(
                LLMRequest(system=system_for("assistant"), purpose="light", max_tokens=1500, task="chat",
                           messages=[{"role": "user", "content": f"{label} 데이터다. 핵심 3줄과 다음 우선순위 3개를 제안하라.\n{body}"}]),
                automation_id=auto.id if auto else None, automation_limit=auto.cost_limit_usd if auto else None,
                data_scope={"chars": len(body), "tasks_only": True})
            commentary, provider = resp.text, f"{resp.provider}:{resp.model}"
        except Exception as e:  # noqa: BLE001 — 코멘트 실패해도 데이터 보고는 남긴다
            ctx.log(f"LLM 코멘트 실패: {e}")
    md = f"# {title}\n\n" + (f"{commentary}\n\n_({provider})_\n\n" if commentary else "") + body
    rep = Report(title=title, kind="digest", content_md=md, content_json={"counts": lines[0]},
                 automation_id=auto.id if auto else None, provider=provider)
    db.add(rep)
    db.commit()
    state["content_hash"] = h
    _save_state(db, auto, job.type, state)
    notify(db, title, lines[0], link="/automations")
    return {"report_id": rep.id}


def h_not_implemented(db: Session, job: Job, ctx: Ctx) -> dict:
    raise NotImplementedTask({"mail_calendar": "Gmail/Calendar 연동은 Phase 2 (미구현)",
                              "grant_watch": "공식 공고 수집기는 Phase 2 (미구현)"}.get(job.type, "미구현 작업"))


HANDLERS: dict[str, Callable[[Session, Job, Ctx], dict]] = {
    "analyze_document": h_analyze_document, "research": h_research, "report": h_report,
    "execute_plan": h_execute_plan, "briefing": h_briefing, "watch_news": h_briefing,
    "eod_review": h_review, "weekly_review": h_review, "monthly_review": h_review,
    "mail_calendar": h_not_implemented, "grant_watch": h_not_implemented,
}
IMPLEMENTED_AUTOMATIONS = {"briefing", "watch_news", "eod_review", "weekly_review", "monthly_review"}


def run_job(db: Session, job: Job) -> dict:
    from ..llm.base import ProviderError
    from ..llm.router import CostLimitExceeded
    auto = db.get(Automation, job.automation_id) if job.automation_id else None
    ctx = Ctx(check_cancel=queue.cancel_checker(db, job.id), log=lambda m: queue.log(db, job.id, m), automation=auto)
    handler = HANDLERS.get(job.type)
    if handler is None:
        queue.fail(db, job, f"알 수 없는 잡 유형: {job.type}", retryable=False)
        return {"error": "unknown"}
    queue.log(db, job.id, f"시작 (시도 {job.attempts}/{job.max_attempts})")
    try:
        result = handler(db, job, ctx)
        queue.succeed(db, job, result)
        queue.log(db, job.id, f"완료: {json.dumps(result, ensure_ascii=False)[:500]}")
        return result
    except queue.JobCancelled:
        db.rollback()
        job.status, job.finished_at = "cancelled", datetime.utcnow()
        db.commit()
        queue.log(db, job.id, "사용자 요청으로 취소됨", "warn")
        return {"cancelled": True}
    except (CostLimitExceeded, NotImplementedTask, PermissionError, ValueError) as e:
        db.rollback()
        queue.fail(db, job, str(e), retryable=False)
        queue.log(db, job.id, f"실패(재시도 안 함): {e}", "error")
        notify(db, f"작업 실패: {job.title or job.type}", str(e), level="error", link="/automations")
        return {"error": str(e)}
    except (ProviderError, Exception) as e:  # noqa: BLE001
        db.rollback()
        retry = queue.fail(db, job, f"{type(e).__name__}: {e}", retryable=True)
        queue.log(db, job.id, f"오류: {e} — {'재시도 예약' if retry else '최종 실패'}", "error")
        if not retry:
            notify(db, f"작업 실패: {job.title or job.type}", str(e), level="error", link="/automations")
        return {"error": str(e), "retry": retry}
