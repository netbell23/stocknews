"""공통 의존성: 인증, 직렬화."""
from __future__ import annotations

import time
from collections import defaultdict
from datetime import date, datetime
from typing import Any

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..db import get_db, utcnow
from ..models import User, UserSession
from ..security import token_hash

COOKIE = "so_session"


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "?"


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    tok = request.cookies.get(COOKIE)
    if not tok:
        raise HTTPException(401, "로그인이 필요합니다")
    s = db.query(UserSession).filter(UserSession.token_hash == token_hash(tok)).first()
    if s is None or s.expires_at < utcnow():
        raise HTTPException(401, "세션이 만료되었습니다")
    u = db.get(User, s.user_id)
    if u is None:
        raise HTTPException(401, "사용자 없음")
    return u


def to_dict(obj: Any, exclude: set[str] | None = None) -> dict:
    out = {}
    for c in obj.__table__.columns:
        if exclude and c.name in exclude:
            continue
        v = getattr(obj, c.name)
        if isinstance(v, (datetime, date)):
            v = v.isoformat()
        elif isinstance(v, bytes):
            continue
        out[c.name] = v
    return out


class LoginLimiter:
    """IP별 5회 실패 시 5분 잠금 (프로세스 메모리)."""

    def __init__(self, max_fail: int = 5, window: int = 300):
        self.max_fail, self.window = max_fail, window
        self.fails: dict[str, list[float]] = defaultdict(list)

    def blocked(self, ip: str) -> bool:
        now = time.time()
        self.fails[ip] = [t for t in self.fails[ip] if now - t < self.window]
        return len(self.fails[ip]) >= self.max_fail

    def fail(self, ip: str) -> None:
        self.fails[ip].append(time.time())

    def reset(self, ip: str) -> None:
        self.fails.pop(ip, None)


limiter = LoginLimiter()
