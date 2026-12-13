# -*- coding: utf-8 -*-
"""API 키/모델 연결 점검용. 카카오 없이 Claude 호출만 확인한다."""
import os

key = os.environ.get("ANTHROPIC_API_KEY", "")
print("키 앞부분:", (key[:14] + "…") if key else "(비어있음)", "| 길이:", len(key))

if not key:
    print("[!] ANTHROPIC_API_KEY 환경변수가 비어 있습니다. setx 후 '새 터미널'을 여세요.")
    raise SystemExit(1)
if ("..." in key) or ("(" in key) or (")" in key) or (" " in key):
    print("[!] 키에 '...' '(' ')' 또는 공백이 섞여 있습니다.")
    print("    콘솔에서 키 전체를 다시 복사해, 순수 키 값만 setx 하세요.")
    raise SystemExit(1)

try:
    import anthropic
except ImportError:
    print("[!] anthropic 패키지가 없습니다. 아래로 설치하세요:")
    print('    "…\\python.exe" -m pip install anthropic')
    raise SystemExit(1)

try:
    r = anthropic.Anthropic().messages.create(
        model="claude-opus-5",
        max_tokens=50,
        messages=[{"role": "user", "content": "한 문장으로 인사해줘"}],
    )
    print("응답:", r.content[0].text)
    print("✅ 연결 성공 — 요약 파이프라인 준비 완료")
except Exception as e:
    print("오류:", e)
    raise SystemExit(1)
