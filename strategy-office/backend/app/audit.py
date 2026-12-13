"""감사 로그·알림 헬퍼."""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from .models import AuditLog, Notification


def audit(db: Session, actor: str, action: str, target_type: str | None = None, target_id: Any = None,
          detail: dict | None = None, ip: str | None = None, commit: bool = True) -> None:
    db.add(AuditLog(actor=actor, action=action, target_type=target_type,
                    target_id=str(target_id) if target_id is not None else None, detail=detail, ip=ip))
    if commit:
        db.commit()


def notify(db: Session, title: str, body: str = "", level: str = "info", link: str | None = None,
           commit: bool = True) -> None:
    db.add(Notification(title=title[:300], body=body, level=level, link=link))
    if commit:
        db.commit()
