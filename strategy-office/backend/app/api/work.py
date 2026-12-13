"""채팅·계획/실행·리서치·보고서·승인."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..agents import approvals as approval_exec
from ..agents.chief import chat, make_plan
from ..agents.runs import is_mock
from ..audit import audit
from ..db import get_db, utcnow
from ..jobs import queue
from ..llm.base import ProviderError
from ..llm.router import CostLimitExceeded
from ..models import AgentRun, Approval, Conversation, Document, LLMCall, Message, Report, Source, User
from .deps import current_user, to_dict

router = APIRouter(prefix="/api", tags=["work"])


def _llm_error(e: Exception) -> HTTPException:
    if isinstance(e, CostLimitExceeded):
        return HTTPException(402, str(e))
    return HTTPException(502, str(e))


# ---- 채팅 ----
class ChatIn(BaseModel):
    message: str
    conversation_id: int | None = None
    project_id: int | None = None


@router.post("/chat")
def post_chat(body: ChatIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    try:
        return chat(db, conversation_id=body.conversation_id, message=body.message, project_id=body.project_id)
    except (ProviderError, CostLimitExceeded) as e:
        raise _llm_error(e) from e


@router.get("/conversations")
def conversations(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return [to_dict(c) for c in db.query(Conversation).order_by(Conversation.updated_at.desc()).limit(100).all()]


@router.get("/conversations/{cid}/messages")
def messages(cid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    return [to_dict(m) for m in db.query(Message).filter(Message.conversation_id == cid).order_by(Message.id).all()]


# ---- 계획/실행 ----
class PlanIn(BaseModel):
    request: str
    project_id: int | None = None


@router.post("/runs/plan")
def plan(body: PlanIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    try:
        run = make_plan(db, request=body.request, project_id=body.project_id)
    except (ProviderError, CostLimitExceeded) as e:
        raise _llm_error(e) from e
    return _run_dict(run)


@router.post("/runs/{rid}/execute")
def execute(rid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    run = db.get(AgentRun, rid)
    if not run or run.kind != "plan":
        raise HTTPException(404)
    if run.status != "awaiting_approval":
        raise HTTPException(400, f"실행할 수 없는 상태: {run.status}")
    run.status = "queued"
    db.commit()
    job, _ = queue.enqueue(db, "execute_plan", {}, dedup_key=f"plan:{rid}", title=f"계획 실행: {run.title[:100]}",
                           run_id=rid, project_id=run.project_id, max_attempts=1)
    audit(db, user.email, "run.execute", "run", rid)
    return {"job_id": job.id, "run": _run_dict(run)}


def _run_dict(r: AgentRun) -> dict:
    d = to_dict(r)
    d["mock"] = is_mock(r)
    return d


@router.get("/runs")
def list_runs(kind: str | None = None, project_id: int | None = None, limit: int = 50, db: Session = Depends(get_db),
              _: User = Depends(current_user)):
    q = db.query(AgentRun)
    if kind:
        q = q.filter(AgentRun.kind.in_(kind.split(",")))
    if project_id:
        q = q.filter(AgentRun.project_id == project_id)
    return [_run_dict(r) for r in q.order_by(AgentRun.id.desc()).limit(min(limit, 200)).all()]


@router.get("/runs/{rid}")
def get_run(rid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    r = db.get(AgentRun, rid)
    if not r:
        raise HTTPException(404)
    d = _run_dict(r)
    d["children"] = [_run_dict(c) for c in db.query(AgentRun).filter(AgentRun.parent_run_id == rid).all()]
    d["llm_calls"] = [to_dict(c) for c in db.query(LLMCall).filter(LLMCall.run_id == rid).all()]
    d["sources"] = [to_dict(s) for s in db.query(Source).filter(Source.run_id == rid).all()]
    return d


# ---- 리서치 / 보고서 ----
class ResearchIn(BaseModel):
    query: str
    project_id: int | None = None


@router.post("/research")
def post_research(body: ResearchIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    job, _c = queue.enqueue(db, "research", {"query": body.query}, title=f"리서치: {body.query[:100]}",
                            project_id=body.project_id, max_attempts=2)
    return {"job_id": job.id}


@router.get("/sources")
def sources(project_id: int | None = None, run_id: int | None = None, limit: int = 100,
            db: Session = Depends(get_db), _: User = Depends(current_user)):
    q = db.query(Source)
    if project_id:
        q = q.filter(Source.project_id == project_id)
    if run_id:
        q = q.filter(Source.run_id == run_id)
    return [to_dict(s) for s in q.order_by(Source.id.desc()).limit(min(limit, 500)).all()]


class ReportIn(BaseModel):
    topic: str
    project_id: int | None = None
    research: bool = True


@router.post("/reports")
def post_report(body: ReportIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    job, _c = queue.enqueue(db, "report", {"topic": body.topic, "research": body.research},
                            title=f"보고서: {body.topic[:100]}", project_id=body.project_id, max_attempts=2)
    return {"job_id": job.id}


@router.get("/reports")
def reports(kind: str | None = None, project_id: int | None = None, limit: int = 50, db: Session = Depends(get_db),
            _: User = Depends(current_user)):
    q = db.query(Report)
    if kind:
        q = q.filter(Report.kind.in_(kind.split(",")))
    if project_id:
        q = q.filter(Report.project_id == project_id)
    return [to_dict(r, {"content_json"}) for r in q.order_by(Report.id.desc()).limit(min(limit, 200)).all()]


@router.get("/reports/{rid}")
def get_report(rid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    r = db.get(Report, rid)
    if not r:
        raise HTTPException(404)
    d = to_dict(r)
    if r.docx_document_id:
        doc = db.get(Document, r.docx_document_id)
        d["docx"] = {"id": doc.id, "filename": doc.filename} if doc else None
    return d


# ---- 승인 ----
class DecideIn(BaseModel):
    selected: list[int] | None = None  # create_tasks: 일부만 승인
    note: str = ""


@router.get("/approvals")
def list_approvals(status: str = "pending", db: Session = Depends(get_db), _: User = Depends(current_user)):
    q = db.query(Approval)
    if status != "all":
        q = q.filter(Approval.status == status)
    return [to_dict(a) for a in q.order_by(Approval.id.desc()).limit(200).all()]


@router.post("/approvals/{aid}/approve")
def approve(aid: int, body: DecideIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    ap = db.get(Approval, aid)
    if not ap or ap.status != "pending":
        raise HTTPException(400, "대기 중인 승인 건이 아닙니다")
    try:
        result = approval_exec.execute(db, ap, body.selected)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    audit(db, user.email, "approval.approve", "approval", aid, {"kind": ap.kind, "result": result})
    return to_dict(ap)


@router.post("/approvals/{aid}/reject")
def reject(aid: int, body: DecideIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    ap = db.get(Approval, aid)
    if not ap or ap.status != "pending":
        raise HTTPException(400, "대기 중인 승인 건이 아닙니다")
    ap.status, ap.decided_at, ap.result = "rejected", utcnow(), {"note": body.note}
    db.commit()
    audit(db, user.email, "approval.reject", "approval", aid, {"kind": ap.kind})
    return to_dict(ap)
