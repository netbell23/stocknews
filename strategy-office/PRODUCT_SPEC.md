# PRODUCT_SPEC — Personal AI Strategy Office

## 1. 제품 정의
스토리타코 CSO 1인을 위한 **AI 경영전략 운영체제**. 채팅 서비스가 아니라, 프로젝트·문서·의사결정·파트너 협의 이력을
계속 기억하고, 요청을 계획으로 쪼개 전문 에이전트에게 맡기고, 근거가 붙은 결과물(보고서·DOCX)을 만들고, 후속 업무까지
관리하는 **Command Center**.

업무 사이클: 정보 수집 → 의도 이해 → 계획 → 에이전트 배정 → 실행 → 검증 → 결과물 → **사용자 승인** → 지식 저장 → 후속 업무.

## 2. 사용자
- 주 사용자: 스토리타코 CSO (Windows PC, 한국어 기본, 영/일/중 자료 다룸)
- 업무 영역: 전략기획·신사업, 글로벌 게임 개발/퍼블리싱, Steam/모바일/콘솔/XR 시장, FMV, AI 캐릭터 플랫폼,
  생성형 AI 게임 기술, 스마트 글라스/공간컴퓨팅, 투자·IR·가치평가, 해외 협상, 문체부·콘진원 정책, 문화기술 R&D, 보고서 작성.

## 3. 출력 원칙 (모든 에이전트 공통 시스템 프롬프트에 반영)
단순 요약보다 **사업적 의미 · 기회/리스크 · 수익화 · 경쟁우위 · 실행 가능성 · 구체적 다음 행동**을 우선한다.
- 사실(fact)과 추정(estimate)을 구분하고 추정에는 산출 근거를 붙인다.
- 재무 수치에는 계산식·전제·통화·기준일을 붙인다.
- 계약 조건(합의됨)과 미합의 제안(proposed)·미결(open)을 구분한다.
- 정책·지원사업은 공식 공고문 우선, 사업연도·수정 공고 여부 확인.
- 보고서 구조: Executive Summary → 핵심 분석 → 근거 및 수치 → 사업적 시사점 → 실행 전략 → 다음 액션 → 출처.

## 4. 에이전트 조직
| 키 | 이름 | Phase 1 상태 |
|---|---|---|
| `chief` | AI Chief of Staff (비서실장) | **구현** — 채팅, 의도분석, 계획 수립(JSON), 계획 실행·최종 검토 |
| `market` | Market Intelligence | **부분** — 출처 기반 웹 리서치(Claude web_search / RSS), 신뢰도·날짜 저장 |
| `strategy` | Strategy & Business | **부분** — 계획 단계 실행 + 전략 보고서 생성 |
| `finance` | Investment & Finance | 프롬프트만 (계획 단계로 배정 가능, 전용 도구 없음) — Phase 2 |
| `global` | Global Business | **부분** — 회의록 분석, 이전 협의 비교(합의/제안/미결 구분) |
| `policy` | Policy & R&D | 프롬프트만 — 공고 모니터링은 Phase 2 |
| `assistant` | Executive Assistant | **부분** — 업무/마감 관리, 일일 정리 자동화. 메일·캘린더는 Phase 2 |

## 5. Phase 1 기능 범위 (이번 구현)
1. 로그인(최초 1회 소유자 계정 설정), 세션, 기본 설정
2. Command Center 대시보드 (실데이터만, 데이터 없으면 빈 상태 표시)
3. AI 비서실장 채팅 (RAG 컨텍스트 + 출처 표시) / 계획 수립 → 검토 → 실행
4. LLM Provider Adapter: Anthropic(실연동 검증), OpenAI·Gemini(코드 구현, 키 없어 미검증), Mock
5. 프로젝트 템플릿 10종, 프로젝트·업무·리스크·일정·파트너 관리, 근거 연결된 상태 변경
6. 파일 업로드·파싱·청킹·하이브리드 검색 (PDF/DOCX/PPTX/XLSX/CSV/TXT/MD/HWPX/HWP(실험)/이미지(LLM 비전))
7. 출처 기반 웹 리서치 (URL·작성일·사건일·수집일·신뢰도)
8. 장기 기억 8분류 + 변경 이력 + 열람/수정/삭제
9. 업무·실행 이력·LLM 호출 비용 기록
10. Word(DOCX) 보고서 생성·다운로드
11. 정기 브리핑 스케줄러 + 별도 워커 (중복방지·재시도·취소·로그·실패알림·비용한도·중복보고 최소화)
12. 승인 센터 (AI가 제안한 후속 업무 등록 등은 승인 후 실행)

## 6. 화면 구조
좌측 13개 메뉴(Command Center, AI 비서실장, AI Agents, Projects, Market Intelligence, Investment & Finance,
Global Business, Policy & R&D, Knowledge Base, Automations, Documents, Approval Center, Settings),
중앙 작업 영역, 우측 AI 업무 비서(빠른 요청) + 실행 중 작업 패널. 모바일에서는 좌·우 패널이 드로어로 바뀐다.
미구현 화면은 "Phase 2 — 미구현" 배지를 달고 실제 동작하는 것처럼 보이지 않게 한다.

## 7. 데모/실데이터 구분
- `is_demo` 플래그(프로젝트·기억·문서)와 화면 배지 "DEMO".
- Mock Provider로 생성된 응답은 `provider=mock` 으로 기록되고 "MOCK 응답" 배지가 붙는다.
- 진행률은 업무 완료 수로만 계산(AI가 생성한 % 없음).

## 8. 수용 시나리오 (설치 후 검증)
1. 신규 FMV 프로젝트 생성 → 2. 회의록 PDF 업로드 → 3. AI 분석·프로젝트 기억 저장 → 4. 이전 협의와 비교 →
5. 웹 시장조사 → 6. 근거·출처 포함 전략보고서 → 7. DOCX 다운로드 → 8. 후속 업무 등록(승인) →
9. 재시작 후 유지 → 10. 정기 브리핑 실행·기록. 검증 스크립트: `backend/scripts/scenario.py`.
