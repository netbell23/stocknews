package com.storytaco.glassminutes.core.hud

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/** HUD 디자인 제약이 실제로 강제되는지 검증한다. 이 테스트가 곧 디자인 규칙의 실행 가능한 명세다. */
class HudPolicyTest {

    @Test
    fun `띄울 정보가 없으면 아무것도 표시하지 않는다`() {
        val policy = HudPolicy()
        assertEquals(HudCommand.NoChange, policy.requestKeywords(emptyList(), 0))
        assertEquals(null, policy.currentFrame)
    }

    @Test
    fun `키워드는 최대 3개까지만 표시한다`() {
        val policy = HudPolicy()
        val command = policy.requestKeywords(listOf("예산", "일정", "리스크", "인력", "계약"), 0)

        val show = assertIs<HudCommand.Show>(command)
        assertEquals(listOf("예산", "일정", "리스크"), show.frame.lines)
    }

    @Test
    fun `한 줄이 20자를 넘으면 말줄임한다`() {
        val policy = HudPolicy()
        val long = "가".repeat(30)

        val show = assertIs<HudCommand.Show>(policy.requestKeywords(listOf(long), 0))
        assertTrue(TextWidth.fits(show.frame.lines[0]), "20자 폭을 넘었다: ${show.frame.lines[0]}")
        assertTrue(show.frame.lines[0].endsWith("…"))
    }

    @Test
    fun `최소 3초를 유지하기 전에는 교체하지 않는다`() {
        val policy = HudPolicy()
        assertIs<HudCommand.Show>(policy.requestKeywords(listOf("예산"), 0))

        // 2.9초 — 아직 유지 시간이 안 찼다.
        assertEquals(HudCommand.NoChange, policy.requestKeywords(listOf("일정"), 2_900))
        assertEquals(listOf("예산"), policy.currentFrame?.lines)

        // 3.0초 — 이제 교체 가능.
        val show = assertIs<HudCommand.Show>(policy.requestKeywords(listOf("일정"), 3_000))
        assertEquals(listOf("일정"), show.frame.lines)
    }

    @Test
    fun `내용이 같으면 다시 보내지 않는다`() {
        val policy = HudPolicy()
        assertIs<HudCommand.Show>(policy.requestKeywords(listOf("예산"), 0))

        // sendContent는 화면 전체를 교체하므로, 같은 내용의 재호출 자체가 깜빡임이다.
        assertEquals(HudCommand.NoChange, policy.requestKeywords(listOf("예산"), 10_000))
    }

    @Test
    fun `유지 시간이 지나면 화면을 비운다`() {
        val policy = HudPolicy()
        assertIs<HudCommand.Show>(policy.requestKeywords(listOf("예산"), 0))

        assertEquals(HudCommand.NoChange, policy.requestKeywords(emptyList(), 1_000))
        assertEquals(HudCommand.Clear, policy.requestKeywords(emptyList(), 3_000))
        assertEquals(null, policy.currentFrame)
    }

    @Test
    fun `이미 비어 있으면 Clear를 반복하지 않는다`() {
        val policy = HudPolicy()
        assertEquals(HudCommand.NoChange, policy.requestKeywords(emptyList(), 5_000))
    }

    @Test
    fun `세션 종료 시에는 유지 시간을 무시하고 즉시 비운다`() {
        val policy = HudPolicy()
        assertIs<HudCommand.Show>(policy.requestKeywords(listOf("예산"), 0))
        assertEquals(HudCommand.Clear, policy.forceClear(500))
    }
}
