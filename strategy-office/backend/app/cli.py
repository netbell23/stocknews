"""운영 CLI.

    python -m app.cli backup                 # data/backups/office-YYYYmmdd-HHMMSS.zip
    python -m app.cli restore <zip>          # 서버·워커를 끈 상태에서 실행
    python -m app.cli reset-password <email> # 새 비밀번호를 입력받아 재설정
"""
from __future__ import annotations

import getpass
import sqlite3
import sys
import zipfile
from datetime import datetime
from pathlib import Path

from .config import settings


def _db_path() -> Path:
    url = settings.database_url
    if not url.startswith("sqlite:///"):
        sys.exit("백업 CLI는 SQLite 만 지원합니다 (PostgreSQL은 pg_dump 사용)")
    return Path(url.replace("sqlite:///", ""))


def backup() -> Path:
    settings.ensure_dirs()
    src = _db_path()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    tmp = settings.backups_dir / f"office-{stamp}.db"
    s, d = sqlite3.connect(src), sqlite3.connect(tmp)
    try:
        s.backup(d)  # 실행 중에도 일관된 스냅샷
    finally:  # sqlite3 의 with 는 커밋만 하고 닫지 않는다 → Windows 에선 파일이 잠겨 삭제 실패
        d.close()
        s.close()
    out = settings.backups_dir / f"office-{stamp}.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(tmp, "office.db")
        for folder in (settings.uploads_dir, settings.generated_dir):
            for f in folder.rglob("*"):
                if f.is_file():
                    z.write(f, f"{folder.name}/{f.relative_to(folder).as_posix()}")
    tmp.unlink()
    print(f"백업 완료: {out}  (master.key 는 포함하지 않음 — 별도 보관)")
    return out


def restore(zip_path: str) -> None:
    dst = _db_path()
    with zipfile.ZipFile(zip_path) as z:
        stamp = f"{datetime.now():%Y%m%d%H%M%S}"
        if dst.exists():
            dst.rename(dst.with_suffix(f".before-restore-{stamp}.db"))
        for side in ("-wal", "-shm"):  # 옛 WAL 이 남으면 복구한 DB 에 덮어써져 손상된다
            f = dst.with_name(dst.name + side)
            if f.exists():
                f.rename(dst.with_name(f"{dst.stem}.before-restore-{stamp}.db{side}"))
        for name in z.namelist():
            if name == "office.db":
                dst.write_bytes(z.read(name))
            elif name.startswith(("uploads/", "generated/")) and ".." not in name:
                target = settings.data_dir / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(z.read(name))
    print(f"복구 완료: {zip_path} → {dst}  (API·워커를 끈 상태에서 실행해야 합니다)")


def reset_password(email: str) -> None:
    from .db import session_scope
    from .models import User
    from .security import hash_password
    pw = getpass.getpass("새 비밀번호(10자 이상): ")
    if len(pw) < 10:
        sys.exit("10자 이상이어야 합니다")
    with session_scope() as db:
        u = db.query(User).filter(User.email == email.lower()).first()
        if not u:
            sys.exit("사용자 없음")
        u.password_hash = hash_password(pw)
    print("재설정 완료")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "backup":
        backup()
    elif cmd == "restore" and len(sys.argv) > 2:
        restore(sys.argv[2])
    elif cmd == "reset-password" and len(sys.argv) > 2:
        reset_password(sys.argv[2])
    else:
        print(__doc__)
