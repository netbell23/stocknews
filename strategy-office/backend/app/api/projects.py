from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..audit import audit
from ..db import get_db, utcnow
from ..models import (SECURITY_LEVELS, Approval, Document, Memory, Milestone, Project, ProjectPerson, Report, Risk,
                      Source, Task, TaskEvent, User)
from ..seed import PROJECT_TEMPLATES
from .deps import current_user, to_dict

router = APIRouter(prefix="/api", tags=["projects"])


class ProjectIn(BaseModel):
    name: str
    template_key: str | None = None
    goal: str = ""
    description: str = ""
    status: str = "active"
    priority: str = "medium"
    security_level: str = "internal"


class ProjectPatch(BaseModel):
    name: str | None = None
    goal: str | None = None
    description: str | None = None
    status: str | None = None
    priority: str | None = None
    security_level: str | None = None


def progress(db: Session, pid: int) -> dict:
    tasks = db.query(Task.status).filter(Task.project_id == pid, Task.status != "cancelled").all()
    total = len(tasks)
    done = sum(1 for (s,) in tasks if s == "done")
    return {"tasks_total": total, "tasks_done": done, "progress_pct": round(done * 100 / total) if total else None,
            "basis": "완료 업무 수 / 전체 업무 수"}


@router.get("/projects/templates")
def templates(_: User = Depends(current_user)):
    return PROJECT_TEMPLATES


@router.get("/projects")
def list_projects(db: Session = Depends(get_db), _: User = Depends(current_user)):
    out = []
    for p in db.query(Project).filter(Project.status != "archived").order_by(Project.id).all():
        d = to_dict(p)
        d.update(progress(db, p.id))
        d["open_risks"] = db.query(Risk).filter(Risk.project_id == p.id, Risk.status == "open").count()
        d["documents"] = db.query(Document).filter(Document.project_id == p.id).count()
        out.append(d)
    return out


