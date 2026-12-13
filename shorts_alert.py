"""
인기 숏츠를 수집해 ▸ 썸네일 웹페이지(docs/shorts.html) 생성 ▸ GitHub Pages 배포
▸ 카카오톡으로 TOP 목록과 페이지 링크를 전송한다.

매일 정해진 시각에 작업 스케줄러로 실행하면 '인기 숏츠 모음' 서비스가 된다.

필요 환경변수
  YOUTUBE_API_KEY      — YouTube Data API v3 키 (필수: 유튜브 쇼츠 수집)
  KAKAO_ACCESS_TOKEN   — 카카오 액세스 토큰 (stocknews와 공유)
  KAKAO_REST_API_KEY   — 토큰 자동 갱신용
  KAKAO_REFRESH_TOKEN  — 토큰 자동 갱신용
  SHORTS_PAGE_URL      — 배포된 숏츠 페이지 주소(카톡 버튼 링크)
"""

import sys
import json
import os
from datetime import datetime

import requests

# Windows 콘솔에서도 한글/이모지가 깨지지 않도록
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


# 콘솔 + 로그파일에 동시에 출력 (작업 스케줄러 무인 실행 디버깅용)
class _Tee:
    def __init__(self, *streams):
        self.streams = streams
    def write(self, data):
        for s in self.streams:
            try:
                s.write(data)
            except Exception:
                pass
    def flush(self):
        for s in self.streams:
            try:
                s.flush()
            except Exception:
                pass


try:
    _logfile = open(os.path.join(BASE_DIR, "shorts_alert.log"), "a", encoding="utf-8")
    _logfile.write(f"\n===== {datetime.now():%Y-%m-%d %H:%M:%S} 실행 =====\n")
    sys.stdout = _Tee(sys.stdout, _logfile)
    sys.stderr = sys.stdout
except Exception:
    pass

from shorts_collector import collect_all
from shorts_page import generate_html, _fmt_views

# ── 설정 ─────────────────────────────────────
KAKAO_ACCESS_TOKEN  = os.environ.get("KAKAO_ACCESS_TOKEN", "")
KAKAO_REST_API_KEY  = os.environ.get("KAKAO_REST_API_KEY", "")
KAKAO_CLIENT_SECRET = os.environ.get("KAKAO_CLIENT_SECRET", "")
KAKAO_REFRESH_TOKEN = os.environ.get("KAKAO_REFRESH_TOKEN", "")

PAGE_URL = os.environ.get("SHORTS_PAGE_URL", "https://netbell23.github.io/stocknews/shorts.html")

TOP_N_IN_MESSAGE = int(os.environ.get("SHORTS_TOP_N", "7"))
PER_PLATFORM     = int(os.environ.get("SHORTS_PER_PLATFORM", "20"))

PLATFORM_LABEL = {"youtube": "YT", "tiktok": "TT", "instagram": "IG"}


# ──────────────────────────────────────────────
# 카카오 메시지
# ──────────────────────────────────────────────

def build_message(shorts: list[dict], generated_at: str) -> str:
    lines = [f"🔥 오늘의 인기 숏츠 — {generated_at}\n"]
    if not shorts:
        lines.append("수집된 숏츠가 없습니다. 설정을 확인하세요.")
    else:
        for i, s in enumerate(shorts[:TOP_N_IN_MESSAGE], 1):
            tag = PLATFORM_LABEL.get(s["platform"], "?")
            title = s["title"][:30]
            lines.append(f"{i}. [{tag}] {title}")
            lines.append(f"   ▶ {_fmt_views(s['views'])}  {s['url']}")
    lines.append(f"\n📺 전체 보기\n{PAGE_URL}")
    return "\n".join(lines)


# ──────────────────────────────────────────────
# 카카오톡 전송 (stocknews 와 동일한 토큰을 공유)
# ──────────────────────────────────────────────

