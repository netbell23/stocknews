package com.storytaco.glassminutes.core.transcript

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RecentTranscriptTest {

    @Test
    fun `15초를 넘긴 발화는 버린다`() {
        val t = RecentTranscript()
        t.addFinal("예산 검토", 0)
        t.addFinal("일정 조정", 1_000)

        assertEquals(2, t.textsWithin(2_000).size)
        // 0초 발화는 15초 창을 벗어난다.
        assertEquals(listOf("일정 조정"), t.textsWithin(16_000))
    }

    @Test
    fun `자주 나온 명사가 앞에 온다`() {
        val t = RecentTranscript()
        t.addFinal("예산 얘기", 0)
        t.addFinal("예산 다시", 1_000)
        t.addFinal("일정 한번", 2_000)

        assertEquals("예산", t.summarize(3_000, maxItems = 2).first())
    }

    @Test
    fun `요약 개수를 제한한다`() {
        val t = RecentTranscript()
        t.addFinal("예산 일정 리스크 인력 계약", 0)
        assertEquals(2, t.summarize(1_000, maxItems = 2).size)
    }

    @Test
    fun `발화가 없으면 요약도 없다`() {
        assertTrue(RecentTranscript().summarize(1_000).isEmpty())
    }

    @Test
    fun `창을 벗어난 발화는 요약에 들어가지 않는다`() {
        val t = RecentTranscript()
        t.addFinal("예산 검토", 0)
        assertTrue(t.summarize(20_000).isEmpty())
    }
}
