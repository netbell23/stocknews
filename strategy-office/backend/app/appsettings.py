"""DB에 저장되는 앱 설정(라우팅·비용한도·외부전송 등급 등). 기본값 + 사용자 변경값 병합."""
from __future__ import annotations

import copy
import os
from typing import Any

from sqlalchemy.orm import Session

from .config import settings as env
from .models import ApiCredential, Setting
from .security import decrypt_secret

# 용도별 라우팅: 앞에서부터 사용 가능한(키가 있는) provider 를 쓴다.
# OpenAI/Gemini 모델명은 이 PC에서 키가 없어 검증하지 못했다 → 설정 화면에서 확인/수정할 것.
DEFAULTS: dict[str, Any] = {
    "routing": {
        "chief": [{"provider": "openai", "model": "gpt-5"}, {"provider": "anthropic", "model": "claude-opus-5-5"}],
        "report": [{"provider": "anthropic", "model": "claude-opus-5-5"}, {"provider": "openai", "model": "gpt-5"}],
        "analysis": [{"provider": "anthropic", "model": "claude-sonnet-5-5"}, {"provider": "openai", "model": "gpt-5"}],
        "research": [{"provider": "anthropic", "model": "claude-sonnet-5-5"},
                     {"provider": "gemini", "model": "gemini-2.5-pro"}],
        "long_context": [{"provider": "gemini", "model": "gemini-2.5-pro"},
                         {"provider": "anthropic", "model": "claude-sonnet-5-5"}],
        "light": [{"provider": "anthropic", "model": "claude-haiku-5-5"},
                  {"provider": "openai", "model": "gpt-5-mini"}, {"provider": "gemini", "model": "gemini-2.5-flash"}],
        "vision": [{"provider": "anthropic", "model": "claude-sonnet-5-5"}],
    },
    "effort": {"chief": "medium", "report": "high", "analysis": "medium", "research": "medium", "light": "low"},
    "cost": {"daily_limit_usd": env.daily_cost_limit, "monthly_limit_usd": env.monthly_cost_limit},
    "security": {"max_external_level": "confidential"},
    "research": {
        "web_search_enabled": True,  # Claude web_search 서버도구 (검색 1회당 과금)
        "max_searches": 5,
        "rss_feeds": [
            {"name": "GamesIndustry.biz", "url": "https://www.gamesindustry.biz/feed"},
            {"name": "Google News — 게임 산업", "url": "https://news.google.com/rss/search?q=%EA%B2%8C%EC%9E%84+%EC%82%B0%EC%97%85&hl=ko&gl=KR&ceid=KR:ko"},
            {"name": "Google News — AI game", "url": "https://news.google.com/rss/search?q=generative+AI+game+development&hl=en-US&gl=US&ceid=US:en"},
            {"name": "Google News — 생성형 AI", "url": "https://news.google.com/rss/search?q=%EC%83%9D%EC%84%B1%ED%98%95+AI&hl=ko&gl=KR&ceid=KR:ko"},
        ],
    },
    "embedding": {"provider": "local", "model": "local-hash-v1"},
    "ui": {"theme": "light"},
    # 카카오톡: 보내기 = 공식 '나에게 보내기', 받기 = PC 카카오톡 '나와의 채팅' 창 자동화(kakao_bridge)
    "kakao": {
        "enabled": False,
        "events": {"approval": True, "briefing": True, "review": True, "report": True, "run": True,
                   "job_failed": True, "analysis": False},
        "daily_limit": 40,      # 하루 최대 발송 메시지 수 (카카오 일간 쿼터 안쪽)
        "chunk_chars": 200,     # 텍스트 템플릿 표시 한도
        "max_chunks": 4,
        "link_base": "http://localhost:3010",
        "bridge": {"enabled": False, "room_title": "", "sender": "", "prefix": "/", "poll_sec": 8, "idle_sec": 20},
    },
    "backup": {"enabled": True, "hour": 3, "keep": 14},
}

PROVIDERS = ["anthropic", "openai", "gemini"]
ENV_KEYS = {"anthropic": "ANTHROPIC_API_KEY", "openai": "OPENAI_API_KEY", "gemini": "GEMINI_API_KEY"}


def _merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


def get_all(db: Session) -> dict[str, Any]:
    stored = {s.key: s.value_json for s in db.query(Setting).all()}
    return _merge(DEFAULTS, stored)


def get(db: Session, key: str) -> Any:
    return get_all(db).get(key)


def put(db: Session, key: str, value: Any) -> None:
    row = db.get(Setting, key)
    if row is None:
        db.add(Setting(key=key, value_json=value))
    else:
        row.value_json = value
    db.commit()


def api_key(db: Session, provider: str) -> tuple[str | None, str]:
    """(키, 출처). 화면 저장값 → 환경변수 순."""
    row = db.get(ApiCredential, provider)
    if row:
        k = decrypt_secret(row.encrypted_key)
        if k:
            return k, "settings"
    k = os.environ.get(ENV_KEYS.get(provider, ""), "")
    if k:
        return k, "env"
    return None, "none"
