package com.storytaco.glassminutes.core.keyword

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class KeywordExtractorTest {

    private val extractor = KeywordExtractor()

    @Test
    fun `조사를 제거해 명사만 남긴다`() {
        val result = extractor.extract("예산은 다음 분기에 확정하고 일정을 조정합니다")
        assertTrue("예산" in result, "실제: $result")
        assertTrue("일정" in result, "실제: $result")
    }

    @Test
    fun `어간이 한 글자가 되는 절단은 하지 않는다`() {
        // "회의"에서 "의"를 떼면 "회"만 남는다 — 조사가 아니라 단어의 일부였다.
        assertTrue("회의" in extractor.extract("회의 시작합니다"))
    }

    @Test
    fun `필러와 지시어는 버린다`() {
        val result = extractor.extract("그러니까 약간 진짜 이거는 그냥")
        assertTrue(result.isEmpty(), "필러가 남았다: $result")
    }

    @Test
    fun `한 글자 토큰과 숫자만 있는 토큰은 버린다`() {
        val result = extractor.extract("이 안 123 예산")
        assertEquals(listOf("예산"), result)
    }

    @Test
    fun `영문 약어를 보존한다`() {
        val result = extractor.extract("API 응답이 느립니다")
        assertTrue("API" in result, "실제: $result")
    }

    @Test
    fun `등장 순서를 유지하고 중복을 보존한다`() {
        // 빈도 계산은 KeywordWindow의 몫이므로 여기서 중복을 없애면 안 된다.
        val result = extractor.extract("예산 일정 예산")
        assertEquals(listOf("예산", "일정", "예산"), result)
    }

    @Test
    fun `빈 입력은 빈 결과다`() {
        assertTrue(extractor.extract("").isEmpty())
        assertTrue(extractor.extract("   ...   ").isEmpty())
    }

    @Test
    fun `구두점으로 토큰을 나눈다`() {
        val result = extractor.extract("예산, 일정. 리스크!")
        assertEquals(listOf("예산", "일정", "리스크"), result)
        assertFalse(result.any { it.contains(",") })
    }
}
