"""Mock Provider — API 키가 없을 때/테스트용. 규칙 기반으로 '형식만 맞는' 결과를 만든다.

모든 산출물에 [MOCK] 표시가 붙고 LLMResponse.is_mock=True 로 기록되어 화면에서 실데이터와 구분된다.
"""
from __future__ import annotations

import difflib
import json
import re
import time

from .base import LLMRequest, LLMResponse

_TAG_RE = re.compile(r"</?untrusted_data[^>]*>")


def _last_user_text(req: LLMRequest) -> str:
    for m in reversed(req.messages):
        if m["role"] == "user":
            c = m["content"]
            return c if isinstance(c, str) else "\n".join(b.get("text", "") for b in c if isinstance(b, dict))
    return ""


def _sentences(text: str) -> list[str]:
    text = _TAG_RE.sub("", text)
    parts = re.split(r"[\n。]|(?<=[.!?다])\s+", text)
    return [p.strip(" -•*\t") for p in parts if len(p.strip()) > 6]


def _section(text: str, name: str) -> str:
    m = re.search(rf"### {name}\n(.*?)(?=\n### |\Z)", text, re.S)
    return m.group(1).strip() if m else ""


def _json_section(text: str, name: str) -> dict:
    try:
        return json.loads(_section(text, name) or "{}")
    except json.JSONDecodeError:
        return {}


def _data_only(text: str) -> str:
    """프롬프트 지시문을 빼고 <untrusted_data> 안의 자료만 남긴다."""
    inner = re.findall(r"<untrusted_data[^>]*>(.*?)</untrusted_data>", text, re.S)
    return "\n".join(inner) if inner else text


def analyze_text(text: str) -> dict:
    text = _data_only(text)
    sents = _sentences(text)
    agreements, decisions, actions, risks, numbers = [], [], [], [], []
    for s in sents:
        if re.search(r"합의|확정|동의|agreed", s):
            agreements.append({"item": s[:160], "status": "agreed", "detail": ""})
        elif re.search(r"제안|요청|희망|propos", s):
            agreements.append({"item": s[:160], "status": "proposed", "detail": ""})
        elif re.search(r"검토|미정|추후|보류|TBD|논의 필요", s):
            agreements.append({"item": s[:160], "status": "open", "detail": ""})
        if re.search(r"결정|하기로", s):
            decisions.append({"decision": s[:160], "rationale": "[MOCK] 원문 문장 추출"})
        if re.search(r"담당|까지|액션|Action|할 것", s):
            due = re.search(r"(\d{4}-\d{2}-\d{2})", s)
            actions.append({"title": s[:120], "owner": "", "due": due.group(1) if due else None})
        if re.search(r"리스크|위험|우려|risk", s, re.I):
            risks.append(s[:160])
        for n in re.findall(r"[\d,.]+\s?(?:%|억|만|원|달러|USD|\$|명)", s):
            numbers.append({"label": s[:60], "value": n.strip(), "type": "fact"})
    orgs = sorted(set(re.findall(r"([A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)*|[가-힣]+(?:社|사|스튜디오|엔터테인먼트|게임즈))",
                                 text)))[:8]
    date = re.search(r"(20\d{2}-\d{2}-\d{2})", text)
    return {
        "doc_type": "meeting_minutes" if re.search(r"회의|미팅|meeting", text, re.I) else "other",
        "title": (sents[0][:80] if sents else "문서"),
        "meeting_date": date.group(1) if date else None,
        "summary": "[MOCK] " + " ".join(sents[:3])[:400],
        "participants": [], "organizations": orgs,
        "agreements": agreements[:12], "decisions": decisions[:8], "action_items": actions[:8],
        "risks": risks[:6], "numbers": numbers[:10],
        "business_implications": ["[MOCK] 실제 LLM 연결 시 사업적 시사점이 생성됩니다"],
    }


def compare(prev: dict, cur: dict) -> dict:
    def items(d: dict) -> dict[str, dict]:
        return {a["item"]: a for a in d.get("agreements", [])}
    p, c = items(prev), items(cur)
    unchanged, changed, new, matched = [], [], [], set()
    for ci, ca in c.items():
        best = max(p.keys(), key=lambda pi: difflib.SequenceMatcher(None, pi, ci).ratio(), default=None)
        ratio = difflib.SequenceMatcher(None, best, ci).ratio() if best else 0
        if best and ratio > 0.9 and p[best]["status"] == ca["status"]:
            unchanged.append({"item": ci}); matched.add(best)
        elif best and ratio > 0.45:
            changed.append({"item": ci, "before": f"{best} ({p[best]['status']})", "after": f"{ci} ({ca['status']})"})
            matched.add(best)
        else:
            new.append({"item": ci, "status": ca["status"]})
    dropped = [{"item": pi} for pi in p if pi not in matched]
    agreed = [a["item"] for a in cur.get("agreements", []) if a["status"] == "agreed"]
    proposed = [a["item"] for a in cur.get("agreements", []) if a["status"] == "proposed"]
    open_ = [a["item"] for a in cur.get("agreements", []) if a["status"] == "open"]
    return {"summary": f"[MOCK] 유지 {len(unchanged)}건, 변경 {len(changed)}건, 신규 {len(new)}건, 누락 {len(dropped)}건",
            "unchanged": unchanged, "changed": changed, "new": new, "dropped": dropped,
            "agreed_vs_proposed": {"agreed": agreed, "proposed": proposed, "open": open_},
            "watch_points": ["[MOCK] 변경·신규 항목은 계약 반영 전 확인 필요"]}


