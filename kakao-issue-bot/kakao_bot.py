# -*- coding: utf-8 -*-
"""
카카오톡 단톡방 '이슈 정리' 챗봇 (Windows PC 자동화 방식)

동작:
  - 지정한 단톡방 창을 주기적으로 읽는다(클립보드 복사 방식).
  - 누군가 명령어(기본 "/정리")를 입력하면,
      · "/정리"        → 최근 대화의 주요 이슈를 요약
      · "/정리 <주제>" → 그 주제로 사람들이 나눈 이야기만 골라 요약
  - 요약 결과를 같은 방에 답장으로 보낸다.

읽기·쓰기 모두 PC 카카오톡 창을 조작하는 '비공식 자동화'다.
공식 API가 아니므로 봇 전용 계정을 쓰고, 약관/계정 정지 위험을 감안할 것.

사전 준비:
  1) pip install -r requirements.txt
  2) inspect_kakao.py 로 이 PC의 카카오톡 창 구조를 확인하고
     아래 INPUT_CLASSES / LOG_CLASSES 를 필요시 조정
  3) config.example.json → config.json 으로 복사 후 room_name 등 수정
  4) 환경변수 ANTHROPIC_API_KEY 설정 (요약용 Claude API 키)
  5) 정리할 단톡방을 '더블클릭'해 별도 창으로 띄워둔다
  6) python kakao_bot.py

주의: 실행 중에는 봇이 마우스/키보드로 카카오톡 창을 조작하므로
      해당 PC에서 다른 작업을 동시에 하지 않는 게 좋다(전용 PC 권장).
"""
import ctypes
import json
import os
import re
import sys
import time

import win32api
import win32clipboard
import win32con
import win32gui

try:
    import anthropic
except ImportError:
    anthropic = None

# ── 이 PC의 카카오톡 버전에 맞춰 조정할 수 있는 컨트롤 클래스 후보 ──
# inspect_kakao.py 결과를 보고 필요하면 수정하세요.
INPUT_CLASSES = ["RICHEDIT50W", "RichEdit20W", "Edit"]          # 입력창(답장)
LOG_CLASSES = ["EVA_VH_ListControl_Dblclk", "EVA_VH_ListControl",
               "EVA_ChildWindow", "EVA_Window"]                  # 대화 로그

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(HERE, "config.json")
STATE_PATH = os.path.join(HERE, "state.json")

# 카카오 PC가 복사해주는 한 줄 형식: "[이름] [오후 3:15] 메시지"
LINE_RE = re.compile(r"^\[(?P<name>.+?)\]\s*\[(?P<time>[^\]]+)\]\s?(?P<msg>.*)$")


# ───────────────────────── 저수준 입력 헬퍼 ─────────────────────────
def _get_clipboard_text():
    for _ in range(5):
        try:
            win32clipboard.OpenClipboard()
            try:
                if win32clipboard.IsClipboardFormatAvailable(win32con.CF_UNICODETEXT):
                    return win32clipboard.GetClipboardData(win32con.CF_UNICODETEXT)
                return ""
            finally:
                win32clipboard.CloseClipboard()
        except Exception:
            time.sleep(0.05)
    return ""


def _set_clipboard_text(text):
    for _ in range(5):
        try:
            win32clipboard.OpenClipboard()
            try:
                win32clipboard.EmptyClipboard()
                win32clipboard.SetClipboardData(win32con.CF_UNICODETEXT, text)
                return True
            finally:
                win32clipboard.CloseClipboard()
        except Exception:
            time.sleep(0.05)
    return False


def _key(vk, up=False):
    win32api.keybd_event(vk, 0, win32con.KEYEVENTF_KEYUP if up else 0, 0)


def _combo(*vks):
    """Ctrl 조합 등: 순서대로 누르고 역순으로 뗀다."""
    for vk in vks:
        _key(vk)
        time.sleep(0.02)
    for vk in reversed(vks):
        _key(vk, up=True)
        time.sleep(0.02)


