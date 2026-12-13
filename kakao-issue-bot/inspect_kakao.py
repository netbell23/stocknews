# -*- coding: utf-8 -*-
"""
카카오톡 PC 창 구조 진단기.

이 PC에 설치된 카카오톡 버전의 실제 윈도우/컨트롤 구조를 뽑아낸다.
kakao_bot.py 의 읽기/쓰기 대상을 여기 결과에 맞춰 조정하기 위한 사전 조사용.

사용법:
  1) 카카오톡 PC 로그인
  2) 정리하려는 단톡방을 '더블클릭'해서 별도 창으로 띄운다
  3) python inspect_kakao.py

출력:
  - 최상위 윈도우 목록(카카오 관련)
  - 각 채팅방 창의 자식 컨트롤(클래스/텍스트/크기)
  - uiautomation 트리 상위 일부(가능하면)
"""
import sys
import win32gui


def enum_top_windows():
    result = []

    def cb(hwnd, _):
        if not win32gui.IsWindowVisible(hwnd):
            return
        title = win32gui.GetWindowText(hwnd)
        cls = win32gui.GetClassName(hwnd)
        result.append((hwnd, cls, title))

    win32gui.EnumWindows(cb, None)
    return result


def enum_children(hwnd, depth=0, out=None):
    if out is None:
        out = []

    def cb(child, _):
        cls = win32gui.GetClassName(child)
        title = win32gui.GetWindowText(child)
        try:
            l, t, r, b = win32gui.GetWindowRect(child)
            rect = f"{r - l}x{b - t}"
        except Exception:
            rect = "?"
        out.append((depth, child, cls, rect, title))
        enum_children(child, depth + 1, out)

    try:
        win32gui.EnumChildWindows(hwnd, cb, None)
    except Exception:
        pass
    return out


def looks_like_kakao(cls, title):
    key = (cls or "") + " " + (title or "")
    key = key.lower()
    return ("kakao" in key) or ("eva_" in (cls or "").lower()) or (title == "카카오톡")


def main():
    print("=" * 70)
    print(" 카카오톡 PC 창 구조 진단")
    print("=" * 70)

    tops = enum_top_windows()

    print("\n[1] 카카오 관련으로 보이는 최상위 윈도우:")
    kakao_tops = []
    for hwnd, cls, title in tops:
        if looks_like_kakao(cls, title) or title:
            # 채팅방 창은 제목이 방 이름이라 클래스만으로는 못 거르므로
            # 카카오 메인 + 제목 있는 창을 폭넓게 후보로 보여준다.
            if looks_like_kakao(cls, title):
                kakao_tops.append((hwnd, cls, title))
                print(f"  hwnd={hwnd:>10}  class={cls:<28} title={title!r}")

    print("\n[2] 제목이 있는 기타 최상위 윈도우 (채팅방 창일 수 있음):")
    for hwnd, cls, title in tops:
        if title and not looks_like_kakao(cls, title):
            print(f"  hwnd={hwnd:>10}  class={cls:<28} title={title!r}")

    print("\n[3] 각 카카오 창의 자식 컨트롤 트리:")
    targets = kakao_tops[:]
    # 채팅방 창 후보(제목 있는 #32770 등)도 포함
    for hwnd, cls, title in tops:
        if title and cls in ("#32770", "EVA_Window", "EVA_Window_Dblclk") and (hwnd, cls, title) not in targets:
            targets.append((hwnd, cls, title))

    for hwnd, cls, title in targets:
        print(f"\n  ── 창: hwnd={hwnd} class={cls} title={title!r}")
        children = enum_children(hwnd)
        if not children:
            print("      (자식 컨트롤 없음)")
        for depth, child, cchild_cls, rect, ctitle in children[:60]:
            indent = "    " + "  " * depth
            shown = ctitle if len(ctitle) < 40 else ctitle[:40] + "…"
            print(f"{indent}hwnd={child:>10} class={cchild_cls:<26} size={rect:<10} text={shown!r}")

    print("\n[4] uiautomation 트리(설치돼 있으면):")
    try:
        import uiautomation as auto
        for hwnd, cls, title in targets:
            try:
                win = auto.ControlFromHandle(hwnd)
            except Exception:
                continue
            if not win:
                continue
            print(f"\n  ── UIA 창: {title!r} (ControlType={win.ControlTypeName})")
            count = 0
            for ctrl, depth in auto.WalkControl(win, maxDepth=6):
                name = ctrl.Name
                shown = name if len(name) < 40 else name[:40] + "…"
                print("    " + "  " * depth + f"{ctrl.ControlTypeName:<16} name={shown!r}")
                count += 1
                if count > 80:
                    print("    … (생략)")
                    break
    except ImportError:
        print("  uiautomation 미설치 → pip install uiautomation 후 재실행하면 더 정확합니다.")
    except Exception as e:
        print(f"  uiautomation 조회 중 오류: {e}")

    print("\n완료. 위 [3]/[4]에서:")
    print("  - RICHEDIT50W 류가 '입력창'(답장 보낼 대상)")
    print("  - 크기가 큰 리스트/EVA 컨트롤이 '대화 로그'(읽을 대상)")
    print("  이 두 클래스 이름을 kakao_bot.py 의 INPUT_CLASSES / LOG_CLASSES 에 반영하세요.")


if __name__ == "__main__":
    if sys.platform != "win32":
        print("이 스크립트는 Windows 전용입니다.")
        sys.exit(1)
    main()
