package com.storytaco.glassminutes.core.glossary

import com.storytaco.glassminutes.core.keyword.KeywordExtractor

/**
 * 기능 2: 발화에서 용어집 항목을 찾아낸다.
 *
 * 세 가지 표면형을 모두 시도한다. 하나만으로는 한국어 발화를 놓친다:
 * 1. **원본 토큰** — "API"
 * 2. **조사 제거형** — "API가" → "API"
 * 3. **연속 n-gram** — "런웨이 계산" 같은 여러 어절 용어
 *
 * 한 번 보여준 용어를 계속 다시 띄우면 HUD가 사전이 되어 버린다.
 * [repeatSuppressMs] 동안은 같은 항목을 억제한다.
 */
class GlossaryMatcher(
    private val glossary: Glossary,
    private val extractor: KeywordExtractor = KeywordExtractor(),
    /** 기본 10분. 회의 내내 같은 용어가 반복돼도 뜻풀이는 한 번이면 족하다. */
    private val repeatSuppressMs: Long = 10 * 60 * 1_000,
    /** 여러 어절 용어를 몇 어절까지 이어 붙여 볼지. */
    private val maxNgram: Int = 3,
) {

    private val shownAtMs = HashMap<String, Long>()

    /** [text]에서 처음 발견된, 아직 억제되지 않은 용어를 돌려준다. 없으면 null. */
    fun match(text: String, nowMs: Long): GlossaryEntry? {
        if (glossary.size == 0) return null

        val rawTokens = text.split(SPLIT).filter { it.isNotBlank() }
        if (rawTokens.isEmpty()) return null

        // 긴 표현이 짧은 표현보다 구체적이므로 n-gram을 먼저 본다.
        for (n in maxNgram downTo 1) {
            for (i in 0..rawTokens.size - n) {
                val group = rawTokens.subList(i, i + n)
                val hit = glossary.lookup(group.joinToString(" "))
                    // 마지막 어절에 붙은 조사를 떼고 한 번 더 본다.
                    // "번 레이트를" 같은 형태를 놓치면 여러 어절 용어는 사실상 안 잡힌다.
                    ?: glossary.lookup(
                        (group.dropLast(1) + stripJosa(group.last())).joinToString(" ")
                    )

                if (hit != null && !isSuppressed(hit, nowMs)) return hit
            }
        }
        return null
    }

    /** 실제로 HUD에 띄운 항목을 기록한다. 억제 타이머가 여기서 시작된다. */
    fun markShown(entry: GlossaryEntry, nowMs: Long) {
        shownAtMs[entry.term] = nowMs
    }

    fun reset() = shownAtMs.clear()

    /** 단일 어절일 때만 조사를 뗀다. 추출기의 규칙을 재사용해 동작을 일치시킨다. */
    private fun stripJosa(token: String): String =
        extractor.extract(token).firstOrNull() ?: token

    private fun isSuppressed(entry: GlossaryEntry, nowMs: Long): Boolean {
        val shown = shownAtMs[entry.term] ?: return false
        return nowMs - shown < repeatSuppressMs
    }

    private companion object {
        val SPLIT = Regex("[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9]+")
    }
}
