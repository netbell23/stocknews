"""AI Chief of Staff: 채팅(RAG), 계획 수립, 계획 실행(전문 에이전트 단계 실행 → 최종 검토)."""
from __future__ import annotations

import json

from sqlalchemy.orm import Session

from ..audit import notify
from ..llm.base import LLMRequest
from ..llm.router import LLMRouter
from ..models import AgentRun, Approval, Conversation, Message
from . import runs
from .context import build
from .prompts import AGENTS, system_for

PLAN_SCHEMA = """{
 "intent": "사용자 의도 한 줄",
 "goal": "달성해야 할 결과물/목표",
 "steps": [{"id": "s1", "agent": "market | strategy | finance | global | policy | assistant",
            "title": "단계 제목", "description": "구체 작업", "depends_on": ["s0"],
            "priority": "high | medium | low", "urgency": "high | medium | low",
            "side_effect": "none | internal | external", "needs_web": true}],
 "deliverable": "chat | report",
 "estimated_cost_usd": 0.0,
 "notes": "가정·확인 필요 사항"
}"""


def chat(db: Session, *, conversation_id: int | None, message: str, project_id: int | None,
         reply_hint: str | None = None) -> dict:
    conv = db.get(Conversation, conversation_id) if conversation_id else None
    if conv is None:
        conv = Conversation(project_id=project_id, title=message[:60])
        db.add(conv)
        db.commit()
    project_id = project_id or conv.project_id
    history = (db.query(Message).filter(Message.conversation_id == conv.id).order_by(Message.id.desc()).limit(10)
               .all())[::-1]
    db.add(Message(conversation_id=conv.id, role="user", content=message))
    db.commit()
    run = runs.start(db, "chat", "chief", message[:120], input_text=message, project_id=project_id)
    ctx = build(db, message, project_id)
    msgs = [{"role": m.role, "content": m.content} for m in history if m.role in ("user", "assistant")]
    user_content = message
    if ctx.text:
        user_content = f"[참고 자료 — 필요한 것만 인용하고 인용 시 R번호를 표시]\n{ctx.text}\n\n[요청]\n{message}"
    msgs.append({"role": "user", "content": user_content})
    extra = ("답변은 결론 먼저, 근거는 R번호로 인용, 마지막에 '다음 행동'을 제안한다. 복합 업무라면 '작업 계획 수립'을 권한다."
             + (f"\n보안등급 상한 때문에 제외된 자료 {ctx.excluded_by_level}건이 있다." if ctx.excluded_by_level else "")
             + (f"\n{reply_hint}" if reply_hint else ""))
    try:
        resp = LLMRouter(db).complete(
            LLMRequest(system=system_for("chief", extra), messages=msgs, purpose="chief", max_tokens=8000, task="chat"),
            run_id=run.id, data_scope=ctx.data_scope)
    except Exception as e:
        runs.finish(db, run, status="failed", error=str(e))
        db.add(Message(conversation_id=conv.id, role="assistant", content=f"⚠️ 오류: {e}", meta={"error": True}))
        db.commit()
        raise
    runs.account(db, run, resp)
    meta = {"run_id": run.id, "provider": resp.provider, "model": resp.model, "mock": resp.is_mock,
            "sources": ctx.sources(), "excluded_by_level": ctx.excluded_by_level, "cost_usd": resp.cost_usd}
    msg = Message(conversation_id=conv.id, role="assistant", content=resp.text, meta=meta)
    db.add(msg)
    runs.finish(db, run, output=resp.text)
    return {"conversation_id": conv.id, "message_id": msg.id, "content": resp.text, "meta": meta}


def make_plan(db: Session, *, request: str, project_id: int | None) -> AgentRun:
    run = runs.start(db, "plan", "chief", request[:200], input_text=request, project_id=project_id, status="planning")
    ctx = build(db, request, project_id, k=5)
    agents_desc = "\n".join(f"- {k}: {v['name']} — {v['role']}" for k, v in AGENTS.items() if k != "chief")
    prompt = (f"### REQUEST\n{request}\n\n### AGENTS\n{agents_desc}\n\n### CONTEXT\n{ctx.text[:12000]}\n\n"
              "요청을 하위 작업으로 분해해 전문 에이전트에게 배정하라. 의존성·중요도·긴급도·예상 비용을 판단하라. "
              "외부에 영향을 주는 작업(발송·공유·일정 변경·결제)은 side_effect=external 로 표시한다(실행 전 승인 필요). "
              "단계는 2~5개로 간결하게. 보고서가 필요한 요청이면 deliverable=report.\n"
              f"JSON 스키마:\n{PLAN_SCHEMA}")
    try:
        data, resp = LLMRouter(db).complete_json(
            LLMRequest(system=system_for("chief"), messages=[{"role": "user", "content": prompt}], purpose="chief",
                       max_tokens=6000, task="plan"), run_id=run.id, data_scope=ctx.data_scope)
    except Exception as e:
        runs.finish(db, run, status="failed", error=str(e))
        raise
    runs.account(db, run, resp)
    steps = [s for s in data.get("steps") or [] if s.get("agent") in AGENTS]
    for s in steps:
        s.setdefault("status", "pending")
    data["steps"] = steps
    data["_meta"] = {"provider": resp.provider, "model": resp.model, "mock": resp.is_mock}
    run.plan_json = data
    run.status = "awaiting_approval"
    db.commit()
    return run


