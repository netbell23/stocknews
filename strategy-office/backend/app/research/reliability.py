"""출처 신뢰도 휴리스틱(도메인 기반). 판단 사유를 함께 저장해 사용자가 검토할 수 있게 한다."""
from __future__ import annotations

import urllib.parse

HIGH = {
    "go.kr": "정부·공공기관", "kocca.kr": "한국콘텐츠진흥원", "mcst.go.kr": "문화체육관광부", "gov": "정부기관",
    "sec.gov": "미국 SEC 공시", "dart.fss.or.kr": "금융감독원 DART 공시", "store.steampowered.com": "Steam 공식",
    "steamcommunity.com": "Steam 공식", "investor": "기업 IR", "ir.": "기업 IR", "newsroom": "기업 뉴스룸",
    "anthropic.com": "기업 공식", "openai.com": "기업 공식", "blog.google": "기업 공식", "nintendo.com": "기업 공식",
    "sony.com": "기업 공식", "microsoft.com": "기업 공식", "meta.com": "기업 공식", "arxiv.org": "논문 사전공개",
}
MEDIUM_HIGH = {
    "reuters.com", "bloomberg.com", "ft.com", "wsj.com", "nikkei.com", "yna.co.kr", "gamesindustry.biz",
    "gamedeveloper.com", "theverge.com", "techcrunch.com", "venturebeat.com", "newzoo.com", "sensortower.com",
    "chosun.com", "joongang.co.kr", "hankyung.com", "mk.co.kr", "etnews.com", "inven.co.kr", "thisisgame.com",
    "4gamer.net", "famitsu.com", "36kr.com", "gamelook.com.cn",
}
LOW_HINTS = ("blog", "tistory", "medium.com", "reddit.com", "x.com", "twitter.com", "facebook.com", "youtube.com",
             "namu.wiki", "wikipedia.org")


def assess(url: str, publisher: str = "") -> tuple[str, str]:
    host = urllib.parse.urlparse(url).netloc.lower()
    if host.startswith("news.google.com"):
        # Google News 리다이렉트 링크 → 매체명으로 판단
        p = publisher.lower()
        for d in MEDIUM_HIGH:
            if d.split(".")[0] in p:
                return "high", f"주요 매체({publisher})"
        return "medium", f"Google News 경유 기사({publisher or '매체 미상'}) — 원문 확인 권장"
    for key, why in HIGH.items():
        if host.endswith(key) or key in host:
            return "high", why
    for d in MEDIUM_HIGH:
        if host.endswith(d):
            return "high", "주요 언론·업계 전문지"
    if any(h in host for h in LOW_HINTS):
        return "low", "개인 블로그·커뮤니티·위키 — 교차 확인 필요"
    return "medium", "일반 웹사이트 — 원문 확인 권장"
