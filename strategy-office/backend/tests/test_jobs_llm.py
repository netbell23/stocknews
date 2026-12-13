"""잡 큐·스케줄러·LLM 라우터(비용 한도·폴백) 테스트."""
from __future__ import annotations

from datetime import datetime, timedelta

import pytest

from app.db import utcnow
from app.jobs import queue
from app.jobs.scheduler import tick
from app.llm.base import LLMRequest, LLMResponse
from app.llm.router import CostLimitExceeded, LLMRouter
from app.models import ApiCredential, Automation, Job, LLMCall
from app.security import encrypt_secret


def test_enqueue_dedup_and_atomic_claim(db):
    j1, c1 = queue.enqueue(db, "research", {"query": "x"}, dedup_key="k1")
    j2, c2 = queue.enqueue(db, "research", {"query": "x"}, dedup_key="k1")
    assert c1 and not c2 and j1.id == j2.id
    a = queue.claim(db, "w1")
    b = queue.claim(db, "w2")
    assert a is not None and a.id == j1.id and b is None  # 같은 잡을 두 워커가 가져가지 않는다
    assert a.attempts == 1 and a.locked_by == "w1"


def test_retry_backoff_and_final_failure(db):
    j, _ = queue.enqueue(db, "research", {}, max_attempts=2)
    j = queue.claim(db, "w")
    assert queue.fail(db, j, "boom") is True and j.status == "queued" and j.run_after > utcnow()
    j.run_after = utcnow() - timedelta(seconds=1)
    db.commit()
    j = queue.claim(db, "w")
    assert queue.fail(db, j, "boom again") is False and j.status == "failed"


def test_cancel_and_lease_reclaim(db):
    j, _ = queue.enqueue(db, "research", {})
    assert queue.request_cancel(db, j) == "cancelled"
    k, _ = queue.enqueue(db, "research", {})
    k = queue.claim(db, "w")
    queue.request_cancel(db, k)
    with pytest.raises(queue.JobCancelled):
        queue.cancel_checker(db, k.id)()
    m, _ = queue.enqueue(db, "report", {})
    m = queue.claim(db, "w")
    m.locked_until = utcnow() - timedelta(seconds=1)
    db.commit()
    assert queue.reclaim_expired(db) >= 1
    db.refresh(m)
    assert m.status == "queued"


def test_scheduler_enqueues_once_per_fire_and_skips_stale(db):
    created = datetime(2026, 12, 13, 15, 0)  # = 12/14 00:00 KST
    a = Automation(name="브리핑", cron="0 7 * * *", task_type="briefing", enabled=True, created_at=created)
    db.add(a)
    db.commit()
    now = datetime(2026, 12, 13, 22, 5)  # 12/14 07:05 KST → 07:00 발화 지남
    ids = tick(db, now=now, log=lambda m: None)
    assert len(ids) == 1
    job = db.get(Job, ids[0])
    assert job.dedup_key == "auto:%d:2026-12-13T22:00:00" % a.id
    assert tick(db, now=now + timedelta(minutes=1), log=lambda m: None) == []  # 중복 적재 없음
    # 워커가 사흘 꺼져 있었으면: 최신 1회만, 그것도 유예(1h) 초과면 건너뜀
    later = now + timedelta(days=3, hours=5)
    assert tick(db, now=later, log=lambda m: None) == []
    assert db.query(Job).count() == 1
    # 미구현 유형은 활성화돼 있어도 적재하지 않는다
    db.add(Automation(name="메일", cron="* * * * *", task_type="mail_calendar", enabled=True, created_at=created))
    db.commit()
    assert tick(db, now=later + timedelta(minutes=2), log=lambda m: None) == []


def test_router_falls_back_to_mock_without_keys(db, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "force_mock", False)
    r = LLMRouter(db)
    assert r.resolve("chief").provider == "mock"
    resp = r.complete(LLMRequest(system="s", messages=[{"role": "user", "content": "안녕"}]))
    assert resp.is_mock and "MOCK" in resp.text
    assert db.query(LLMCall).filter(LLMCall.provider == "mock").count() == 1


def test_router_routes_by_key_and_enforces_cost_limit(db, monkeypatch):
    from app.config import settings
    from app.llm import router as router_mod
    monkeypatch.setattr(settings, "force_mock", False)
    db.add(ApiCredential(provider="anthropic", encrypted_key=encrypt_secret("sk-ant-test-key-xxxx"), last4="xxxx"))
    db.commit()

    def fake_complete(req, model, api_key):  # noqa: ANN001
        assert api_key == "sk-ant-test-key-xxxx"
        return LLMResponse(text="ok", provider="anthropic", model=model, tokens_in=1_000_000, tokens_out=0)
    monkeypatch.setattr(router_mod.PROVIDERS["anthropic"], "complete", fake_complete)
    r = LLMRouter(db)
    route = r.resolve("chief")  # chief 1순위 openai 키 없음 → anthropic
    assert (route.provider, route.model) == ("anthropic", "claude-opus-5-5")
    resp = r.complete(LLMRequest(system="s", messages=[{"role": "user", "content": "x"}], purpose="chief"))
    assert resp.cost_usd == pytest.approx(4.0)  # Opus 5.5 입력 $4/1M
    db.add(LLMCall(provider="anthropic", model="claude-opus-5-5", purpose="chief", cost_usd=5.0))
    db.commit()
    with pytest.raises(CostLimitExceeded):
        LLMRouter(db).complete(LLMRequest(system="s", messages=[{"role": "user", "content": "x"}]))
