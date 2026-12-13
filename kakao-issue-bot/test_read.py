# -*- coding: utf-8 -*-
"""
대화 '읽기'(클립보드 Ctrl+A/C 방식)가 이 카카오톡에서 되는지 단독 점검.
메시지를 보내지 않는다(안전). 대상 방 창을 별도 창으로 띄운 상태에서 실행.

사용법:
  python test_read.py "방 이름"
  (인자 생략 시 config.json 의 room_name 사용)
"""
import json
import os
import sys

import win32gui

import kakao_bot as k

HERE = os.path.dirname(os.path.abspath(__file__))


def get_room_name():
    if len(sys.argv) > 1:
        return sys.argv[1]
    try:
        with open(os.path.join(HERE, "config.json"), "r", encoding="utf-8") as f:
            return json.load(f).get("room_name")
    except Exception:
        return None


def main():
    room_name = get_room_name()
    if not room_name:
        print('방 이름을 인자로 주세요:  python test_read.py "이승종, 김찬현, 김유, KIIL KIM"')
        sys.exit(1)

    print(f"대상 방: {room_name!r}")
    room = k.find_room_window(room_name)
    print("방 창 hwnd:", room)
    if not room:
        print("[!] 방 창을 못 찾음 — 그 단톡방을 더블클릭해 '별도 창'으로 띄웠는지 확인하세요.")
        sys.exit(1)

    log = k.find_log_control(room)
    inp = k.find_input_control(room)
    print("대화로그 컨트롤:", log, "class =", win32gui.GetClassName(log) if log else None)
    print("입력창 컨트롤 :", inp, "class =", win32gui.GetClassName(inp) if inp else None)

    print("\n[읽기 시도] 3초 뒤 로그 영역을 클릭하고 Ctrl+A/C 합니다. 마우스 만지지 마세요...")
    import time
    time.sleep(3)

    raw = k.read_room_text(room)
    print("\n복사된 텍스트 길이:", len(raw))
    if not raw.strip():
        print("[!] 비어 있음 → 이 버전에선 Ctrl+A 전체선택이 안 되는 것일 수 있습니다.")
        print("    (해결책은 대화에서 함께 찾습니다: 드래그선택 방식 또는 다른 읽기 전략)")
        return

    print("----- 복사 원문 앞 1500자 -----")
    print(raw[:1500])
    print("----- 파싱된 최근 5개 메시지 -----")
    msgs = k.parse_lines(raw)
    print(f"(총 {len(msgs)}개 파싱됨)")
    for m in msgs[-5:]:
        print(" ", m)


if __name__ == "__main__":
    main()