def _ordered(steps: list[dict]) -> list[dict]:
    done, out, pending = set(), [], list(steps)
    for _ in range(len(steps) + 1):
        for s in list(pending):
            if all(d in done or d not in {x["id"] for x in steps} for d in s.get("depends_on") or []):
                out.append(s)
                done.add(s["id"])
                pending.remove(s)
    return out + pending


def execute_plan(db: Session, run: AgentRun, *, check_cancel=lambda: None, log=lambda m: None) -> AgentRun:  # noqa: ANN001
    from ..reports.builder import generate_report
    from ..research.web import research
    plan = run.plan_json or {}
    run.status = "running"
    db.commit()
    router = LLMRouter(db)
    outputs: dict[str, str] = {}
    try:
        for step in _ordered(plan.get("steps") or []):
            check_cancel()
            if step.get("side_effect") == "external":
                step["status"] = "needs_approval"
                db.add(Approval(kind="external_action", title=f"외부 영향 작업: {step['title']}",
                                description=step.get("description", ""), payload={"step": step}, impact="external",
                                requested_by=step["agent"], run_id=run.id, project_id=run.project_id))
                db.commit()
                outputs[step["id"]] = "(외부 영향 작업 — 승인 센터 대기, Phase 1에서는 자동 실행하지 않음)"
                continue
            log(f"단계 {step['id']} ({step['agent']}) 시작: {step['title']}")
            step["status"] = "running"
            run.plan_json = json.loads(json.dumps(plan))
            db.commit()
            prior = "\n\n".join(f"[{k} 결과]\n{v[:3000]}" for k, v in outputs.items()
                                if k in (step.get("depends_on") or []))
            if step.get("agent") == "market" and step.get("needs_web"):
                r = research(db, f"{step['title']}: {step.get('description', '')}"[:300], project_id=run.project_id,
                             parent_run_id=run.id, context_text=prior)
                outputs[step["id"]] = json.dumps({k: r.get(k) for k in ("summary", "findings", "implications")},
                                                 ensure_ascii=False)
            else:
                ctx = build(db, f"{step['title']} {step.get('description', '')}", run.project_id, k=6)
                content = (f"전체 요청: {run.input}\n담당 단계: {step['title']}\n작업: {step.get('description', '')}\n\n"
                           f"{prior}\n\n{ctx.text}")
                resp = router.complete(LLMRequest(system=system_for(step["agent"]), purpose="analysis", task="step",
                                                  messages=[{"role": "user", "content": content}], max_tokens=6000),
                                       run_id=run.id, data_scope=ctx.data_scope)
                runs.account(db, run, resp)
                outputs[step["id"]] = resp.text
            step["status"] = "done"
            step["output"] = outputs[step["id"]][:4000]
            run.plan_json = json.loads(json.dumps(plan))
            db.commit()
        check_cancel()
        report_id = None
        if plan.get("deliverable") == "report":
            rep = generate_report(db, project_id=run.project_id, topic=run.input, do_research=False,
                                  parent_run_id=run.id, check_cancel=check_cancel)
            report_id = rep.id
        # 최종 검토(비서실장)
        review_in = "\n\n".join(f"[{s['id']} {s['agent']} — {s['title']}]\n{outputs.get(s['id'], '')[:3000]}"
                                for s in plan.get("steps") or [])
        resp = router.complete(LLMRequest(
            system=system_for("chief", "전문 에이전트 산출물을 검토해 오류·근거 부족·상충을 지적하고, 최종 결론과 다음 행동을 보고하라."),
            messages=[{"role": "user", "content": f"요청: {run.input}\n\n{review_in}"}], purpose="chief",
            max_tokens=6000, task="chat"), run_id=run.id)
        runs.account(db, run, resp)
        run.plan_json = json.loads(json.dumps(plan))
        runs.finish(db, run, output=resp.text, output_json={"report_id": report_id})
        notify(db, f"작업 완료: {run.title[:80]}", resp.text[:300], link=f"/chief?run={run.id}")
        return run
    except Exception as e:
        run.plan_json = json.loads(json.dumps(plan))
        runs.finish(db, run, status="failed", error=str(e))
        raise
