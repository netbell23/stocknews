"""초기 데이터: 프로젝트 템플릿, 자동화 템플릿(모두 비활성), 사용자·회사 기본 기억."""
from __future__ import annotations

from sqlalchemy.orm import Session

from .jobs.handlers import IMPLEMENTED_AUTOMATIONS
from .memory import store
from .models import Automation, Memory, Project

PROJECT_TEMPLATES = [
    {"key": "corp_strategy", "name": "스토리타코 경영전략", "goal": "전사 전략 방향·포트폴리오·핵심 KPI 관리", "priority": "high"},
    {"key": "fmv", "name": "FMV 게임 사업", "goal": "FMV 게임 제작·글로벌 퍼블리싱·사업개발", "priority": "high"},
    {"key": "ai_character", "name": "AI 캐릭터 플랫폼", "goal": "AI 캐릭터 플랫폼 사업화(BM·파트너·기술)", "priority": "high"},
    {"key": "global_publishing", "name": "글로벌 퍼블리싱", "goal": "일본·중국·대만·북미·동남아 퍼블리싱 파트너십", "priority": "medium"},
    {"key": "new_game", "name": "신규 게임 개발", "goal": "신규 타이틀 기획·개발 의사결정", "priority": "medium"},
    {"key": "ir", "name": "투자 유치 및 IR", "goal": "투자 유치·기업가치 평가·IR 자료", "priority": "high"},
    {"key": "xr_glasses", "name": "AI 스마트 글라스 및 XR", "goal": "스마트 글라스·공간컴퓨팅 사업 기회 검토", "priority": "medium"},
    {"key": "ct_rnd", "name": "문화기술 R&D", "goal": "문화기술 R&D 과제 기획·평가", "priority": "medium"},
    {"key": "policy", "name": "정부 정책 및 지원사업", "goal": "문체부·콘진원·중기부 정책·지원사업 대응", "priority": "medium"},
    {"key": "personal", "name": "기타 개인 업무", "goal": "기타 업무", "priority": "low"},
]

AUTOMATION_TEMPLATES = [
    {"name": "매일 오전 7시 글로벌 게임·AI 산업 브리핑", "cron": "0 7 * * *", "task_type": "briefing", "cost": 0.5},
    {"name": "매일 오전 9시 중요 이메일·일정 정리", "cron": "0 9 * * *", "task_type": "mail_calendar", "cost": 0.5},
    {"name": "매일 오후 6시 당일 업무·미결 사항 정리", "cron": "0 18 * * *", "task_type": "eod_review", "cost": 0.2},
    {"name": "매주 월요일 주간 전략 보고서", "cron": "0 8 * * mon", "task_type": "weekly_review", "cost": 0.5},
    {"name": "매월 1일 월간 게임산업·경영전략 보고서", "cron": "0 8 1 * *", "task_type": "monthly_review", "cost": 1.0},
    {"name": "신규 정부지원사업·R&D 공고 감지", "cron": "0 10 * * mon-fri", "task_type": "grant_watch", "cost": 0.5},
    {"name": "주요 파트너사·경쟁사 중요 뉴스 감지", "cron": "0 12 * * *", "task_type": "watch_news", "cost": 0.5,
     "params": {"queries": []}},
]


def ensure_seed(db: Session) -> None:
    if db.query(Automation).count() == 0:
        for t in AUTOMATION_TEMPLATES:
            db.add(Automation(name=t["name"], nl_text=t["name"], cron=t["cron"], task_type=t["task_type"],
                              params=t.get("params") or {}, enabled=False, cost_limit_usd=t["cost"],
                              implemented=t["task_type"] in IMPLEMENTED_AUTOMATIONS))
        db.commit()


def create_initial_workspace(db: Session, user_name: str) -> None:
    ensure_seed(db)
    if db.query(Project).count() == 0:
        for t in PROJECT_TEMPLATES:
            db.add(Project(name=t["name"], template_key=t["key"], goal=t["goal"], priority=t["priority"]))
        db.commit()
    if db.query(Memory).filter(Memory.type.in_(["user_profile", "company"])).count() == 0:
        store.create(db, type="user_profile", title="사용자 역할",
                     content=f"{user_name} — 스토리타코 CSO. 전략기획·신사업, 글로벌 게임 개발/퍼블리싱, Steam·모바일·콘솔·XR 시장, "
                             "FMV, AI 캐릭터 플랫폼, 스마트 글라스, 투자·IR·가치평가, 해외 협상(일·중·대만·북미·동남아), "
                             "문체부·콘진원 정책, 문화기술 R&D, 경영진 보고서 작성을 담당.",
                     source_type="system", created_by="system:seed", security_level="internal")
        store.create(db, type="user_profile", title="업무 선호",
                     content="한국어 기본, 영·일·중 자료 조사/번역. 단순 요약보다 사업적 의미·기회/리스크·수익화·경쟁우위·실행 가능성·"
                             "다음 행동을 우선. Windows PC 사용.",
                     source_type="system", created_by="system:seed", security_level="internal")
        store.create(db, type="company", title="스토리타코 개요",
                     content="글로벌 게임 개발 및 퍼블리싱 회사. 주요 축: FMV 게임, AI 캐릭터 플랫폼, 글로벌 퍼블리싱, XR/스마트 글라스. "
                             "(상세 회사 정보는 Knowledge Base에서 직접 보완하세요)",
                     source_type="system", created_by="system:seed", security_level="internal")
