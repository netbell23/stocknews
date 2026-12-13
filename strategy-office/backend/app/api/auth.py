from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..audit import audit
from ..config import settings
from ..db import get_db, utcnow
from ..models import User, UserSession
from ..security import hash_password, new_session_token, token_hash, verify_password
from ..seed import create_initial_workspace
from .deps import COOKIE, client_ip, current_user, limiter

router = APIRouter(prefix="/api/auth", tags=["auth"])
SESSION_DAYS = 7


class SetupIn(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=10, max_length=200)


class LoginIn(BaseModel):
    email: str
    password: str


def _issue(db: Session, response: Response, user: User, request: Request) -> None:
    tok = new_session_token()
    db.add(UserSession(token_hash=token_hash(tok), user_id=user.id, expires_at=utcnow() + timedelta(days=SESSION_DAYS),
                       ip=client_ip(request), user_agent=(request.headers.get("user-agent") or "")[:300]))
    db.commit()
    response.set_cookie(COOKIE, tok, httponly=True, samesite="lax", secure=settings.cookie_secure,
                        max_age=SESSION_DAYS * 86400, path="/")


@router.get("/status")
def status(db: Session = Depends(get_db)):
    return {"needs_setup": db.query(User).count() == 0}


@router.post("/setup")
def setup(body: SetupIn, request: Request, response: Response, db: Session = Depends(get_db)):
    if db.query(User).count() > 0:
        raise HTTPException(403, "이미 설정되었습니다")
    u = User(email=body.email.strip().lower(), name=body.name.strip(), password_hash=hash_password(body.password))
    db.add(u)
    db.commit()
    create_initial_workspace(db, u.name)
    audit(db, u.email, "auth.setup", "user", u.id, ip=client_ip(request))
    _issue(db, response, u, request)
    return {"ok": True, "user": {"id": u.id, "email": u.email, "name": u.name}}


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = client_ip(request)
    if limiter.blocked(ip):
        raise HTTPException(429, "로그인 실패가 많아 5분간 잠겼습니다")
    u = db.query(User).filter(User.email == body.email.strip().lower()).first()
    if u is None or not verify_password(body.password, u.password_hash):
        limiter.fail(ip)
        audit(db, body.email[:100], "auth.login_failed", ip=ip)
        raise HTTPException(401, "이메일 또는 비밀번호가 올바르지 않습니다")
    limiter.reset(ip)
    _issue(db, response, u, request)
    audit(db, u.email, "auth.login", "user", u.id, ip=ip)
    return {"ok": True, "user": {"id": u.id, "email": u.email, "name": u.name}}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    tok = request.cookies.get(COOKIE)
    if tok:
        db.query(UserSession).filter(UserSession.token_hash == token_hash(tok)).delete()
        db.commit()
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return {"id": user.id, "email": user.email, "name": user.name, "role": user.role}
