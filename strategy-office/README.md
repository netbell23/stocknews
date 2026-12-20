# Personal AI Strategy Office (Phase 1)

스토리타코 CSO 개인용 AI 업무 운영 플랫폼. 정보 수집 → 의도 파악 → 계획 → 에이전트 배정 → 실행 → 검증 → 결과물 → **사용자 승인** → 지식 저장 → 후속 업무까지를 한 화면에서 돌린다.

| 문서 | 내용 |
|---|---|
| [PRODUCT_SPEC.md](PRODUCT_SPEC.md) | 제품 정의, 에이전트, Phase 1 범위, 화면 구조 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 구성도, 스택 선택 이유, DB 스키마, RAG, 작업 큐 |
| [docs/API.md](docs/API.md) | API 목록 (OpenAPI 에서 자동 생성) |
| [SECURITY.md](SECURITY.md) | 구현된 보안 통제와 **아직 없는 것** |
| [ROADMAP.md](ROADMAP.md) | Phase 2·3 계획 |
| [AGENTS.md](AGENTS.md) | 이 저장소에서 일하는 개발자·AI 에이전트용 규칙 |

기능별 구현 상태는 앱의 **설정 → 기능 구현 상태** 표가 기준이다(`backend/app/features.py`). 미구현 기능은 화면에서도 미구현으로 표시된다.

## 구성

```
frontend/  Next.js 16 + React 19 + Tailwind 4   → http://localhost:3010
backend/   FastAPI + SQLAlchemy(SQLite) + APScheduler
           ├ API 서버      → http://127.0.0.1:8810   (/docs 에 OpenAPI)
           └ 워커 프로세스  → 문서 분석·리서치·보고서·자동화 실행 (DB 작업 큐)
```

Docker·PostgreSQL·Redis 없이 Windows 에서 바로 돈다. (Docker Compose 는 이 PC 에 Docker 가 없어 검증할 수 없어 제공하지 않는다 — ROADMAP 참고.)

## 설치 (Windows, 최초 1회)

필요: Python 3.12+ (3.14 에서 검증), Node.js 20+ (24 에서 검증).

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
```

- `backend\.venv` 가상환경과 패키지, `frontend\node_modules` 를 설치하고 `backend\.env` 를 `.env.example` 에서 만든다.
- `py` 런처가 없으면 `$env:SO_PYTHON = "C:\...\python.exe"` 로 파이썬 경로를 지정하고 다시 실행.

## 실행

한 번에 (API·워커·카카오 브리지·웹을 각각 새 창으로):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-all.ps1
```

`-Dev` 는 웹을 개발 모드로, `-NoKakao` 는 카카오 브리지 없이 띄운다. 따로 띄우려면 터미널 3개에서:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\run-api.ps1
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\run-worker.ps1
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\run-web.ps1
```

브라우저에서 http://localhost:3010 → 첫 화면에서 소유자 계정을 만든다(비밀번호 10자 이상). 계정을 만들면 10개 기본 프로젝트와 7개 자동화 템플릿(모두 **꺼진 상태**)이 생긴다.

워커를 켜지 않으면 업로드 분석·리서치·보고서·자동화가 대기열에 쌓이기만 한다. 화면 오른쪽 패널과 Command Center 에 워커 상태가 표시된다.

## 카카오톡으로 주고받기

| 방향 | 방식 | 필요한 것 |
|---|---|---|
| 앱 → 내 카톡 | 공식 '나에게 보내기' API — 승인 요청·브리핑·보고·실행 완료·실패 알림 | 설정 → 카카오톡 → 연결 (Strategy Office 전용 토큰, 암호화 저장) |
| 내 카톡 → 앱 | 폰의 '나와의 채팅'에 `/명령` → PC 카카오톡 창을 읽는 브리지(비공식 자동화)가 처리하고 답장은 공식 API 로 | PC 카카오톡 로그인 + '나와의 채팅'을 더블클릭해 창으로 띄워 두기 + `scripts\run-kakao-bridge.ps1` |

연결 순서: 설정 → 카카오톡 → **카카오 로그인 열기** → '카카오톡 메시지 전송' 동의 → 열리는 `http://localhost/?code=…` 주소(연결 오류 화면이 정상)를 복사해 붙여넣고 **연결** → **테스트 메시지**. 이어서 '카카오톡 알림 켜기', '명령 받기 켜기'를 켜고 창 제목(보통 내 카톡 이름)을 넣는다.

