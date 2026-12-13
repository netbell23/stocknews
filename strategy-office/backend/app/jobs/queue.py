"""DB 기반 잡 큐: 중복 방지(dedup_key), 원자적 클레임(리스), 재시도, 취소, 로그."""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import utcnow
from ..models import Job, JobLog

LEASE = timedelta(minutes=20)


class JobCancelled(Exception):
    pass


def enqueue(db: Session, type: str, payload: dict | None = None, *, dedup_key: str | None = None,  # noqa: A002
            title: str = "", run_id: int | None = None, project_id: int | None = None,
            automation_id: int | None = None, max_attempts: int = 3, priority: int = 5,
            run_after: datetime | None = None) -> tuple[Job, bool]:
    """(job, created). 같은 dedup_key 가 이미 있으면 기존 잡을 돌려준다."""
    if dedup_key:
        existing = db.query(Job).filter(Job.dedup_key == dedup_key).first()
        if existing:
            return existing, False
    job = Job(type=type, payload=payload or {}, dedup_key=dedup_key, title=title[:300], run_id=run_id,
              project_id=project_id, automation_id=automation_id, max_attempts=max_attempts, priority=priority,
              run_after=run_after or utcnow())
    db.add(job)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return db.query(Job).filter(Job.dedup_key == dedup_key).one(), False
    return job, True


def log(db: Session, job_id: int, message: str, level: str = "info") -> None:
    db.add(JobLog(job_id=job_id, level=level, message=message[:4000]))
    db.commit()


def reclaim_expired(db: Session) -> int:
    now = utcnow()
    res = db.execute(update(Job).where(Job.status == "running", Job.locked_until < now)
                     .values(status="queued", locked_by=None, locked_until=None))
    db.commit()
    return res.rowcount or 0


def claim(db: Session, worker_id: str) -> Job | None:
    now = utcnow()
    cands = (db.query(Job.id).filter(Job.status == "queued", Job.run_after <= now)
             .order_by(Job.priority, Job.id).limit(5).all())
    for (jid,) in cands:
        res = db.execute(update(Job).where(Job.id == jid, Job.status == "queued")
                         .values(status="running", locked_by=worker_id, locked_until=now + LEASE, started_at=now,
                                 attempts=Job.attempts + 1))
        db.commit()
        if res.rowcount == 1:
            job = db.get(Job, jid)
            db.refresh(job)
            return job
    return None


def succeed(db: Session, job: Job, result: dict | None = None) -> None:
    job.status, job.result, job.finished_at, job.locked_until, job.error = "succeeded", result, utcnow(), None, None
    db.commit()


def fail(db: Session, job: Job, error: str, retryable: bool = True) -> bool:
    """재시도 예약되면 True."""
    job.error = error[:4000]
    job.locked_until = None
    if retryable and job.attempts < job.max_attempts:
        job.status = "queued"
        job.run_after = utcnow() + timedelta(seconds=30 * (2 ** (job.attempts - 1)))
        db.commit()
        return True
    job.status, job.finished_at = "failed", utcnow()
    db.commit()
    return False


def request_cancel(db: Session, job: Job) -> str:
    if job.status == "queued":
        job.status, job.finished_at, job.cancel_requested = "cancelled", utcnow(), True
    elif job.status == "running":
        job.cancel_requested = True
    db.commit()
    return job.status


def cancel_checker(db: Session, job_id: int):  # noqa: ANN201
    def check() -> None:
        flag = db.query(Job.cancel_requested).filter(Job.id == job_id).scalar()
        if flag:
            raise JobCancelled()
    return check