def refresh_access_token() -> str | None:
    """리프레시 토큰으로 새 액세스 토큰 발급 후 환경변수에 저장."""
    if not (KAKAO_REST_API_KEY and KAKAO_REFRESH_TOKEN):
        return None
    data = {
        "grant_type": "refresh_token",
        "client_id": KAKAO_REST_API_KEY,
        "refresh_token": KAKAO_REFRESH_TOKEN,
    }
    if KAKAO_CLIENT_SECRET:
        data["client_secret"] = KAKAO_CLIENT_SECRET
    try:
        resp = requests.post("https://kauth.kakao.com/oauth/token", data=data, timeout=10)
        body = resp.json()
        new_token = body.get("access_token")
        if not new_token:
            print(f"[토큰 갱신 실패] {body}")
            return None
        import subprocess
        subprocess.run(
            ["powershell", "-NoProfile", "-Command",
             f'[Environment]::SetEnvironmentVariable("KAKAO_ACCESS_TOKEN","{new_token}","User")'],
            check=False,
        )
        if new_rf := body.get("refresh_token"):
            subprocess.run(
                ["powershell", "-NoProfile", "-Command",
                 f'[Environment]::SetEnvironmentVariable("KAKAO_REFRESH_TOKEN","{new_rf}","User")'],
                check=False,
            )
        print("✓ 액세스 토큰 자동 갱신 완료")
        return new_token
    except Exception as e:
        print(f"[토큰 갱신 예외] {e}")
        return None


def send_kakao(message: str, access_token: str) -> bool:
    """카카오 '나에게 보내기' API 호출."""
    url = "https://kapi.kakao.com/v2/api/talk/memo/default/send"
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/x-www-form-urlencoded",
    }
    payload = {
        "template_object": json.dumps({
            "object_type": "text",
            "text": message,
            "link": {"web_url": PAGE_URL, "mobile_web_url": PAGE_URL},
            "button_title": "숏츠 보러가기",
        })
    }
    resp = requests.post(url, headers=headers, data=payload, timeout=10)
    if resp.status_code == 200 and resp.json().get("result_code") == 0:
        return True
    print(f"[카카오 API 오류] {resp.status_code}: {resp.text}")
    return False


# ──────────────────────────────────────────────
# 메인
# ──────────────────────────────────────────────

if __name__ == "__main__":
    generated_at = datetime.now().strftime("%Y-%m-%d %H:%M")

    print("숏츠 수집 중...")
    shorts = collect_all(PER_PLATFORM)
    shorts.sort(key=lambda x: x.get("views", 0), reverse=True)
    print(f"총 {len(shorts)}건 수집 완료")

    # 웹페이지 생성
    try:
        out = generate_html(shorts, os.path.join(BASE_DIR, "docs", "shorts.html"), generated_at)
        print(f"웹페이지 생성: {out}")
    except Exception as e:
        print(f"[웹페이지 생성 실패] {e}")

    # GitHub Pages 배포 (best-effort)
    try:
        from publish import _git
        _git(["add", "docs/shorts.html"], BASE_DIR)
        commit = _git(["commit", "-m", f"숏츠 업데이트 {generated_at}"], BASE_DIR)
        if commit.returncode == 0:
            push = _git(["push", "origin", "HEAD"], BASE_DIR)
            print("✓ 배포 완료" if push.returncode == 0
                  else f"[배포 실패] {push.stderr.strip()}")
        else:
            print("배포: 변경 없음 (skip)")
    except Exception as e:
        print(f"[배포 건너뜀] {e}")

    msg = build_message(shorts, generated_at)
    print("\n" + msg)

    if not KAKAO_ACCESS_TOKEN:
        print("\n[안내] KAKAO_ACCESS_TOKEN 미설정 — 카톡 전송은 건너뜁니다.")
        raise SystemExit(0)

    print("\n카카오톡 전송 중...")
    ok = send_kakao(msg, KAKAO_ACCESS_TOKEN)
    if not ok:
        print("전송 실패 — 토큰 갱신 후 재시도합니다...")
        if new_token := refresh_access_token():
            ok = send_kakao(msg, new_token)

    if ok:
        print("✓ 전송 완료")
    else:
        print("✗ 전송 실패 — 토큰/권한 설정을 확인하세요")
        raise SystemExit(1)
