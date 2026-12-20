"""카카오톡 '나에게 보내기' (공식 REST API).

- 토큰은 Strategy Office 전용으로 발급한다(설정 화면 → 카카오 연결). StockNews(GitHub Actions)와 공유하지 않는다.
- 토큰·앱 키는 ApiCredential(provider="kakao") 에 Fernet 암호화 JSON 으로 저장한다.
- 텍스트 템플릿은 200자까지만 표시되므로 긴 글은 나눠 보내고, 메시지 수 상한(설정)을 둔다.
"""
from __future__ import annotations

import json
import os
import urllib.parse
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy.orm import Session

from .. import appsettings
from ..config import settings as env
from ..models import ApiCredential
from ..security import decrypt_secret, encrypt_secret

AUTH_URL = "https://kauth.kakao.com/oauth/authorize"
TOKEN_URL = "https://kauth.kakao.com/oauth/token"
MEMO_URL = "https://kapi.kakao.com/v2/api/talk/memo/default/send"
REDIRECT_URI = "http://localhost"  # 카카오 앱에 이미 등록된 Redirect URI (get_kakao_token.py 와 동일)
PROVIDER = "kakao"


class KakaoError(RuntimeError):
    def __init__(self, msg: str, *, auth: bool = False, quota: bool = False):
        super().__init__(msg)
        self.auth, self.quota = auth, quota


# ---------------- 저장 ----------------
def _load(db: Session) -> dict:
    row = db.get(ApiCredential, PROVIDER)
    if not row:
        return {}
    raw = decrypt_secret(row.encrypted_key)
    return json.loads(raw) if raw else {}


def _save(db: Session, data: dict) -> None:
    row = db.get(ApiCredential, PROVIDER)
    blob = encrypt_secret(json.dumps(data))
    tail = (data.get("access_token") or "")[-4:]
    if row is None:
        db.add(ApiCredential(provider=PROVIDER, encrypted_key=blob, last4=tail))
    else:
        row.encrypted_key, row.last4 = blob, tail
    db.commit()


def app_keys(db: Session) -> tuple[str, str]:
    """(REST API 키, Client Secret). 설정 저장값 → 사용자 환경변수 순."""
    d = _load(db)
    return (d.get("rest_api_key") or os.environ.get("KAKAO_REST_API_KEY", ""),
            d.get("client_secret") or os.environ.get("KAKAO_CLIENT_SECRET", ""))


def set_app_keys(db: Session, rest_api_key: str, client_secret: str) -> None:
    d = _load(db)
    d["rest_api_key"], d["client_secret"] = rest_api_key.strip(), client_secret.strip()
    _save(db, d)


def disconnect(db: Session) -> None:
    d = _load(db)
    for k in ("access_token", "refresh_token", "access_expires_at", "refresh_expires_at", "connected_at"):
        d.pop(k, None)
    _save(db, d)


def status(db: Session) -> dict:
    d = _load(db)
    key, secret = app_keys(db)
    return {"app_key_configured": bool(key), "client_secret_configured": bool(secret),
            "app_key_source": "settings" if d.get("rest_api_key") else ("env" if key else "none"),
            "connected": bool(d.get("refresh_token")), "connected_at": d.get("connected_at"),
            "access_expires_at": d.get("access_expires_at"), "refresh_expires_at": d.get("refresh_expires_at"),
            "sent_today": sent_today(db)}


# ---------------- OAuth ----------------
def authorize_url(db: Session) -> str:
    key, _ = app_keys(db)
    if not key:
        raise KakaoError("카카오 REST API 키가 없습니다")
    q = {"client_id": key, "redirect_uri": REDIRECT_URI, "response_type": "code", "scope": "talk_message"}
    return f"{AUTH_URL}?{urllib.parse.urlencode(q)}"


def _code_from(value: str) -> str:
    value = value.strip()
    if "code=" in value:
        q = urllib.parse.parse_qs(urllib.parse.urlparse(value).query)
        if q.get("error"):
            raise KakaoError(f"카카오 동의 실패: {q.get('error_description', q['error'])[0]}")
        return (q.get("code") or [""])[0]
    return value


def _apply_token(d: dict, body: dict) -> dict:
    now = datetime.utcnow()
    d["access_token"] = body["access_token"]
    d["access_expires_at"] = (now + timedelta(seconds=int(body.get("expires_in", 21599)))).isoformat()
    if body.get("refresh_token"):
        d["refresh_token"] = body["refresh_token"]
        d["refresh_expires_at"] = (now + timedelta(seconds=int(body.get("refresh_token_expires_in", 5184000)))).isoformat()
    return d


def _token_request(data: dict) -> dict:
    try:
        r = httpx.post(TOKEN_URL, data=data, timeout=15)
    except httpx.HTTPError as e:
        raise KakaoError(f"카카오 토큰 서버 연결 실패: {e}") from e
    body = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if r.status_code != 200 or "access_token" not in body:
        msg = body.get("error_description") or body.get("error") or r.text[:200]
        raise KakaoError(f"카카오 토큰 오류: {msg}", auth=True)
    return body


