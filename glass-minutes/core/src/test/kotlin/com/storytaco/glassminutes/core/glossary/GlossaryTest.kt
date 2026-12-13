package com.storytaco.glassminutes.core.glossary

import com.storytaco.glassminutes.core.keyword.KeywordExtractor
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame

class GlossaryTest {

    private val glossary = Glossary(
        listOf(
            GlossaryEntry("KPI", "핵심성과지표", aliases = listOf("케이피아이")),
            GlossaryEntry("런웨이", "자금 소진까지 남은 기간"),
            GlossaryEntry("번 레이트", "월간 현금 소모액"),
        )
    )

    @Test
    fun `대소문자와 구두점을 무시하고 찾는다`() {
        assertEquals("KPI", glossary.lookup("kpi")?.term)
        assertEquals("KPI", glossary.lookup("K.P.I")?.term)
    }

    @Test
    fun `별칭으로도 찾는다`() {
        // STT가 영문 약어를 한글로 받아쓰는 경우가 실전에서 매우 잦다.
        assertEquals("KPI", glossary.lookup("케이피아이")?.term)
    }

    @Test
    fun `등록되지 않은 말은 찾지 못한다`() {
        assertNull(glossary.lookup("예산"))
    }

    @Test
    fun `빈 용어집은 아무것도 찾지 못한다`() {
        assertEquals(0, Glossary.EMPTY.size)
        assertNull(Glossary.EMPTY.lookup("KPI"))
    }
}

class GlossaryMatcherTest {

    private val glossary = Glossary(
        listOf(
            GlossaryEntry("KPI", "핵심성과지표", aliases = listOf("케이피아이")),
            GlossaryEntry("런웨이", "자금 소진까지 남은 기간"),
            GlossaryEntry("번 레이트", "월간 현금 소모액"),
        )
    )

    private fun matcher() = GlossaryMatcher(glossary, KeywordExtractor())

    @Test
    fun `조사가 붙어도 찾는다`() {
        assertEquals("런웨이", matcher().match("런웨이가 얼마나 남았나요", 0)?.term)
    }

    @Test
    fun `여러 어절로 된 용어를 찾는다`() {
        assertEquals("번 레이트", matcher().match("번 레이트를 줄여야 합니다", 0)?.term)
    }

    @Test
    fun `한 번 보여준 용어는 억제 기간 동안 다시 나오지 않는다`() {
        val m = matcher()
        val hit = m.match("KPI 정리해봅시다", 0)!!
        m.markShown(hit, 0)

        assertNull(m.match("KPI 다시 봅시다", 60_000), "억제 기간 안에 다시 나왔다")
        assertEquals("KPI", m.match("KPI 다시 봅시다", 11 * 60 * 1000)?.term)
    }

    @Test
    fun `억제된 용어가 있어도 다른 용어는 찾는다`() {
        val m = matcher()
        m.markShown(glossary.lookup("KPI")!!, 0)
        assertEquals("런웨이", m.match("KPI 말고 런웨이 얘기합시다", 1_000)?.term)
    }

    @Test
    fun `용어가 없는 발화는 null`() {
        assertNull(matcher().match("오늘 점심 뭐 먹을까요", 0))
    }

    @Test
    fun `빈 용어집이면 항상 null`() {
        val m = GlossaryMatcher(Glossary.EMPTY, KeywordExtractor())
        assertNull(m.match("KPI 런웨이 번 레이트", 0))
    }
}