class MockProvider:
    name = "mock"

    def complete(self, req: LLMRequest, model: str, api_key: str) -> LLMResponse:  # noqa: ARG002
        t0 = time.monotonic()
        text_in = _last_user_text(req)
        out: object
        if req.task == "doc_analysis":
            out = analyze_text(text_in)
        elif req.task == "compare":
            out = compare(_json_section(text_in, "PREVIOUS_JSON"), _json_section(text_in, "CURRENT_JSON"))
        elif req.task == "plan":
            req_text = _section(text_in, "REQUEST") or text_in[:200]
            out = {"intent": f"[MOCK] {req_text[:80]}", "goal": "[MOCK] 요청 목표 정리",
                   "steps": [
                       {"id": "s1", "agent": "market", "title": "관련 시장 정보 조사", "description": req_text[:200],
                        "depends_on": [], "priority": "high", "urgency": "medium", "side_effect": "none",
                        "needs_web": True},
                       {"id": "s2", "agent": "strategy", "title": "사업적 시사점·실행 전략 도출",
                        "description": "s1 결과와 프로젝트 기억을 바탕으로 분석", "depends_on": ["s1"],
                        "priority": "high", "urgency": "medium", "side_effect": "none", "needs_web": False}],
                   "estimated_cost_usd": 0.0, "notes": "[MOCK] 실제 LLM 연결 시 요청에 맞춘 계획이 생성됩니다"}
        elif req.task == "research":
            urls = re.findall(r"https?://\S+", text_in)[:5]
            out = {"summary": "[MOCK] 수집된 출처 목록 기반 요약 자리표시자",
                   "findings": [{"claim": f"[MOCK] 출처 {i + 1}의 주요 내용", "type": "fact",
                                 "basis": "출처 제목·요약", "source_urls": [u.rstrip(').,')], "event_date": None}
                                for i, u in enumerate(urls)],
                   "implications": ["[MOCK] 사업적 시사점"]}
        elif req.task == "report":
            sents = _sentences(_data_only(text_in))
            ids = list(dict.fromkeys(re.findall(r"\b([DS]\d+)\b", text_in)))  # 자료 ID 를 형식상 인용
            out = {"title": "[MOCK] 전략 보고서",
                   "executive_summary": ["[MOCK] 실제 LLM 미연결 상태에서 생성된 형식 예시입니다."] + sents[:2],
                   "key_analysis": [{"heading": "프로젝트 현황", "body": " ".join(sents[2:6])[:600]}],
                   "evidence": [{"claim": s[:120], "figure": "", "type": "fact", "basis": "프로젝트 자료",
                                 "source_ids": ids[i:i + 1]} for i, s in enumerate(sents[6:9])],
                   "implications": ["[MOCK] 시사점"],
                   "strategy": [{"title": "[MOCK] 실행 전략", "detail": "실제 LLM 연결 필요"}],
                   "next_actions": [{"title": "[MOCK] 파트너 후속 미팅 일정 확정", "owner": "CSO", "due": None,
                                     "priority": "high"},
                                    {"title": "[MOCK] 시장 데이터 보강", "owner": "Market Agent", "due": None,
                                     "priority": "medium"}]}
        elif req.task == "briefing":
            items = re.findall(r"- (.+?) \((https?://[^)]+)\)", text_in)[:8]
            out = {"headline": f"[MOCK] 신규 항목 {len(items)}건",
                   "items": [{"title": t[:120], "why_it_matters": "[MOCK] 사업적 의미는 실제 LLM이 작성",
                              "source_url": u, "category": "news"} for t, u in items],
                   "opportunities": [], "risks": []}
        elif req.task == "nlcron":
            out = {"error": "mock"}
        else:
            snippet = " ".join(_sentences(text_in)[:2])[:200]
            out = (f"[MOCK 응답] 실제 LLM API 키가 설정되지 않아 Mock Provider가 답했습니다.\n"
                   f"요청 요지: {snippet}\n설정 → API 키에서 Anthropic/OpenAI/Gemini 키를 등록하세요.")
        text = out if isinstance(out, str) else json.dumps(out, ensure_ascii=False)
        return LLMResponse(text=text, provider="mock", model="mock", tokens_in=len(text_in) // 3,
                           tokens_out=len(text) // 3, latency_ms=int((time.monotonic() - t0) * 1000),
                           stop_reason="end_turn", is_mock=True)
