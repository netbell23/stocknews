"""검색용 토크나이저. 한글/한자/가나는 문자 bigram, 라틴·숫자는 단어 단위.

한국어 조사가 붙어도("계약을", "계약은") 'bigram 계약' 이 공통이라 매칭된다.
"""
from __future__ import annotations

import re

_LATIN = re.compile(r"[a-z0-9][a-z0-9_\-\.]*[a-z0-9]|[a-z0-9]")
_CJK = re.compile(r"[぀-ヿ㐀-鿿가-힣]+")
_STOP = {"the", "a", "an", "of", "and", "or", "to", "in", "on", "for", "is", "are", "with", "by"}


def tokens(text: str) -> list[str]:
    t = text.lower()
    out = [w for w in _LATIN.findall(t) if w not in _STOP]
    for run in _CJK.findall(t):
        if len(run) == 1:
            out.append(run)
        else:
            out.extend(run[i:i + 2] for i in range(len(run) - 1))
    return out
