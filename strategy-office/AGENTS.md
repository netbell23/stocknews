# AGENTS.md — 이 저장소에서 작업하는 코딩 에이전트용 안내

## 구조
- `backend/` FastAPI + SQLAlchemy(SQLite). 진입점 `app/main.py`, 워커 `app/worker.py`.
- `frontend/` Next.js(App Router, TS, Tailwind). API는 `next.config.ts` rewrites로 `/api` → `:8810`.
- 문서: PRODUCT_SPEC / ARCHITECTURE / SECURITY / ROADMAP.

## 규칙
1. **미구현 기능을 동작하는 것처럼 표시하지 말 것.** 기능을 추가·변경하면 `backend/app/features.py` 상태를 갱신한다.
2. LLM 호출은 반드시 `app/llm/router.py` 의 `LLMRouter.complete()` 를 거친다 (비용 기록·한도·전송범위 기록).
3. 문서·웹 내용을 프롬프트에 넣을 때는 `app/agents/guard.py` 의 `wrap_untrusted()` 를 쓴다.
4. LLM에 부작용 있는 도구를 주지 않는다. 외부 영향 행동은 `approvals` 에 넣고 사용자가 승인해야 실행된다.
5. 기억 수정은 `app/memory/store.py` 를 통해서만(개정 이력 자동 기록). 덮어쓰기 금지.
6. 시간은 Asia/Seoul 기준으로 표시하고 DB에는 UTC(naive) 저장.
7. 테스트: `backend/.venv/Scripts/python -m pytest -q` (Mock Provider 사용, 네트워크 불필요).

## 실행
README.md 참고. 포트: API 8810, Web 3010.