def _click_center(hwnd):
    """컨트롤 중앙을 실제로 클릭해 포커스를 준다."""
    l, t, r, b = win32gui.GetWindowRect(hwnd)
    x, y = (l + r) // 2, (t + b) // 2
    win32api.SetCursorPos((x, y))
    time.sleep(0.05)
    win32api.mouse_event(win32con.MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
    win32api.mouse_event(win32con.MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
    time.sleep(0.1)


# ───────────────────────── 창/컨트롤 찾기 ─────────────────────────
def find_room_window(room_name):
    """제목이 방 이름과 정확히 일치하는 최상위 창을 찾는다."""
    found = []

    def cb(hwnd, _):
        if win32gui.IsWindowVisible(hwnd) and win32gui.GetWindowText(hwnd) == room_name:
            found.append(hwnd)

    win32gui.EnumWindows(cb, None)
    return found[0] if found else None


def _enum_children(hwnd):
    out = []

    def cb(child, _):
        out.append(child)

    win32gui.EnumChildWindows(hwnd, cb, None)
    return out


def _find_child_by_classes(hwnd, classes):
    for child in _enum_children(hwnd):
        cls = win32gui.GetClassName(child)
        if cls in classes:
            return child
    return None


def find_log_control(room_hwnd):
    child = _find_child_by_classes(room_hwnd, LOG_CLASSES)
    if child:
        return child
    # 후보가 없으면: 입력창(RichEdit)을 제외한 가장 큰 자식을 로그로 추정
    best, best_area = None, 0
    for c in _enum_children(room_hwnd):
        cls = win32gui.GetClassName(c)
        if cls in INPUT_CLASSES:
            continue
        l, t, r, b = win32gui.GetWindowRect(c)
        area = (r - l) * (b - t)
        if area > best_area:
            best, best_area = c, area
    return best


def find_input_control(room_hwnd):
    return _find_child_by_classes(room_hwnd, INPUT_CLASSES)


# ── 여러 방을 동시에 감시하기 위한 헬퍼 ──
ROOM_WINDOW_CLASS = "EVA_Window_Dblclk"     # 이 PC의 채팅방 창 클래스(inspect로 확인)
_NON_ROOM_TITLES = {"", "카카오톡"}          # 메인창/광고창 등 제외


def is_chat_room_window(hwnd):
    """입력창(RichEdit) + 대화로그(EVA 리스트)를 모두 가진 창만 '채팅방 창'으로 본다."""
    return (_find_child_by_classes(hwnd, INPUT_CLASSES) is not None
            and _find_child_by_classes(hwnd, LOG_CLASSES) is not None)


def find_all_room_windows():
    """현재 '창으로 열려 있는' 모든 카카오톡 단톡방을 [(hwnd, 제목), ...] 로 반환."""
    out = []

    def cb(hwnd, _):
        if not win32gui.IsWindowVisible(hwnd):
            return
        if win32gui.GetClassName(hwnd) != ROOM_WINDOW_CLASS:
            return
        title = win32gui.GetWindowText(hwnd)
        if title in _NON_ROOM_TITLES:
            return
        if is_chat_room_window(hwnd):
            out.append((hwnd, title))

    win32gui.EnumWindows(cb, None)
    return out


# ───────────────────────── 읽기 / 쓰기 ─────────────────────────
def _restore_foreground(prev_hwnd, room_hwnd):
    """읽기/쓰기 후 원래 쓰던 창으로 포커스를 되돌려 방해를 줄인다."""
    if not prev_hwnd or prev_hwnd == room_hwnd:
        return
    try:
        win32gui.SetForegroundWindow(prev_hwnd)
    except Exception:
        pass


def read_room_text(room_hwnd):
    """대화 로그를 클립보드로 복사해 전체 텍스트를 얻는다."""
    log = find_log_control(room_hwnd)
    if not log:
        return ""
    prev_fg = win32gui.GetForegroundWindow()
    try:
        win32gui.SetForegroundWindow(room_hwnd)
    except Exception:
        pass
    time.sleep(0.1)
    _click_center(log)            # 로그 영역에 포커스
    _set_clipboard_text("")       # 이전 클립보드 비우기
    time.sleep(0.05)
    _combo(win32con.VK_CONTROL, ord("A"))   # 전체 선택
    time.sleep(0.1)
    _combo(win32con.VK_CONTROL, ord("C"))   # 복사
    time.sleep(0.15)
    text = _get_clipboard_text()
    _restore_foreground(prev_fg, room_hwnd)  # 원래 창 복귀
    return text


def send_reply(room_hwnd, text):
    """입력창에 붙여넣고 Enter 로 전송."""
    inp = find_input_control(room_hwnd)
    if not inp:
        print("[!] 입력창(RichEdit)을 찾지 못해 전송 실패")
        return False
    prev_fg = win32gui.GetForegroundWindow()
    try:
        win32gui.SetForegroundWindow(room_hwnd)
    except Exception:
        pass
    time.sleep(0.1)
    _click_center(inp)
    _combo(win32con.VK_CONTROL, ord("A"))   # 기존 입력 비우기
    time.sleep(0.05)
    _key(win32con.VK_DELETE)
    _key(win32con.VK_DELETE, up=True)
    _set_clipboard_text(text)
    time.sleep(0.05)
    _combo(win32con.VK_CONTROL, ord("V"))   # 붙여넣기
    time.sleep(0.15)
    _key(win32con.VK_RETURN)
    _key(win32con.VK_RETURN, up=True)
    time.sleep(0.1)
    _restore_foreground(prev_fg, room_hwnd)  # 원래 창 복귀
    return True


# ───────────────────────── 대화 파싱 ─────────────────────────
def parse_lines(raw):
    """복사된 텍스트를 (이름, 시간, 메시지) 목록으로 파싱."""
    messages = []
    for line in raw.splitlines():
        m = LINE_RE.match(line)
        if m:
            messages.append([m.group("name"), m.group("time"), m.group("msg")])
        elif messages:
            # 헤더 없는 줄은 직전 메시지의 이어지는 내용
            messages[-1][2] += "\n" + line
    return messages


def find_new_command(messages, command, last_sig):
    """
    가장 마지막 명령어 메시지를 찾는다.
    last_sig(직전에 처리한 명령 서명)와 다르면 새 명령으로 간주.
    반환: (sig, topic) 또는 (None, None)
    """
    for name, tm, msg in reversed(messages):
        stripped = msg.strip()
        if stripped == command or stripped.startswith(command + " "):
            sig = f"{name}|{tm}|{stripped}"
            if sig == last_sig:
                return None, None            # 이미 처리함
            topic = stripped[len(command):].strip()
            return sig, topic
    return None, None


def build_context(messages, command, lookback_lines, max_chars):
    """요약에 넘길 최근 대화 텍스트(명령어 줄 자체는 제외)."""
    recent = messages[-lookback_lines:]
    lines = []
    for name, tm, msg in recent:
        s = msg.strip()
        if s == command or s.startswith(command + " "):
            continue
        lines.append(f"{name}: {msg}")
    text = "\n".join(lines)
    if len(text) > max_chars:
        text = text[-max_chars:]            # 최신 쪽을 남긴다
    return text


# ───────────────────────── 요약(Claude API) ─────────────────────────
def summarize(context, topic, cfg):
    if anthropic is None:
        return "요약 실패: anthropic 패키지가 설치되지 않았습니다 (pip install anthropic)."
    if not context.strip():
        return "정리할 최근 대화가 없어요."

    client = anthropic.Anthropic()   # ANTHROPIC_API_KEY 환경변수 사용

    if topic:
        task = (
            f"아래 단톡방 대화에서 '{topic}' 주제와 관련된 이야기만 골라 정리해줘. "
            f"'{topic}'와 무관한 잡담은 무시해."
        )
    else:
        task = "아래 단톡방 대화에서 지금 사람들이 나누고 있는 주요 이슈를 정리해줘."

    system = (
        "너는 한국어 단톡방의 대화를 간결하게 정리해주는 챗봇이다. "
        "카카오톡 메시지로 그대로 보낼 것이므로 마크다운 제목(#)이나 표는 쓰지 말고, "
        "짧은 불릿(•)과 평문만 사용한다. 핵심만 요약하고, 정해진 결론과 아직 미해결인 쟁점을 구분한다. "
        "과장 없이 대화에 실제로 나온 내용만 쓴다. "
        "사람을 언급할 때는 대화에 표시된 이름(발화자명)을 절대 바꾸지 말고 그대로 사용한다."
    )
    if cfg.get("system_hint"):
        system += " " + cfg["system_hint"]

    user = (
        f"{task}\n\n"
        "형식:\n"
        "• 핵심 요약 3~6줄 (불릿)\n"
        "• (있으면) 결정된 것 / 남은 쟁점\n\n"
        f"[대화 시작]\n{context}\n[대화 끝]"
    )

    kwargs = dict(
        model=cfg.get("anthropic_model", "claude-opus-5"),
        max_tokens=2000,
        system=system,
        messages=[{"role": "user", "content": user}],
    )
    # effort 는 opus/sonnet 계열만 지원(haiku·구형은 미지원 → 넣으면 400).
    # config.json 에 "effort" 값이 있을 때만 전달한다.
    effort = cfg.get("effort")
    if effort:
        kwargs["output_config"] = {"effort": effort}

    try:
        resp = client.messages.create(**kwargs)
    except Exception as e:
        return f"요약 중 오류가 발생했어요: {e}"

    parts = [b.text for b in resp.content if getattr(b, "type", None) == "text"]
    return "\n".join(parts).strip() or "요약 결과가 비어 있어요."


# ───────────────────────── 상태 저장 ─────────────────────────
def load_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def save_json(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def chunk_text(text, size):
    """카카오 메시지 길이 제한을 감안해 나눈다."""
    if len(text) <= size:
        return [text]
    out, buf = [], ""
    for line in text.split("\n"):
        if len(buf) + len(line) + 1 > size:
            out.append(buf)
            buf = line
        else:
            buf = (buf + "\n" + line) if buf else line
    if buf:
        out.append(buf)
    return out


# ───────────────────────── 메인 루프 ─────────────────────────
def main():
    if sys.platform != "win32":
        print("이 봇은 Windows 전용입니다.")
        sys.exit(1)

    if not os.path.exists(CONFIG_PATH):
        print(f"[!] {CONFIG_PATH} 가 없습니다. config.example.json 을 복사해 만드세요.")
        sys.exit(1)
    cfg = load_json(CONFIG_PATH, {})

    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("[!] 환경변수 ANTHROPIC_API_KEY 가 설정되지 않았습니다(요약용).")
        # 계속은 하되 요약 시 오류 메시지가 뜬다.

    command = cfg.get("command", "/정리")
    poll = cfg.get("poll_interval_sec", 8)
    prefix = cfg.get("bot_prefix", "🧷 [이슈 정리]")
    whitelist = cfg.get("rooms") or []     # 비어 있으면 = 열려 있는 모든 방

    state = load_json(STATE_PATH, {})
    state.setdefault("last_sigs", {})       # 방 제목별 마지막 처리 명령

    scope = ("지정 방: " + ", ".join(whitelist)) if whitelist else "열려 있는 모든 단톡방 창"
    print(f"봇 시작: {scope} | 명령어='{command}' | 폴링={poll}s")
    print("Ctrl+C 로 종료. (정리할 단톡방을 '창'으로 띄워두면 자동 인식합니다.)")

    while True:
        try:
            rooms = find_all_room_windows()
            if whitelist:
                rooms = [(h, t) for (h, t) in rooms if t in whitelist]

            if not rooms:
                print("[대기] 감시할 채팅방 창이 없음. 정리할 방을 더블클릭해 '창'으로 띄우세요.")
                time.sleep(max(poll, 3))
                continue

            for hwnd, title in rooms:
                raw = read_room_text(hwnd)
                messages = parse_lines(raw)
                if not messages:
                    continue

                # 처음 보는 방: 지금 남아있는 마지막 명령을 '이미 처리됨'으로만 기록(과거 명령 무시)
                if title not in state["last_sigs"]:
                    sig0, _ = find_new_command(messages, command, None)
                    state["last_sigs"][title] = sig0
                    save_json(STATE_PATH, state)
                    continue

                sig, topic = find_new_command(messages, command, state["last_sigs"][title])
                if sig:
                    print(f"[명령 감지] 방='{title}' topic={topic!r}")
                    context = build_context(
                        messages, command,
                        cfg.get("lookback_lines", 200),
                        cfg.get("max_context_chars", 6000),
                    )
                    summary = summarize(context, topic, cfg)
                    header = f"{prefix}" + (f" · {topic}" if topic else "")
                    body = f"{header}\n{summary}"
                    for chunk in chunk_text(body, cfg.get("reply_chunk_chars", 900)):
                        send_reply(hwnd, chunk)
                        time.sleep(0.6)
                    state["last_sigs"][title] = sig    # 재발송 방지
                    save_json(STATE_PATH, state)
                    print(f"[완료] '{title}' 요약 전송")

            time.sleep(poll)

        except KeyboardInterrupt:
            print("\n종료합니다.")
            break
        except Exception as e:
            print(f"[오류] {e}")
            time.sleep(max(poll, 3))


if __name__ == "__main__":
    main()
