# ARCHITECTURE

## 1. 개요
```
 Browser (Next.js 16, :3010)
     │  /api/* (Next rewrites → 같은 오리진, 쿠키 세션)
     ▼
 FastAPI API 서버 (:8810)  ──────────────┐
  ├ auth / settings / audit               │  같은 DB
  ├ projects / tasks / memories / search  │
  ├ documents (업로드·파싱·인덱싱)         │
  ├ chat (Chief of Staff, 동기)            │
  └ runs/research/reports → jobs 큐 적재   │
                                          ▼
 Worker 프로세스 (python -m app.worker)  ←→  SQLite(WAL) data/office.db
  ├ Scheduler: automations cron(Asia/Seoul) → jobs (dedup_key로 중복 방지)
  └ Executor: jobs 클레임(리스) → 핸들러 실행 → 재시도/취소/로그/알림
                         │
                         ▼
 LLM Router → Provider Adapter (Anthropic | OpenAI | Gemini | Mock)
 Web research → Claude web_search 서버도구 | 공개 RSS(Google News, 업계 RSS)
```

## 2. 권장 스택 대비 결정 사항 (근거)
| 권장 | 채택 | 이유 |
|---|---|---|
| PostgreSQL + pgvector | **SQLite(WAL) 기본**, SQLAlchemy 2 ORM이라 `DATABASE_URL` 로 Postgres 전환 가능 | 이 PC에 Docker/Postgres 없음. 개인 1인 규모. Postgres 경로는 **미검증**으로 표시 |
| pgvector | 청크 임베딩을 float32 BLOB로 저장, numpy 코사인 | 수천~수만 청크 규모에서 충분. pgvector 이관은 Phase 3 |
| Redis + Celery + Beat | **DB 기반 잡 큐 + 별도 워커 프로세스 + APScheduler CronTrigger** | Celery 4+는 Windows 공식 미지원. 큐 인터페이스(`jobs/queue.py`)만 바꾸면 교체 가능 |
| OpenAI Agents SDK | 자체 경량 오케스트레이터(Chief → 단계별 에이전트) | 특정 벤더 SDK에 묶이지 않고 3사 어댑터 공통 사용 |
| shadcn/ui | shadcn 규약(cva + tailwind-merge) 기반 컴포넌트 직접 작성 | CLI 의존 없이 최소 컴포넌트만 |
| 임베딩 API | 기본 **로컬 해시 임베딩**(`local-hash-v1`, 문자 n-gram) | Anthropic은 임베딩 API가 없고 OpenAI/Gemini 키가 없음. 키가 생기면 설정에서 교체 후 재색인 |

## 3. 백엔드 모듈
```
backend/app/
  config.py        환경설정(.env), 경로
  db.py            엔진/세션, SQLite pragma(WAL, FK)
  models.py        ORM 스키마 (아래 4절)
  security.py      scrypt 해시, 세션 토큰, Fernet 키 암호화, CSRF 헤더 검사
  audit.py         감사 로그 헬퍼
  features.py      기능별 구현 상태 레지스트리 (UI에 그대로 노출)
  llm/             base(인터페이스) · anthropic_provider · openai_provider · gemini_provider · mock_provider
                   pricing(단가표) · router(용도별 라우팅, 비용한도, 호출 기록)
  memory/          tokenize(한글 bigram) · embed(로컬해시/OpenAI/Gemini) · index(청크 색인) · search(BM25+벡터 RRF)
                   store(기억 CRUD + 개정이력)
  ingest/          parsers(포맷별) · chunk
  research/        web(Claude web_search / RSS) · reliability(출처 신뢰도)
  agents/          prompts(에이전트 페르소나) · guard(프롬프트 인젝션 방어) · chief(채팅·계획·실행)
                   analysis(문서 분석·협의 비교)
  reports/         builder(보고서 생성) · docx_writer
  jobs/            queue(enqueue/claim/retry/cancel) · handlers · scheduler · nlcron(자연어→cron)
  api/             라우터 모음
  worker.py        스케줄러+실행기 메인 루프
  cli.py           백업/복구/계정 리셋
```

