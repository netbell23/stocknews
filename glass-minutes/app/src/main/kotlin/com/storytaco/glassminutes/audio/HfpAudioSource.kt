package com.storytaco.glassminutes.audio

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Log
import com.storytaco.glassminutes.core.audio.AudioChunk
import com.storytaco.glassminutes.core.audio.AudioSource
import com.storytaco.glassminutes.core.audio.AudioSourceResult
import com.storytaco.glassminutes.core.privacy.LocalOnly
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.isActive
import kotlin.coroutines.coroutineContext

/**
 * ★ **마이크를 만지는 유일한 파일.** 여기서 나온 PCM은 기기를 벗어나지 않는다.
 *
 * ### 왜 DAT SDK가 아니라 AudioManager인가
 * DAT에는 오디오 아티팩트가 없다(`mwdat-core/camera/display/mockdevice`가 전부).
 * Meta 문서상 글래스 마이크는 **OS의 Bluetooth HFP**로만 접근한다.
 * 글래스가 5-mic 어레이를 내부에서 빔포밍해 **8 kHz mono 단일 채널**로 내보내며,
 * raw 어레이는 어떤 경로로도 노출되지 않는다.
 *
 * ### 부작용 (사용자에게 알려야 함)
 * HFP와 A2DP는 상호 배타다. 이 소스를 켜면 글래스의 음악 재생 품질이 통화 음질로 떨어진다.
 * 또한 시스템 Bluetooth 스택과 마이크를 공유하므로, 통화나 Meta AI 호출이 들어오면
 * 스트림이 끊길 수 있다.
 */
@LocalOnly("PCM 원본은 기기 내부에만 존재한다")
class HfpAudioSource(
    private val context: Context,
) : AudioSource {

    override val sampleRate: Int = GLASSES_SAMPLE_RATE

    private val audioManager = context.getSystemService(AudioManager::class.java)
    private var record: AudioRecord? = null
    private var startedAtMs: Long = 0

    @SuppressLint("MissingPermission") // RECORD_AUDIO는 ConsentActivity에서 획득 후에만 호출된다.
    override suspend fun start(): AudioSourceResult {
        val scoDevice = findGlassesScoDevice()
            ?: return AudioSourceResult.Failed(
                "글래스 SCO 입력을 찾지 못했습니다. 글래스가 페어링·연결되어 있는지 확인하세요."
            )

        if (!audioManager.setCommunicationDevice(scoDevice)) {
            return AudioSourceResult.Failed("Bluetooth SCO로 오디오 라우팅에 실패했습니다.")
        }

        val minBuffer = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        if (minBuffer <= 0) {
            audioManager.clearCommunicationDevice()
            return AudioSourceResult.Failed("이 기기에서 8 kHz mono 캡처를 지원하지 않습니다.")
        }

        return try {
            val r = AudioRecord(
                // VOICE_COMMUNICATION: 통신용 전처리(AEC/NS)를 태운다. HFP 경로에 맞다.
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minBuffer * BUFFER_MULTIPLIER,
            )
            if (r.state != AudioRecord.STATE_INITIALIZED) {
                r.release()
                audioManager.clearCommunicationDevice()
                return AudioSourceResult.Failed("AudioRecord 초기화 실패")
            }
            r.startRecording()
            record = r
            startedAtMs = System.currentTimeMillis()
            AudioSourceResult.Started
        } catch (t: Throwable) {
            audioManager.clearCommunicationDevice()
            Log.e(TAG, "오디오 시작 실패", t)
            AudioSourceResult.Failed(t.message ?: "알 수 없는 오류", t)
        }
    }

    override fun chunks(): Flow<AudioChunk> = flow {
        val r = record ?: return@flow
        val buffer = ShortArray(sampleRate * CHUNK_MS / 1000) // 20 ms = 160 샘플

        while (coroutineContext.isActive) {
            val read = r.read(buffer, 0, buffer.size)
            if (read <= 0) {
                if (read == AudioRecord.ERROR_INVALID_OPERATION || read == AudioRecord.ERROR_DEAD_OBJECT) break
                continue
            }
            emit(
                AudioChunk(
                    pcm16 = buffer.copyOf(read),
                    sampleRate = sampleRate,
                    sessionElapsedMs = System.currentTimeMillis() - startedAtMs,
                )
            )
        }
    }.flowOn(Dispatchers.IO)

    override suspend fun stop() {
        runCatching {
            record?.stop()
            record?.release()
        }.onFailure { Log.w(TAG, "오디오 정지 중 오류", it) }
        record = null
        // 이걸 빼면 폰이 계속 통화 모드에 묶여 A2DP가 복구되지 않는다.
        audioManager.clearCommunicationDevice()
    }

    /** 연결된 통신 장치 중 Bluetooth SCO 입력을 고른다. 글래스는 SCO로 잡힌다. */
    private fun findGlassesScoDevice(): AudioDeviceInfo? =
        audioManager.availableCommunicationDevices
            .firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }

    private companion object {
        const val TAG = "HfpAudioSource"

        /** 글래스가 강제하는 값. 바꿀 수 없다. */
        const val GLASSES_SAMPLE_RATE = 8_000

        const val CHUNK_MS = 20
        const val BUFFER_MULTIPLIER = 4
    }
}
