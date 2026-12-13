# ROADMAP

상태 표기: ✅ 구현·검증 / 🟡 구현(부분·미검증) / ⬜ 미구현. 실시간 상태는 앱 Settings → 기능 상태 화면(`app/features.py`)이 기준.

## Phase 1 — 작동하는 MVP (이번 단계)
- ✅ 로그인·세션·기본 설정
- ✅ Command Center
- ✅ AI 비서실장 채팅(RAG) + 계획 수립·실행
- ✅ Anthropic API 실연동 / 🟡 OpenAI·Gemini 어댑터(키 없음, 미검증) / ✅ Mock
- ✅ 프로젝트 템플릿·생성·관리, 근거 연결 업무 상태
- ✅ 파일 업로드·문서 검색 (PDF/DOCX/PPTX/XLSX/CSV/TXT/MD/HWPX) / 🟡 HWP(실험) / 🟡 이미지(Claude 비전)
- ✅ 출처 기반 웹 리서치 (Claude web_search, RSS)
- ✅ 장기 기억 8분류 + 이력
- ✅ 업무·실행 이력·비용 기록
- ✅ Word 보고서
- ✅ 정기 브리핑 스케줄러 + 워커

## Phase 2 — 전문 에이전트 및 자동화
- 전문 에이전트별 전용 도구 (Finance: 손익분기/가치평가 계산기, Policy: 공고 수집기)
- OpenAI·Gemini 실키 검증, 교차검증 정책
- Gmail / Calendar / Drive OAuth (최소 스코프: gmail.readonly, gmail.compose(초안만), calendar.readonly, drive.readonly)
  → 발송·일정 변경은 승인 센터 경유
- PPT(python-pptx), Excel(openpyxl) 생성
- 업무별 비용·실행시간 대시보드 고도화
- 회의록 기반 후속 업무 자동 제안 고도화
- PostgreSQL + pgvector, Docker Compose (API·워커·웹·DB) — Docker 가 있는 환경에서 검증 후 제공
- 웹 리서치 비용 최적화: Phase 1 실측에서 리서치 1회가 약 $0.38 (검색 결과 본문이 입력 토큰으로 들어감) → 검색 수·요약 단계 조정

## Phase 3 — 고도화
- 조건 기반 트리거, 파트너·경쟁사 모니터링, 문서 변경 감지
- 시장정보 대시보드(Steam 데이터 등 공식 API)
- 음성 입력, 모바일 PWA
- 피드백 기반 프롬프트/라우팅 개선
- PostgreSQL + pgvector 이관, RBAC·팀 확장, Slack/Notion/Outlook/OneDrive/MCP 커넥터