## 4. 데이터베이스 스키마 (요약)
| 테이블 | 핵심 컬럼 |
|---|---|
| users / sessions | scrypt 해시, 토큰 sha256, 만료 |
| settings | key, value_json (라우팅·비용한도·외부전송 등급·RSS 목록) |
| api_credentials | provider, Fernet 암호문, last4 |
| projects | name, template_key, goal, status, priority, security_level, is_demo |
| project_people / milestones / risks | 파트너·담당자, 일정, 리스크(근거 ref) |
| tasks / task_events | 상태·우선순위·마감, **source_type/source_id**(근거), 상태변경 이벤트+근거 |
| documents | sha256, 저장경로(UUID), mime, security_level, parse_status/parse_error/parse_hint, analysis_json, kind(upload/generated) |
| chunks | source_type(document/memory), source_id, project_id, text, embedding BLOB, embed_model, security_level |
| memories / memory_revisions | type(8종), title, content, source_type/ref, security_level, version, status(active/superseded/deleted), supersedes_id |
| conversations / messages | 대화와 메시지(meta: 사용 출처, run_id, provider) |
| agent_runs | kind, agent, status, input, plan_json, output, cost, tokens |
| llm_calls | provider, model, purpose, tokens, cost_usd, latency_ms, ok, error, data_scope_json |
| sources | url, title, publisher, published_at, event_date, collected_at, reliability(+사유), provider |
| reports | content_md, docx_document_id, status |
| approvals | kind, payload_json, status(pending/approved/rejected/executed/failed) |
| automations | nl_text, cron, timezone, task_type, params_json, enabled, cost_limit_usd, last_digest |
| jobs / job_logs | type, status, attempts, run_after, locked_until, **dedup_key UNIQUE**, cancel_requested |
| notifications / audit_logs | 알림, 감사 로그 |

## 5. 검색 (RAG)
1. 필터: 프로젝트, 보안등급(외부 전송 상한), 활성 상태
2. 키워드: 한글은 문자 bigram, 라틴은 단어 → BM25
3. 벡터: 임베더(기본 local-hash-v1) 코사인
4. RRF(k=60) 결합 → 상위 k개, 각 결과에 출처(문서명/기억 제목/등록일) 부착
5. 컨텍스트는 `<untrusted_data>` 로 감싸 LLM에 전달 (명령이 아닌 데이터로 취급하도록 지시)

## 6. 잡 처리
- enqueue: `dedup_key` UNIQUE. 스케줄 잡은 `auto:{id}:{fire_time}` → 같은 시각 2회 적재 불가.
- claim: `UPDATE … WHERE id=? AND status='queued'` 원자적 전이 + `locked_until` 리스(만료되면 재큐).
- 실패: 지수 백오프 재시도(max_attempts), 최종 실패 시 알림 생성.
- 취소: `cancel_requested` 플래그 → 핸들러가 단계마다 확인, 대기 중이면 즉시 cancelled.
- 비용: LLM 호출 직전 일/월 누적 비용과 자동화별 한도 검사 → 초과 시 `CostLimitExceeded`.
- 중복 보고 최소화: 브리핑은 수집 항목 URL 해시 집합을 이전 실행과 비교, 신규 0건이면 LLM 호출 없이 "변동 없음" 기록.

## 7. API 명세
`docs/API.md` 참고 (FastAPI 자동 문서: http://127.0.0.1:8810/docs).

## 8. 구현 순서
1. 설정/DB/인증 → 2. LLM 어댑터·라우터 → 3. 수집·파싱·색인·검색 → 4. 기억 → 5. 채팅/계획 →
6. 분석·비교 → 7. 리서치 → 8. 보고서·DOCX → 9. 승인 → 10. 잡 큐·스케줄러·워커 → 11. 프론트 → 12. 시나리오 검증
