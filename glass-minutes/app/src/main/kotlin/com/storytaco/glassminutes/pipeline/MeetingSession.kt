package com.storytaco.glassminutes.pipeline

import android.util.Log
import com.storytaco.glassminutes.core.audio.AudioSource
import com.storytaco.glassminutes.core.audio.AudioSourceResult
import com.storytaco.glassminutes.core.hud.DisplayResult
import com.storytaco.glassminutes.core.hud.GlassesDisplay
import com.storytaco.glassminutes.core.hud.apply
import com.storytaco.glassminutes.core.pipeline.RealtimeTrack
import com.storytaco.glassminutes.core.stt.SttConfig
import com.storytaco.glassminutes.core.stt.SttEngine
import com.storytaco.glassminutes.core.stt.SttStartResult
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * M1 실시간 트랙 배선: **글래스 연결 → 오디오 → STT → 키워드 → HUD**.
 *
 * 세 개의 독립적인 코루틴으로 나뉘어 있고, 서로를 막지 않는다.
 * - `audioJob`   : 오디오 청크를 STT에 밀어 넣는다
 * - `sttJob`     : STT 이벤트를 실시간 트랙에 반영한다
 * - `tickJob`    : [TICK_MS]마다 HUD를 어떻게 할지 물어보고 실행한다
 *
 * HUD 갱신을 오디오·STT와 분리한 이유: 화면 교체 주기는 발화 속도가 아니라
 * **사람이 흘끗 보고 읽을 수 있는 속도**에 맞춰야 하기 때문이다.
 */
class MeetingSession(
    private val audioSource: AudioSource,
    private val sttEngine: SttEngine,
    private val display: GlassesDisplay,
    private val realtimeTrack: RealtimeTrack = RealtimeTrack(),
    private val clock: () -> Long = System::currentTimeMillis,
) {

    private val _state = MutableStateFlow<State>(State.Idle)
    val state: StateFlow<State> = _state.asStateFlow()

    private val jobs = mutableListOf<Job>()

    /**
     * 세션을 시작한다. **호출자는 반드시 사용자의 명시적 시작 동작 이후에만 불러야 한다** —
     * 자동 시작은 금지다(`ConsentActivity` 참조).
     */
    suspend fun start(scope: CoroutineScope): State {
        if (_state.value is State.Running) return _state.value

        when (val r = sttEngine.start(SttConfig(sampleRate = audioSource.sampleRate))) {
            is SttStartResult.Failed -> return fail("STT 시작 실패: ${r.reason}")
            SttStartResult.Started -> Unit
        }

        when (val r = audioSource.start()) {
            is AudioSourceResult.Failed -> {
                sttEngine.stop()
                return fail("오디오 시작 실패: ${r.reason}")
            }
            AudioSourceResult.Started -> Unit
        }

        jobs += scope.launch {
            audioSource.chunks().collect { sttEngine.feed(it) }
        }
        jobs += scope.launch {
            sttEngine.events.collect { realtimeTrack.onSttEvent(it, clock()) }
        }
        jobs += scope.launch {
            while (isActive) {
                delay(TICK_MS)
                val command = realtimeTrack.tick(clock())
                when (val result = display.apply(command)) {
                    null, DisplayResult.Ok -> Unit
                    DisplayResult.CapabilityDenied ->
                        Log.e(TAG, "Display capability 미승인 — Developer Center 설정을 확인하세요")
                    DisplayResult.Disconnected ->
                        Log.w(TAG, "글래스 연결 끊김")
                    is DisplayResult.Failed ->
                        Log.w(TAG, "HUD 표시 실패: ${result.reason}")
                }
            }
        }

        _state.value = State.Running
        return State.Running
    }

    suspend fun stop() {
        jobs.forEach { it.cancel() }
        jobs.clear()
        // 화면을 먼저 비운다 — 세션이 끝났는데 잔상이 남아 있으면 안 된다.
        display.apply(realtimeTrack.finish(clock()))
        audioSource.stop()
        sttEngine.stop()
        _state.value = State.Idle
    }

    private fun fail(reason: String): State {
        Log.e(TAG, reason)
        return State.Failed(reason).also { _state.value = it }
    }

    sealed interface State {
        data object Idle : State
        data object Running : State
        data class Failed(val reason: String) : State
    }

    private companion object {
        const val TAG = "MeetingSession"

        /**
         * HUD 판단 주기. 정책의 최소 유지 시간(3초)보다 촘촘해야
         * "유지 시간이 끝나자마자 교체"가 제때 일어난다.
         */
        const val TICK_MS = 1_000L
    }
}
