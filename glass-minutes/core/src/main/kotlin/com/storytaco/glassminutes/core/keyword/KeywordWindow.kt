package com.storytaco.glassminutes.core.keyword

import kotlin.math.pow

/**
 * 최근 몇 초간의 발화에서 "지금 중요한" 명사를 고른다. 요구사항 1의 "3~5초 단위" 집계 창.
 *
 * ### 왜 세그먼트 단위인가
 * STT partial은 같은 발화가 자라면서 반복 방출된다.
 * `"예산"` → `"예산 검토"` → `"예산 검토가 필요"`
 * 이걸 그냥 누적하면 "예산"이 3번 등장한 것으로 잘못 계산돼 점수가 부풀려진다.
 * 그래서 발화(segment) 단위로 **누적이 아니라 교체**한다.
 * 확정(Final)되면 호출자가 새 segmentId로 넘어간다.
 */
class KeywordWindow(
    /** 이 시간이 지난 세그먼트는 버린다. */
    private val windowMs: Long = 5_000,
    /** 점수가 절반이 되는 시간. 최근 발화에 가중치를 준다. */
    private val halfLifeMs: Long = 2_500,
    /** 한 번 띄운 키워드를 다시 띄우지 않는 기간. 같은 단어가 계속 붙어 있는 걸 막는다. */
    private val repeatSuppressMs: Long = 15_000,
) {

    private class Segment(var keywords: List<String>, var updatedAtMs: Long)

    private val segments = LinkedHashMap<Long, Segment>()
    private val shownAtMs = HashMap<String, Long>()

    /** [segmentId] 세그먼트의 키워드를 통째로 [keywords]로 교체한다. */
    fun updateSegment(segmentId: Long, keywords: List<String>, nowMs: Long) {
        val seg = segments[segmentId]
        if (seg == null) {
            segments[segmentId] = Segment(keywords, nowMs)
        } else {
            seg.keywords = keywords
            seg.updatedAtMs = nowMs
        }
        prune(nowMs)
    }

    /** 상위 [n]개 키워드. 없으면 빈 리스트 — 호출자는 이때 HUD를 비워야 한다. */
    fun top(n: Int, nowMs: Long): List<String> {
        prune(nowMs)

        val scores = HashMap<String, Double>()
        for (seg in segments.values) {
            val age = (nowMs - seg.updatedAtMs).coerceAtLeast(0)
            val decay = 0.5.pow(age.toDouble() / halfLifeMs)
            // 같은 세그먼트 안의 중복은 1회로 친다 — 한 발화에서 두 번 말했다고 두 배 중요하진 않다.
            for (term in seg.keywords.distinct()) {
                scores[term] = (scores[term] ?: 0.0) + decay
            }
        }

        return scores.asSequence()
            .filterNot { isSuppressed(it.key, nowMs) }
            // 긴 단어가 대개 더 구체적이다. 동점일 때만 갈리도록 아주 작은 가중치.
            .sortedWith(compareByDescending<Map.Entry<String, Double>> { it.value + it.key.length * 0.01 }
                .thenBy { it.key })
            .map { it.key }
            .take(n)
            .toList()
    }

    /** HUD에 실제로 띄운 키워드를 기록한다. [repeatSuppressMs] 동안 재등장하지 않는다. */
    fun markShown(keywords: Collection<String>, nowMs: Long) {
        keywords.forEach { shownAtMs[it] = nowMs }
    }

    fun reset() {
        segments.clear()
        shownAtMs.clear()
    }

    private fun isSuppressed(term: String, nowMs: Long): Boolean {
        val shown = shownAtMs[term] ?: return false
        return nowMs - shown < repeatSuppressMs
    }

    private fun prune(nowMs: Long) {
        segments.entries.removeAll { nowMs - it.value.updatedAtMs > windowMs }
        shownAtMs.entries.removeAll { nowMs - it.value > repeatSuppressMs }
    }
}
