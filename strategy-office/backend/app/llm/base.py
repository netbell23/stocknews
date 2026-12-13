"""공통 LLM 인터페이스."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass
class LLMRequest:
    system: str
    messages: list[dict[str, Any]]  # [{"role": "user"|"assistant", "content": str | list(블록)}]
    max_tokens: int = 8000
    purpose: str = "chief"
    effort: str | None = None
    json_mode: bool = False  # 응답을 JSON 객체로 요청
    web_search: bool = False  # 서버측 웹검색 도구 사용(지원 provider 만)
    max_searches: int = 5
    images: list[dict[str, str]] = field(default_factory=list)  # [{"media_type":..., "data": b64}]
    task: str = "chat"  # chat/plan/doc_analysis/compare/research/report/briefing/step — Mock 응답 생성용


@dataclass
class WebResult:
    url: str
    title: str = ""
    page_age: str | None = None
    snippet: str = ""


@dataclass
class LLMResponse:
    text: str
    provider: str
    model: str
    tokens_in: int = 0
    tokens_out: int = 0
    latency_ms: int = 0
    stop_reason: str | None = None
    web_searches: int = 0
    web_results: list[WebResult] = field(default_factory=list)
    citations: list[dict[str, Any]] = field(default_factory=list)
    cost_usd: float = 0.0
    is_mock: bool = False


class ProviderError(RuntimeError):
    pass


class Provider(Protocol):
    name: str

    def complete(self, req: LLMRequest, model: str, api_key: str) -> LLMResponse: ...
