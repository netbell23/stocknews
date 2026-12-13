"""용도별 모델 라우팅 + 비용 한도 + 호출 기록.

모든 LLM 호출은 여기를 거친다. 키가 없는 provider 는 건너뛰고, 아무것도 없으면 Mock 으로 동작한다.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import case, func
from sqlalchemy.orm import Session

from .. import appsettings
from ..config import settings as env
from ..db import session_scope
from ..models import LLMCall
from . import pricing
from .anthropic_provider import AnthropicProvider
from .base import LLMRequest, LLMResponse, ProviderError
from .http_providers import GeminiProvider, OpenAIProvider
from .mock_provider import MockProvider

PROVIDERS = {"anthropic": AnthropicProvider(), "openai": OpenAIProvider(), "gemini": GeminiProvider(),
             "mock": MockProvider()}


class CostLimitExceeded(RuntimeError):
    pass


@dataclass
class Route:
    provider: str
    model: str
    key: str | None


def _kst_day_start_utc(now_utc: datetime) -> datetime:
    tz = ZoneInfo(env.timezone)
    local = now_utc.replace(tzinfo=ZoneInfo("UTC")).astimezone(tz)
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    return start.astimezone(ZoneInfo("UTC")).replace(tzinfo=None)


def _kst_month_start_utc(now_utc: datetime) -> datetime:
    tz = ZoneInfo(env.timezone)
    local = now_utc.replace(tzinfo=ZoneInfo("UTC")).astimezone(tz)
    start = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return start.astimezone(ZoneInfo("UTC")).replace(tzinfo=None)


def spend_since(db: Session, since: datetime, automation_id: int | None = None) -> float:
    q = db.query(func.coalesce(func.sum(LLMCall.cost_usd), 0.0)).filter(LLMCall.created_at >= since)
    if automation_id is not None:
        q = q.filter(LLMCall.automation_id == automation_id)
    return float(q.scalar() or 0.0)


def extract_json(text: str) -> Any:
    """응답에서 JSON 객체를 꺼낸다(코드펜스·앞뒤 설명 허용)."""
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t)
    try:
        return json.loads(t)
    except json.JSONDecodeError:
        pass
    start = t.find("{")
    end = t.rfind("}")
    if start >= 0 and end > start:
        return json.loads(t[start:end + 1])
    raise ValueError("JSON을 찾을 수 없음")


class LLMRouter:
    def __init__(self, db: Session):
        self.db = db
        self.cfg = appsettings.get_all(db)

    # ---- 라우팅 ----
    def resolve(self, purpose: str) -> Route:
        if env.force_mock:
            return Route("mock", "mock", None)
        chain = self.cfg["routing"].get(purpose) or self.cfg["routing"]["chief"]
        for cand in chain:
            key, _ = appsettings.api_key(self.db, cand["provider"])
            if key:
                return Route(cand["provider"], cand["model"], key)
        # 용도 체인에 없더라도 키가 있는 provider 가 있으면 그것의 기본 모델 사용
        fallback_models = {"anthropic": "claude-sonnet-5-5", "openai": "gpt-5", "gemini": "gemini-2.5-pro"}
        for p, m in fallback_models.items():
            key, _ = appsettings.api_key(self.db, p)
            if key:
                return Route(p, m, key)
        return Route("mock", "mock", None)

    def check_budget(self, automation_id: int | None = None, automation_limit: float | None = None) -> None:
        now = datetime.utcnow()
        daily = spend_since(self.db, _kst_day_start_utc(now))
        monthly = spend_since(self.db, _kst_month_start_utc(now))
        c = self.cfg["cost"]
        if daily >= float(c["daily_limit_usd"]):
            raise CostLimitExceeded(f"일 비용 한도 초과: ${daily:.3f} / ${c['daily_limit_usd']}")
        if monthly >= float(c["monthly_limit_usd"]):
            raise CostLimitExceeded(f"월 비용 한도 초과: ${monthly:.3f} / ${c['monthly_limit_usd']}")
        if automation_id is not None and automation_limit is not None:
            spent = spend_since(self.db, _kst_day_start_utc(now), automation_id)
            if spent >= automation_limit:
                raise CostLimitExceeded(f"자동화 #{automation_id} 일 한도 초과: ${spent:.3f} / ${automation_limit}")

    # ---- 호출 ----
    def complete(self, req: LLMRequest, *, run_id: int | None = None, automation_id: int | None = None,
                 automation_limit: float | None = None, data_scope: dict | None = None) -> LLMResponse:
        route = self.resolve(req.purpose)
        if route.provider != "mock":
            self.check_budget(automation_id, automation_limit)
        if req.effort is None:
            req.effort = self.cfg.get("effort", {}).get(req.purpose)
        if req.web_search and route.provider not in ("anthropic", "gemini"):
            req.web_search = False
        provider = PROVIDERS[route.provider]
        try:
            resp = provider.complete(req, route.model, route.key or "")
        except ProviderError as e:
            self._log(route, req, None, run_id, automation_id, data_scope, error=str(e))
            raise
        resp.cost_usd = pricing.cost(route.model, resp.tokens_in, resp.tokens_out, resp.web_searches)
        resp.is_mock = route.provider == "mock"
        self._log(route, req, resp, run_id, automation_id, data_scope)
        return resp

    def complete_json(self, req: LLMRequest, **kw: Any) -> tuple[Any, LLMResponse]:
        req.json_mode = True
        resp = self.complete(req, **kw)
        try:
            return extract_json(resp.text), resp
        except (ValueError, json.JSONDecodeError):
            # 1회 복구 시도: 같은 모델에 JSON만 다시 요청
            fix = LLMRequest(system="너는 JSON 정리기다. 입력에서 JSON 객체만 추출해 유효한 JSON으로 출력한다.",
                             messages=[{"role": "user", "content": resp.text[:20000]}], purpose="light",
                             json_mode=True, max_tokens=8000, task=req.task)
            resp2 = self.complete(fix, **kw)
            return extract_json(resp2.text), resp2

    def _log(self, route: Route, req: LLMRequest, resp: LLMResponse | None, run_id: int | None,
             automation_id: int | None, data_scope: dict | None, error: str | None = None) -> None:
        with session_scope() as s:
            s.add(LLMCall(run_id=run_id, provider=route.provider, model=route.model, purpose=req.purpose,
                          tokens_in=resp.tokens_in if resp else 0, tokens_out=resp.tokens_out if resp else 0,
                          web_searches=resp.web_searches if resp else 0, cost_usd=resp.cost_usd if resp else 0.0,
                          latency_ms=resp.latency_ms if resp else 0, ok=error is None, error=error,
                          data_scope=data_scope, automation_id=automation_id))


def provider_status(db: Session) -> list[dict]:
    out = []
    for p in appsettings.PROVIDERS:
        key, src = appsettings.api_key(db, p)
        out.append({"provider": p, "configured": bool(key), "source": src,
                    "last4": key[-4:] if key else None})
    return out


def usage_summary(db: Session, days: int = 30) -> dict:
    since = datetime.utcnow() - timedelta(days=days)
    rows = (db.query(LLMCall.provider, LLMCall.model, func.count(LLMCall.id), func.sum(LLMCall.cost_usd),
                     func.avg(LLMCall.latency_ms), func.sum(case((LLMCall.ok.is_(False), 1), else_=0)),
                     func.sum(LLMCall.tokens_in), func.sum(LLMCall.tokens_out))
            .filter(LLMCall.created_at >= since).group_by(LLMCall.provider, LLMCall.model).all())
    now = datetime.utcnow()
    return {
        "today_usd": spend_since(db, _kst_day_start_utc(now)),
        "month_usd": spend_since(db, _kst_month_start_utc(now)),
        "by_model": [{"provider": r[0], "model": r[1], "calls": r[2], "cost_usd": round(r[3] or 0, 4),
                      "avg_latency_ms": int(r[4] or 0), "errors": int(r[5] or 0), "tokens_in": int(r[6] or 0),
                      "tokens_out": int(r[7] or 0)} for r in rows],
    }
