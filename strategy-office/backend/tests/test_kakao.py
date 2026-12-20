"""카카오톡 연동: 메시지 분할, 대화 파싱, 토큰·발송(HTTP 스텁), 알림 디스패치, 명령, 자동 백업."""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta

import pytest

from app import appsettings
from app.messaging import chatlog, commands, dispatch, kakao
from app.models import ApiCredential, Approval, Notification, Task


# ---------------- HTTP 스텁 ----------------
class Resp:
    def __init__(self, status: int, body: dict):
        self.status_code, self._body = status, body
        self.headers = {"content-type": "application/json"}
        self.text = json.dumps(body, ensure_ascii=False)

    def json(self):
        return self._body


class FakeKakao:
    """kauth/kapi 를 흉내 낸다. memo_status 로 다음 발송 응답을 바꿀 수 있다."""

    def __init__(self):
        self.memos: list[str] = []
        self.token_calls: list[dict] = []
        self.memo_status = [200]
        self.n = 0

    def post(self, url, data=None, headers=None, timeout=None):  # noqa: ANN001
        if url == kakao.TOKEN_URL:
            self.token_calls.append(dict(data))
            self.n += 1
            body = {"access_token": f"acc-{self.n}", "expires_in": 21599, "token_type": "bearer"}
            if data["grant_type"] == "authorization_code":
                if data["code"] != "GOOD":
                    return Resp(400, {"error": "invalid_grant", "error_description": "authorization code not found"})
                body.update(refresh_token="ref-1", refresh_token_expires_in=5183999, scope="talk_message")
            return Resp(200, body)
        if url == kakao.MEMO_URL:
            st = self.memo_status.pop(0) if len(self.memo_status) > 1 else self.memo_status[0]
            if st != 200:
                return Resp(st, {"code": -401 if st == 401 else -1, "msg": "fail"})
            self.memos.append(json.loads(data["template_object"])["text"])
            return Resp(200, {"result_code": 0})
        raise AssertionError(url)


@pytest.fixture()
def fk(monkeypatch, env):
    for k in ("KAKAO_REST_API_KEY", "KAKAO_CLIENT_SECRET"):
        monkeypatch.delenv(k, raising=False)
    f = FakeKakao()
    monkeypatch.setattr(kakao.httpx, "post", f.post)
    return f


def connect(db) -> None:  # noqa: ANN001
    kakao.set_app_keys(db, "rest-key-0123456789", "secret-x")
    kakao.connect(db, "http://localhost/?code=GOOD")


# ---------------- 순수 함수 ----------------
def test_split_message():
    assert kakao.split_message("짧은 글") == ["짧은 글"]
    text = "\n".join(f"{i}번째 줄 " + "가" * 50 for i in range(20))
    parts = kakao.split_message(text, 200, 4)
    assert len(parts) == 4 and all(len(p) <= 200 for p in parts)
    assert "이하 생략" in parts[-1]
    one_line = "나" * 450  # 줄바꿈 없는 긴 글도 자른다
    assert all(len(p) <= 200 for p in kakao.split_message(one_line, 200, 9))


def test_chatlog_parse_and_new_commands():
    raw = ("[이승종] [오후 3:15] 메모: 내일 회의\n"
           "[이승종] [오후 3:16] /비서 FMV 일정 정리\n두 번째 줄\n"
           "2026년 12월 20일 일요일\n"
           "[이승종] [오후 3:17] 🤖 답장입니다\n"
           "[다른사람] [오후 3:18] /승인 3\n")
    lines = chatlog.parse(raw)
    assert [c.name for c in lines] == ["이승종", "이승종", "이승종", "다른사람"]
    assert lines[1].text == "/비서 FMV 일정 정리\n두 번째 줄"  # 날짜 구분선은 붙지 않는다
    cmds = chatlog.new_commands(lines, set(), sender="이승종")
    assert [c.text.split("\n")[0] for c in cmds] == ["/비서 FMV 일정 정리"]  # 답장·남의 메시지 제외
    assert chatlog.new_commands(lines, {cmds[0].sig}, sender="이승종") == []
    # 날짜선이 뒤에 붙어도 서명은 같다
    again = chatlog.parse(raw.replace("2026년 12월 20일 일요일\n", ""))
    assert again[1].sig == lines[1].sig


