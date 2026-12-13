package com.storytaco.glassminutes.core.stt

import com.storytaco.glassminutes.core.audio.AudioChunk
import kotlinx.coroutines.flow.Flow

/**
 * 스트리밍 음성 인식 엔진. **교체 가능해야 한다**는 것이 이 인터페이스의 존재 이유다.
 *
 * 구현체는 자신이 오디오를 기기 밖으로 보내는지를 [sendsAudioOffDevice]로 정직하게 선언해야 한다.
 * 프라이버시 고지 화면이 이 값을 읽어 사용자에게 다르게 안내한다.
 */
interface SttEngine {
    val id: String

    /**
     * true면 이 엔진은 오디오를 외부 서버로 전송한다(클라우드 STT).
     * "오디오는 로컬, 서버로는 텍스트만"이라는 원칙을 깨므로 명시적 opt-in이 필요하다.
     */
    val sendsAudioOffDevice: Boolean

    /** 이 엔진이 요구하는 샘플레이트. 글래스는 8000만 준다. */
    val requiredSampleRate: Int

    suspend fun start(config: SttConfig): SttStartResult

    /** 오디오를 밀어 넣는다. 논블로킹이어야 한다 — 실시간 트랙을 막으면 안 된다. */
    suspend fun feed(chunk: AudioChunk)

    suspend fun stop()

    val events: Flow<SttEvent>
}

data class SttConfig(
    /** BCP-47. 초기 구현은 한국어. */
    val languageTag: String = "ko-KR",
    val sampleRate: Int = 8_000,
)

sealed interface SttStartResult {
    data object Started : SttStartResult
    data class Failed(val reason: String, val cause: Throwable? = null) : SttStartResult
}

sealed interface SttEvent {
    /**
     * 아직 확정되지 않은 중간 결과. 계속 바뀔 수 있다.
     * **실시간 트랙(HUD)은 이걸 쓴다** — 빠르지만 부정확.
     */
    data class Partial(val text: String, val atMs: Long) : SttEvent

    /**
     * 확정된 발화. 더 이상 바뀌지 않는다.
     * **배치 트랙(전사 저장·요약)은 이걸 쓴다** — 느리지만 정확.
     */
    data class Final(val text: String, val startMs: Long, val endMs: Long) : SttEvent

    data class Error(val message: String, val cause: Throwable? = null) : SttEvent
}
