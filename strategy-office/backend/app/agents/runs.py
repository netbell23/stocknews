"""에이전트 실행 이력 헬퍼."""
from __future__ import annotations

from sqlalchemy.orm import Session

from ..db import utcnow
from ..llm.base import LLMResponse
from ..models import AgentRun


def start(db: Session, kind: str, agent: str, title: str, input_text: str = "", project_id: int | None = None,
          status: str = "running", parent_run_id: int | None = None) -> AgentRun:
    r = AgentRun(kind=kind, agent=agent, title=title[:300], input=input_text, project_id=project_id, status=status,
                 parent_run_id=parent_run_id, providers=[])
    db.add(r)
    db.commit()
    return r


def account(db: Session, run: AgentRun, resp: LLMResponse) -> None:
    run.cost_usd = round((run.cost_usd or 0) + resp.cost_usd, 6)
    run.tokens_in = (run.tokens_in or 0) + resp.tokens_in
    run.tokens_out = (run.tokens_out or 0) + resp.tokens_out
    tag = f"{resp.provider}:{resp.model}"
    if tag not in (run.providers or []):
        run.providers = [*(run.providers or []), tag]
    db.commit()


def finish(db: Session, run: AgentRun, status: str = "succeeded", output: str | None = None,
           output_json: dict | None = None, error: str | None = None) -> AgentRun:
    run.status = status
    if output is not None:
        run.output = output
    if output_json is not None:
        run.output_json = output_json
    run.error = error
    run.finished_at = utcnow()
    db.commit()
    return run


def is_mock(run: AgentRun) -> bool:
    return any(p.startswith("mock") for p in (run.providers or []))