@router.post("/projects")
def create_project(body: ProjectIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if body.security_level not in SECURITY_LEVELS:
        raise HTTPException(400, "보안등급 오류")
    p = Project(**body.model_dump())
    db.add(p)
    db.commit()
    audit(db, user.email, "project.create", "project", p.id, {"name": p.name})
    return to_dict(p)


@router.get("/projects/{pid}")
def get_project(pid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    p = db.get(Project, pid)
    if not p:
        raise HTTPException(404, "프로젝트 없음")
    d = to_dict(p)
    d.update(progress(db, pid))
    d["people"] = [to_dict(x) for x in db.query(ProjectPerson).filter(ProjectPerson.project_id == pid).all()]
    d["milestones"] = [to_dict(x) for x in db.query(Milestone).filter(Milestone.project_id == pid)
                       .order_by(Milestone.due_date).all()]
    d["risks"] = [to_dict(x) for x in db.query(Risk).filter(Risk.project_id == pid).order_by(Risk.id.desc()).all()]
    d["tasks"] = [to_dict(x) for x in db.query(Task).filter(Task.project_id == pid).order_by(Task.id.desc()).all()]
    d["decisions"] = [to_dict(x) for x in db.query(Memory).filter(Memory.project_id == pid, Memory.type == "decision",
                                                                  Memory.status == "active")
                      .order_by(Memory.updated_at.desc()).limit(30).all()]
    d["relationships"] = [to_dict(x) for x in db.query(Memory).filter(Memory.project_id == pid,
                                                                      Memory.type == "relationship",
                                                                      Memory.status == "active").all()]
    d["documents"] = [to_dict(x, {"text", "analysis_json"}) for x in db.query(Document)
                      .filter(Document.project_id == pid).order_by(Document.id.desc()).all()]
    d["reports"] = [to_dict(x, {"content_md", "content_json"}) for x in db.query(Report)
                    .filter(Report.project_id == pid).order_by(Report.id.desc()).all()]
    d["sources"] = [to_dict(x) for x in db.query(Source).filter(Source.project_id == pid)
                    .order_by(Source.id.desc()).limit(50).all()]
    d["pending_approvals"] = db.query(Approval).filter(Approval.project_id == pid, Approval.status == "pending").count()
    return d


@router.patch("/projects/{pid}")
def patch_project(pid: int, body: ProjectPatch, db: Session = Depends(get_db), user: User = Depends(current_user)):
    p = db.get(Project, pid)
    if not p:
        raise HTTPException(404, "프로젝트 없음")
    changes = body.model_dump(exclude_none=True)
    for k, v in changes.items():
        setattr(p, k, v)
    db.commit()
    audit(db, user.email, "project.update", "project", pid, changes)
    return to_dict(p)


# ---- 하위 항목 ----
class PersonIn(BaseModel):
    name: str
    organization: str = ""
    role: str = ""
    kind: str = "partner"
    notes: str = ""


class RiskIn(BaseModel):
    title: str
    severity: str = "medium"
    mitigation: str = ""
    status: str = "open"


class MilestoneIn(BaseModel):
    title: str
    due_date: date | None = None
    status: str = "planned"


@router.post("/projects/{pid}/people")
def add_person(pid: int, body: PersonIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    x = ProjectPerson(project_id=pid, **body.model_dump())
    db.add(x)
    db.commit()
    return to_dict(x)


@router.post("/projects/{pid}/risks")
def add_risk(pid: int, body: RiskIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    x = Risk(project_id=pid, source_ref="manual", **body.model_dump())
    db.add(x)
    db.commit()
    return to_dict(x)


@router.patch("/risks/{rid}")
def patch_risk(rid: int, body: RiskIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    x = db.get(Risk, rid)
    if not x:
        raise HTTPException(404)
    for k, v in body.model_dump().items():
        setattr(x, k, v)
    db.commit()
    return to_dict(x)


@router.post("/projects/{pid}/milestones")
def add_milestone(pid: int, body: MilestoneIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    x = Milestone(project_id=pid, source_ref="manual", **body.model_dump())
    db.add(x)
    db.commit()
    return to_dict(x)


# ---- 업무 ----
class TaskIn(BaseModel):
    title: str
    project_id: int | None = None
    description: str = ""
    priority: str = "medium"
    due_date: date | None = None
    owner: str = ""


class TaskPatch(BaseModel):
    title: str | None = None
    description: str | None = None
    priority: str | None = None
    due_date: date | None = None
    owner: str | None = None
    status: str | None = None
    evidence_type: str | None = None  # document/report/meeting/link/note
    evidence_id: str | None = None
    note: str = ""


@router.get("/tasks")
def list_tasks(project_id: int | None = None, status: str | None = None, db: Session = Depends(get_db),
               _: User = Depends(current_user)):
    q = db.query(Task)
    if project_id:
        q = q.filter(Task.project_id == project_id)
    if status:
        q = q.filter(Task.status.in_(status.split(",")))
    return [to_dict(t) for t in q.order_by(Task.due_date.is_(None), Task.due_date, Task.id.desc()).limit(500).all()]


@router.post("/tasks")
def create_task(body: TaskIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = Task(**body.model_dump(), source_type="manual", created_by="user")
    db.add(t)
    db.flush()
    db.add(TaskEvent(task_id=t.id, to_status="todo", evidence_type="manual", note="사용자 생성", actor=user.email))
    db.commit()
    return to_dict(t)


@router.patch("/tasks/{tid}")
def patch_task(tid: int, body: TaskPatch, db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = db.get(Task, tid)
    if not t:
        raise HTTPException(404)
    data = body.model_dump(exclude_none=True)
    new_status = data.pop("status", None)
    ev_type, ev_id, note = data.pop("evidence_type", None), data.pop("evidence_id", None), data.pop("note", "")
    for k, v in data.items():
        setattr(t, k, v)
    if new_status and new_status != t.status:
        db.add(TaskEvent(task_id=t.id, from_status=t.status, to_status=new_status, evidence_type=ev_type or "user",
                         evidence_id=ev_id, note=note or "사용자 변경", actor=user.email))
        t.status = new_status
        t.completed_at = utcnow() if new_status == "done" else None
    db.commit()
    return to_dict(t)


@router.get("/tasks/{tid}/events")
def task_events(tid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    return [to_dict(e) for e in db.query(TaskEvent).filter(TaskEvent.task_id == tid).order_by(TaskEvent.id).all()]
