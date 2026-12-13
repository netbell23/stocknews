package com.storytaco.glassminutes.core.pipeline

import com.storytaco.glassminutes.core.hud.HudCommand
import com.storytaco.glassminutes.core.stt.SttEvent
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

class RealtimeTrackTest {

    @Test
    fun `발화가 없으면 HUD는 비어 있다`() {
        val track = RealtimeTrack()
        assertEquals(HudCommand.NoChange, track.tick(1_000))
    }

    @Test
    fun `발화에서 키워드를 뽑아 HUD에 올린다`() {
        val track = RealtimeTrack()
        track.onSttEvent(SttEvent.Final("예산 검토가 필요합니다", 0, 1_000), 1_000)

        val show = assertIs<HudCommand.Show>(track.tick(1_100))
        assertTrue("예산" in show.frame.lines, "실제: ${show.frame.lines}")
    }

    @Test
    fun `자라는 partial이 점수를 부풀리지 않는다`() {
        // 같은 발화의 partial이 세 번 오면 "예산"이 3회 등장한 것처럼 보일 수 있다.
        // 세그먼트 교체 방식이면 1회로 유지된다.
        val track = RealtimeTrack()
        track.onSttEvent(SttEvent.Partial("예산", 100), 100)
        track.onSttEvent(SttEvent.Partial("예산 검토", 200), 200)
        track.onSttEvent(SttEvent.Partial("예산 검토 일정", 300), 300)

        val show = assertIs<HudCommand.Show>(track.tick(400))
        // 셋 다 살아 있으면서 "예산"이 중복 노출되지 않아야 한다.
        assertEquals(show.frame.lines.distinct(), show.frame.lines)
        assertTrue(show.frame.lines.size <= 3)
    }

    @Test
    fun `한 번 띄운 키워드는 곧바로 다시 띄우지 않는다`() {
        val track = RealtimeTrack()
        track.onSttEvent(SttEvent.Final("예산", 0, 100), 100)
        val first = assertIs<HudCommand.Show>(track.tick(200))
        assertEquals(listOf("예산"), first.frame.lines)

        // 같은 단어가 계속 나와도 화면에 붙박이로 남지 않는다.
        track.onSttEvent(SttEvent.Final("예산", 3_000, 3_100), 3_500)
        val next = track.tick(4_000)
        assertTrue(
            next is HudCommand.Clear || next is HudCommand.NoChange,
            "억제되지 않고 다시 표시됐다: $next",
        )
    }

    @Test
    fun `오래된 발화는 창에서 빠져 화면이 비워진다`() {
        val track = RealtimeTrack()
        track.onSttEvent(SttEvent.Final("예산", 0, 100), 100)
        assertIs<HudCommand.Show>(track.tick(200))

        // 기본 창은 5초. 그 뒤엔 띄울 게 없다.
        assertEquals(HudCommand.Clear, track.tick(10_000))
    }

    @Test
    fun `STT 오류는 화면을 건드리지 않는다`() {
        val track = RealtimeTrack()
        track.onSttEvent(SttEvent.Final("예산", 0, 100), 100)
        assertIs<HudCommand.Show>(track.tick(200))

        track.onSttEvent(SttEvent.Error("네트워크 오류"), 300)
        assertEquals(HudCommand.NoChange, track.tick(400))
    }

    @Test
    fun `세션 종료는 즉시 화면을 비운다`() {
        val track = RealtimeTrack()
        track.onSttEvent(SttEvent.Final("예산", 0, 100), 100)
        assertIs<HudCommand.Show>(track.tick(200))

        assertEquals(HudCommand.Clear, track.finish(300))
    }
}
