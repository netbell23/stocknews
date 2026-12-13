"""장기 기억 CRUD. 모든 변경은 memory_revisions 에 남는다(덮어쓰기 금지)."""
from __future__ import annotations

from sqlalchemy.orm import Session

from ..db import utcnow
from ..models import MEMORY_TYPES, Memory, MemoryRevision
from .search import index_memory


def _snapshot(db: Session, m: Memory, changed_by: str, reason: str) -> None:
    db.add(MemoryRevision(memory_id=m.id, version=m.version, title=m.title, content=m.content, status=m.status,
                          changed_by=changed_by, change_reason=reason, source_ref=m.source_ref))


def create(db: Session, *, type: str, title: str, content: str, project_id: int | None = None,  # noqa: A002
           key: str | None = None, source_type: str = "user", source_ref: str | None = None,
           security_level: str = "internal", tags: list | None = None, created_by: str = "user",
           is_demo: bool = False) -> Memory:
    if type not in MEMORY_TYPES:
        raise ValueError(f"알 수 없는 기억 유형: {type}")
    m = Memory(type=type, title=title[:300], content=content, project_id=project_id, key=key,
               source_type=source_type, source_ref=source_ref, security_level=security_level, tags=tags or [],
               created_by=created_by, is_demo=is_demo)
    db.add(m)
    db.flush()
    _snapshot(db, m, created_by, "생성")
    db.commit()
    index_memory(db, m)
    return m


def update(db: Session, m: Memory, *, title: str | None = None, content: str | None = None,
           security_level: str | None = None, changed_by: str = "user", reason: str = "수정",
           source_ref: str | None = None) -> Memory:
    if title is not None:
        m.title = title[:300]
    if content is not None:
        m.content = content
    if security_level is not None:
        m.security_level = security_level
    if source_ref is not None:
        m.source_ref = source_ref
    m.version += 1
    m.updated_at = utcnow()
    _snapshot(db, m, changed_by, reason)
    db.commit()
    index_memory(db, m)
    return m


def upsert_by_key(db: Session, *, key: str, type: str, title: str, content: str,  # noqa: A002
                  project_id: int | None, source_type: str, source_ref: str | None, security_level: str,
                  created_by: str, reason: str) -> tuple[Memory, bool]:
    """같은 key(예: 파트너사)의 활성 기억이 있으면 내용을 '누적'하고 새 버전을 만든다. (memory, created)"""
    existing = (db.query(Memory).filter(Memory.key == key, Memory.type == type, Memory.status == "active",
                                        Memory.project_id == project_id).first())
    if existing is None:
        return create(db, type=type, title=title, content=content, project_id=project_id, key=key,
                      source_type=source_type, source_ref=source_ref, security_level=security_level,
                      created_by=created_by), True
    merged = f"{existing.content}\n\n---\n{content}"
    # 보안등급은 더 높은 쪽을 따른다
    from .search import level_rank
    lvl = security_level if level_rank(security_level) > level_rank(existing.security_level) \
        else existing.security_level
    return update(db, existing, content=merged, security_level=lvl, changed_by=created_by, reason=reason,
                  source_ref=source_ref), False


def supersede(db: Session, old: Memory, new: Memory, changed_by: str, reason: str) -> None:
    old.status = "superseded"
    old.version += 1
    _snapshot(db, old, changed_by, f"대체됨 → #{new.id}: {reason}")
    new.supersedes_id = old.id
    db.commit()
    index_memory(db, old)


def soft_delete(db: Session, m: Memory, changed_by: str = "user", reason: str = "사용자 삭제") -> None:
    m.status = "deleted"
    m.version += 1
    _snapshot(db, m, changed_by, reason)
    db.commit()
    index_memory(db, m)
