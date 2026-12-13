"""모델 단가표 (USD / 1M tokens).

Anthropic 단가는 공식 가격표 기준(2026-11 확인). OpenAI/Gemini 는 키가 없어 검증하지 못한 **추정치**이며
설정 화면에서 덮어쓸 수 있다. 알 수 없는 모델은 보수적으로 높은 단가를 적용한다.
"""
from __future__ import annotations

PRICES: dict[str, tuple[float, float, bool]] = {
    # model: (input, output, verified)
    "claude-opus-5-5": (4.0, 20.0, True),
    "claude-sonnet-5-5": (2.0, 10.0, True),
    "claude-haiku-5-5": (0.10, 0.50, True),
    "claude-opus-5": (5.0, 25.0, True),
    "claude-sonnet-5": (2.0, 10.0, True),
    "claude-fable-5-2": (8.0, 40.0, True),
    "gpt-5": (1.25, 10.0, False),
    "gpt-5-mini": (0.25, 2.0, False),
    "gemini-2.5-pro": (1.25, 10.0, False),
    "gemini-2.5-flash": (0.30, 2.5, False),
    "mock": (0.0, 0.0, True),
}
WEB_SEARCH_USD_PER_CALL = 0.01  # Anthropic web search: $10 / 1,000 searches
UNKNOWN = (10.0, 50.0, False)


def cost(model: str, tokens_in: int, tokens_out: int, web_searches: int = 0) -> float:
    pin, pout, _ = PRICES.get(model, UNKNOWN)
    return round(tokens_in / 1e6 * pin + tokens_out / 1e6 * pout + web_searches * WEB_SEARCH_USD_PER_CALL, 6)