def connect(db: Session, redirected_url_or_code: str) -> dict:
    code = _code_from(redirected_url_or_code)
    if not code:
        raise KakaoError("인가 코드(code)를 찾지 못했습니다. 로그인 후 주소창의 URL 전체를 붙여넣으세요.")
    key, secret = app_keys(db)
    if not key:
        raise KakaoError("카카오 REST API 키가 없습니다")
    data = {"grant_type": "authorization_code", "client_id": key, "redirect_uri": REDIRECT_URI, "code": code}
    if secret:
        data["client_secret"] = secret
    body = _token_request(data)
    scopes = (body.get("scope") or "").split()
    if scopes and "talk_message" not in scopes:
        raise KakaoError("'카카오톡 메시지 전송(talk_message)' 동의가 빠졌습니다. 동의 화면에서 체크해 주세요.")
    d = _apply_token(_load(db), body)
    d["connected_at"] = datetime.utcnow().isoformat()
    _save(db, d)
    return status(db)


def access_token(db: Session, force_refresh: bool = False) -> str:
    d = _load(db)
    if not d.get("refresh_token"):
        raise KakaoError("카카오가 연결되지 않았습니다 (설정 → 카카오 연결)", auth=True)
    exp = d.get("access_expires_at")
    if not force_refresh and d.get("access_token") and exp and datetime.fromisoformat(exp) - datetime.utcnow() > timedelta(minutes=10):
        return d["access_token"]
    key, secret = app_keys(db)
    data = {"grant_type": "refresh_token", "client_id": key, "refresh_token": d["refresh_token"]}
    if secret:
        data["client_secret"] = secret
    _save(db, _apply_token(d, _token_request(data)))
    return _load(db)["access_token"]


# ---------------- 발송 ----------------
def _quota_key() -> str:
    return "state:kakao_sent:" + datetime.now(ZoneInfo(env.timezone)).date().isoformat()


def sent_today(db: Session) -> int:
    return int((appsettings.get_all(db).get(_quota_key()) or {}).get("n", 0))


def _count(db: Session, n: int) -> None:
    appsettings.put(db, _quota_key(), {"n": sent_today(db) + n})


def split_message(text: str, size: int = 200, max_chunks: int = 4) -> list[str]:
    """줄 단위로 size 자 이하 조각으로 나눈다. 넘치면 마지막 조각에 생략 표시."""
    text = text.strip()
    pieces: list[str] = []
    buf = ""
    for line in text.split("\n"):
        while len(line) > size:  # 한 줄이 너무 길면 자른다
            if buf:
                pieces.append(buf)
                buf = ""
            pieces.append(line[:size])
            line = line[size:]
        if buf and len(buf) + 1 + len(line) > size:
            pieces.append(buf)
            buf = line
        else:
            buf = f"{buf}\n{line}" if buf else line
    if buf:
        pieces.append(buf)
    if len(pieces) > max_chunks:
        note = "…(이하 생략 · 웹에서 전체 보기)"
        pieces = pieces[:max_chunks]
        pieces[-1] = pieces[-1][: size - len(note) - 1] + "\n" + note
    if len(pieces) > 1:
        pieces = [f"{p}\n({i + 1}/{len(pieces)})" if len(p) + 6 <= size else p for i, p in enumerate(pieces)]
    return pieces


def _post(token: str, text: str, url: str) -> httpx.Response:
    tpl = {"object_type": "text", "text": text, "link": {"web_url": url, "mobile_web_url": url},
           "button_title": "Strategy Office 열기"}
    return httpx.post(MEMO_URL, headers={"Authorization": f"Bearer {token}"},
                      data={"template_object": json.dumps(tpl, ensure_ascii=False)}, timeout=15)


def send_text(db: Session, text: str, link_path: str | None = None) -> int:
    """나에게 보내기. 보낸 메시지 수를 돌려준다. 실패 시 KakaoError."""
    cfg = appsettings.get(db, "kakao")
    chunks = split_message(text, int(cfg.get("chunk_chars", 200)), int(cfg.get("max_chunks", 4)))
    limit = int(cfg.get("daily_limit", 40))
    if sent_today(db) + len(chunks) > limit:
        raise KakaoError(f"오늘 카카오 발송 상한({limit}건)에 도달했습니다", quota=True)
    base = (cfg.get("link_base") or "http://localhost:3010").rstrip("/")
    url = base + (link_path or "/")
    token = access_token(db)
    sent = 0
    for c in chunks:
        r = _post(token, c, url)
        if r.status_code == 401:
            token = access_token(db, force_refresh=True)
            r = _post(token, c, url)
        ok = r.status_code == 200 and r.json().get("result_code") == 0
        if not ok:
            _count(db, sent)
            body = r.text[:300]
            raise KakaoError(f"카카오 발송 실패 {r.status_code}: {body}", auth=r.status_code == 401)
        sent += 1
    _count(db, sent)
    return sent