# ---------------- 토큰·발송 ----------------
def test_connect_stores_encrypted_and_sends(db, fk):
    with pytest.raises(kakao.KakaoError):
        kakao.authorize_url(db)  # 앱 키 없음
    kakao.set_app_keys(db, "rest-key-0123456789", "secret-x")
    assert "scope=talk_message" in kakao.authorize_url(db)
    with pytest.raises(kakao.KakaoError):
        kakao.connect(db, "http://localhost/?code=BAD")
    st = kakao.connect(db, "http://localhost/?code=GOOD")
    assert st["connected"] and fk.token_calls[-1]["client_secret"] == "secret-x"
    row = db.get(ApiCredential, "kakao")
    assert "ref-1" not in row.encrypted_key and "acc-1" not in row.encrypted_key  # 평문 저장 안 함

    appsettings.put(db, "kakao", {**appsettings.get(db, "kakao"), "daily_limit": 5})
    assert kakao.send_text(db, "안녕하세요", "/approvals") == 1
    assert fk.memos == ["안녕하세요"] and kakao.sent_today(db) == 1

    fk.memo_status = [401, 200]  # 만료 → 갱신 후 재시도
    assert kakao.send_text(db, "두번째") == 1
    assert fk.token_calls[-1]["grant_type"] == "refresh_token"

    long = "\n".join("가" * 150 for _ in range(6))
    with pytest.raises(kakao.KakaoError) as ei:  # 2 + 4 > 5
        kakao.send_text(db, long)
    assert ei.value.quota


def test_access_token_refresh_when_near_expiry(db, fk):
    connect(db)
    d = kakao._load(db)
    d["access_expires_at"] = (datetime.utcnow() + timedelta(minutes=3)).isoformat()
    kakao._save(db, d)
    assert kakao.access_token(db) == "acc-2"


# ---------------- 디스패치 ----------------
def enable(db, **events) -> None:  # noqa: ANN001
    cfg = appsettings.get(db, "kakao")
    cfg["enabled"] = True
    cfg["events"].update(events)
    appsettings.put(db, "kakao", cfg)


def test_dispatch_flow(db, fk):
    connect(db)
    db.add(Notification(title="옛 알림", link="/chief"))
    db.commit()
    assert dispatch.dispatch(db) == 0  # 꺼져 있음
    enable(db)
    assert dispatch.dispatch(db) == 0  # 켠 직후: 과거분은 보내지 않음
    assert fk.memos == []

    db.add(Notification(title="보고서 생성 완료: 일본 전략", body="근거 미확인 0건", link="/reports?id=1"))
    db.add(Notification(title="문서 분석 완료: a.pdf", link="/documents?id=1"))  # analysis 는 기본 꺼짐
    db.add(Approval(kind="create_tasks", title="후속 업무 3건 등록", payload={}, project_id=1))
    db.add(Approval(kind="external_action", title="외부 영향 작업: 메일 발송", payload={}, impact="external"))
    db.commit()
    assert dispatch.dispatch(db) == 3
    assert fk.memos[0].startswith("🤖 보고서 생성 완료")
    assert any("/승인" in m for m in fk.memos) and any("웹 승인 센터" in m for m in fk.memos)
    assert dispatch.dispatch(db) == 0  # 중복 발송 없음

    for i in range(5):  # 몰리면 1통
        db.add(Notification(title=f"작업 완료 {i}", link="/chief"))
    db.commit()
    before = len(fk.memos)
    assert dispatch.dispatch(db) == 1
    assert "새 알림 5건" in fk.memos[before]


def test_dispatch_auth_failure_pauses(db, fk):
    connect(db)
    enable(db)
    dispatch.dispatch(db)
    db.add(Notification(title="작업 완료", link="/chief"))
    db.commit()
    fk.memo_status = [401]
    fk.post_token = None
    orig = fk.post

    def no_refresh(url, data=None, headers=None, timeout=None):  # noqa: ANN001
        if url == kakao.TOKEN_URL and data["grant_type"] == "refresh_token":
            return Resp(401, {"error": "invalid_grant"})
        return orig(url, data, headers, timeout)
    kakao.httpx.post = no_refresh
    assert dispatch.dispatch(db) == 0
    st = appsettings.get_all(db)[dispatch.STATE]
    assert st["paused_auth"]
    assert db.query(Notification).filter(Notification.title == "카카오 연결이 끊겼습니다").count() == 1


