"""카카오톡 '나와의 채팅' 브리지 (Windows 전용, 별도 프로세스).

    python -m app.kakao_bridge            # 계속 실행
    python -m app.kakao_bridge --once     # 한 번만 읽고 종료(진단용)
    python -m app.kakao_bridge --list     # 열려 있는 카카오톡 채팅방 창 제목 출력

동작
- PC 카카오톡에서 '나와의 채팅' 방을 더블클릭해 별도 창으로 띄워 둔다(창 제목 = 설정의 room_title).
- 주기적으로 대화 영역을 복사(Ctrl+A/C)해 '/' 로 시작하는 새 명령을 찾는다.
- 답장은 공식 '나에게 보내기' API 로 보낸다(창에 타이핑하지 않음) → 같은 '나와의 채팅' 방에 도착.

한계(비공식 자동화)
- 읽을 때 카카오톡 창을 잠깐 앞으로 가져온다. 사용자가 PC 를 쓰는 중(최근 idle_sec 초 안에 입력)이면 읽기를 미룬다.
- 클립보드의 텍스트는 읽기 전후로 보존·복원한다(이미지 등 텍스트 외 형식은 복원하지 못한다).
- 카카오톡 PC 버전에 따라 창 구조가 다를 수 있다(--list 로 확인).
"""
from __future__ import annotations

import argparse
import ctypes
import signal
import sys
import time
import warnings
from datetime import datetime

from . import appsettings
from .db import session_scope
from .messaging import chatlog, commands, kakao
from .seed import ensure_seed

STATE = "state:kakao_bridge"
INPUT_CLASSES = ["RICHEDIT50W", "RichEdit20W", "Edit"]
LOG_CLASSES = ["EVA_VH_ListControl_Dblclk", "EVA_VH_ListControl", "EVA_ChildWindow", "EVA_Window"]
ROOM_CLASS = "EVA_Window_Dblclk"
_stop = False


def _handle(*_):  # noqa: ANN002
    global _stop
    _stop = True


# ---------------- Win32 ----------------
def _win():
    import win32api, win32clipboard, win32con, win32gui  # noqa: E401
    return win32api, win32clipboard, win32con, win32gui


def idle_seconds() -> float:
    class LASTINPUTINFO(ctypes.Structure):
        _fields_ = [("cbSize", ctypes.c_uint), ("dwTime", ctypes.c_uint)]
    li = LASTINPUTINFO()
    li.cbSize = ctypes.sizeof(li)
    ctypes.windll.user32.GetLastInputInfo(ctypes.byref(li))
    return (ctypes.windll.kernel32.GetTickCount() - li.dwTime) / 1000.0


def list_rooms() -> list[str]:
    _, _, _, g = _win()
    out = []

    def cb(h, _):
        if g.IsWindowVisible(h) and g.GetClassName(h) == ROOM_CLASS and g.GetWindowText(h) not in ("", "카카오톡"):
            out.append(g.GetWindowText(h))
    g.EnumWindows(cb, None)
    return out


def find_room(title: str):
    _, _, _, g = _win()
    found = []

    def cb(h, _):
        if g.IsWindowVisible(h) and g.GetWindowText(h) == title:
            found.append(h)
    g.EnumWindows(cb, None)
    return found[0] if found else None


def _child(hwnd, classes):
    _, _, _, g = _win()
    kids = []
    g.EnumChildWindows(hwnd, lambda c, _: kids.append(c), None)
    for c in kids:
        if g.GetClassName(c) in classes:
            return c
    return None


def _clip_get() -> str | None:
    _, cb, con, _ = _win()
    for _ in range(5):
        try:
            cb.OpenClipboard()
            try:
                return cb.GetClipboardData(con.CF_UNICODETEXT) if cb.IsClipboardFormatAvailable(con.CF_UNICODETEXT) else None
            finally:
                cb.CloseClipboard()
        except Exception:  # noqa: BLE001
            time.sleep(0.05)
    return None


def _clip_set(text: str | None) -> None:
    _, cb, con, _ = _win()
    for _ in range(5):
        try:
            cb.OpenClipboard()
            try:
                cb.EmptyClipboard()
                if text is not None:
                    cb.SetClipboardData(con.CF_UNICODETEXT, text)
                return
            finally:
                cb.CloseClipboard()
        except Exception:  # noqa: BLE001
            time.sleep(0.05)


def _combo(*vks):
    api, _, con, _ = _win()
    for vk in vks:
        api.keybd_event(vk, 0, 0, 0)
        time.sleep(0.02)
    for vk in reversed(vks):
        api.keybd_event(vk, 0, con.KEYEVENTF_KEYUP, 0)
        time.sleep(0.02)


