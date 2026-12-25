"""
카카오가 새로 준 리프레시 토큰을 GitHub Secret(KAKAO_REFRESH_TOKEN)에 저장한다.

카카오는 리프레시 토큰의 남은 기간이 1개월 미만이면 갱신 응답에 새 토큰을 함께 준다.
이를 저장하지 않으면 발급 약 30일 뒤부터 발송이 끊기므로, 받은 즉시 Secret 을 덮어쓴다.

필요한 Secret: GH_SECRET_PAT — 이 저장소의 Secrets 읽기/쓰기 권한만 가진 fine-grained 토큰
점검:  python token_store.py   (실제 토큰은 건드리지 않고 저장 권한만 시험)
"""

import base64
import os
import time
from datetime import datetime, timezone

import requests

REPO = os.environ.get("GITHUB_REPOSITORY", "netbell23/stocknews")
API = f"https://api.github.com/repos/{REPO}/actions/secrets"
CHECK_SECRET = "TOKEN_SAVE_CHECK"      # 쓰기 권한 시험용 (값은 점검 시각뿐)


class SaveError(Exception):
    pass


def _put(name: str, value: str, pat: str) -> requests.Response:
    from nacl.encoding import Base64Encoder
    from nacl.public import PublicKey, SealedBox
    h = {"Authorization": f"Bearer {pat}", "Accept": "application/vnd.github+json",
         "X-GitHub-Api-Version": "2022-11-28"}
    k = requests.get(f"{API}/public-key", headers=h, timeout=15)
    if k.status_code != 200:
        raise SaveError(f"공개키 조회 HTTP {k.status_code}")
    k = k.json()
    box = SealedBox(PublicKey(k["key"].encode(), encoder=Base64Encoder))
    enc = base64.b64encode(box.encrypt(value.encode())).decode()
    r = requests.put(f"{API}/{name}", headers=h, timeout=15,
                     json={"encrypted_value": enc, "key_id": k["key_id"]})
    if r.status_code not in (201, 204):
        raise SaveError(f"저장 HTTP {r.status_code}")
    return r


def save_secret(name: str, value: str, tries: int = 4, wait: float = 3) -> requests.Response:
    """Secret 저장. 일시 오류에 대비해 재시도하고, 끝내 실패하면 SaveError"""
    pat = os.environ.get("GH_SECRET_PAT", "").strip()
    if not pat:
        raise SaveError("GH_SECRET_PAT 미등록")
    for i in range(tries):
        try:
            return _put(name, value, pat)
        except (SaveError, requests.RequestException, ValueError, KeyError) as e:
            err = e if isinstance(e, SaveError) else SaveError(type(e).__name__)
            if i + 1 < tries:
                time.sleep(wait * (i + 1))
    raise err


def save_refresh_token(token: str) -> None:
    save_secret("KAKAO_REFRESH_TOKEN", token)


def check() -> tuple[str, str]:
    """저장이 실제로 되는지 시험용 Secret 에 써 본다. (상태, 설명) — 상태: ok / soon / missing / broken"""
    if not os.environ.get("GH_SECRET_PAT", "").strip():
        return "missing", "GH_SECRET_PAT 이 등록되지 않아 새 카카오 토큰을 저장할 수 없습니다"
    try:
        r = save_secret(CHECK_SECRET, datetime.now(timezone.utc).isoformat(), tries=2)
    except SaveError as e:
        return "broken", f"GitHub 토큰(GH_SECRET_PAT)이 만료됐거나 권한이 없습니다 ({e})"
    exp = r.headers.get("github-authentication-token-expiration", "")
    try:
        left = (datetime.strptime(exp[:10], "%Y-%m-%d") - datetime.now()).days
    except ValueError:                 # 만료일 없는 토큰
        return "ok", "저장 가능"
    if left <= 14:
        return "soon", f"GitHub 토큰(GH_SECRET_PAT)이 {left}일 뒤 만료됩니다"
    return "ok", f"저장 가능 (GitHub 토큰 만료까지 {left}일)"


if __name__ == "__main__":
    state, note = check()
    print(f"[{state}] {note}")
    raise SystemExit(0 if state in ("ok", "soon") else 1)
