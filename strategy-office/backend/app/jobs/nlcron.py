"""자연어 → cron(APScheduler crontab: 분 시 일 월 요일, 요일은 mon..sun 이름 사용).

규칙 기반으로 먼저 해석하고, 실패하면 LLM(경량 모델)에 맡긴다.
"""
from __future__ import annotations

import re

from apscheduler.triggers.cron import CronTrigger

DOW = {"월": "mon", "화": "tue", "수": "wed", "목": "thu", "금": "fri", "토": "sat", "일": "sun"}

TASK_RULES = [
    (r"경쟁사|파트너사?|모니터링|감지", "watch_news"),
    (r"공고|지원사업|R&D", "grant_watch"),
    (r"이메일|메일|일정", "mail_calendar"),
    (r"주간", "weekly_review"),
    (r"월간", "monthly_review"),
    (r"미결|당일 업무|업무 정리|마감", "eod_review"),
    (r"브리핑|뉴스|동향|산업", "briefing"),
]


def _time(text: str) -> tuple[int, int] | None:
    m = re.search(r"(오전|오후|아침|저녁|밤)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?", text)
    if not m:
        m2 = re.search(r"(\d{1,2}):(\d{2})", text)
        return (int(m2.group(1)), int(m2.group(2))) if m2 else None
    ampm, h = m.group(1), int(m.group(2))
    minute = int(m.group(3)) if m.group(3) else (30 if m.group(4) else 0)
    if ampm in ("오후", "저녁", "밤") and h < 12:
        h += 12
    return h % 24, minute


def parse_schedule(text: str) -> str | None:
    t = text.replace(" ", " ")
    m = re.search(r"(\d+)\s*분\s*마다", t)
    if m:
        return f"*/{int(m.group(1))} * * * *"
    m = re.search(r"(\d+)\s*시간\s*마다", t)
    if m:
        return f"0 */{int(m.group(1))} * * *"
    if "매시간" in t or "매 시간" in t:
        return "0 * * * *"
    hm = _time(t)
    h, mi = hm if hm else (9, 0)
    m = re.search(r"매월\s*(\d{1,2})\s*일", t)
    if m:
        return f"{mi} {h} {int(m.group(1))} * *"
    if "평일" in t:
        return f"{mi} {h} * * mon-fri"
    days = re.findall(r"([월화수목금토일])요일", t)
    if days and ("매주" in t or "요일마다" in t or "마다" in t or "매" in t):
        return f"{mi} {h} * * {','.join(dict.fromkeys(DOW[d] for d in days))}"
    if "매일" in t or "날마다" in t or hm:
        return f"{mi} {h} * * *"
    return None


def guess_task_type(text: str) -> str:
    for pat, tt in TASK_RULES:
        if re.search(pat, text, re.I):
            return tt
    return "briefing"


def extract_queries(text: str) -> list[str]:
    """'A, B, C의 뉴스' 같은 표현에서 감시 대상 추출."""
    m = re.search(r"[:：]\s*(.+)$", text)
    seg = m.group(1) if m else ""
    if not seg:
        m = re.search(r"([\w가-힣 ,/·&]+?)(?:의|관련)?\s*(?:중요\s*)?(?:뉴스|소식|동향)", text)
        seg = m.group(1) if m else ""
    parts = [p.strip() for p in re.split(r"[,/·]|\s및\s|\s와\s|\s과\s", seg) if p.strip()]
    stop = {"매일", "매주", "오전", "오후", "주요", "중요", "경쟁사", "파트너사", "파트너"}
    return [p for p in parts if p not in stop and not re.search(r"\d+시", p)][:10]


def validate_cron(expr: str, tz: str = "Asia/Seoul") -> bool:
    try:
        CronTrigger.from_crontab(expr, timezone=tz)
        return True
    except ValueError:
        return False


def describe(expr: str) -> str:
    parts = expr.split()
    if len(parts) != 5:
        return expr
    mi, h, dom, _mon, dow = parts
    when = f"{h}시 {mi}분" if h.isdigit() and mi.isdigit() else f"{h}시 {mi}분 패턴"
    if dow != "*":
        return f"매주 {dow} {when}"
    if dom != "*":
        return f"매월 {dom}일 {when}"
    return f"매일 {when}"
