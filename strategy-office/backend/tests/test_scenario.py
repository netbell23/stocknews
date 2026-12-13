"""통합 테스트: 수용 시나리오 1~10 (Mock Provider + RSS 스텁, 네트워크 없음)."""
from __future__ import annotations

import io
from datetime import datetime

import docx
import pytest

from app import db as dbmod
from app.config import settings
from app.research import web
from app.research.web import FeedItem
from app.worker import process_available

from .conftest import MEETING_1, MEETING_2, make_pdf

_TODAY = datetime.utcnow().date().isoformat()
FAKE_ITEMS = [
    FeedItem(title="일본 FMV 게임 시장, 스트리머 효과로 성장", url="https://www.gamesindustry.biz/fmv-japan",
             published=_TODAY, publisher="GamesIndustry.biz"),
    FeedItem(title="Steam 인터랙티브 무비 장르 판매 증가", url="https://example-blog.tistory.com/fmv",
             published=_TODAY, publisher="tistory"),
]


@pytest.fixture()
def rss_stub(monkeypatch):
    calls = {"n": 0}

    def fake(url, limit=15, timeout=20):  # noqa: ANN001, ARG001
        calls["n"] += 1
        return list(FAKE_ITEMS)
    monkeypatch.setattr(web, "fetch_rss", fake)
    from app.jobs import handlers
    monkeypatch.setattr(handlers, "fetch_rss", fake)
    return calls


def _upload(client, path, pid):
    with open(path, "rb") as f:
        r = client.post("/api/documents", files={"file": (path.name, f, "application/pdf")},
                        data={"project_id": str(pid), "security_level": "confidential"})
    assert r.status_code == 200, r.text
    return r.json()


def test_csrf_and_auth(env):
    from fastapi.testclient import TestClient

    from app.main import app
    with TestClient(app) as c:
        assert c.post("/api/projects", json={"name": "x"}).status_code == 403  # CSRF 헤더 없음
        assert c.get("/api/projects").status_code == 401  # 로그인 필요


def test_full_scenario(client, env, rss_stub):
    # 1. FMV 프로젝트 생성
    r = client.post("/api/projects", json={"name": "FMV 일본 퍼블리싱", "template_key": "fmv",
                                           "goal": "일본 퍼블리싱 계약 체결", "security_level": "confidential"})
    pid = r.json()["id"]

    # 2~4. 회의록 PDF 2건 업로드 → 분석 → 기억 저장 → 이전 협의와 비교
    d1 = _upload(client, make_pdf(env / "1차.pdf", MEETING_1), pid)
    assert d1["parse_status"] == "ok" and d1["chunks"] >= 1 and d1["job_id"]
    assert process_available("test") == 1
    d2 = _upload(client, make_pdf(env / "2차.pdf", MEETING_2), pid)
    assert process_available("test") == 1
    doc2 = client.get(f"/api/documents/{d2['id']}").json()
    assert doc2["analysis_status"] == "done"
    a = doc2["analysis_json"]
    assert a["meeting_date"] == "2026-12-08" and a["_meta"]["mock"] is True
    cmp = a["comparison"]
    assert cmp["previous_document_id"] == d1["id"]
    assert cmp["changed"] or cmp["new"]
    assert cmp["agreed_vs_proposed"]["agreed"] and cmp["agreed_vs_proposed"]["proposed"]

    mems = client.get("/api/memories", params={"project_id": pid}).json()
    types = {m["type"] for m in mems["items"]}
    assert {"document", "decision"} <= types
    consult = [m for m in mems["items"] if m["title"] == "파트너 협의 변경 이력"]
    assert consult and "2차" in consult[0]["content"]
    hits = client.get("/api/search", params={"q": "미니멈 개런티 조정", "project_id": pid}).json()
    assert hits and any(h["source_type"] == "document" for h in hits)

    # 5. 웹 리서치(출처 저장)
    j = client.post("/api/research", json={"query": "일본 FMV 게임 시장", "project_id": pid}).json()
    assert process_available("test") == 1
    job = client.get(f"/api/jobs/{j['job_id']}").json()
    assert job["status"] == "succeeded", job
    srcs = client.get("/api/sources", params={"project_id": pid}).json()
    assert {s["reliability"] for s in srcs} == {"high", "low"}
    assert all(s["collected_at"] and s["published_at"] for s in srcs)

    # 6~7. 근거·출처 포함 보고서 → DOCX 다운로드
    j = client.post("/api/reports", json={"topic": "FMV 일본 퍼블리싱 계약 전략", "project_id": pid}).json()
    assert process_available("test") == 1
    job = client.get(f"/api/jobs/{j['job_id']}").json()
    assert job["status"] == "succeeded", job
    rep = client.get(f"/api/reports/{job['result']['report_id']}").json()
    assert "## 출처" in rep["content_md"] and "Executive Summary" in rep["content_md"]
    dl = client.get(f"/api/documents/{rep['docx']['id']}/download")
    assert dl.status_code == 200
    d = docx.Document(io.BytesIO(dl.content))
    text = "\n".join(p.text for p in d.paragraphs)
    assert "Executive Summary" in text and "출처" in text and "MOCK" in text

    # 8. 후속 업무 등록(승인 센터 경유)
    aps = client.get("/api/approvals").json()
    assert aps and all(x["kind"] == "create_tasks" for x in aps)
    rep_ap = next(x for x in aps if x["payload"]["source_type"] == "report")
    r = client.post(f"/api/approvals/{rep_ap['id']}/approve", json={})
    assert r.json()["status"] == "executed"
    tasks = client.get("/api/tasks", params={"project_id": pid}).json()
    assert len(tasks) == len(rep_ap["payload"]["tasks"])
    assert all(t["source_type"] == "report" and t["created_by"] == "ai" for t in tasks)
    proj = client.get(f"/api/projects/{pid}").json()
    assert proj["progress_pct"] == 0 and proj["basis"]  # 근거 있는 진행률(완료 0)
    t0 = tasks[0]["id"]
    client.patch(f"/api/tasks/{t0}", json={"status": "done", "evidence_type": "document",
                                           "evidence_id": str(d2["id"]), "note": "계약서 초안 수령"})
    ev = client.get(f"/api/tasks/{t0}/events").json()
    assert ev[-1]["to_status"] == "done" and ev[-1]["evidence_id"] == str(d2["id"])

    # 9. 재시작 후에도 유지 (엔진 재생성 = 프로세스 재시작과 동일한 DB 재오픈)
    dbmod.init_engine(settings.database_url)
    assert client.get(f"/api/projects/{pid}").json()["name"] == "FMV 일본 퍼블리싱"
    assert len(client.get("/api/tasks", params={"project_id": pid}).json()) == len(tasks)

    # 10. 정기 브리핑 실행·기록 + 중복 보고 최소화
    autos = client.get("/api/automations").json()
    brief = next(x for x in autos if x["task_type"] == "briefing")
    assert brief["enabled"] is False  # 기본 비활성(비용 발생 → 사용자 결정)
    j = client.post(f"/api/automations/{brief['id']}/run").json()
    assert process_available("test") == 1
    job = client.get(f"/api/jobs/{j['job_id']}").json()
    assert job["status"] == "succeeded" and job["result"]["new_items"] == 2, job
    assert any("시작" in lg["message"] for lg in job["logs"])
    j2 = client.post(f"/api/automations/{brief['id']}/run").json()
    process_available("test")
    job2 = client.get(f"/api/jobs/{j2['job_id']}").json()
    assert job2["result"]["llm_skipped"] is True  # 같은 기사면 LLM 호출 없이 '변동 없음'
    dash = client.get("/api/dashboard").json()
    assert dash["briefing"] and dash["projects"]

    # 미구현 자동화는 활성화 불가
    mail = next(x for x in autos if x["task_type"] == "mail_calendar")
    assert client.patch(f"/api/automations/{mail['id']}", json={"enabled": True}).status_code == 400


