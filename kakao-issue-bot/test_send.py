# -*- coding: utf-8 -*-
"""
'전송'(입력창 붙여넣기 + Enter)이 이 카카오톡에서 되는지 단독 점검.
지정한 방에 테스트 한 줄을 실제로 보낸다 → 반드시 '안전한 방'에서 실행할 것.
(예: '나와의 채팅', 또는 나 혼자 있는 테스트용 방)

사용법:
  python test_send.py "나와의 채팅"
"""
import sys
import time

import win32gui

import kakao_bot as k


def main():
    if len(sys.argv) < 2:
        print('안전한 방 이름을 인자로 주세요:  python test_send.py "나와의 채팅"')
        sys.exit(1)
    room_name = sys.argv[1]

    room = k.find_room_window(room_name)
    print("방 창 hwnd:", room)
    if not room:
        print("[!] 방 창을 못 찾음 — 그 방을 더블클릭해 '별도 창'으로 띄웠는지 확인하세요.")
        sys.exit(1)

    inp = k.find_input_control(room)
    print("입력창 컨트롤:", inp, "class =", win32gui.GetClassName(inp) if inp else None)

    print(f"\n[전송 시도] 3초 뒤 '{room_name}' 방에 테스트 메시지를 보냅니다. 마우스 만지지 마세요...")
    time.sleep(3)

    ok = k.send_reply(room, "🤖 전송 테스트 — 이 줄이 보이면 성공입니다.")
    print("전송 결과:", "성공" if ok else "실패")
    print("→ 방에 위 문구가 올라갔는지 눈으로 확인하세요.")


if __name__ == "__main__":
    main()
