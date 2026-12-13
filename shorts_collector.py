"""
인기 숏츠(Shorts) 수집기.
──────────────────────────────────────────────
플랫폼별 수집기를 한 가지 인터페이스(collect_*())로 통일한다.
각 수집기는 아래 형태의 dict 리스트를 반환한다:

    {
        "platform":  "youtube" | "tiktok" | "instagram",
        "title":     영상 제목,
        "author":    채널/계정명,
        "url":       원본 영상 주소(클릭 시 이동),
        "thumbnail": 썸네일 이미지 URL,
        "views":     조회수(int, 모르면 0),
        "likes":     좋아요(int, 모르면 0),
        "published": 업로드 시각(ISO 문자열, 모르면 ""),
    }

YouTube 는 공식 Data API v3 로 실제 수집한다.
TikTok / Instagram 은 공식 트렌딩 API 가 없어, 승인된 API 또는
유료 제공자(RapidAPI 등) 키를 환경변수로 꽂으면 켜지는 구조로 둔다.
키가 없으면 빈 리스트를 반환하고 안내 문구를 출력한다(서비스는 정상 동작).
"""

import os
import re
import sys
import json
import shutil
import subprocess
import requests

# ── 환경변수(키) ─────────────────────────────
YOUTUBE_API_KEY   = os.environ.get("YOUTUBE_API_KEY", "")
REGION_CODE       = os.environ.get("SHORTS_REGION", "KR")

# TikTok / Instagram 용 외부 제공자(RapidAPI 등) 설정 — 있으면 사용
TIKTOK_RAPIDAPI_KEY    = os.environ.get("TIKTOK_RAPIDAPI_KEY", "")
TIKTOK_RAPIDAPI_HOST   = os.environ.get("TIKTOK_RAPIDAPI_HOST", "")
TIKTOK_RAPIDAPI_URL    = os.environ.get("TIKTOK_RAPIDAPI_URL", "")
INSTAGRAM_RAPIDAPI_KEY  = os.environ.get("INSTAGRAM_RAPIDAPI_KEY", "")
INSTAGRAM_RAPIDAPI_HOST = os.environ.get("INSTAGRAM_RAPIDAPI_HOST", "")
INSTAGRAM_RAPIDAPI_URL  = os.environ.get("INSTAGRAM_RAPIDAPI_URL", "")

# 무료(self-hosted) 경로: yt-dlp 로 공개 페이지의 메타데이터만 추출.
# 쉼표로 구분한 공개 URL(해시태그/프로필/트렌딩 페이지)을 넣으면 켜진다.
#   예) TIKTOK_YTDLP_URLS="https://www.tiktok.com/tag/fyp,https://www.tiktok.com/@someuser"
TIKTOK_YTDLP_URLS    = os.environ.get("TIKTOK_YTDLP_URLS", "")
INSTAGRAM_YTDLP_URLS = os.environ.get("INSTAGRAM_YTDLP_URLS", "")

# Shorts 로 간주할 최대 길이(초). 유튜브 쇼츠는 최대 3분(180초)까지 허용.
SHORTS_MAX_SECONDS = int(os.environ.get("SHORTS_MAX_SECONDS", "180"))


# ──────────────────────────────────────────────
# YouTube Shorts (공식 Data API v3)
# ──────────────────────────────────────────────

