from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..audit import audit
from ..db import get_db
from ..memory import store
from ..memory.search import reindex_all, search
from ..models import MEMORY_TYPES, SECURITY_LEVELS, Memory, MemoryRevision, User
from .deps import current_user, to_dict

router = APIRouter(prefix="/api", tags=["memory"])


class MemoryIn(BaseModel):
    type: str
    title: str
    content: str
    project_id: int | None = None
    security_level: str = "internal"
    tags: list[str] = []


class MemoryPatch(BaseModel):
    title: str | None = None
    content: str | None = None
    security_level: str | None = None
    reason: str = "사용자 수정"


@router.get("/memories")
def list_memories(type: str | None = None, project_id: int | None = None, status: str = "active",  # noqa: A002
                  q: str | None = None, db: Session = Depends(get_db), _: User = Depends(current_user)):
    query = db.query(Memory)
    if type:
        query = query.filter(Memory.type == type)
    if project_id:
        query = query.filter(Memory.project_id == project_id)
    if status != "all":
        query = query.filter(Memory.status == status)
    if q:
        query = query.filter((Memory.title.contains(q)) | (Memory.content.contains(q)))
    rows = query.order_by(Memory.updated_at.desc()).limit(500).all()
    counts = {t: db.query(Memory).filter(Memory.type == t, Memory.status == "active").count() for t in MEMORY_TYPES}
    return {"items": [to_dict(m) for m in rows], "counts": counts}


@router.post("/memories")
def create_memory(body: MemoryIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if body.type not in MEMORY_TYPES or body.security_level not in SECURITY_LEVELS:
        raise HTTPException(400, "유형/보안등급 오류")
    m = store.create(db, type=body.type, title=body.title, content=body.content, project_id=body.project_id,
                     security_level=body.security_level, tags=body.tags, created_by="user")
    audit(db, user.email, "memory.create", "memory", m.id)
    return to_dict(m)


@router.get("/memories/{mid}")
def get_memory(mid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    m = db.get(Memory, mid)
    if not m:
        raise HTTPException(404)
    revs = db.query(MemoryRevision).filter(MemoryRevision.memory_id == mid).order_by(MemoryRevision.id.desc()).all()
    return {**to_dict(m), "revisions": [to_dict(r) for r in revs]}


@router.patch("/memories/{mid}")
def patch_memory(mid: int, body: MemoryPatch, db: Session = Depends(get_db), user: User = Depends(current_user)):
    m = db.get(Memory, mid)
    if not m:
        raise HTTPException(404)
    store.update(db, m, title=body.title, content=body.content, security_level=body.security_level,
                 changed_by=f"user:{user.email}", reason=body.reason)
    audit(db, user.email, "memory.update", "memory", mid, {"reason": body.reason})
    return to_dict(m)


@router.delete("/memories/{mid}")
def delete_memory(mid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """소프트 삭제(검색·컨텍스트에서 제외, 이력은 보존)."""
    m = db.get(Memory, mid)
    if not m:
        raise HTTPException(404)
    store.soft_delete(db, m, changed_by=f"user:{user.email}")
    audit(db, user.email, "memory.delete", "memory", mid)
    return {"ok": True}


@router.get("/search")
def do_search(q: str, project_id: int | None = None, k: int = 10, db: Session = Depends(get_db),
              _: User = Depends(current_user)):
    hits = search(db, q, project_id=project_id, k=k)
    return [h.__dict__ for h in hits]


@router.post("/search/reindex")
def reindex(db: Session = Depends(get_db), user: User = Depends(current_user)):
    n = reindex_all(db)
    audit(db, user.email, "search.reindex", detail={"items": n})
    return {"ok": True, "items": n}
