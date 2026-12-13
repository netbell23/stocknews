"""LLM에 넘길 컨텍스트 조립 + 외부 전송 범위 기록."""
from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from .. import appsettings
from ..memory.search import Hit, level_rank, search
from ..models import SECURITY_LEVELS, Memory, Project, Task
from .guard import wrap_untrusted


@dataclass
class Context:
    text: str
    hits: list[Hit] = field(default_factory=list)
    data_scope: dict = field(default_factory=dict)
    excluded_by_level: int = 0

    def sources(self) -> list[dict]:
        return [{"type": h.source_type, "id": h.source_id, "title": h.title, "score": h.score,
                 "excerpt": h.text[:200]} for h in self.hits]


def max_level(db: Session) -> str:
    return (appsettings.get(db, "security") or {}).get("max_external_level", "confidential")


def project_brief(db: Session, project_id: int | None) -> str:
    if not project_id:
        return ""
    p = db.get(Project, project_id)
    if not p:
        return ""
    open_tasks = (db.query(Task).filter(Task.project_id == project_id, Task.status.in_(["todo", "doing", "blocked"]))
                  .order_by(Task.due_date.is_(None), Task.due_date).limit(10).all())
    lines = [f"[현재 프로젝트] #{p.id} {p.name} (상태 {p.status}, 우선순위 {p.priority})", f"목표: {p.goal or '-'}"]
    if open_tasks:
        lines.append("미결 업무: " + "; ".join(f"{t.title}({t.status}, 마감 {t.due_date or '-'})" for t in open_tasks))
    return "\n".join(lines)


def build(db: Session, query: str, project_id: int | None, k: int = 8) -> Context:
    lvl = max_level(db)
    hits = search(db, query, project_id=project_id, max_level=lvl, k=k)
    # 보안등급 때문에 빠진 결과 수(투명성)
    all_hits = search(db, query, project_id=project_id, max_level="secret", k=k)
    excluded = sum(1 for h in all_hits if level_rank(h.security_level) > level_rank(lvl))
    profile = (db.query(Memory).filter(Memory.type.in_(["user_profile", "company"]), Memory.status == "active")
               .order_by(Memory.updated_at.desc()).limit(6).all())
    profile = [m for m in profile if level_rank(m.security_level) <= level_rank(lvl)]
    parts = []
    if profile:
        parts.append("[사용자·회사 기본 기억]\n" + "\n".join(f"- {m.title}: {m.content[:400]}" for m in profile))
    pb = project_brief(db, project_id)
    if pb:
        parts.append(pb)
    for i, h in enumerate(hits, 1):
        parts.append(wrap_untrusted(h.text, f"R{i} {h.source_type}#{h.source_id} {h.title} ({h.created_at[:10]})"))
    chars = sum(len(p) for p in parts)
    scope = {"documents": sorted({h.source_id for h in hits if h.source_type == "document"}),
             "memories": sorted({h.source_id for h in hits if h.source_type == "memory"} | {m.id for m in profile}),
             "max_level_sent": max((h.security_level for h in hits), key=level_rank, default="public"),
             "level_cap": lvl, "chars": chars, "excluded_by_level": excluded}
    return Context(text="\n\n".join(parts), hits=hits, data_scope=scope, excluded_by_level=excluded)


def allowed(db: Session, level: str) -> bool:
    return level_rank(level) <= level_rank(max_level(db))


__all__ = ["Context", "build", "allowed", "max_level", "SECURITY_LEVELS", "project_brief"]
