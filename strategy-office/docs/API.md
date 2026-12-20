# API 명세 (Phase 1)

`app.openapi()` 에서 자동 생성. 요청·응답 스키마 전체는 API 실행 중 http://127.0.0.1:8810/docs 에서 확인.

## 공통 규칙

- 인증: `POST /api/auth/setup`(최초 1회) · `POST /api/auth/login` → HttpOnly 쿠키 `so_session`(7일). `/api/health`, `/api/auth/status` 외에는 로그인 필요.
- CSRF: 변경 요청(POST/PUT/PATCH/DELETE)은 `X-SO-CSRF: 1` 헤더 필수 — 없으면 403.
- 시간: DB 는 UTC, 화면·스케줄은 Asia/Seoul.
- 오래 걸리는 작업(문서 분석·리서치·보고서·계획 실행·자동화)은 `job_id` 를 돌려주고 워커가 처리 → `GET /api/jobs/{id}` 로 상태·로그 확인.
- 외부에 영향을 주는 작업은 즉시 실행하지 않고 `/api/approvals` 로 들어간다. 승인 후에도 Phase 1 에서는 내부 업무 등록만 실제 실행된다.

## health

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/health` |  |  |  |

## auth

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/auth/status` |  |  |  |
| POST | `/api/auth/setup` |  | email, name, password |  |
| POST | `/api/auth/login` |  | email, password |  |
| POST | `/api/auth/logout` |  |  |  |
| GET | `/api/auth/me` |  |  |  |

## projects

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/projects/templates` |  |  |  |
| GET | `/api/projects` |  |  |  |
| POST | `/api/projects` |  | name, template_key, goal, description, status, priority, security_level |  |
| GET | `/api/projects/{pid}` |  |  |  |
| PATCH | `/api/projects/{pid}` |  | name, goal, description, status, priority, security_level |  |
| POST | `/api/projects/{pid}/people` |  | name, organization, role, kind, notes |  |
| POST | `/api/projects/{pid}/risks` |  | title, severity, mitigation, status |  |
| POST | `/api/projects/{pid}/milestones` |  | title, due_date, status |  |

## risks

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| PATCH | `/api/risks/{rid}` |  | title, severity, mitigation, status |  |

## tasks

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/tasks` | project_id, status |  |  |
| POST | `/api/tasks` |  | title, project_id, description, priority, due_date, owner |  |
| PATCH | `/api/tasks/{tid}` |  | title, description, priority, due_date, owner, status, evidence_type, evidence_id, note |  |
| GET | `/api/tasks/{tid}/events` |  |  |  |

## documents

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| POST | `/api/documents` |  | multipart: file, project_id, security_level, analyze |  |
| GET | `/api/documents` | project_id, kind |  |  |
| GET | `/api/documents/{did}` |  |  |  |
| DELETE | `/api/documents/{did}` | confirm |  | 사용자가 직접 요청한 삭제만 허용(confirm=true 필수). AI는 이 API를 호출하지 않는다. |
| GET | `/api/documents/{did}/download` |  |  |  |
| POST | `/api/documents/{did}/analyze` |  |  |  |
| POST | `/api/documents/compare` |  | previous_id, current_id |  |

## memories

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/memories` | type, project_id, status, q |  |  |
| POST | `/api/memories` |  | type, title, content, project_id, security_level, tags |  |
| GET | `/api/memories/{mid}` |  |  |  |
| PATCH | `/api/memories/{mid}` |  | title, content, security_level, reason |  |
| DELETE | `/api/memories/{mid}` |  |  | 소프트 삭제(검색·컨텍스트에서 제외, 이력은 보존). |

## search

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/search` | q, project_id, k |  |  |
| POST | `/api/search/reindex` |  |  |  |

## chat

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| POST | `/api/chat` |  | message, conversation_id, project_id |  |

## conversations

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/conversations` |  |  |  |
| GET | `/api/conversations/{cid}/messages` |  |  |  |

## runs

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| POST | `/api/runs/plan` |  | request, project_id |  |
| POST | `/api/runs/{rid}/execute` |  |  |  |
| GET | `/api/runs` | kind, project_id, limit |  |  |
| GET | `/api/runs/{rid}` |  |  |  |

## research

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| POST | `/api/research` |  | query, project_id |  |

## sources

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/sources` | project_id, run_id, limit |  |  |

## reports

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| POST | `/api/reports` |  | topic, project_id, research |  |
| GET | `/api/reports` | kind, project_id, limit |  |  |
| GET | `/api/reports/{rid}` |  |  |  |

## approvals

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/approvals` | status |  |  |
| POST | `/api/approvals/{aid}/approve` |  | selected, note |  |
| POST | `/api/approvals/{aid}/reject` |  | selected, note |  |

## automations

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/automations` |  |  |  |
| POST | `/api/automations` |  | nl_text, name, cron, task_type, queries, cost_limit_usd, enabled |  |
| POST | `/api/automations/parse` |  | nl_text, name, cron, task_type, queries, cost_limit_usd, enabled | 자연어 → 제안(저장하지 않음). 규칙 해석이 안 되면 LLM 보조. |
| PATCH | `/api/automations/{aid}` |  | name, cron, enabled, cost_limit_usd, queries |  |
| DELETE | `/api/automations/{aid}` |  |  |  |
| POST | `/api/automations/{aid}/run` |  |  |  |

## jobs

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/jobs` | status, automation_id, limit |  |  |
| GET | `/api/jobs/{jid}` |  |  |  |
| POST | `/api/jobs/{jid}/cancel` |  |  |  |

## settings

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/settings` |  |  |  |
| PUT | `/api/settings` |  | routing, effort, cost, security, research, embedding, ui |  |
| PUT | `/api/settings/keys/{provider}` |  | api_key |  |
| DELETE | `/api/settings/keys/{provider}` |  |  |  |
| POST | `/api/settings/providers/{provider}/test` |  |  | 아주 짧은 실제 호출로 키를 확인한다(비용 극소). |

## usage

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/usage` | days |  |  |

## features

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/features` |  |  |  |

## audit

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/audit` | limit |  |  |

## notifications

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/notifications` |  |  |  |
| POST | `/api/notifications/read` |  |  |  |

## dashboard

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/dashboard` |  |  |  |

## kakao

| 메서드 | 경로 | 쿼리 | 본문 필드 | 설명 |
|---|---|---|---|---|
| GET | `/api/kakao/status` |  |  | 연결 여부·만료일·오늘 발송 수·브리지 상태 |
| PUT | `/api/kakao/app-keys` |  | rest_api_key, client_secret | 카카오 앱 키 저장(암호화) |
| GET | `/api/kakao/authorize-url` |  |  | 카카오 로그인·동의 URL (redirect_uri=http://localhost) |
| POST | `/api/kakao/connect` |  | redirected_url | 로그인 후 주소창 URL(code) → 전용 토큰 발급·저장 |
| DELETE | `/api/kakao` |  |  | 연결 해제(토큰 삭제) |
| POST | `/api/kakao/test` |  | text | 나와의 채팅으로 테스트 메시지 1통 |

카카오 알림·명령 설정은 `PUT /api/settings` 의 `kakao` 키(enabled, events, daily_limit, chunk_chars, max_chunks, link_base, bridge{enabled, room_title, sender, prefix, poll_sec, idle_sec}).
