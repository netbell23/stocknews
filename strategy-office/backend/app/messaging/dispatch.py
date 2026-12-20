"""앱 알림·승인 요청을 카카오톡으로 내보낸다 (워커 루프에서 주기 호출).

- 켠 시점 이후의 새 알림만 보낸다(과거분 몰아 보내지 않음).
- 한 번에 여러 건이면 1통으로 묶어 메시지 수를 줄인다.
- 발송 실패는 5분 뒤 재시도, 인증 실패는 재연결 전까지 멈추고 앱 알림을 1회 남긴다.
"""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import appsettings
from ..audit import notify
from ..models import Approval, Notification
from . import kakao

STATE = "state:kakao_dispatch"
EVENT_LABELS = {"approval": "승인 요청", "briefing": "브리핑", "review": "업무 보고", "report": "보고서 완료",
                "run": "계획 실행 완료", "analysis": "문서 분석 완료", "job_failed": "작업 실패"}


def classify(n: Notification) -> str:
    """Notification 에 종류 컬럼이 없어 링크·수준으로 분류한다 (audit.notify 호출부와 짝)."""
    if n.level == "error":
        return "job_failed"
    link = n.link or ""
    if link.startswith("/documents"):
        return "analysis"
    if link.startswith("/chief"):
        return "run"
    if link.startswith("/reports"):
        return "report"
    if link.startswith("/market"):
        return "briefing"
    if link.startswith("/automations"):
        return "review"
    return "other"


def _max_ids(db: Session) -> dict:
    return {"notif_id": db.query(func.max(Notification.id)).scalar() or 0,
            "approval_id": db.query(func.max(Approval.id)).scalar() or 0}


def _approval_text(a: Approval) -> str:
    how = ("→ 외부 영향 작업: 웹 승인 센터에서 확인 후 승인" if a.impact == "external"
           else f"→ 답장: /승인 {a.id}  또는  /거절 {a.id}")
    desc = (a.description or "")[:80]
    return f"🤖 승인 요청 #{a.id}\n{a.title[:90]}\n{desc}\n{how}".replace("\n\n", "\n")


def dispatch(db: Session, now: datetime | None = None) -> int:
    """보낸 메시지 수."""
    now = now or datetime.utcnow()
    cfg = appsettings.get(db, "kakao") or {}
    st = appsettings.get_all(db).get(STATE)
    if not cfg.get("enabled") or not kakao.status(db)["connected"]:
        if st is not None:
            appsettings.put(db, STATE, None)
        return 0
    if not st:  # 켠 직후: 지금까지의 알림은 보낸 것으로 친다
        appsettings.put(db, STATE, _max_ids(db))
        return 0
    if st.get("paused_auth"):
        return 0
    if st.get("retry_after") and now < datetime.fromisoformat(st["retry_after"]):
        return 0
    _refresh_warning(db, st, now)

    events = cfg.get("events") or {}
    items: list[tuple[str, str | None, str]] = []  # (text, link, kind)
    notifs = db.query(Notification).filter(Notification.id > st.get("notif_id", 0)).order_by(Notification.id).all()
    for n in notifs:
        kind = classify(n)
        if events.get(kind):
            body = (n.body or "").strip().replace("\n", " ")[:140]
            items.append((f"🤖 {n.title[:90]}" + (f"\n{body}" if body else ""), n.link, kind))
    aps = []
    if events.get("approval"):
        aps = (db.query(Approval).filter(Approval.id > st.get("approval_id", 0), Approval.status == "pending")
               .order_by(Approval.id).all())
        items += [(_approval_text(a), "/approvals", "approval") for a in aps]
    new_ids = {"notif_id": notifs[-1].id if notifs else st.get("notif_id", 0),
               "approval_id": max([st.get("approval_id", 0)] + [a.id for a in
                                   db.query(Approval).filter(Approval.id > st.get("approval_id", 0)).all()])}
    if not items:
        appsettings.put(db, STATE, {**st, **new_ids})
        return 0
    if len(items) > 3:  # 몰리면 1통으로
        lines = [f"🤖 새 알림 {len(items)}건"]
        for text, _, kind in items[:8]:
            first = text.replace("🤖 ", "").split("\n")[0]
            lines.append(f"• [{EVENT_LABELS.get(kind, kind)}] {first[:60]}")
        if aps:
            lines.append("승인 대기 목록: /승인")
        messages = [("\n".join(lines), "/")]
    else:
        messages = [(t, link) for t, link, _ in items]
    sent = 0
    try:
        for text, link in messages:
            sent += kakao.send_text(db, text, link)
    except kakao.KakaoError as e:
        if e.auth:
            appsettings.put(db, STATE, {**st, "paused_auth": True})
            notify(db, "카카오 연결이 끊겼습니다", f"설정 → 카카오 연결에서 다시 연결해 주세요. ({e})", level="warn",
                   link="/settings")
        elif e.quota:
            appsettings.put(db, STATE, {**st, **new_ids})  # 상한 초과분은 버린다(앱 알림엔 남아 있음)
        else:
            appsettings.put(db, STATE, {**st, "retry_after": (now + timedelta(minutes=5)).isoformat()})
        return sent
    appsettings.put(db, STATE, {**{k: v for k, v in st.items() if k != "retry_after"}, **new_ids})
    return sent


def _refresh_warning(db: Session, st: dict, now: datetime) -> None:
    exp = kakao.status(db).get("refresh_expires_at")
    if not exp:
        return
    left = datetime.fromisoformat(exp) - now
    if left < timedelta(days=7) and st.get("warned_refresh") != exp:
        notify(db, "카카오 연결 만료 임박", f"{left.days}일 남았습니다. 설정 → 카카오 연결에서 다시 연결해 주세요.",
               level="warn", link="/settings")
        st["warned_refresh"] = exp
        appsettings.put(db, STATE, st)


def reset_after_reconnect(db: Session) -> None:
    """재연결 후: 인증 정지 해제, 밀린 알림은 보내지 않는다."""
    appsettings.put(db, STATE, _max_ids(db))
