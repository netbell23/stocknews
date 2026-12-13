"""10단계 검증 시나리오를 실제 프로세스(API + 워커)로 돌린다.

    .venv\\Scripts\\python.exe scripts\\scenario.py            # 키가 있으면 실제 LLM, 없으면 Mock
    .venv\\Scripts\\python.exe scripts\\scenario.py --mock     # 강제 Mock (비용 0)

- 별도 작업공간(backend/data-demo, 포트 8811)을 쓰므로 실제 업무 DB(backend/data)는 건드리지 않는다.
- 데모 계정 비밀번호는 data-demo/DEMO_ACCOUNT.txt 에 저장된다(화면 확인용).
- 결과 요약은 data-demo/scenario-result.json 에 남는다.
"""
from __future__ import annotations

import argparse
import json
import os
import secrets
import shutil
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
from tests.conftest import MEETING_1, MEETING_2, make_pdf  # noqa: E402

PY = sys.executable
sys.stdout.reconfigure(encoding="utf-8")
RESULTS: list[dict] = []


def step(no: int, name: str, ok: bool, detail: str = "") -> None:
    RESULTS.append({"step": no, "name": name, "ok": ok, "detail": detail})
    print(f"[{'PASS' if ok else 'FAIL'}] {no:>2}. {name} — {detail}", flush=True)


class Stack:
    def __init__(self, data_dir: Path, port: int, mock: bool):
        self.data_dir, self.port, self.mock = data_dir, port, mock
        self.env = {**os.environ, "SO_DATA_DIR": str(data_dir), "PYTHONUTF8": "1"}
        if mock:
            self.env["SO_FORCE_MOCK"] = "1"
        self.api = self.worker = None

    def start_api(self) -> None:
        log = open(self.data_dir / "api.log", "ab")
        self.api = subprocess.Popen([PY, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port",
                                     str(self.port)], cwd=BACKEND, env=self.env, stdout=log, stderr=log)
        for _ in range(100):
            try:
                if httpx.get(f"http://127.0.0.1:{self.port}/api/health", timeout=1).status_code == 200:
                    return
            except httpx.HTTPError:
                pass
            time.sleep(0.3)
        raise RuntimeError("API 가 뜨지 않았습니다 (api.log 확인)")

    def stop_api(self) -> None:
        if self.api:
            self.api.terminate()
            self.api.wait(10)
            self.api = None

    def start_worker(self) -> None:
        log = open(self.data_dir / "worker.log", "ab")
        self.worker = subprocess.Popen([PY, "-m", "app.worker", "--interval", "3"], cwd=BACKEND, env=self.env,
                                       stdout=log, stderr=log)

    def stop_all(self) -> None:
        self.stop_api()
        if self.worker:
            self.worker.terminate()
            self.worker.wait(10)


def client(port: int) -> httpx.Client:
    return httpx.Client(base_url=f"http://127.0.0.1:{port}", headers={"X-SO-CSRF": "1"}, timeout=120)


def login(c: httpx.Client, data_dir: Path) -> None:
    acct = data_dir / "DEMO_ACCOUNT.txt"
    st = c.get("/api/auth/status").json()
    if st.get("needs_setup"):
        pw = secrets.token_urlsafe(12)
        r = c.post("/api/auth/setup", json={"email": "demo@strategy-office.local", "name": "데모 사용자", "password": pw})
        r.raise_for_status()
        acct.write_text(f"email: demo@strategy-office.local\npassword: {pw}\n", encoding="utf-8")
    else:
        lines = dict(l.split(": ", 1) for l in acct.read_text(encoding="utf-8").splitlines() if ": " in l)
        c.post("/api/auth/login", json={"email": lines["email"], "password": lines["password"]}).raise_for_status()


