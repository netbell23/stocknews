package com.storytaco.glassminutes.stt

import android.util.Log
import com.storytaco.glassminutes.core.audio.AudioChunk
import com.storytaco.glassminutes.core.privacy.LocalOnly
import com.storytaco.glassminutes.core.stt.SttConfig
import com.storytaco.glassminutes.core.stt.SttEngine
import com.storytaco.glassminutes.core.stt.SttEvent
import com.storytaco.glassminutes.core.stt.SttStartResult
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer

/**
 * 온디바이스 한국어 스트리밍 STT (Vosk).
 *
 * ### 왜 클라우드가 아니라 온디바이스가 기본인가
 * 요구사항은 "오디오 원본은 로컬 저장, 서버 전송은 텍스트만"이다.
 * **클라우드 STT는 정의상 오디오를 서버로 보내므로 이 원칙과 양립할 수 없다.**
 * 온디바이스 엔진을 기본으로 두면 오디오가 기기를 벗어나는 경로 자체가 없어진다.
 *
 * 클라우드 엔진을 쓰고 싶다면 [SttEngine]을 구현하되 [sendsAudioOffDevice]를 true로 두고
 * `@LeavesDevice(payload = RAW_AUDIO)`를 붙여야 한다. 동의 화면이 그 값을 읽어 다르게 안내한다.
 *
 * 8 kHz는 Vosk 소형 모델의 학습 대역과 잘 맞아, 글래스 오디오에는 오히려 유리한 선택이다.
 */
@LocalOnly("오디오가 기기를 벗어나지 않는다")
class VoskSttEngine(
    /** `vosk-model-small-ko-*` 압축 해제 경로. */
    private val modelPath: String,
) : SttEngine {

    override val id: String = "vosk-ko-ondevice"
    override val sendsAudioOffDevice: Boolean = false
    override val requiredSampleRate: Int = 8_000

    private var model: Model? = null
    private var recognizer: Recognizer? = null

    /**
     * `extraBufferCapacity` + `DROP_OLDEST`: 실시간 트랙은 절대 막히면 안 된다.
     * 소비자가 느리면 오래된 partial을 버리는 게 맞다 — 어차피 최신 것만 의미가 있다.
     */
    private val _events = MutableSharedFlow<SttEvent>(
        extraBufferCapacity = 64,
        onBufferOverflow = BufferOverflow.DROP_OLDEST,
    )
    override val events: Flow<SttEvent> = _events.asSharedFlow()

    private var utteranceStartMs: Long = 0
    private var lastPartial: String = ""

    override suspend fun start(config: SttConfig): SttStartResult {
        if (config.sampleRate != requiredSampleRate) {
            return SttStartResult.Failed(
                "이 엔진은 ${requiredSampleRate}Hz를 요구합니다 (요청: ${config.sampleRate}Hz)"
            )
        }
        return try {
            val m = Model(modelPath)
            model = m
            recognizer = Recognizer(m, config.sampleRate.toFloat())
            SttStartResult.Started
        } catch (t: Throwable) {
            Log.e(TAG, "Vosk 모델 로드 실패: $modelPath", t)
            SttStartResult.Failed("모델 로드 실패: ${t.message}", t)
        }
    }

    override suspend fun feed(chunk: AudioChunk) {
        val r = recognizer ?: return

        try {
            if (r.acceptWaveForm(chunk.pcm16, chunk.pcm16.size)) {
                // 발화 확정
                val text = JSONObject(r.result).optString("text").trim()
                if (text.isNotEmpty()) {
                    _events.tryEmit(
                        SttEvent.Final(
                            text = text,
                            startMs = utteranceStartMs,
                            endMs = chunk.sessionElapsedMs,
                        )
                    )
                }
                utteranceStartMs = chunk.sessionElapsedMs
                lastPartial = ""
            } else {
                val text = JSONObject(r.partialResult).optString("partial").trim()
                // 내용이 바뀌었을 때만 방출한다. 같은 partial 반복은 하류에서 낭비다.
                if (text.isNotEmpty() && text != lastPartial) {
                    lastPartial = text
                    _events.tryEmit(SttEvent.Partial(text = text, atMs = chunk.sessionElapsedMs))
                }
            }
        } catch (t: Throwable) {
            _events.tryEmit(SttEvent.Error("STT 처리 오류", t))
        }
    }

    override suspend fun stop() {
        runCatching {
            recognizer?.close()
            model?.close()
        }.onFailure { Log.w(TAG, "STT 정리 중 오류", it) }
        recognizer = null
        model = null
        lastPartial = ""
    }

    private companion object {
        const val TAG = "VoskSttEngine"
    }
}
