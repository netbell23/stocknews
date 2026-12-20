"""백그라운드 워커: 스케줄러 tick + 잡 실행. API 서버와 별도 프로세스로 실행한다.

    python -m app.worker            # 계속 실행
    python -m app.worker --once     # 한 번만 처리하고 종료(테스트/검증용)
"""
from __future__ import annotations

import argparse
import os
import signal
import socket
import time
from datetime import datetime

from .db import SessionLocal, session_scope
from .jobs import queue
from .jobs.handlers import run_job
from .jobs.scheduler import tick
from .seed import ensure_seed

_stop = False


def _handle(*_):  # noqa: ANN002
    global _stop
    _stop = True


def housekeeping(log=print) -> None:  # noqa: ANN001
    """카카오 알림 발송 + 매일 자동 백업. 실패해도 워커는 계속 돈다."""
    from .messaging.dispatch import dispatch
    try:
        with session_scope() as db:
            n = dispatch(db)
        if n:
            log(f"[kakao] 알림 {n}통 발송")
    except Exception as e:  # noqa: BLE001
        log(f"[kakao] 발송 오류: {e}")
    try:
        with session_scope() as db:
            out = daily_backup(db)
        if out:
            log(f"[backup] {out}")
    except Exception as e:  # noqa: BLE001
        log(f"[backup] 실패: {e}")


def daily_backup(db, now: datetime | None = None):  # noqa: ANN001
    """설정한 시각(KST) 이후 하루 1회 백업, 오래된 것은 keep 개만 남긴다. SQLite 일 때만."""
    from zoneinfo import ZoneInfo

    from . import appsettings, cli
    from .config import settings as env
    cfg = appsettings.get(db, "backup") or {}
    if not cfg.get("enabled") or not env.database_url.startswith("sqlite"):
        return None
    local = (now or datetime.utcnow()).replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(env.timezone))
    today = local.date().isoformat()
    st = appsettings.get_all(db).get("state:backup") or {}
    if local.hour < int(cfg.get("hour", 3)) or st.get("last") == today:
        return None
    out = cli.backup()
    appsettings.put(db, "state:backup", {"last": today, "file": out.name})
    keep = max(1, int(cfg.get("keep", 14)))
    olds = sorted(env.backups_dir.glob("office-*.zip"))[:-keep]
    for f in olds:
        f.unlink(missing_ok=True)
    return f"{out.name} (보관 {keep}개, 삭제 {len(olds)}개)"


def heartbeat(worker_id: str) -> None:
    from . import appsettings
    with session_scope() as db:
        appsettings.put(db, "state:worker_heartbeat", {"worker": worker_id, "at": datetime.utcnow().isoformat()})


def process_available(worker_id: str, max_jobs: int = 50) -> int:
    n = 0
    while n < max_jobs and not _stop:
        db = SessionLocal()
        try:
            job = queue.claim(db, worker_id)
            if job is None:
                return n
            print(f"[worker] job #{job.id} {job.type} 시작", flush=True)
            res = run_job(db, job)
            print(f"[worker] job #{job.id} 종료 → {str(res)[:200]}", flush=True)
            n += 1
        finally:
            db.close()
    return n


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--interval", type=float, default=15.0)
    args = ap.parse_args()
    signal.signal(signal.SIGINT, _handle)
    signal.signal(signal.SIGTERM, _handle)
    worker_id = f"{socket.gethostname()}:{os.getpid()}"
    with session_scope() as db:
        ensure_seed(db)
    print(f"[worker] 시작 {worker_id}", flush=True)
    while not _stop:
        with session_scope() as db:
            queue.reclaim_expired(db)
            tick(db, log=lambda m: print(m, flush=True))
        housekeeping(lambda m: print(m, flush=True))
        heartbeat(worker_id)
        process_available(worker_id)
        if args.once:
            break
        for _ in range(int(args.interval * 10)):
            if _stop:
                break
            time.sleep(0.1)
    print("[worker] 종료", flush=True)


if __name__ == "__main__":
    main()