def read_room(hwnd) -> str:
    api, _, con, g = _win()
    log = _child(hwnd, LOG_CLASSES)
    if not log:
        return ""
    prev_fg = g.GetForegroundWindow()
    prev_pos = api.GetCursorPos()
    saved = _clip_get()
    try:
        try:
            g.SetForegroundWindow(hwnd)
        except Exception:  # noqa: BLE001
            pass
        time.sleep(0.1)
        l, t, r, b = g.GetWindowRect(log)
        api.SetCursorPos(((l + r) // 2, (t + b) // 2))
        api.mouse_event(con.MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
        api.mouse_event(con.MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
        time.sleep(0.1)
        _clip_set("")
        _combo(con.VK_CONTROL, ord("A"))
        time.sleep(0.1)
        _combo(con.VK_CONTROL, ord("C"))
        time.sleep(0.15)
        return _clip_get() or ""
    finally:
        _clip_set(saved)  # 사용자의 클립보드 텍스트 복원
        api.SetCursorPos(prev_pos)
        if prev_fg and prev_fg != hwnd:
            try:
                g.SetForegroundWindow(prev_fg)
            except Exception:  # noqa: BLE001
                pass


# ---------------- 루프 ----------------
def _status(db, **kw) -> dict:
    st = appsettings.get_all(db).get(STATE) or {}
    st.update(kw, at=datetime.utcnow().isoformat())
    appsettings.put(db, STATE, st)
    return st


def poll_once(log=print) -> str:  # noqa: ANN001
    with session_scope() as db:
        cfg = (appsettings.get(db, "kakao") or {}).get("bridge") or {}
        if not cfg.get("enabled"):
            _status(db, state="disabled")
            return "disabled"
        title = (cfg.get("room_title") or "").strip()
        if not title:
            _status(db, state="no_room", message="설정에서 '나와의 채팅' 창 제목을 입력하세요")
            return "no_room"
        idle_need = float(cfg.get("idle_sec", 20))
        if idle_seconds() < idle_need:
            _status(db, state="waiting_idle", message=f"PC 사용 중 — {int(idle_need)}초 입력이 없을 때 읽습니다")
            return "busy"
        hwnd = find_room(title)
        if not hwnd:
            _status(db, state="no_window", message=f"'{title}' 채팅방 창이 없습니다. 카카오톡에서 방을 더블클릭해 창으로 띄우세요")
            return "no_window"
    raw = read_room(hwnd)
    lines = chatlog.parse(raw)
    with session_scope() as db:
        st = appsettings.get_all(db).get(STATE) or {}
        seen = set(st.get("seen") or [])
        sender = (cfg.get("sender") or title).strip() or None
        if not st.get("primed"):  # 처음: 화면에 있는 명령은 처리하지 않는다
            seen |= {c.sig for c in lines}
            _status(db, state="ok", primed=True, seen=list(seen)[-400:], message=f"대화 {len(lines)}줄 확인 — 대기 중")
            log(f"[bridge] 준비 완료: '{title}' 대화 {len(lines)}줄")
            return "primed"
        todo = chatlog.new_commands(lines, seen, sender=sender, prefix=cfg.get("prefix") or "/")
        for c in todo:
            seen.add(c.sig)
            _status(db, seen=list(seen)[-400:])  # 먼저 기록 → 오류가 나도 반복 실행하지 않음
            log(f"[bridge] 명령: {c.text[:60]!r}")
            reply = commands.handle(db, c.text) or ""
            if reply:
                try:
                    kakao.send_text(db, reply, "/chief")
                except kakao.KakaoError as e:
                    log(f"[bridge] 답장 실패: {e}")
                    _status(db, state="send_error", message=str(e)[:200])
                    continue
        _status(db, state="ok", message=f"대화 {len(lines)}줄 확인 · 처리 {len(todo)}건",
                last_command_at=datetime.utcnow().isoformat() if todo else st.get("last_command_at"))
        return f"handled {len(todo)}"


def main() -> None:
    warnings.filterwarnings("ignore", category=DeprecationWarning)
    if sys.platform != "win32":
        print("Windows 전용입니다.")
        sys.exit(1)
    ap = argparse.ArgumentParser()
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--list", action="store_true")
    args = ap.parse_args()
    if args.list:
        for t in list_rooms():
            print(t)
        return
    signal.signal(signal.SIGINT, _handle)
    signal.signal(signal.SIGTERM, _handle)
    with session_scope() as db:
        ensure_seed(db)
    print("[bridge] 시작 — 설정의 카카오 브리지가 켜져 있어야 동작합니다", flush=True)
    while not _stop:
        try:
            r = poll_once(lambda m: print(m, flush=True))
        except Exception as e:  # noqa: BLE001
            print(f"[bridge] 오류: {e}", flush=True)
            r = "error"
        if args.once:
            print(r)
            break
        with session_scope() as db:
            poll = float(((appsettings.get(db, "kakao") or {}).get("bridge") or {}).get("poll_sec", 8))
        wait = 3 if r == "busy" else (10 if r in ("disabled", "no_room", "no_window") else poll)
        for _ in range(int(wait * 10)):
            if _stop:
                break
            time.sleep(0.1)
    print("[bridge] 종료", flush=True)


if __name__ == "__main__":
    main()