# ---------------- 명령 ----------------
def test_commands(db, fk):
    from app.seed import create_initial_workspace, ensure_seed
    ensure_seed(db)
    create_initial_workspace(db, "테스트")
    assert commands.handle(db, "그냥 메모") is None
    assert "명령" in commands.handle(db, "/도움")
    assert "모르는 명령" in commands.handle(db, "/없는명령")

    ap = Approval(kind="create_tasks", title="후속 업무 2건", project_id=1,
                  payload={"project_id": 1, "tasks": [{"title": "계약서 검토"}, {"title": "환율 분석"}]})
    ext = Approval(kind="external_action", title="외부 메일", payload={"step": {}}, impact="external")
    db.add_all([ap, ext])
    db.commit()
    lst = commands.handle(db, "/승인")
    assert f"#{ap.id}" in lst and "웹에서만" in lst
    assert "카톡으로는 승인할 수 없습니다" in commands.handle(db, f"/승인 {ext.id}")
    assert db.get(Approval, ext.id).status == "pending"
    assert "업무 2건 등록" in commands.handle(db, f"/승인 {ap.id}")
    assert db.query(Task).count() == 2
    assert "거절" in commands.handle(db, f"/거절 {ext.id} 지금은 보류")
    assert db.get(Approval, ext.id).status == "rejected"

    t = db.query(Task).first()
    t.due_date = date.today() - timedelta(days=1)
    db.commit()
    assert "지연 1건" in commands.handle(db, "/업무")
    assert "워커" in commands.handle(db, "/상태")

    ans = commands.handle(db, "/비서 FMV 협상 현황")
    assert ans.startswith("🤖") and "MOCK" in ans
    cid = appsettings.get_all(db)["state:kakao_chat"]["conversation_id"]
    commands.handle(db, "/ㅂ 이어서 질문")
    assert appsettings.get_all(db)["state:kakao_chat"]["conversation_id"] == cid  # 대화 이어감
    commands.handle(db, "/새대화")
    assert "conversation_id" not in appsettings.get_all(db)["state:kakao_chat"]

    plan = commands.handle(db, "/계획 일본 퍼블리셔 조사")
    rid = int(plan.split("#")[1].split(":")[0])
    assert f"/실행 {rid}" in plan
    assert "실행을 시작" in commands.handle(db, f"/실행 {rid}")
    assert "실행할 수 없는 상태" in commands.handle(db, f"/실행 {rid}")
    assert "브리핑을 시작" in commands.handle(db, "/브리핑")


# ---------------- 자동 백업 ----------------
def test_daily_backup(db, env):
    from app.worker import daily_backup
    early = datetime(2026, 12, 19, 16, 0)  # KST 01:00 → 아직
    assert daily_backup(db, early) is None
    at = datetime(2026, 12, 19, 19, 0)  # KST 04:00
    assert "office-" in daily_backup(db, at)
    assert daily_backup(db, at) is None  # 하루 1번


# ---------------- API ----------------
def test_kakao_api(client, fk):
    st = client.get("/api/kakao/status").json()
    assert not st["connected"] and st["redirect_uri"] == "http://localhost"
    assert client.get("/api/kakao/authorize-url").status_code == 400
    assert client.put("/api/kakao/app-keys", json={"rest_api_key": "rest-key-0123456789"}).status_code == 200
    assert "kauth.kakao.com" in client.get("/api/kakao/authorize-url").json()["url"]
    assert client.post("/api/kakao/connect", json={"redirected_url": "http://localhost/?code=BAD"}).status_code == 400
    assert client.post("/api/kakao/connect", json={"redirected_url": "http://localhost/?code=GOOD"}).json()["connected"]
    assert client.post("/api/kakao/test", json={}).json()["messages"] == 1
    assert client.delete("/api/kakao").json()["connected"] is False


def test_backup_restore_roundtrip(db, env):
    from app import cli, db as dbmod
    from app.config import settings
    from app.models import Project
    db.add(Project(name="복구 확인용"))
    db.commit()
    out = cli.backup()
    db.query(Project).delete()
    db.commit()
    db.close()
    dbmod._engine.dispose()  # 실제 복구는 API·워커를 끈 상태에서 한다
    cli.restore(str(out))
    dbmod.init_engine(settings.database_url)
    s = dbmod.SessionLocal()
    assert s.query(Project).filter(Project.name == "복구 확인용").count() == 1
    s.close()


def test_add_missing_columns(env, tmp_path):
    """구버전 DB(컬럼 누락)를 열어도 새 컬럼이 추가된다."""
    import sqlite3
    from app import db as dbmod
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE notifications (id INTEGER PRIMARY KEY, title VARCHAR(300))")
    con.commit()
    con.close()
    dbmod.init_engine(f"sqlite:///{path.as_posix()}")
    con = sqlite3.connect(path)
    cols = {r[1] for r in con.execute("PRAGMA table_info(notifications)")}
    con.close()
    assert {"level", "body", "link", "read", "created_at"} <= cols
    dbmod._engine.dispose()
