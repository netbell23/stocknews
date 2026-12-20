"""PC 카카오톡 창에서 복사한 대화 텍스트 파싱 (플랫폼 무관 — 테스트 가능 부분).

복사 형식: "[이름] [오후 3:15] 메시지", 헤더 없는 줄은 앞 메시지의 이어지는 줄,
"2026년 12월 20일 토요일" 같은 날짜 구분선은 버린다(앞 메시지에 붙으면 서명이 바뀌어 중복 처리됨).
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass

LINE_RE = re.compile(r"^\[(?P<name>.+?)\]\s*\[(?P<time>[^\]]+)\]\s?(?P<msg>.*)$")
DATE_RE = re.compile(r"^\s*\d{4}년 \d{1,2}월 \d{1,2}일")


@dataclass
class ChatLine:
    name: str
    time: str
    text: str

    @property
    def sig(self) -> str:
        first = self.text.strip().split("\n")[0]
        return hashlib.sha1(f"{self.name}|{self.time}|{first}".encode()).hexdigest()[:16]


def parse(raw: str) -> list[ChatLine]:
    out: list[ChatLine] = []
    for line in (raw or "").replace("\r\n", "\n").split("\n"):
        if DATE_RE.match(line):
            continue
        m = LINE_RE.match(line)
        if m:
            out.append(ChatLine(m.group("name").strip(), m.group("time").strip(), m.group("msg")))
        elif out:
            out[-1].text += "\n" + line
    for c in out:
        c.text = c.text.rstrip()
    return out


def new_commands(lines: list[ChatLine], seen: set[str], *, sender: str | None, prefix: str = "/") -> list[ChatLine]:
    """아직 처리하지 않은, 허용 발신자의 '/' 명령. 오래된 것부터."""
    out = []
    for c in lines:
        if sender and c.name != sender:
            continue
        if not c.text.lstrip().startswith(prefix):
            continue
        if c.sig in seen:
            continue
        out.append(c)
    return out
