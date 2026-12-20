"""기능별 구현 상태 레지스트리 — Settings 화면에 그대로 노출된다. 상태를 부풀리지 말 것.

status: done(구현·검증) / partial(일부) / unverified(코드 있음·실검증 못함) / planned(미구현)
"""
FEATURES = [
    ("auth", "로그인·세션·최초 계정 설정", "done", "단일 소유자. RBAC·2FA 미구현"),
    ("command_center", "Command Center 대시보드", "done", "실데이터만 표시"),
    ("chief_chat", "AI 비서실장 채팅 (RAG)", "done", ""),
    ("chief_plan", "계획 수립 → 검토 → 실행", "done", "단계별 전문 에이전트 실행 후 비서실장 최종 검토"),
    ("llm_anthropic", "Anthropic Claude 연동", "done", "web_search 서버도구 포함"),
    ("llm_openai", "OpenAI 연동", "unverified", "REST 어댑터 구현, 키 없어 실호출 미검증"),
    ("llm_gemini", "Gemini 연동", "unverified", "REST 어댑터 구현, 키 없어 실호출 미검증"),
    ("llm_mock", "Mock Provider", "done", "키 없을 때 자동 사용, MOCK 배지"),
    ("routing", "용도별 모델 라우팅·비용/지연/오류 기록", "done", "설정 화면에서 변경"),
    ("cross_validation", "모델 교차 검증", "planned", "Phase 2"),
    ("projects", "프로젝트·업무·리스크·일정·파트너", "done", "진행률은 업무 완료 수로만 계산"),
    ("upload_pdf_docx_pptx_xlsx_csv_txt", "파일 업로드·파싱 (PDF/DOCX/PPTX/XLSX/CSV/TXT/MD)", "done", ""),
    ("upload_hwpx", "HWPX 파싱", "done", "본문 문단 텍스트 추출"),
    ("upload_hwp", "HWP(5.0) 파싱", "partial", "실험적: 본문 문단만, 배포용/암호화 문서 불가"),
    ("upload_image", "이미지·스캔 문서 판독", "partial", "Claude 비전 사용(외부 전송). 로컬 OCR 없음"),
    ("search", "하이브리드 검색 (BM25 + 벡터)", "done", "기본 임베딩은 로컬 해시(어휘 기반)"),
    ("semantic_embedding", "의미 임베딩(OpenAI/Gemini)", "unverified", "키 없어 미검증"),
    ("pgvector", "PostgreSQL + pgvector", "planned", "현재 SQLite"),
    ("memory", "장기 기억 8분류 + 개정 이력 + 열람/수정/삭제", "done", ""),
    ("doc_analysis", "문서 분석 → 프로젝트 기억 저장", "done", ""),
    ("consult_compare", "이전 협의 비교 (합의/제안/미결)", "done", ""),
    ("web_research", "출처 기반 웹 리서치", "done", "Claude web_search 또는 Google News RSS"),
    ("report_docx", "Word(DOCX) 전략 보고서", "done", "출처 ID 검증·근거 미확인 표시"),
    ("report_pptx_xlsx_pdf", "PPT·Excel·PDF 생성", "planned", "Phase 2"),
    ("approvals", "승인 센터", "done", "AI 제안(후속 업무 등록 등)은 승인 후 실행"),
    ("scheduler", "정기 작업 스케줄러 + 워커", "done", "DB 큐, 중복방지·재시도·취소·로그·알림·비용한도"),
    ("auto_briefing", "자동화: 산업 브리핑 / 뉴스 감지", "done", "공개 RSS 기반"),
    ("auto_reviews", "자동화: 일·주·월간 업무 보고", "done", "DB 업무 데이터 기반"),
    ("auto_mail", "자동화: 이메일·일정 정리", "planned", "Gmail/Calendar OAuth 필요 (Phase 2)"),
    ("auto_grants", "자동화: 지원사업·R&D 공고 감지", "planned", "공식 공고 수집기 (Phase 2)"),
    ("nl_automation", "자연어 자동화 등록", "done", "규칙 기반 해석 + LLM 보조"),
    ("conn_google", "Gmail·Calendar·Drive OAuth", "planned", "Phase 2"),
    ("conn_ms_slack_notion", "Outlook·OneDrive·Slack·Notion·MCP", "planned", "인터페이스만 문서화 (Phase 3)"),
    ("conn_local_folder", "Windows 로컬 업무 폴더", "planned", "파일시스템 범위 제한 설계 필요"),
    ("finance_tools", "투자·재무 전용 계산 도구", "planned", "Phase 2"),
    ("policy_monitor", "정책·공고 모니터링", "planned", "Phase 2"),
    ("audit", "감사 로그", "done", ""),
    ("backup", "백업 (CLI + 매일 자동)", "done", "워커가 매일 03시(KST) 백업, 14개 보관. master.key 는 별도 보관"),
    ("kakao_send", "카카오톡 알림 (나에게 보내기)", "unverified", "공식 API. 승인요청·브리핑·보고·완료·실패 알림. 사용자 연결 후 실발송 확인 필요"),
    ("kakao_commands", "카카오톡 명령 (나와의 채팅 PC 자동화)", "unverified", "비공식 창 자동화. 이 PC에서 나와의 채팅 읽기 확인(2026-12-20). 카톡 연결 후 답장 실발송 확인 필요. 외부영향 승인은 웹에서만"),
    ("dark_mode", "다크 모드", "done", ""),
    ("mobile", "모바일 반응형", "partial", "레이아웃 대응, 전용 최적화는 Phase 3"),
    ("voice", "음성 업무 입력", "planned", "Phase 3"),
]


def as_list() -> list[dict]:
    return [{"key": k, "name": n, "status": s, "note": note} for k, n, s, note in FEATURES]