명령: `/도움` `/비서 질문`(=`/ㅂ`) `/새대화` `/계획 요청` `/실행 번호` `/승인`·`/승인 번호` `/거절 번호 [사유]` `/업무` `/브리핑` `/상태`

제약
- 카톡 텍스트 메시지는 200자까지 보인다 → 긴 답은 최대 4통으로 나누고 나머지는 웹에서. 하루 발송 상한 기본 40통.
- 브리지는 읽을 때 카톡 창을 잠깐 앞으로 가져온다. PC 를 쓰는 중(최근 20초 안에 입력)이면 읽기를 미룬다. 클립보드 텍스트는 복원하지만 이미지 등은 복원하지 못한다.
- 외부에 영향을 주는 승인(메일 발송 등)은 카톡으로 승인할 수 없다 — 웹 승인 센터에서만.
- 카톡 메시지의 링크(`http://localhost:3010`)는 이 PC 에서만 열린다.
- 리프레시 토큰은 약 2개월마다 만료 → 7일 전에 앱 알림, 설정에서 다시 연결. StockNews(GitHub Actions) 토큰과는 별개다.

## API 키

| 키 | 용도 | 없을 때 |
|---|---|---|
| `ANTHROPIC_API_KEY` | 분석·보고서·리서치(웹 검색)·이미지 판독 | Mock Provider (결과에 `MOCK` 표시) |
| `OPENAI_API_KEY` | 비서실장 1순위 후보, 의미 임베딩(선택) | 다음 후보(Claude)로 넘어감 |
| `GEMINI_API_KEY` | 장문 맥락·리서치 후보 | 다음 후보로 넘어감 |

넣는 방법은 둘 중 하나: 설정 화면에서 입력(서버에서 암호화 저장, 끝 4자리만 표시) 또는 `backend\.env` / 사용자 환경변수. 실행 스크립트는 **사용자 범위 환경변수**에 있는 키도 읽어 온다. 공식 API 키만 지원하며, 소비자 구독 계정 세션·브라우저 자동 로그인은 쓰지 않는다.

비용 한도 기본값: 하루 $5, 한 달 $50 (설정에서 변경). 초과하면 LLM 호출이 막히고 알림이 남는다.

## 테스트

```powershell
cd backend; .\.venv\Scripts\python.exe -m pytest -q
```

단위 + 통합 테스트(30개, 카카오 연동 포함). 외부 API 를 부르지 않는다(Mock·RSS 스텁).

## 10단계 검증 시나리오

```powershell
cd backend; .\.venv\Scripts\python.exe scripts\scenario.py --mock
```

API·워커를 별도 프로세스로 띄워 (포트 8811, `backend\data-demo` — 실제 업무 DB 와 분리) 프로젝트 생성 → 회의록 PDF 2건 업로드 → 분석·기억 저장 → 이전 협의 비교 → 웹 시장조사 → 출처 포함 보고서 → DOCX 다운로드 → 승인 후 업무 등록 → API 재시작 후 유지 → 예약 브리핑 자동 실행을 차례로 확인한다. `--mock` 을 빼면 키가 있는 실제 LLM 을 쓴다(1회 약 $0.8). 결과는 `data-demo\scenario-result.json`, 데모 계정은 `data-demo\DEMO_ACCOUNT.txt`.

## 백업·복구

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
```

`backend\data\backups\office-YYYYmmdd-HHMMSS.zip` (DB + 업로드 + 생성 문서). 워커가 켜져 있으면 매일 03시(KST)에 자동 백업하고 최근 14개만 남긴다(설정 `backup`). 복구(API·워커를 끈 상태에서): `python -m app.cli restore <zip>`, 비밀번호 재설정: `python -m app.cli reset-password <email>` (`backend` 폴더, 가상환경 파이썬으로).

`backend\data\master.key` 는 저장된 API 키를 푸는 열쇠다. 잃어버리면 설정 화면에서 키를 다시 넣어야 한다. 백업 zip 에는 포함되지 않으니 따로 보관할 것.

## 데이터 위치

`backend\data\` — `office.db`(SQLite), `uploads\`, `generated\`(보고서 DOCX), `backups\`, `master.key`. git 에 올라가지 않는다.
