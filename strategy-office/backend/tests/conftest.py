from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import db as dbmod  # noqa: E402
from app.config import settings  # noqa: E402
from app.security import reset_crypto_cache  # noqa: E402

FONT = Path("C:/Windows/Fonts/malgun.ttf")

MEETING_1 = """FMV 일본 퍼블리싱 1차 회의록
일시: 2026-11-10
참석: 스토리타코 CSO, Sakura Interactive 사업개발팀
1. 매출 분배는 개발사 70 : 퍼블리셔 30으로 합의했다.
2. Sakura Interactive는 미니멈 개런티(MG) 3억원을 제안했다.
3. 일본 출시 시점은 2027년 2분기를 목표로 추가 검토가 필요하다.
4. 현지화 비용은 퍼블리셔가 전액 부담하는 안을 제안했다.
리스크: 일본 FMV 장르 수요 검증 데이터가 부족하다는 우려가 있다.
"""

MEETING_2 = """FMV 일본 퍼블리싱 2차 회의록
일시: 2026-12-08
참석: 스토리타코 CSO, Sakura Interactive 사업개발팀, 법무팀
1. 매출 분배 70 : 30 조건은 그대로 유지하기로 합의했다.
2. 미니멈 개런티(MG)는 2.5억원으로 조정하는 데 합의했다.
3. 일본 출시일을 2027-06-30으로 확정하기로 결정했다.
4. 현지화 비용은 양사가 50:50으로 분담하는 안을 Sakura가 제안했다.
5. Steam 아시아 동시 출시를 새로 제안했으며 추후 검토한다.
액션: 법무팀이 계약서 초안을 2026-12-20까지 송부할 것.
리스크: 엔화 약세로 MG 실질 가치가 줄어들 위험이 있다.
"""


def make_pdf(path: Path, text: str) -> Path:
    from fpdf import FPDF
    pdf = FPDF()
    pdf.add_page()
    pdf.add_font("malgun", "", str(FONT))
    pdf.set_font("malgun", size=11)
    for line in text.splitlines():
        pdf.multi_cell(0, 7, line or " ", new_x="LMARGIN", new_y="NEXT")
    pdf.output(str(path))
    return path


@pytest.fixture()
def env(tmp_path, monkeypatch):
    for k in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    monkeypatch.setattr(settings, "database_url", f"sqlite:///{(tmp_path / 'data' / 'office.db').as_posix()}")
    monkeypatch.setattr(settings, "force_mock", True)
    monkeypatch.setattr(settings, "master_key", "")
    settings.ensure_dirs()
    reset_crypto_cache()
    dbmod.init_engine(settings.database_url)
    yield tmp_path
    reset_crypto_cache()


@pytest.fixture()
def db(env):
    s = dbmod.SessionLocal()
    yield s
    s.close()


@pytest.fixture()
def client(env):
    from fastapi.testclient import TestClient

    from app.main import app
    with TestClient(app, headers={"X-SO-CSRF": "1"}) as c:
        r = c.post("/api/auth/setup", json={"email": "cso@storytaco.test", "name": "테스트CSO",
                                            "password": "test-password-123"})
        assert r.status_code == 200, r.text
        yield c
