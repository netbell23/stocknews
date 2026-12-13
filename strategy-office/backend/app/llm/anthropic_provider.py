"""Anthropic Claude (공식 Python SDK)."""
from __future__ import annotations

import time
from typing import Any

import anthropic

from ..config import settings
from .base import LLMRequest, LLMResponse, ProviderError, WebResult

_FALLBACK_MODELS = {"claude-opus-5-5", "claude-sonnet-5-5", "claude-opus-5", "claude-fable-5-2"}
_fallback_supported = True  # 서버가 거부하면 프로세스 동안 끈다


def _get(obj: Any, name: str, default: Any = None) -> Any:
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


class AnthropicProvider:
    name = "anthropic"

    def complete(self, req: LLMRequest, model: str, api_key: str) -> LLMResponse:
        global _fallback_supported
        # 셸의 ANTHROPIC_BASE_URL(프록시 등)을 무시하고 공식 엔드포인트를 명시한다.
        client = anthropic.Anthropic(api_key=api_key, base_url=settings.anthropic_base_url, max_retries=2,
                                     timeout=600)
        messages = [dict(m) for m in req.messages]
        if req.images and messages and messages[-1]["role"] == "user":
            blocks: list[dict] = [{"type": "image", "source": {"type": "base64", "media_type": im["media_type"],
                                                               "data": im["data"]}} for im in req.images]
            last = messages[-1]["content"]
            blocks.append({"type": "text", "text": last} if isinstance(last, str) else last)
            messages[-1] = {"role": "user", "content": blocks}

        system = req.system
        if req.json_mode:
            system += "\n\n출력 형식: 설명 없이 유효한 JSON 객체 하나만 출력한다. 코드펜스를 쓰지 않는다."

        params: dict[str, Any] = {"model": model, "max_tokens": req.max_tokens, "system": system,
                                  "messages": messages}
        if req.effort and not model.startswith("claude-haiku-4"):
            params["output_config"] = {"effort": req.effort}
        if req.web_search:
            params["tools"] = [{"type": "web_search_20260318", "name": "web_search", "max_uses": req.max_searches}]

        use_fallback = _fallback_supported and model in _FALLBACK_MODELS
        t0 = time.monotonic()
        tokens_in = tokens_out = searches = 0
        texts: list[str] = []
        web_results: list[WebResult] = []
        citations: list[dict] = []
        stop_reason = None
        for _turn in range(4):  # pause_turn 재개 최대 3회
            try:
                resp = self._call(client, params, use_fallback)
            except anthropic.BadRequestError as e:
                if use_fallback and "fallback" in str(e).lower():
                    _fallback_supported = use_fallback = False
                    resp = self._call(client, params, False)
                else:
                    raise ProviderError(f"Anthropic 요청 오류: {e.message}") from e
            except anthropic.AuthenticationError as e:
                raise ProviderError("Anthropic API 키가 유효하지 않습니다") from e
            except anthropic.RateLimitError as e:
                raise ProviderError("Anthropic 요청 한도 초과(429) — 잠시 후 재시도") from e
            except anthropic.APIStatusError as e:
                raise ProviderError(f"Anthropic 서버 오류 {e.status_code}: {e.message}") from e
            except anthropic.APIConnectionError as e:
                raise ProviderError("Anthropic 네트워크 연결 실패") from e

            usage = resp.usage
            tokens_in += (usage.input_tokens or 0) + (_get(usage, "cache_read_input_tokens") or 0) + (
                _get(usage, "cache_creation_input_tokens") or 0)
            tokens_out += usage.output_tokens or 0
            stu = _get(usage, "server_tool_use")
            if stu is not None:
                searches += _get(stu, "web_search_requests", 0) or 0
            for block in resp.content:
                btype = _get(block, "type")
                if btype == "text":
                    texts.append(block.text)
                    for c in _get(block, "citations") or []:
                        url = _get(c, "url")
                        if url:
                            citations.append({"url": url, "title": _get(c, "title") or "",
                                              "cited_text": _get(c, "cited_text") or ""})
                elif btype == "web_search_tool_result":
                    content = _get(block, "content")
                    if isinstance(content, list):
                        for r in content:
                            if _get(r, "url"):
                                web_results.append(WebResult(url=_get(r, "url"), title=_get(r, "title") or "",
                                                             page_age=_get(r, "page_age")))
            stop_reason = resp.stop_reason
            if stop_reason == "pause_turn":
                params = {**params, "messages": params["messages"] + [{"role": "assistant", "content": resp.content}]}
                continue
            break

        if stop_reason == "refusal":
            raise ProviderError("모델이 요청을 거절했습니다(refusal)")
        return LLMResponse(text="".join(texts).strip(), provider=self.name, model=model, tokens_in=tokens_in,
                           tokens_out=tokens_out, latency_ms=int((time.monotonic() - t0) * 1000),
                           stop_reason=stop_reason, web_searches=searches, web_results=web_results,
                           citations=citations)

    @staticmethod
    def _call(client: anthropic.Anthropic, params: dict[str, Any], use_fallback: bool):
        extra: dict[str, Any] = {}
        if use_fallback:
            extra = {"extra_headers": {"anthropic-beta": "server-side-fallback-2026-07-01"},
                     "extra_body": {"fallbacks": "default"}}
        with client.messages.stream(**params, **extra) as stream:
            return stream.get_final_message()
