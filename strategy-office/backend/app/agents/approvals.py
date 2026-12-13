"""승인된 제안의 실행. AI는 여기 등록만 하고, 실행은 사용자의 승인 API 호출로만 일어난다."""
from __future__ import annotations

from datetime import date

from sqlalchemy.orm import Session

from ..db import utcnow
from ..models import Approval, Task, TaskEvent


def _date(v) -> date | None:  # noqa: ANN001
    try:
        return date.fromisoformat(str(v)) if v else None
    except ValueError:
        return None


def execute(db: Session, ap: Approval, selected: list[int] | None = None) -> dict:
    if ap.kind == "create_tasks":
        p = ap.payload or {}
        created = []
        for i, t in enumerate(p.get("tasks") or []):
            if selected is not None and i not in selected:
                continue
            task = Task(project_id=p.get("project_id"), title=t["title"][:300], owner=t.get("owner") or "",
                        due_date=_date(t.get("due")), priority=t.get("priority") or "medium",
                        source_type=p.get("source_type"), source_id=p.get("source_id"), created_by="ai")
            db.add(task)
            db.flush()
            db.add(TaskEvent(task_id=task.id, from_status=None, to_status="todo", evidence_type="approval",
                             evidence_id=str(ap.id), note=f"승인 #{ap.id}로 등록", actor="user"))
            created.append(task.id)
        ap.status, ap.result, ap.decided_at = "executed", {"task_ids": created}, utcnow()
        db.commit()
        return {"task_ids": created}
    if ap.kind == "external_action":
        # Phase 1: 외부 커넥터가 없으므로 실행하지 않는다(승인 기록만 남김).
        ap.status, ap.decided_at = "approved", utcnow()
        ap.result = {"note": "외부 커넥터 미구현(Phase 2) — 승인만 기록, 실제 실행 없음"}
        db.commit()
        return ap.result
    raise ValueError(f"알 수 없는 승인 유형: {ap.kind}")
