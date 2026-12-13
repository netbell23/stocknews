package com.storytaco.glassminutes.core.hud

/**
 * HUD 한 줄의 폭 계산.
 *
 * 요구사항은 "한 줄 최대 20자(한글 기준)"다. 라틴 문자는 한글보다 좁으므로
 * 한글·CJK = 1.0, 그 외 = 0.5 단위로 세어 시각적 폭에 맞춘다.
 *
 * DAT 공식 문서에 텍스트 길이 상한이 명시돼 있지 않으므로(2026-09 기준),
 * 이 정책이 항상 플랫폼보다 보수적인 쪽에 있도록 만드는 것이 목적이다.
 */
object TextWidth {

    const val MAX_LINE_WIDTH: Double = 20.0

    private const val ELLIPSIS = "…"

    fun isWide(ch: Char): Boolean {
        val c = ch.code
        return when {
            c in 0x1100..0x11FF -> true // 한글 자모
            c in 0x3000..0x303F -> true // CJK 문장부호
            c in 0x3130..0x318F -> true // 한글 호환 자모
            c in 0x4E00..0x9FFF -> true // CJK 통합 한자
            c in 0xAC00..0xD7A3 -> true // 한글 음절
            c in 0xFF00..0xFFEF -> true // 전각
            else -> false
        }
    }

    fun width(text: String): Double = text.sumOf { if (isWide(it)) 1.0 else 0.5 }

    /** [max] 폭에 맞춰 자른다. 잘렸을 때만 말줄임표를 붙인다. */
    fun truncate(text: String, max: Double = MAX_LINE_WIDTH): String {
        if (width(text) <= max) return text

        val budget = max - width(ELLIPSIS)
        val sb = StringBuilder()
        var used = 0.0
        for (ch in text) {
            val w = if (isWide(ch)) 1.0 else 0.5
            if (used + w > budget) break
            sb.append(ch)
            used += w
        }
        return sb.append(ELLIPSIS).toString()
    }

    fun fits(text: String, max: Double = MAX_LINE_WIDTH): Boolean = width(text) <= max
}
