"""자동화·잡·설정·대시보드·알림·감사."""
from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import appsettings, features
from ..agents.prompts import AGENTS
from ..audit import audit
from ..config import settings as env
from ..db import get_db
from ..jobs import nlcron, queue
from ..jobs.handlers import IMPLEMENTED_AUTOMATIONS
from ..jobs.scheduler import next_fire
from ..llm.base import LLMRequest
from ..llm.router import LLMRouter, extract_json, provider_status, usage_summary
from ..models import (AgentRun, ApiCredential, Approval, AuditLog, Automation, Job, JobLog, Memory, Milestone,
                      Notification, Project, Report, Source, Task, User)
from ..security import encrypt_secret
from .deps import current_user, to_dict
from .projects import progress

router = APIRouter(prefix="/api", tags=["ops"])


# ---------------- 자동화 ----------------
class AutomationIn(BaseModel):
    nl_text: str
    name: str | None = None
    cron: str | None = None
    task_type: str | None = None
    queries: list[str] | None = None
    cost_limit_usd: float = 0.5
    enabled: bool = False


class AutomationPatch(BaseModel):
    name: str | None = None
    cron: str | None = None
    enabled: bool | None = None
    cost_limit_usd: float | None = None
    queries: list[str] | None = None


def _auto_dict(a: Automation) -> dict:
    d = to_dict(a, {"last_digest"})
    d["schedule_text"] = nlcron.describe(a.cron)
    d["implemented"] = a.task_type in IMPLEMENTED_AUTOMATIONS
    return d


