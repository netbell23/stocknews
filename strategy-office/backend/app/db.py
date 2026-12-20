"""DB 엔진/세션. 테스트에서 init_engine()으로 다른 DB를 붙일 수 있다."""
from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker


class Base(DeclarativeBase):
    pass


_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None


def utcnow() -> datetime:
    """DB에는 UTC naive 로 저장한다."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def init_engine(url: str) -> Engine:
    global _engine, _SessionLocal
    if _engine is not None:
        _engine.dispose()
    kwargs: dict = {"future": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False, "timeout": 30}
    _engine = create_engine(url, **kwargs)
    if url.startswith("sqlite"):
        @event.listens_for(_engine, "connect")
        def _pragma(dbapi_conn, _):  # noqa: ANN001
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA busy_timeout=30000")
            cur.close()
    _SessionLocal = sessionmaker(bind=_engine, expire_on_commit=False, future=True)
    from . import models  # noqa: F401  (테이블 등록)
    Base.metadata.create_all(_engine)
    _add_missing_columns(_engine)
    return _engine


def _add_missing_columns(engine: Engine) -> None:
    """가벼운 스키마 진화: 모델에 새로 생긴 컬럼을 기존 테이블에 추가한다(삭제·변경은 하지 않음).
    create_all 은 이미 있는 테이블을 건드리지 않아 업그레이드 시 컬럼 누락 오류가 나는 것을 막는다."""
    from sqlalchemy import inspect, text
    insp = inspect(engine)
    for table in Base.metadata.sorted_tables:
        if not insp.has_table(table.name):
            continue
        have = {c["name"] for c in insp.get_columns(table.name)}
        for col in table.columns:
            if col.name in have or col.primary_key:
                continue
            ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {col.type.compile(engine.dialect)}'
            default = col.default.arg if col.default is not None and not callable(col.default.arg) else None
            if default is not None:
                lit = f"'{default}'" if isinstance(default, str) else str(int(default) if isinstance(default, bool) else default)
                ddl += f" DEFAULT {lit}"
            with engine.begin() as conn:
                conn.execute(text(ddl))


def get_engine() -> Engine:
    if _engine is None:
        from .config import settings
        settings.ensure_dirs()
        init_engine(settings.database_url)
    assert _engine is not None
    return _engine


def SessionLocal() -> Session:  # noqa: N802
    get_engine()
    assert _SessionLocal is not None
    return _SessionLocal()


@contextmanager
def session_scope() -> Iterator[Session]:
    s = SessionLocal()
    try:
        yield s
        s.commit()
    except Exception:
        s.rollback()
        raise
    finally:
        s.close()


def get_db() -> Iterator[Session]:
    """FastAPI 의존성."""
    s = SessionLocal()
    try:
        yield s
    finally:
        s.close()
