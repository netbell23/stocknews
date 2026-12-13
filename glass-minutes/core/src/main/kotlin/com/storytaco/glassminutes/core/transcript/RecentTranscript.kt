package com.storytaco.glassminutes.core.transcript

import com.storytaco.glassminutes.core.keyword.KeywordExtractor

/**
 * 최근 발화를 담아 두는 순환 버퍼. 기능 3의 "직전 15초 요약"이 여기서 나온다.
 *
 * ### 왜 LLM을 부르지 않는가
 * 호명 표시는 **즉시** 떠야 한다. 실시간 트랙의 지연 예산은 P95 1.5초인데
 * LLM 왕복은 그 예산 안에 들어오지 않는다. 그래서 배치 트랙(회의록 요약)과 달리
 * 여기서는 **최근 발화의 핵심 명사를 빈도순으로 뽑는 것**으로 요약을 대신한다.
 *
 * "직전 15초에 무슨 얘기가 오갔는지 흘끗 보고 아는 것"이 목적이므로
 * 문장 요약이 아니라 명사 나열이 오히려 요구사항(스크롤 금지·흘끗 보기)에 맞다.
 *
 * **확정된 발화(Final)만 담는다.** partial은 계속 바뀌어서 요약을 오염시킨다.
 */
class RecentTranscript(
    private val extractor: KeywordExtractor = KeywordExtractor(),
    /** 이보다 오래된 발화는 버린다. 요구사항의 "직전 15초". */
    private val windowMs: Long = 15_000,
) {

    private data class Utterance(val text: String, val atMs: Long)

    private val utterances = ArrayDeque<Utterance>()

    fun addFinal(text: String, nowMs: Long) {
        if (text.isBlank()) return
        utterances.addLast(Utterance(text, nowMs))
        prune(nowMs)
    }

    /** 창 안의 발화를 원문 그대로. 배치 트랙이나 디버깅용. */
    fun textsWithin(nowMs: Long): List<String> {
        prune(nowMs)
        return utterances.map { it.text }
    }

    /**
     * 직전 [windowMs]의 요약을 [maxItems]개 이내의 핵심 명사로 돌려준다.
     * 자주 나온 말이 앞에 온다. 동점이면 나중에 나온 것이 앞 — 최신이 더 관련 있다.
     */
    fun summarize(nowMs: Long, maxItems: Int = 2): List<String> {
        prune(nowMs)
        if (utterances.isEmpty()) return emptyList()

        val counts = LinkedHashMap<String, Int>()
        val lastSeen = HashMap<String, Long>()

        for (u in utterances) {
            for (term in extractor.extract(u.text).distinct()) {
                counts[term] = (counts[term] ?: 0) + 1
                lastSeen[term] = u.atMs
            }
        }

        return counts.entries
            .sortedWith(
                compareByDescending<Map.Entry<String, Int>> { it.value }
                    .thenByDescending { lastSeen[it.key] ?: 0 }
            )
            .take(maxItems)
            .map { it.key }
    }

    fun reset() = utterances.clear()

    private fun prune(nowMs: Long) {
        while (utterances.isNotEmpty() && nowMs - utterances.first().atMs > windowMs) {
            utterances.removeFirst()
        }
    }
}
