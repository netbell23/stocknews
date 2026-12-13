"""OpenAI / Google Gemini 공식 REST API 어댑터.

주의: 이 PC에는 두 회사의 API 키가 없어 **실호출 검증을 하지 못했다**(features.py 에 미검증으로 표시).
요청 형식은 각 사 공식 문서의 Chat Completions / generateContent 규격을 따른다.
"""
from __future__ import annotations

import time

import httpx

from .base import LLMRequest, LLMResponse, ProviderError


def _flatten(content) -> str:  # noqa: ANN001
    if isinstance(content, str):
        return content
    return "\n".join(b.get("text", "") for b in content if isinstance(b, dict))


class OpenAIProvider:
    name = "openai"
    url = "https://api.openai.com/v1/chat/completions"

    def complete(self, req: LLMRequest, model: str, api_key: str) -> LLMResponse:
        if req.web_search:
            raise ProviderError("OpenAI 어댑터는 웹검색 도구를 아직 지원하지 않습니다")
        msgs = [{"role": "system", "content": req.system}] + [
            {"role": m["role"], "content": _flatten(m["content"])} for m in req.messages]
        body: dict = {"model": model, "messages": msgs, "max_completion_tokens": req.max_tokens}
        if req.json_mode:
            body["response_format"] = {"type": "json_object"}
        t0 = time.monotonic()
        try:
            r = httpx.post(self.url, json=body, headers={"Authorization": f"Bearer {api_key}"}, timeout=300)
        except httpx.HTTPError as e:
            raise ProviderError(f"OpenAI 연결 실패: {e}") from e
        if r.status_code >= 400:
            raise ProviderError(f"OpenAI 오류 {r.status_code}: {r.text[:300]}")
        data = r.json()
        usage = data.get("usage") or {}
        return LLMResponse(text=(data["choices"][0]["message"].get("content") or "").strip(), provider=self.name,
                           model=model, tokens_in=usage.get("prompt_tokens", 0),
                           tokens_out=usage.get("completion_tokens", 0),
                           latency_ms=int((time.monotonic() - t0) * 1000),
                           stop_reason=data["choices"][0].get("finish_reason"))


class GeminiProvider:
    name = "gemini"

    def complete(self, req: LLMRequest, model: str, api_key: str) -> LLMResponse:
        contents = [{"role": "model" if m["role"] == "assistant" else "user",
                     "parts": [{"text": _flatten(m["content"])}]} for m in req.messages]
        if req.images and contents:
            contents[-1]["parts"] = [{"inline_data": {"mime_type": im["media_type"], "data": im["data"]}}
                                     for im in req.images] + contents[-1]["parts"]
        body: dict = {"systemInstruction": {"parts": [{"text": req.system}]}, "contents": contents,
                      "generationConfig": {"maxOutputTokens": req.max_tokens}}
        if req.json_mode:
            body["generationConfig"]["responseMimeType"] = "application/json"
        if req.web_search:
            body["tools"] = [{"google_search": {}}]
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        t0 = time.monotonic()
        try:
            r = httpx.post(url, json=body, headers={"x-goog-api-key": api_key}, timeout=300)
        except httpx.HTTPError as e:
            raise ProviderError(f"Gemini 연결 실패: {e}") from e
        if r.status_code >= 400:
            raise ProviderError(f"Gemini 오류 {r.status_code}: {r.text[:300]}")
        data = r.json()
        cand = (data.get("candidates") or [{}])[0]
        text = "".join(p.get("text", "") for p in (cand.get("content") or {}).get("parts", []))
        usage = data.get("usageMetadata") or {}
        return LLMResponse(text=text.strip(), provider=self.name, model=model,
                           tokens_in=usage.get("promptTokenCount", 0), tokens_out=usage.get("candidatesTokenCount", 0),
                           latency_ms=int((time.monotonic() - t0) * 1000), stop_reason=cand.get("finishReason"))