def test_nl_automation_and_cancel(client, rss_stub):
    p = client.post("/api/automations/parse", json={"nl_text": "매주 금요일 오후 5시 경쟁사 뉴스 감지: 넷마블, 크래프톤"}).json()
    assert p["cron"] == "0 17 * * fri" and p["task_type"] == "watch_news" and p["queries"] == ["넷마블", "크래프톤"]
    a = client.post("/api/automations", json={"nl_text": "매주 금요일 오후 5시 경쟁사 뉴스 감지: 넷마블, 크래프톤",
                                              "enabled": True}).json()
    assert a["enabled"] and a["next_fire_at"]
    j = client.post(f"/api/automations/{a['id']}/run").json()
    assert client.post(f"/api/jobs/{j['job_id']}/cancel").json()["status"] == "cancelled"
    assert process_available("test") == 0


def test_plan_and_execute(client, rss_stub):
    pid = client.post("/api/projects", json={"name": "AI 캐릭터"}).json()["id"]
    run = client.post("/api/runs/plan", json={"request": "AI 캐릭터 플랫폼 경쟁사 조사 후 전략 정리", "project_id": pid}).json()
    assert run["status"] == "awaiting_approval" and len(run["plan_json"]["steps"]) == 2 and run["mock"]
    r = client.post(f"/api/runs/{run['id']}/execute").json()
    assert process_available("test") == 1
    done = client.get(f"/api/runs/{run['id']}").json()
    assert done["status"] == "succeeded", done.get("error")
    assert all(s["status"] == "done" for s in done["plan_json"]["steps"])
    assert any(c["kind"] == "research" for c in done["children"])


def test_chat_uses_memory_context(client):
    client.post("/api/memories", json={"type": "decision", "title": "대만 퍼블리셔 선정",
                                       "content": "대만은 Formosa Games와 우선협상하기로 결정"})
    r = client.post("/api/chat", json={"message": "대만 퍼블리셔 관련 결정이 뭐였지?"}).json()
    assert r["meta"]["mock"] is True
    assert any("대만" in s["title"] for s in r["meta"]["sources"])
    msgs = client.get(f"/api/conversations/{r['conversation_id']}/messages").json()
    assert [m["role"] for m in msgs] == ["user", "assistant"]
