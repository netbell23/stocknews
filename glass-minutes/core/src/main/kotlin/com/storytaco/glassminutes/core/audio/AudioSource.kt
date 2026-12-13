package com.storytaco.glassminutes.core.audio

import com.storytaco.glassminutes.core.privacy.LocalOnly
import kotlinx.coroutines.flow.Flow

/**
 * 오디오 한 조각.
 *
 * 포맷은 글래스가 강제한다: Meta Ray-Ban은 HFP로 **8 kHz · 16-bit · mono**만 내보낸다.
 * (5-mic 어레이는 글래스 내부에서 빔포밍되어 단일 채널로 합쳐진 뒤 전달된다. raw 어레이 접근 불가.)
 */
@LocalOnly("오디오 원본은 기기를 벗어나지 않는다")
data class AudioChunk(
    val pcm16: ShortArray,
    val sampleRate: Int,
    /** 세션 시작 기준 경과 시간(ms). 북마크·타임스탬프의 기준점. */
    val sessionElapsedMs: Long,
) {
    val durationMs: Long get() = pcm16.size * 1000L / sampleRate

    // ShortArray를 담은 data class는 equals/hashCode를 직접 정의해야 한다.
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is AudioChunk) return false
        return sampleRate == other.sampleRate &&
            sessionElapsedMs == other.sessionElapsedMs &&
            pcm16.contentEquals(other.pcm16)
    }

    override fun hashCode(): Int {
        var result = pcm16.contentHashCode()
        result = 31 * result + sampleRate
        result = 31 * result + sessionElapsedMs.hashCode()
        return result
    }
}

/** 오디오 입력원. 실제 글래스와 테스트용 파일 소스를 같은 인터페이스로 다룬다. */
@LocalOnly("오디오 원본은 기기를 벗어나지 않는다")
interface AudioSource {
    val sampleRate: Int

    /** 시작 실패 시 예외 대신 [AudioSourceResult]로 알린다 — 블루투스 라우팅은 흔히 실패한다. */
    suspend fun start(): AudioSourceResult

    suspend fun stop()

    /** 시작 후에만 방출된다. [stop] 시 종료. */
    fun chunks(): Flow<AudioChunk>
}

sealed interface AudioSourceResult {
    data object Started : AudioSourceResult

    /** 글래스가 연결되지 않았거나 HFP/SCO 라우팅이 잡히지 않음. */
    data class Failed(val reason: String, val cause: Throwable? = null) : AudioSourceResult
}
