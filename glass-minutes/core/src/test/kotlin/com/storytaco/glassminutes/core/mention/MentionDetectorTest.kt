package com.storytaco.glassminutes.core.mention

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class MentionDetectorTest {

    private val profile = MentionProfile(
        names = listOf("김철수", "이지연"),
        titles = listOf("기획팀장"),
    )

    private fun detector() = MentionDetector(profile)

    @Test
    fun `이름이 그대로 불리면 감지한다`() {
        assertEquals("김철수", detector().detect("김철수 의견 어때요", 0))
    }

    @Test
    fun `접사가 붙어도 감지한다`() {
        assertEquals("김철수", detector().detect("김철수님 어떻게 보세요", 0))
        assertEquals("이지연", detector().detect("이지연씨가 정리해주세요", 0))
    }

    @Test
    fun `직책으로도 감지한다`() {
        assertEquals("기획팀장", detector().detect("기획팀장님 의견 주시죠", 0))
    }

    @Test
    fun `세 글자 이상 이름은 STT 오인식을 한 글자까지 허용한다`() {
        // 8kHz 오디오는 고유명사를 자주 흘린다. 이름이 한 글자 틀려도 잡아야 쓸모가 있다.
        assertEquals("김철수", detector().detect("김철시 의견 어때요", 0))
    }

    @Test
    fun `등록되지 않은 이름은 감지하지 않는다`() {
        assertNull(detector().detect("박영희 의견 어때요", 0))
    }

    @Test
    fun `두 글자 이름에는 오차를 허용하지 않는다`() {
        // "지연" ↔ "지원" 같은 오탐이 회의 내내 터지는 걸 막는다.
        val d = MentionDetector(MentionProfile(names = listOf("지연")))
        assertEquals("지연", d.detect("지연님 확인 부탁해요", 0))
        assertNull(d.detect("지원 요청 드립니다", 0))
    }

    @Test
    fun `쿨다운 동안에는 다시 울리지 않는다`() {
        val d = detector()
        assertEquals("김철수", d.detect("김철수님", 0))
        d.markFired(0)

        assertNull(d.detect("김철수님 또 부릅니다", 5_000))
        assertEquals("김철수", d.detect("김철수님 한참 뒤", 21_000))
    }

    @Test
    fun `프로필이 비어 있으면 아무것도 감지하지 않는다`() {
        val d = MentionDetector(MentionProfile())
        assertNull(d.detect("김철수님 이지연씨 기획팀장님", 0))
    }
}
