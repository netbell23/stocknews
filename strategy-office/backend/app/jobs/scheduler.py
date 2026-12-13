"""자동화 스케줄러: cron(Asia/Seoul) 발화 시각마다 잡을 1회만 적재한다.

- dedup_key = auto:{id}:{발화시각 UTC ISO} → 같은 발화가 두 번 적재될 수 없다(워커 2개가 떠도 안전).
- 워커가 꺼져 있던 동안 놓친 발화는 가장 최근 1회만 적재하고(coalesce), 유예시간(1시간)을 넘긴 것은 건너뛴다.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from apscheduler.triggers.cron import CronTrigger
from sqlalchemy.orm import Session

from ..models import Automation
from . import queue
from .handlers import IMPLEMENTED_AUTOMATIONS

GRACE = timedelta(hours=1)


def _aware(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc)


def next_fire(a: Automation, after: datetime) -> datetime | None:
    trig = CronTrigger.from_crontab(a.cron, timezone=a.timezone)
    nxt = trig.get_next_fire_time(None, _aware(after) + timedelta(seconds=1))
    return nxt.astimezone(timezone.utc).replace(tzinfo=None) if nxt else None


def tick(db: Session, now: datetime | None = None, log=print) -> list[int]:  # noqa: ANN001
    now = now or datetime.utcnow()
    enqueued = []
    for a in db.query(Automation).filter(Automation.enabled.is_(True)).all():
        if a.task_type not in IMPLEMENTED_AUTOMATIONS:
            continue
        base = a.last_fire_at or a.created_at
        fire = next_fire(a, base)
        latest = None
        while fire and fire <= now:  # 놓친 발화 중 가장 최근 것만
            latest = fire
            fire = next_fire(a, fire)
        a.next_fire_at = fire
        if latest is not None:
            a.last_fire_at = latest
            if now - latest > GRACE:
                log(f"[scheduler] 자동화 #{a.id} {latest} 발화는 유예시간 초과로 건너뜀")
            else:
                job, created = queue.enqueue(db, a.task_type, {}, dedup_key=f"auto:{a.id}:{latest.isoformat()}",
                                             title=a.name, automation_id=a.id, project_id=a.project_id)
                if created:
                    enqueued.append(job.id)
                    log(f"[scheduler] 자동화 #{a.id} '{a.name}' 적재 → job #{job.id}")
        db.commit()
    return enqueued
