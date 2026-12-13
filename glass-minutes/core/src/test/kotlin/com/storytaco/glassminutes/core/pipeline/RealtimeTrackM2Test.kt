package com.storytaco.glassminutes.core.pipeline

import com.storytaco.glassminutes.core.glossary.Glossary
import com.storytaco.glassminutes.core.glossary.GlossaryEntry
import com.storytaco.glassminutes.core.hud.HudCommand
import com.storytaco.glassminutes.core.mention.MentionProfile
import com.storytaco.glassminutes.core.stt.SttEvent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/** M2 통합: 기능 2(용어 해석)·3(호명 감지)이 기능 1과 한 화면을 나눠 쓰는 동작. */
class RealtimeTrackM2Test {

    private val glossary = Glossary(
        listOf(GlossaryEntry("KPI", "핵심성과지표", aliases = listOf("케이피아이")))
    )

    private fun track() = RealtimeTrack(
        glossary = glossary,
        mentionProfile = MentionProfile(names = listOf("김철수"), titles = listOf("기획팀장")),
    )

    @Test
    fun `용어가 나오면 뜻풀이를 띄운다`() {
        val t = track()
        t.onSttEvent(SttEvent.Final("KPI 정리해봅시다", 0, 100), 100)

        val show = assertIs<HudCommand.Show>(t.tick(200))
        assertEquals(listOf("KPI", "핵심성과지표"), show.frame.lines)
    }

    @Test
    fun `호명은 키워드를 즉시 밀어낸다`() {
        val t = track()
        t.onSttEvent(SttEvent.Final("예산 검토 일정 조정", 0, 100), 100)
        assertIs<HudCommand.Show>(t.tick(200))

        // 키워드가 뜬 지 0.3초밖에 안 됐지만 호명은 기다리지 않는다.
        t.onSttEvent(SttEvent.Final("김철수님 의견 어때요", 400, 500), 500)
        val show = assertIs<HudCommand.Show>(t.tick(500))
        assertEquals("김철수 호명", show.frame.lines.first())
    }

    @Test
    fun `호명 프레임에 직전 15초 요약이 붙는다`() {
        val t = track()
        t.onSttEvent(SttEvent.Final("예산 검토가 필요합니다", 0, 100), 100)
        t.onSttEvent(SttEvent.Final("예산 다시 봅시다", 200, 300), 300)
        t.onSttEvent(SttEvent.Final("김철수님 어떻게 보세요", 400, 500), 500)

        val show = assertIs<HudCommand.Show>(t.tick(600))
        assertEquals("김철수 호명", show.frame.lines.first())
        assertTrue(show.frame.lines.size > 1, "요약이 붙지 않았다: ${show.frame.lines}")
        assertTrue("예산" in show.frame.lines, "가장 자주 나온 말이 빠졌다: ${show.frame.lines}")
    }

    @Test
    fun `호명 프레임도 3줄을 넘지 않는다`() {
        val t = track()
        t.onSttEvent(SttEvent.Final("예산 일정 리스크 인력 계약 검토", 0, 100), 100)
        t.onSttEvent(SttEvent.Final("김철수님", 200, 300), 300)

        val show = assertIs<HudCommand.Show>(t.tick(400))
        assertTrue(show.frame.lines.size <= 3, "3줄을 넘었다: ${show.frame.lines}")
    }

    @Test
    fun `직책으로 불려도 감지한다`() {
        val t = track()
        t.onSttEvent(SttEvent.Final("기획팀장님 의견 주시죠", 0, 100), 100)

        val show = assertIs<HudCommand.Show>(t.tick(200))
        assertEquals("기획팀장 호명", show.frame.lines.first())
    }

    @Test
    fun `용어집과 호명이 동시에 걸리면 호명이 이긴다`() {
        val t = track()
        t.onSttEvent(SttEvent.Final("김철수님 KPI 좀 봐주세요", 0, 100), 100)

        val show = assertIs<HudCommand.Show>(t.tick(200))
        assertEquals("김철수 호명", show.frame.lines.first())
    }

    @Test
    fun `등록하지 않은 기능은 동작하지 않는다`() {
        // 기본 생성자는 M1과 동일하게 동작해야 한다 — 용어집·프로필이 비면 조용하다.
        val t = RealtimeTrack()
        t.onSttEvent(SttEvent.Final("김철수님 KPI 좀 봐주세요", 0, 100), 100)

        val show = assertIs<HudCommand.Show>(t.tick(200))
        assertTrue(show.frame.lines.none { it.contains("호명") }, "실제: ${show.frame.lines}")
    }
}
