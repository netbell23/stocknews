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
