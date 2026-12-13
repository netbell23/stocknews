package com.storytaco.glassminutes.core.hud

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

/**
 * 서열 중재 규칙. 기능이 늘어나면서 화면 하나를 두고 경쟁하기 시작한 지점이다.
 * "호명은 즉시"라는 요구와 "3초는 유지"라는 요구가 충돌하는데, 그 해소 방식이 여기 고정돼 있다.
 */
class HudPriorityTest {

    private fun frame(vararg lines: String) = HudFrame(lines.toList())

    @Test
    fun `높은 서열은 유지 시간을 무시하고 선점한다`() {
        val policy = HudPolicy()
        assertIs<HudCommand.Show>(policy.requestKeywords(listOf("예산"), 0))

        // 0.5초밖에 안 지났지만 호명은 기다리지 않는다.
        val show = assertIs<HudCommand.Show>(
            policy.request(frame("김철수 호명", "예산"), HudPriority.MENTION, 500)
        )
        assertEquals("김철수 호명", show.frame.lines.first())
        assertEquals(HudPriority.MENTION, policy.currentPriority)
    }

    @Test
    fun `낮은 서열은 위 프레임의 수명이 끝날 때까지 기다린다`() {
        val policy = HudPolicy()
        assertIs<HudCommand.Show>(
            policy.request(frame("김철수 호명"), HudPriority.MENTION, 0, ttlMs = 6_000)
        )

        // 최소 유지 시간(3초)은 지났지만 호명 프레임의 수명이 남았다.
        assertEquals(HudCommand.NoChange, policy.requestKeywords(listOf("예산"), 3_000))
        assertEquals(HudCommand.NoChange, policy.requestKeywords(listOf("예산"), 5_900))

        // 수명이 끝나면 자리를 내준다.
        assertIs<HudCommand.Show>(policy.requestKeywords(listOf("예산"), 6_000))
        assertEquals(HudPriority.KEYWORD, policy.currentPriority)
    }

    @Test
    fun `같은 서열끼리는 유지 시간을 지킨다`() {
        val policy = HudPolicy()
        assertIs<HudCommand.Show>(policy.request(frame("KPI", "핵심성과지표"), HudPriority.GLOSSARY, 0))
        assertEquals(
            HudCommand.NoChange,
            policy.request(frame("런웨이", "남은 기간"), HudPriority.GLOSSARY, 2_000),
        )
        assertIs<HudCommand.Show>(
            policy.request(frame("런웨이", "남은 기간"), HudPriority.GLOSSARY, 3_000)
        )
    }

    @Test
    fun `수명이 남은 프레임은 키워드 고갈로 지워지지 않는다`() {
        val policy = HudPolicy()
        assertIs<HudCommand.Show>(
            policy.request(frame("김철수 호명"), HudPriority.MENTION, 0, ttlMs = 6_000)
        )
        // 할 말이 없어졌다고 호명 표시를 걷어내면 사용자가 요약을 읽을 시간을 잃는다.
        assertEquals(HudCommand.NoChange, policy.requestClear(4_000))
        assertEquals(HudCommand.Clear, policy.requestClear(6_000))
    }

    @Test
    fun `용어는 키워드를 밀어내고 호명은 용어를 밀어낸다`() {
        val policy = HudPolicy()
        assertIs<HudCommand.Show>(policy.requestKeywords(listOf("예산"), 0))
        assertIs<HudCommand.Show>(policy.request(frame("KPI", "핵심성과지표"), HudPriority.GLOSSARY, 100))
        assertIs<HudCommand.Show>(policy.request(frame("김철수 호명"), HudPriority.MENTION, 200))
        assertEquals(HudPriority.MENTION, policy.currentPriority)
    }
}
