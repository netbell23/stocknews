"""카카오톡 연결·발송 테스트·브리지 상태."""
from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import appsettings
from ..audit import audit
from ..db import get_db
from ..messaging import dispatch, kakao
from ..models import User
from .deps import current_user

router = APIRouter(prefix="/api/kakao", tags=["kakao"])


class AppKeysIn(BaseModel):
    rest_api_key: str
    client_secret: str = ""


class ConnectIn(BaseModel):
    redirected_url: str


class TestIn(BaseModel):
    text: str = "🤖 Strategy Office 카카오 연결 테스트입니다. /도움 을 보내면 명령 목록을 알려드려요."


def _bridge(db: Session) -> dict:
    st = appsettings.get_all(db).get("state:kakao_bridge") or {}
    alive = bool(st.get("at")) and datetime.utcnow() - datetime.fromisoformat(st["at"]) < timedelta(minutes=2)
    return {"alive": alive, "state": st.get("state"), "message": st.get("message"), "at": st.get("at"),
            "last_command_at": st.get("last_command_at")}


@router.get("/status")
def get_status(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return {**kakao.status(db), "bridge": _bridge(db), "redirect_uri": kakao.REDIRECT_URI}


@router.put("/app-keys")
def put_app_keys(body: AppKeysIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if len(body.rest_api_key.strip()) < 10:
        raise HTTPException(400, "REST API 키 형식이 올바르지 않습니다")
    kakao.set_app_keys(db, body.rest_api_key, body.client_secret)
    audit(db, user.email, "kakao.app_keys_set")
    return get_status(db, user)


@router.get("/authorize-url")
def authorize_url(db: Session = Depends(get_db), _: User = Depends(current_user)):
    try:
        return {"url": kakao.authorize_url(db)}
    except kakao.KakaoError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/connect")
def connect(body: ConnectIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    try:
        st = kakao.connect(db, body.redirected_url)
    except kakao.KakaoError as e:
        audit(db, user.email, "kakao.connect", detail={"ok": False})
        raise HTTPException(400, str(e)) from e
    dispatch.reset_after_reconnect(db)
    audit(db, user.email, "kakao.connect", detail={"ok": True})
    return st


@router.delete("")
def disconnect(db: Session = Depends(get_db), user: User = Depends(current_user)):
    kakao.disconnect(db)
    audit(db, user.email, "kakao.disconnect")
    return get_status(db, user)


@router.post("/test")
def test(body: TestIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """사용자 본인의 '나와의 채팅'으로 테스트 메시지 1통."""
    try:
        n = kakao.send_text(db, body.text[:400], "/settings")
    except kakao.KakaoError as e:
        audit(db, user.email, "kakao.test", detail={"ok": False})
        raise HTTPException(400, str(e)) from e
    audit(db, user.email, "kakao.test", detail={"ok": True, "messages": n})
    return {"ok": True, "messages": n}
