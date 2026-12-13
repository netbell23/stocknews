package com.storytaco.glassminutes.core.pipeline

import com.storytaco.glassminutes.core.glossary.Glossary
import com.storytaco.glassminutes.core.glossary.GlossaryEntry
import com.storytaco.glassminutes.core.glossary.GlossaryMatcher
import com.storytaco.glassminutes.core.hud.HudCommand
import com.storytaco.glassminutes.core.hud.HudFrame
import com.storytaco.glassminutes.core.hud.HudPolicy
import com.storytaco.glassminutes.core.hud.HudPriority
import com.storytaco.glassminutes.core.keyword.KeywordExtractor
import com.storytaco.glassminutes.core.keyword.KeywordWindow
import com.storytaco.glassminutes.core.mention.MentionDetector
import com.storytaco.glassminutes.core.mention.MentionProfile
import com.storytaco.glassminutes.core.stt.SttEvent
import com.storytaco.glassminutes.core.transcript.RecentTranscript

/**
 * 실시간 트랙. M1의 키워드 HUD(기능 1)에 M2의 용어 해석(2)·호명 감지(3)를 얹었다.
 *
 * **순수 로직이다.** 코루틴도 타이머도 안드로이드도 모른다 — 시간은 항상 인자로 받는다.
 * 그래서 JDK만 있으면 결정론적으로 테스트할 수 있고, 실기기 없이 동작을 증명할 수 있다.
 *
 * ### 세 기능이 화면 하나를 나눠 쓰는 방식
 * 감지(호명·용어)는 **사건**이고 키워드는 **상태**다. 성격이 달라서 같은 방식으로 다룰 수 없다.
 * 사건은 일어난 순간 `pending`에 담아 두었다가 다음 [tick]에서 [HudPolicy]에 제출하고,
 * 서열 중재는 전부 정책이 한다. 여기서는 무엇을 제출할지만 고른다.
 *
 * 호출자가 할 일:
 * 1. STT 이벤트를 [onSttEvent]에 넘긴다
 * 2. 주기적으로(권장 1초) [tick]을 부르고, 돌아온 명령을 `GlassesDisplay.apply`로 실행한다
 */
