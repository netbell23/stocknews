"""카카오톡(나와의 채팅)에서 들어온 명령 처리.

규칙
- '/' 로 시작하는 메시지만 명령이다. 답장은 '🤖' 로 시작하므로 다시 명령으로 읽히지 않는다.
- 읽기·분석·내부 초안은 바로 처리한다. 외부에 영향을 주는 승인 건(external)은 카톡으로 승인할 수 없다
  → 웹 승인 센터에서만 (보안 원칙: 외부 영향 작업은 확인 화면을 거친다).
- 질문 본문은 비서실장 채팅으로 넘어가며, 거기엔 부작용 있는 도구가 없다.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from .. import appsettings
from ..agents import approvals as approval_exec
from ..agents.chief import chat, make_plan
from ..audit import audit
from ..config import settings as env
from ..db import utcnow
from ..jobs import queue
from ..jobs.handlers import IMPLEMENTED_AUTOMATIONS
from ..llm.router import spend_since, _kst_day_start_utc
from ..models import AgentRun, Approval, Automation, Job, Task

ACTOR = "kakao"
KAKAO_HINT = ("이 답변은 카카오톡으로 전송된다. 마크다운(#, 표, **) 없이 평문으로, 핵심만 400자 이내로 쓴다. "
              "근거 번호(R1 등)는 짧게만 표시한다.")

HELP = """🤖 Strategy Office 명령
/비서 질문 (또는 /ㅂ) — 비서실장에게 묻기
/새대화 — 질문 맥락 초기화
/계획 요청 — 작업 계획 세우기
/실행 번호 — 계획 실행
/승인 — 대기 목록 · /승인 번호 — 승인
/거절 번호 [사유]
/업무 — 마감 임박·지연 업무
/브리핑 — 산업 브리핑 지금 실행
/상태 — 작업·비용·워커 상태"""


def _state(db: Session) -> dict:
    return appsettings.get_all(db).get("state:kakao_chat") or {}


def _set_state(db: Session, st: dict) -> None:
    appsettings.put(db, "state:kakao_chat", st)


def _int(s: str) -> int | None:
    s = s.strip().lstrip("#")
    return int(s) if s.isdigit() else None


def handle(db: Session, text: str) -> str | None:
    """명령이면 답장 문자열, 명령이 아니면 None."""
    text = text.strip()
    if not text.startswith("/"):
        return None
    head, _, rest = text[1:].partition(" ")
    head, rest = head.strip().lower(), rest.strip()
    try:
        if head in ("도움", "도움말", "help", "?", "h"):
            return HELP
        if head in ("비서", "ㅂ", "질문", "q"):
            return _ask(db, rest)
        if head in ("새대화", "새"):
            st = _state(db)
            st.pop("conversation_id", None)
            _set_state(db, st)
            return "🤖 새 대화를 시작합니다."
        if head == "계획":
            return _plan(db, rest)
        if head == "실행":
            return _execute(db, rest)
        if head == "승인":
            return _approve(db, rest)
        if head == "거절":
            return _reject(db, rest)
        if head in ("업무", "할일"):
            return _tasks(db)
        if head == "브리핑":
            return _briefing(db)
        if head == "상태":
            return _status(db)
    except Exception as e:  # noqa: BLE001  사용자에게 원인을 돌려준다
        db.rollback()
        return f"🤖 처리 중 오류: {str(e)[:200]}"
    return f"🤖 모르는 명령입니다: /{head}\n/도움 으로 목록을 볼 수 있어요."


def _ask(db: Session, q: str) -> str:
    if not q:
        return "🤖 질문을 함께 적어 주세요. 예) /비서 이번 주 FMV 협상 쟁점 정리"
    st = _state(db)
    res = chat(db, conversation_id=st.get("conversation_id"), message=q, project_id=None, reply_hint=KAKAO_HINT)
    st["conversation_id"] = res["conversation_id"]
    _set_state(db, st)
    audit(db, ACTOR, "kakao.ask", "run", res["meta"].get("run_id"))
    mock = " [MOCK]" if res["meta"].get("mock") else ""
    return f"🤖{mock} {res['content'].strip()}"


def _plan(db: Session, req: str) -> str:
    if not req:
        return "🤖 요청 내용을 적어 주세요. 예) /계획 일본 퍼블리셔 후보 5곳 조사 후 비교표"
    run = make_plan(db, request=req, project_id=None)
    steps = (run.plan_json or {}).get("steps") or []
    lines = [f"🤖 계획 #{run.id}: {run.title[:60]}"]
    for i, s in enumerate(steps[:6], 1):
        ext = " (외부영향·승인필요)" if s.get("side_effect") == "external" else ""
        lines.append(f"{i}. {s.get('title', '')[:50]}{ext}")
    est = (run.plan_json or {}).get("estimated_cost_usd")
    if est:
        lines.append(f"예상 비용 ${est}")
    lines.append(f"실행하려면: /실행 {run.id}")
    audit(db, ACTOR, "kakao.plan", "run", run.id)
    return "\n".join(lines)


def _execute(db: Session, arg: str) -> str:
    rid = _int(arg)
    run = db.get(AgentRun, rid) if rid else None
    if not run or run.kind != "plan":
        return "🤖 계획 번호를 확인해 주세요. 예) /실행 12"
    if run.status != "awaiting_approval":
        return f"🤖 계획 #{rid} 은 실행할 수 없는 상태입니다 ({run.status})."
    run.status = "queued"
    db.commit()
    job, _ = queue.enqueue(db, "execute_plan", {}, dedup_key=f"plan:{rid}", title=f"계획 실행: {run.title[:100]}",
                           run_id=rid, project_id=run.project_id, max_attempts=1)
    audit(db, ACTOR, "run.execute", "run", rid)
    return f"🤖 계획 #{rid} 실행을 시작했습니다 (작업 #{job.id}). 끝나면 알려드릴게요."


def _approve(db: Session, arg: str) -> str:
    parts = arg.split()
    if not parts:
        pend = db.query(Approval).filter(Approval.status == "pending").order_by(Approval.id.desc()).limit(6).all()
        if not pend:
            return "🤖 승인 대기 건이 없습니다."
        lines = ["🤖 승인 대기"]
        for a in pend:
            tag = " [외부영향·웹에서만]" if a.impact == "external" else ""
            lines.append(f"#{a.id} {a.title[:60]}{tag}")
        lines.append("승인: /승인 번호")
        return "\n".join(lines)
    aid = _int(parts[0])
    ap = db.get(Approval, aid) if aid else None
    if not ap or ap.status != "pending":
        return "🤖 대기 중인 승인 건이 아닙니다. /승인 으로 목록을 확인하세요."
    if ap.impact == "external":
        return (f"🤖 #{aid} 는 외부에 영향을 주는 작업이라 카톡으로는 승인할 수 없습니다. "
                "웹의 승인 센터에서 내용을 확인한 뒤 승인해 주세요.")
    selected = [int(x) for x in parts[1:] if x.isdigit()] or None
    result = approval_exec.execute(db, ap, selected)
    audit(db, ACTOR, "approval.approve", "approval", aid, {"kind": ap.kind, "result": result, "via": "kakao"})
    n = len(result.get("task_ids") or []) if isinstance(result, dict) else 0
    return f"🤖 #{aid} 승인 완료" + (f" — 업무 {n}건 등록" if n else "")


def _reject(db: Session, arg: str) -> str:
    head, _, note = arg.partition(" ")
    aid = _int(head)
    ap = db.get(Approval, aid) if aid else None
    if not ap or ap.status != "pending":
        return "🤖 대기 중인 승인 건이 아닙니다."
    ap.status, ap.decided_at, ap.result = "rejected", utcnow(), {"note": note.strip(), "via": "kakao"}
    db.commit()
    audit(db, ACTOR, "approval.reject", "approval", aid, {"kind": ap.kind, "via": "kakao"})
    return f"🤖 #{aid} 거절했습니다."


def _tasks(db: Session) -> str:
    today = datetime.now(ZoneInfo(env.timezone)).date()
    rows = (db.query(Task).filter(Task.status.notin_(["done", "cancelled"]))
            .order_by(Task.due_date.is_(None), Task.due_date).limit(40).all())
    overdue = [t for t in rows if t.due_date and t.due_date < today]
    soon = [t for t in rows if t.due_date and today <= t.due_date <= today + timedelta(days=7)]
    if not overdue and not soon:
        return f"🤖 지연·7일 내 마감 업무가 없습니다. (진행 중 {len(rows)}건)"
    lines = ["🤖 업무"]
    if overdue:
        lines.append(f"지연 {len(overdue)}건")
        lines += [f"• {_d(t.due_date)} {t.title[:40]}" for t in overdue[:5]]
    if soon:
        lines.append(f"7일 내 마감 {len(soon)}건")
        lines += [f"• {_d(t.due_date)} {t.title[:40]}" for t in soon[:6]]
    return "\n".join(lines)


def _d(d: date) -> str:
    return f"{d.month}/{d.day}"


def _briefing(db: Session) -> str:
    a = db.query(Automation).filter(Automation.task_type == "briefing").first()
    if not a or a.task_type not in IMPLEMENTED_AUTOMATIONS:
        return "🤖 브리핑 자동화가 없습니다."
    job, _ = queue.enqueue(db, "briefing", {}, title=f"[카톡] {a.name}", automation_id=a.id)
    audit(db, ACTOR, "automation.run_now", "automation", a.id)
    return f"🤖 브리핑을 시작했습니다 (작업 #{job.id}). 워커가 처리하면 결과를 보내드릴게요."


def _status(db: Session) -> str:
    running = db.query(Job).filter(Job.status.in_(["queued", "running"])).count()
    pend = db.query(Approval).filter(Approval.status == "pending").count()
    hb = appsettings.get_all(db).get("state:worker_heartbeat") or {}
    alive = False
    if hb.get("at"):
        alive = datetime.utcnow() - datetime.fromisoformat(hb["at"]) < timedelta(minutes=2)
    cost = spend_since(db, _kst_day_start_utc(datetime.utcnow()))
    lim = (appsettings.get(db, "cost") or {}).get("daily_limit_usd")
    return (f"🤖 상태\n워커: {'동작 중' if alive else '꺼짐 — 작업이 처리되지 않습니다'}\n"
            f"대기·실행 작업 {running}건 · 승인 대기 {pend}건\n오늘 AI 비용 ${cost:.2f} / 한도 ${lim}")