_ISO_DUR = re.compile(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?")


def _parse_duration(iso: str) -> int:
    """ISO8601 duration(PT#H#M#S) → 초. 파싱 실패 시 0."""
    m = _ISO_DUR.fullmatch(iso or "")
    if not m:
        return 0
    h, mn, s = (int(x) if x else 0 for x in m.groups())
    return h * 3600 + mn * 60 + s


def collect_youtube(limit: int = 20) -> list[dict]:
    """지역 인기 영상 중 길이가 짧은(쇼츠) 항목을 조회수 순으로 반환."""
    if not YOUTUBE_API_KEY:
        print("[youtube] YOUTUBE_API_KEY 미설정 — 수집 건너뜀")
        return []

    try:
        resp = requests.get(
            "https://www.googleapis.com/youtube/v3/videos",
            params={
                "part": "snippet,contentDetails,statistics",
                "chart": "mostPopular",
                "regionCode": REGION_CODE,
                "maxResults": 50,
                "key": YOUTUBE_API_KEY,
            },
            timeout=15,
        )
        body = resp.json()
        if resp.status_code != 200:
            print(f"[youtube] API 오류 {resp.status_code}: {body.get('error', body)}")
            return []
    except Exception as e:
        print(f"[youtube] 조회 예외: {e}")
        return []

    items = []
    for v in body.get("items", []):
        dur = _parse_duration(v.get("contentDetails", {}).get("duration", ""))
        if dur == 0 or dur > SHORTS_MAX_SECONDS:
            continue  # 쇼츠가 아닌 일반/롱폼 영상 제외
        sn = v.get("snippet", {})
        st = v.get("statistics", {})
        vid = v.get("id", "")
        thumbs = sn.get("thumbnails", {})
        thumb = (thumbs.get("high") or thumbs.get("medium") or thumbs.get("default") or {}).get("url", "")
        items.append({
            "platform": "youtube",
            "title": sn.get("title", ""),
            "author": sn.get("channelTitle", ""),
            "url": f"https://www.youtube.com/shorts/{vid}",
            "thumbnail": thumb,
            "views": int(st.get("viewCount", 0) or 0),
            "likes": int(st.get("likeCount", 0) or 0),
            "published": sn.get("publishedAt", ""),
        })

    items.sort(key=lambda x: x["views"], reverse=True)
    return items[:limit]


# ──────────────────────────────────────────────
# TikTok / Instagram (외부 제공자 키가 있을 때만)
# ──────────────────────────────────────────────

def _collect_rapidapi(platform: str, url: str, host: str, key: str, limit: int) -> list[dict]:
    """
    RapidAPI 류 제공자에서 트렌딩 목록을 가져오는 범용 어댑터.
    제공자마다 응답 스키마가 달라, 흔한 키 이름을 best-effort 로 매핑한다.
    실제 제공자에 맞춰 _map_item() 매핑만 조정하면 된다.
    """
    if not (url and host and key):
        print(f"[{platform}] 제공자 키 미설정 — 수집 건너뜀 "
              f"(공식 트렌딩 API 부재. README의 '확장' 참고)")
        return []
    try:
        resp = requests.get(
            url,
            headers={"X-RapidAPI-Key": key, "X-RapidAPI-Host": host},
            timeout=15,
        )
        data = resp.json()
        if resp.status_code != 200:
            print(f"[{platform}] 제공자 오류 {resp.status_code}: {str(data)[:200]}")
            return []
    except Exception as e:
        print(f"[{platform}] 조회 예외: {e}")
        return []

    # 응답에서 리스트로 보이는 부분을 찾는다.
    raw = data
    if isinstance(data, dict):
        for k in ("data", "items", "videos", "result", "aweme_list"):
            if isinstance(data.get(k), list):
                raw = data[k]
                break
    if not isinstance(raw, list):
        print(f"[{platform}] 응답에서 목록을 찾지 못함 — _collect_rapidapi 매핑 조정 필요")
        return []

    return [_map_item(platform, it) for it in raw[:limit] if isinstance(it, dict)]


def _first(d: dict, *keys, default=""):
    for k in keys:
        if d.get(k):
            return d[k]
    return default


def _map_item(platform: str, it: dict) -> dict:
    """제공자 응답 1건 → 표준 dict. 흔한 필드명 위주로 매핑(필요 시 수정)."""
    return {
        "platform": platform,
        "title": _first(it, "title", "desc", "description", "caption"),
        "author": _first(it, "author", "username", "nickname", "owner"),
        "url": _first(it, "url", "share_url", "link", "permalink"),
        "thumbnail": _first(it, "thumbnail", "cover", "thumbnail_url", "image"),
        "views": int(_first(it, "views", "play_count", "view_count", default=0) or 0),
        "likes": int(_first(it, "likes", "digg_count", "like_count", default=0) or 0),
        "published": str(_first(it, "published", "create_time", "timestamp")),
    }


# ──────────────────────────────────────────────
# 무료 경로: yt-dlp (오픈소스, self-hosted, 메타데이터만 추출)
# ──────────────────────────────────────────────

def _ytdlp_cmd() -> list[str] | None:
    """yt-dlp 실행 방법을 찾는다. python -m yt_dlp 우선, 없으면 PATH의 yt-dlp."""
    try:
        r = subprocess.run([sys.executable, "-m", "yt_dlp", "--version"],
                           capture_output=True, text=True, timeout=20)
        if r.returncode == 0:
            return [sys.executable, "-m", "yt_dlp"]
    except Exception:
        pass
    exe = shutil.which("yt-dlp") or shutil.which("yt-dlp.exe")
    return [exe] if exe else None


def _collect_ytdlp(platform: str, urls_csv: str, limit: int) -> list[dict]:
    """
    yt-dlp 로 공개 URL(해시태그/프로필 등)의 항목 메타데이터를 추출한다.
    --flat-playlist 라 영상 다운로드 없이 목록 정보만 가져온다(빠르고 로그인 부담 적음).
    """
    urls = [u.strip() for u in urls_csv.split(",") if u.strip()]
    if not urls:
        print(f"[{platform}] yt-dlp URL 미설정 — 무료 수집 건너뜀 "
              f"({platform.upper()}_YTDLP_URLS 환경변수 참고)")
        return []

    cmd = _ytdlp_cmd()
    if not cmd:
        print(f"[{platform}] yt-dlp 미설치 — `pip install yt-dlp` 후 다시 시도하세요")
        return []

    out: list[dict] = []
    for url in urls:
        try:
            r = subprocess.run(
                [*cmd, "-J", "--flat-playlist", "--playlist-end", str(limit),
                 "--no-warnings", url],
                capture_output=True, text=True, timeout=90,
            )
            if r.returncode != 0:
                print(f"[{platform}] yt-dlp 오류({url}): {r.stderr.strip()[:200]}")
                continue
            data = json.loads(r.stdout or "{}")
        except Exception as e:
            print(f"[{platform}] yt-dlp 예외({url}): {e}")
            continue

        for e in data.get("entries", []) or []:
            if not isinstance(e, dict):
                continue
            thumb = e.get("thumbnail") or ""
            if not thumb and e.get("thumbnails"):
                thumb = (e["thumbnails"][-1] or {}).get("url", "")
            out.append({
                "platform": platform,
                "title": e.get("title") or "",
                "author": e.get("uploader") or e.get("channel") or "",
                "url": e.get("url") or e.get("webpage_url") or "",
                "thumbnail": thumb,
                "views": int(e.get("view_count") or 0),
                "likes": int(e.get("like_count") or 0),
                "published": str(e.get("timestamp") or ""),
            })

    out.sort(key=lambda x: x["views"], reverse=True)
    return out[:limit]


# ──────────────────────────────────────────────
# TikTok / Instagram — 무료(yt-dlp) → 유료(RapidAPI) → 건너뜀 순으로 시도
# ──────────────────────────────────────────────

def collect_tiktok(limit: int = 20) -> list[dict]:
    if TIKTOK_YTDLP_URLS:
        return _collect_ytdlp("tiktok", TIKTOK_YTDLP_URLS, limit)
    return _collect_rapidapi(
        "tiktok", TIKTOK_RAPIDAPI_URL, TIKTOK_RAPIDAPI_HOST, TIKTOK_RAPIDAPI_KEY, limit
    )


def collect_instagram(limit: int = 20) -> list[dict]:
    if INSTAGRAM_YTDLP_URLS:
        return _collect_ytdlp("instagram", INSTAGRAM_YTDLP_URLS, limit)
    return _collect_rapidapi(
        "instagram", INSTAGRAM_RAPIDAPI_URL, INSTAGRAM_RAPIDAPI_HOST,
        INSTAGRAM_RAPIDAPI_KEY, limit,
    )


# ──────────────────────────────────────────────
# 통합 수집
# ──────────────────────────────────────────────

PLATFORMS = {
    "youtube":   collect_youtube,
    "tiktok":    collect_tiktok,
    "instagram": collect_instagram,
}


def collect_all(per_platform: int = 20) -> list[dict]:
    """설정된 모든 플랫폼에서 수집해 하나의 리스트로 합친다."""
    out: list[dict] = []
    for name, fn in PLATFORMS.items():
        try:
            got = fn(per_platform)
            print(f"[{name}] {len(got)}건 수집")
            out.extend(got)
        except Exception as e:
            print(f"[{name}] 수집 실패: {e}")
    return out


if __name__ == "__main__":
    import sys
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    shorts = collect_all()
    print(f"\n총 {len(shorts)}건")
    for s in shorts[:10]:
        print(f"  [{s['platform']}] {s['views']:>10,} views  {s['title'][:40]}  {s['url']}")