def wait_job(c: httpx.Client, jid: int, timeout: float = 600) -> dict:
    end = time.time() + timeout
    while time.time() < end:
        j = c.get(f"/api/jobs/{jid}").json()
        if j["status"] in ("succeeded", "failed", "cancelled"):
            return j
        time.sleep(2)
    raise TimeoutError(f"job {jid}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mock", action="store_true")
    ap.add_argument("--port", type=int, default=8811)
    ap.add_argument("--data-dir", default=str(BACKEND / "data-demo"))
    ap.add_argument("--keep", action="store_true", help="기존 데모 데이터를 지우지 않음")
    args = ap.parse_args()
    data_dir = Path(args.data_dir)
    if data_dir.exists() and not args.keep:
        shutil.rmtree(data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)
    stack = Stack(data_dir, args.port, args.mock)
    t0 = time.time()
    try:
        stack.start_api()
        stack.start_worker()
        c = client(args.port)
        login(c, data_dir)
        prov = {p["provider"]: p["configured"] for p in c.get("/api/settings").json()["providers"]}
        print("providers:", prov, "| force_mock:", args.mock, flush=True)

        # 1. 프로젝트 생성
        p = c.post("/api/projects", json={"name": "FMV 일본 퍼블리싱", "template_key": "fmv",
                                          "goal": "일본 퍼블리셔와 FMV 신작 퍼블리싱 계약 체결"}).json()
        pid = p["id"]
        step(1, "FMV 프로젝트 생성", bool(pid), f"project #{pid}")

        # 2. 회의록 PDF 업로드 (1차 → 2차)
        pdf1 = make_pdf(data_dir / "회의록_1차.pdf", MEETING_1)
        pdf2 = make_pdf(data_dir / "회의록_2차.pdf", MEETING_2)
        ups = []
        for f in (pdf1, pdf2):
            with open(f, "rb") as fh:
                r = c.post("/api/documents", files={"file": (f.name, fh, "application/pdf")},
                           data={"project_id": str(pid), "security_level": "confidential"})
            r.raise_for_status()
            ups.append(r.json())
            wait_job(c, ups[-1]["job_id"])  # 순서대로 분석해야 2차가 1차와 비교된다
        step(2, "회의록 PDF 업로드·파싱", all(u["parse_status"] == "ok" for u in ups),
             ", ".join(f"{u['filename']} {u['char_count']}자/{u['chunks']}청크" for u in ups))

        # 3. 분석 + 기억 저장
        d1, d2 = (c.get(f"/api/documents/{u['id']}").json() for u in ups)
        mems = c.get("/api/memories", params={"project_id": pid}).json()
        items = mems["items"] if isinstance(mems, dict) else mems
        a2 = d2.get("analysis_json") or {}
        step(3, "AI 문서 분석·프로젝트 기억 저장",
             d1["analysis_status"] == "done" and d2["analysis_status"] == "done" and len(items) > 0,
             f"기억 {len(items)}건 ({', '.join(sorted({m['type'] for m in items}))}); 2차 요약: "
             f"{(a2.get('summary') or '')[:80]}")

        # 4. 이전 협의 비교
        cmp_ = a2.get("comparison") or {}
        if not cmp_:
            cmp_ = c.post("/api/documents/compare", json={"previous_id": d1["id"], "current_id": d2["id"]}).json()
        changes = (cmp_.get("changed") or []) + (cmp_.get("new") or [])
        step(4, "이전 협의 vs 현재 협의 비교", bool(cmp_), f"변경 {len(changes)}건: " + "; ".join(
            str(x.get("item") or x.get("topic") or x)[:40] for x in changes[:4]))

        # 5. 웹 시장조사
        j = c.post("/api/research", json={"query": "일본 FMV(실사 인터랙티브) 게임 시장 동향과 주요 퍼블리셔",
                                          "project_id": pid}).json()
        job = wait_job(c, j["job_id"])
        srcs = c.get("/api/sources", params={"project_id": pid}).json()
        step(5, "웹 시장조사(출처 수집)", job["status"] == "succeeded" and len(srcs) > 0,
             f"job {job['status']}, 출처 {len(srcs)}건 (예: {srcs[0]['url'][:70] if srcs else '-'}) "
             f"{job.get('error') or ''}")

        # 6. 전략 보고서
        j = c.post("/api/reports", json={"topic": "FMV 일본 퍼블리싱 계약 협상 전략", "project_id": pid}).json()
        job = wait_job(c, j["job_id"], 900)
        rep = c.get(f"/api/reports/{job['result']['report_id']}").json() if job["status"] == "succeeded" else {}
        cj = rep.get("content_json") or {}
        nsrc = len(cj.get("sources") or [])
        step(6, "출처 포함 전략 보고서 생성", job["status"] == "succeeded" and nsrc > 0,
             f"job {job['status']}, 출처 {nsrc}건, mock={(cj.get("_meta") or {}).get("mock")} {job.get('error') or ''}")

        # 7. DOCX 다운로드
        ok7, det7 = False, "보고서 없음"
        if rep.get("docx"):
            dl = c.get(f"/api/documents/{rep['docx']['id']}/download")
            out = data_dir / "보고서.docx"
            out.write_bytes(dl.content)
            ok7 = dl.status_code == 200 and dl.content[:2] == b"PK"
            import docx  # python-docx
            heads = [p_.text for p_ in docx.Document(str(out)).paragraphs if p_.style.name.startswith("Heading")]
            det7 = f"{len(dl.content):,} bytes → {out.name}; 제목: {' / '.join(heads[:8])}"
        step(7, "Word(DOCX) 다운로드", ok7, det7)

        # 8. 후속 업무 등록 (승인 후)
        aps = [a for a in c.get("/api/approvals").json() if a["kind"] == "create_tasks" and a.get("project_id") == pid]
        for a in aps:
            c.post(f"/api/approvals/{a['id']}/approve", json={}).raise_for_status()
        tasks = c.get("/api/tasks", params={"project_id": pid}).json()
        step(8, "후속 업무 등록(승인 거쳐)", len(tasks) > 0,
             f"승인 {len(aps)}건 → 업무 {len(tasks)}건: " + "; ".join(t["title"][:30] for t in tasks[:4]))

        # 9. 재시작 후 유지
        mems1 = c.get("/api/memories", params={"project_id": pid}).json()
        before = (len(tasks), len(mems1["items"] if isinstance(mems1, dict) else mems1),
                  c.get(f"/api/projects/{pid}").json()["name"])
        stack.stop_api()
        stack.start_api()
        c = client(args.port)
        login(c, data_dir)
        mems2 = c.get("/api/memories", params={"project_id": pid}).json()
        after = (len(c.get("/api/tasks", params={"project_id": pid}).json()),
                 len(mems2["items"] if isinstance(mems2, dict) else mems2), c.get(f"/api/projects/{pid}").json()["name"])
        step(9, "서버 재시작 후 데이터 유지", before == after, f"재시작 전 {before} / 후 {after}")

        # 10. 예약 브리핑: 다음 정각 분에 발화하도록 cron 을 걸고 워커가 실행하는지 확인
        autos = c.get("/api/automations").json()
        brief = next(a for a in autos if a["task_type"] == "briefing")
        fire = (datetime.now(timezone.utc) + timedelta(minutes=1)).astimezone()
        kst = datetime.now(timezone(timedelta(hours=9))) + timedelta(minutes=1)
        cron = f"{kst.minute} {kst.hour} * * *"
        c.patch(f"/api/automations/{brief['id']}", json={"cron": cron, "enabled": True}).raise_for_status()
        print(f"   briefing cron='{cron}' (KST) — 워커 발화 대기 …", flush=True)
        job = None
        end = time.time() + 240
        while time.time() < end and not job:
            js = c.get("/api/jobs", params={"automation_id": brief["id"]}).json()
            if js and js[0]["status"] in ("succeeded", "failed"):
                job = js[0]
            time.sleep(3)
        logs = c.get(f"/api/jobs/{job['id']}").json()["logs"] if job else []
        c.patch(f"/api/automations/{brief['id']}", json={"enabled": False})  # 비용 방지: 다시 끔
        step(10, "예약 브리핑 자동 실행·로그", bool(job and job["status"] == "succeeded" and logs),
             f"job #{job['id'] if job else '-'} {job['status'] if job else 'timeout'}, 로그 {len(logs)}줄: "
             + " | ".join(l["message"][:50] for l in logs[:3]) + f" (fire≈{fire:%H:%M})")

        usage = c.get("/api/usage").json()
        print(f"\n비용: 오늘 ${usage['today_usd']:.4f} — " + ", ".join(
            f"{m['provider']}/{m['model']} {m['calls']}회 ${m['cost_usd']:.4f}" for m in usage["by_model"]))
        out = {"finished_at": datetime.now().isoformat(), "seconds": round(time.time() - t0), "providers": prov,
               "force_mock": args.mock, "steps": RESULTS, "usage": usage}
        (data_dir / "scenario-result.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    finally:
        stack.stop_all()
    passed = sum(r["ok"] for r in RESULTS)
    print(f"\n{passed}/10 통과 · {round(time.time() - t0)}초")
    return 0 if passed == 10 else 1


if __name__ == "__main__":
    sys.exit(main())