class RealtimeTrack(
    private val extractor: KeywordExtractor = KeywordExtractor(),
    private val window: KeywordWindow = KeywordWindow(),
    private val policy: HudPolicy = HudPolicy(),
    glossary: Glossary = Glossary.EMPTY,
    mentionProfile: MentionProfile = MentionProfile(),
    private val transcript: RecentTranscript = RecentTranscript(),
    private val maxKeywords: Int = 3,
) {

    private val glossaryMatcher = GlossaryMatcher(glossary, extractor)
    private val mentionDetector = MentionDetector(mentionProfile)

    private var segmentId: Long = 0

    private var pendingMention: PendingMention? = null
    private var pendingGlossary: PendingGlossary? = null

    private data class PendingMention(val label: String, val summary: List<String>, val untilMs: Long)
    private data class PendingGlossary(val entry: GlossaryEntry, val untilMs: Long)

    fun onSttEvent(event: SttEvent, nowMs: Long) {
        when (event) {
            is SttEvent.Partial -> {
                // 자라는 partial은 누적이 아니라 현재 세그먼트를 교체한다.
                window.updateSegment(segmentId, extractor.extract(event.text), nowMs)
                // 호명은 빠를수록 좋다. partial에서도 본다 — 중복은 쿨다운이 막는다.
                detectEvents(event.text, nowMs)
            }

            is SttEvent.Final -> {
                window.updateSegment(segmentId, extractor.extract(event.text), nowMs)
                // 감지가 적재보다 먼저다. 순서를 바꾸면 "김철수님 의견 어때요"가 버퍼에 먼저 들어가
                // 그 문장 자체가 "직전 15초 요약"으로 올라온다 — 부르는 말이 아니라
                // 부르기 전에 오간 얘기를 보여주는 것이 이 기능의 목적이다.
                detectEvents(event.text, nowMs)
                transcript.addFinal(event.text, nowMs)
                segmentId++ // 발화 확정 → 다음 발화는 새 세그먼트
            }

            is SttEvent.Error -> Unit // 실시간 트랙은 STT 오류에 화면을 건드리지 않는다.
        }
    }

    /** 지금 HUD를 어떻게 할지 결정한다. 띄울 게 없으면 [HudCommand.Clear] 또는 [HudCommand.NoChange]. */
    fun tick(nowMs: Long): HudCommand {
        expirePending(nowMs)

        pendingMention?.let { m ->
            val command = policy.request(mentionFrame(m), HudPriority.MENTION, nowMs, MENTION_TTL_MS)
            if (command is HudCommand.Show) {
                mentionDetector.markFired(nowMs)
                pendingMention = null
            }
            return command
        }

        pendingGlossary?.let { g ->
            val command = policy.request(glossaryFrame(g.entry), HudPriority.GLOSSARY, nowMs, GLOSSARY_TTL_MS)
            if (command is HudCommand.Show) {
                glossaryMatcher.markShown(g.entry, nowMs)
                pendingGlossary = null
            }
            return command
        }

        val top = window.top(maxKeywords, nowMs)
        val command = policy.requestKeywords(top, nowMs)

        // 실제로 띄운 것만 "보여줬다"고 기록한다. 억제 타이머가 여기서 시작된다.
        if (command is HudCommand.Show) {
            window.markShown(command.frame.lines, nowMs)
        }
        return command
    }

    /** 세션 종료. 화면을 즉시 비우고 상태를 버린다. */
    fun finish(nowMs: Long): HudCommand {
        window.reset()
        transcript.reset()
        glossaryMatcher.reset()
        mentionDetector.reset()
        pendingMention = null
        pendingGlossary = null
        segmentId = 0
        return policy.forceClear(nowMs)
    }

    // ---- 사건 감지 -------------------------------------------------------

    private fun detectEvents(text: String, nowMs: Long) {
        if (pendingMention == null) {
            mentionDetector.detect(text, nowMs)?.let { label ->
                pendingMention = PendingMention(
                    label = label,
                    // 요약은 감지 시점에 굳힌다. tick까지 미루면 그새 창이 흘러가 버린다.
                    summary = transcript.summarize(nowMs, maxItems = MENTION_SUMMARY_ITEMS),
                    untilMs = nowMs + PENDING_VALID_MS,
                )
            }
        }
        if (pendingGlossary == null) {
            glossaryMatcher.match(text, nowMs)?.let { entry ->
                pendingGlossary = PendingGlossary(entry, nowMs + PENDING_VALID_MS)
            }
        }
    }

    /** 오래된 사건은 버린다. 10초 전에 불린 이름을 이제 와서 띄우면 오히려 혼란스럽다. */
    private fun expirePending(nowMs: Long) {
        pendingMention?.let { if (nowMs >= it.untilMs) pendingMention = null }
        pendingGlossary?.let { if (nowMs >= it.untilMs) pendingGlossary = null }
    }

    // ---- 프레임 구성 -----------------------------------------------------

    /** 1줄: 누가 불렸는지. 2~3줄: 직전 15초에 무슨 얘기였는지. */
    private fun mentionFrame(m: PendingMention): HudFrame =
        HudFrame(listOf("${m.label} 호명") + m.summary.take(MENTION_SUMMARY_ITEMS))

    /** 1줄: 용어. 2줄: 뜻풀이. 길이 제한은 정책이 알아서 자른다. */
    private fun glossaryFrame(entry: GlossaryEntry): HudFrame =
        HudFrame(listOf(entry.term, entry.definition))

    private companion object {
        /** 호명 표시는 조금 길게 붙들어 둔다 — 요약을 읽을 시간이 필요하다. */
        const val MENTION_TTL_MS = 6_000L
        const val GLOSSARY_TTL_MS = 4_000L

        /** 감지된 사건이 화면에 오를 기회를 기다리는 시간. */
        const val PENDING_VALID_MS = 5_000L

        /** 호명 프레임은 3줄이 상한이고 1줄은 이름이 쓰므로 요약은 2줄. */
        const val MENTION_SUMMARY_ITEMS = 2
    }
}