@router.get("/automations")
def list_automations(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return [_auto_dict(a) for a in db.query(Automation).order_by(Automation.id).all()]


@router.post("/automations/parse")
def parse_automation(body: AutomationIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    """자연어 → 제안(저장하지 않음). 규칙 해석이 안 되면 LLM 보조."""
    cron = nlcron.parse_schedule(body.nl_text)
    task_type = nlcron.guess_task_type(body.nl_text)
    queries = nlcron.extract_queries(body.nl_text) if task_type == "watch_news" else []
    method = "rule"
    if cron is None:
        try:
            resp = LLMRouter(db).complete(LLMRequest(
                system="자연어 일정 표현을 APScheduler crontab(분 시 일 월 요일, 요일은 mon..sun 이름)으로 바꾼다. "
                       'JSON {"cron": "...", "task_type": "briefing|watch_news|eod_review|weekly_review|monthly_review"} 만 출력.',
                messages=[{"role": "user", "content": body.nl_text}], purpose="light", max_tokens=300, json_mode=True,
                task="nlcron"))
            data = extract_json(resp.text)
            cron, task_type, method = data.get("cron"), data.get("task_type", task_type), f"llm:{resp.provider}"
        except Exception:  # noqa: BLE001
            cron = None
    valid = bool(cron) and nlcron.validate_cron(cron)
    return {"cron": cron if valid else None, "valid": valid, "task_type": task_type, "queries": queries,
            "schedule_text": nlcron.describe(cron) if valid else None, "method": method,
            "implemented": task_type in IMPLEMENTED_AUTOMATIONS,
            "timezone": env.timezone}


@router.post("/automations")
def create_automation(body: AutomationIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    parsed = parse_automation(body, db, user)
    cron = body.cron or parsed["cron"]
    if not cron or not nlcron.validate_cron(cron):
        raise HTTPException(400, "일정을 해석하지 못했습니다. 예: '매일 오전 7시', '매주 월요일 9시', '매월 1일 8시'")
    tt = body.task_type or parsed["task_type"]
    if body.enabled and tt not in IMPLEMENTED_AUTOMATIONS:
        raise HTTPException(400, f"'{tt}' 작업은 아직 구현되지 않아 활성화할 수 없습니다")
    a = Automation(name=body.name or body.nl_text[:100], nl_text=body.nl_text, cron=cron, task_type=tt,
                   params={"queries": body.queries if body.queries is not None else parsed["queries"]},
                   enabled=body.enabled, cost_limit_usd=body.cost_limit_usd,
                   implemented=tt in IMPLEMENTED_AUTOMATIONS)
    db.add(a)
    db.commit()
    a.next_fire_at = next_fire(a, datetime.utcnow())
    db.commit()
    audit(db, user.email, "automation.create", "automation", a.id, {"cron": cron, "type": tt})
    return _auto_dict(a)


@router.patch("/automations/{aid}")
def patch_automation(aid: int, body: AutomationPatch, db: Session = Depends(get_db), user: User = Depends(current_user)):
    a = db.get(Automation, aid)
    if not a:
        raise HTTPException(404)
    if body.enabled and a.task_type not in IMPLEMENTED_AUTOMATIONS:
        raise HTTPException(400, "미구현 작업은 활성화할 수 없습니다 (Phase 2)")
    if body.cron is not None:
        if not nlcron.validate_cron(body.cron):
            raise HTTPException(400, "cron 형식 오류")
        a.cron = body.cron
    if body.enabled is not None:
        if body.enabled and not a.enabled:
            a.last_fire_at = datetime.utcnow()  # 활성화 이전 발화는 소급 실행하지 않음
        a.enabled = body.enabled
    if body.name is not None:
        a.name = body.name
    if body.cost_limit_usd is not None:
        a.cost_limit_usd = body.cost_limit_usd
    if body.queries is not None:
        a.params = {**(a.params or {}), "queries": body.queries}
    a.next_fire_at = next_fire(a, datetime.utcnow())
    db.commit()
    audit(db, user.email, "automation.update", "automation", aid, body.model_dump(exclude_none=True))
    return _auto_dict(a)


@router.delete("/automations/{aid}")
def delete_automation(aid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    a = db.get(Automation, aid)
    if not a:
        raise HTTPException(404)
    db.delete(a)
    db.commit()
    audit(db, user.email, "automation.delete", "automation", aid)
    return {"ok": True}


@router.post("/automations/{aid}/run")
def run_now(aid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    a = db.get(Automation, aid)
    if not a:
        raise HTTPException(404)
    if a.task_type not in IMPLEMENTED_AUTOMATIONS:
        raise HTTPException(400, "미구현 작업입니다 (Phase 2)")
    job, _ = queue.enqueue(db, a.task_type, {}, title=f"[수동] {a.name}", automation_id=a.id,
                           project_id=a.project_id)
    audit(db, user.email, "automation.run_now", "automation", aid)
    return {"job_id": job.id}


# ---------------- 잡 ----------------
@router.get("/jobs")
def list_jobs(status: str | None = None, automation_id: int | None = None, limit: int = 50,
              db: Session = Depends(get_db), _: User = Depends(current_user)):
    q = db.query(Job)
    if status:
        q = q.filter(Job.status.in_(status.split(",")))
    if automation_id:
        q = q.filter(Job.automation_id == automation_id)
    return [to_dict(j) for j in q.order_by(Job.id.desc()).limit(min(limit, 200)).all()]


@router.get("/jobs/{jid}")
def get_job(jid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    j = db.get(Job, jid)
    if not j:
        raise HTTPException(404)
    return {**to_dict(j), "logs": [to_dict(x) for x in db.query(JobLog).filter(JobLog.job_id == jid)
                                   .order_by(JobLog.id).all()]}


@router.post("/jobs/{jid}/cancel")
def cancel_job(jid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    j = db.get(Job, jid)
    if not j:
        raise HTTPException(404)
    st = queue.request_cancel(db, j)
    queue.log(db, jid, f"취소 요청 by {user.email}", "warn")
    return {"status": st, "cancel_requested": True}


# ---------------- 설정 ----------------
class SettingsIn(BaseModel):
    routing: dict | None = None
    effort: dict | None = None
    cost: dict | None = None
    security: dict | None = None
    research: dict | None = None
    embedding: dict | None = None
    ui: dict | None = None
    kakao: dict | None = None
    backup: dict | None = None


class KeyIn(BaseModel):
    api_key: str


@router.get("/settings")
def get_settings(db: Session = Depends(get_db), _: User = Depends(current_user)):
    cfg = {k: v for k, v in appsettings.get_all(db).items() if not k.startswith("state:")}
    return {"settings": cfg, "providers": provider_status(db), "force_mock": env.force_mock,
            "timezone": env.timezone, "agents": AGENTS}


@router.put("/settings")
def put_settings(body: SettingsIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    changes = body.model_dump(exclude_none=True)
    for k, v in changes.items():
        appsettings.put(db, k, v)
    audit(db, user.email, "settings.update", detail={"keys": list(changes)})
    return get_settings(db, user)


@router.put("/settings/keys/{provider}")
def put_key(provider: str, body: KeyIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if provider not in appsettings.PROVIDERS:
        raise HTTPException(400)
    k = body.api_key.strip()
    if len(k) < 10:
        raise HTTPException(400, "키 형식이 올바르지 않습니다")
    row = db.get(ApiCredential, provider)
    if row is None:
        db.add(ApiCredential(provider=provider, encrypted_key=encrypt_secret(k), last4=k[-4:]))
    else:
        row.encrypted_key, row.last4 = encrypt_secret(k), k[-4:]
    db.commit()
    audit(db, user.email, "settings.api_key_set", "provider", provider, {"last4": k[-4:]})
    return provider_status(db)


@router.delete("/settings/keys/{provider}")
def delete_key(provider: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    db.query(ApiCredential).filter(ApiCredential.provider == provider).delete()
    db.commit()
    audit(db, user.email, "settings.api_key_delete", "provider", provider)
    return provider_status(db)


@router.post("/settings/providers/{provider}/test")
def test_provider(provider: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """아주 짧은 실제 호출로 키를 확인한다(비용 극소)."""
    from ..llm.router import PROVIDERS
    from ..llm import pricing
    key, _ = appsettings.api_key(db, provider)
    if not key:
        raise HTTPException(400, "키가 없습니다")
    model = {"anthropic": "claude-haiku-5-5", "openai": "gpt-5-mini", "gemini": "gemini-2.5-flash"}[provider]
    try:
        resp = PROVIDERS[provider].complete(LLMRequest(system="Reply with OK.", messages=[
            {"role": "user", "content": "ping"}], max_tokens=20), model, key)
    except Exception as e:  # noqa: BLE001
        audit(db, user.email, "settings.provider_test", "provider", provider, {"ok": False})
        return {"ok": False, "error": str(e)}
    audit(db, user.email, "settings.provider_test", "provider", provider, {"ok": True})
    return {"ok": True, "model": model, "latency_ms": resp.latency_ms, "reply": resp.text[:50],
            "cost_usd": pricing.cost(model, resp.tokens_in, resp.tokens_out)}


@router.get("/usage")
def usage(days: int = 30, db: Session = Depends(get_db), _: User = Depends(current_user)):
    cfg = appsettings.get(db, "cost")
    return {**usage_summary(db, days), "limits": cfg}


@router.get("/features")
def get_features(_: User = Depends(current_user)):
    return features.as_list()


@router.get("/audit")
def audit_logs(limit: int = 100, db: Session = Depends(get_db), _: User = Depends(current_user)):
    return [to_dict(a) for a in db.query(AuditLog).order_by(AuditLog.id.desc()).limit(min(limit, 500)).all()]


# ---------------- 알림 ----------------
@router.get("/notifications")
def notifications(db: Session = Depends(get_db), _: User = Depends(current_user)):
    rows = db.query(Notification).order_by(Notification.id.desc()).limit(50).all()
    return {"items": [to_dict(n) for n in rows],
            "unread": db.query(Notification).filter(Notification.read.is_(False)).count()}


@router.post("/notifications/read")
def mark_read(db: Session = Depends(get_db), _: User = Depends(current_user)):
    db.query(Notification).filter(Notification.read.is_(False)).update({"read": True})
    db.commit()
    return {"ok": True}


# ---------------- 대시보드 ----------------
@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db), _: User = Depends(current_user)):
    tz = ZoneInfo(env.timezone)
    today = datetime.now(tz).date()
    briefing = db.query(Report).filter(Report.kind == "briefing").order_by(Report.id.desc()).first()
    approvals = db.query(Approval).filter(Approval.status == "pending").order_by(Approval.id.desc()).limit(8).all()
    prio = {"high": 0, "medium": 1, "low": 2}
    open_tasks = db.query(Task).filter(Task.status.in_(["todo", "doing", "blocked"])).all()
    open_tasks.sort(key=lambda t: (t.due_date is None, t.due_date or today, prio.get(t.priority, 1)))
    projects = []
    for p in db.query(Project).filter(Project.status == "active").order_by(Project.id).all():
        d = {"id": p.id, "name": p.name, "priority": p.priority, "is_demo": p.is_demo, **progress(db, p.id)}
        d["open_tasks"] = sum(1 for t in open_tasks if t.project_id == p.id)
        projects.append(d)
    running = db.query(Job).filter(Job.status.in_(["queued", "running"])).order_by(Job.id.desc()).limit(10).all()
    recent_runs = db.query(AgentRun).order_by(AgentRun.id.desc()).limit(8).all()
    opportunities = []
    for r in db.query(Report).filter(Report.kind.in_(["briefing", "strategy"])).order_by(Report.id.desc()).limit(5):
        cj = r.content_json or {}
        for o in (cj.get("opportunities") or [])[:3]:
            opportunities.append({"text": o, "report_id": r.id, "report_title": r.title,
                                  "mock": (cj.get("_meta") or {}).get("mock", False)})
    news = db.query(Source).order_by(Source.id.desc()).limit(10).all()
    horizon = today + timedelta(days=14)
    upcoming = [{"date": t.due_date.isoformat(), "title": t.title, "type": "업무 마감", "project_id": t.project_id}
                for t in open_tasks if t.due_date and t.due_date <= horizon]
    upcoming += [{"date": m.due_date.isoformat(), "title": m.title, "type": "마일스톤", "project_id": m.project_id}
                 for m in db.query(Milestone).filter(Milestone.due_date.isnot(None), Milestone.due_date <= horizon,
                                                     Milestone.due_date >= today).all()]
    upcoming.sort(key=lambda x: x["date"])
    hb = appsettings.get(db, "state:worker_heartbeat")
    worker_alive = False
    if hb and hb.get("at"):
        worker_alive = datetime.utcnow() - datetime.fromisoformat(hb["at"]) < timedelta(minutes=2)
    return {
        "today": today.isoformat(),
        "briefing": {**to_dict(briefing, {"content_json"}),
                     "headline": (briefing.content_json or {}).get("headline"),
                     "mock": ((briefing.content_json or {}).get("_meta") or {}).get("mock", False)} if briefing else None,
        "decisions": [to_dict(a) for a in approvals],
        "priorities": [to_dict(t) for t in open_tasks[:10]],
        "overdue": sum(1 for t in open_tasks if t.due_date and t.due_date < today),
        "projects": projects,
        "agents": {"running_jobs": [to_dict(j) for j in running],
                   "recent_runs": [{**to_dict(r, {"plan_json", "output_json", "output", "input"}),
                                    "mock": any(p.startswith("mock") for p in (r.providers or []))}
                                   for r in recent_runs],
                   "worker_alive": worker_alive, "worker_heartbeat": hb},
        "opportunities": opportunities[:6],
        "news": [to_dict(s) for s in news],
        "upcoming": upcoming[:12],
        "calendar_connected": False,
        "memory_count": db.query(Memory).filter(Memory.status == "active").count(),
        "usage": usage_summary(db, 30),
    }
