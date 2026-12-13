package com.storytaco.glassinterpreter.spike

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * M0의 본체. **오디오 경로를 만지는 유일한 파일이다.**
 *
 * ### 무엇을 재는가
 * 조사 결과 글래스 오디오는 DAT SDK가 아니라 OS 블루투스 프로파일로만 접근되고,
 * A2DP(출력 전용·고음질)와 HFP(양방향·8 kHz mono)는 **상호 배타**다.
 * 그래서 확인할 것은 두 경로의 실제 거동이다.
 *
 * - [DuplexMode.A2DP_PHONE_MIC] — 채택한 C안. 글래스로 고음질 TTS를 내보내는 **동안**
 *   폰 내장 마이크 캡처가 살아있는지, 그리고 글래스 스피커 소리가 폰 마이크로
 *   얼마나 되돌아오는지(에코 경로 이득).
 * - [DuplexMode.HFP_GLASSES] — 원안(A안) 대조군. 글래스 마이크·스피커 동시 사용이
 *   실제로 되는지, 프로파일 전환에 몇 ms가 드는지.
 *
 * ### 왜 안 쓰기로 한 경로까지 재는가
 * C안을 골랐어도 "내 턴은 글래스 마이크로 받자"는 선택지가 나중에 다시 올라온다.
 * 그때 다시 실험하지 않도록 숫자를 지금 같이 남긴다.
 */
class AudioProbe(
    context: Context,
    private val log: SpikeLog,
) {

    private val am = context.getSystemService(AudioManager::class.java)

    // ---------------------------------------------------------------- 라우트 덤프

    fun dumpRoutes() {
        log.section("오디오 라우트 현황")

        log.line("[출력]")
        am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).forEach { log.line("   ${describe(it)}") }

        log.line("[입력]")
        am.getDevices(AudioManager.GET_DEVICES_INPUTS).forEach { log.line("   ${describe(it)}") }

        log.line("[통신용 후보]")
        am.availableCommunicationDevices.forEach { log.line("   ${describe(it)}") }

        log.result("현재 communicationDevice", am.communicationDevice?.let(::describe) ?: "없음(일반 모드)")
        log.result("AudioManager.mode", modeName(am.mode))
        log.result("AEC 사용 가능", if (AcousticEchoCanceler.isAvailable()) "예" else "아니오")
        log.result("NS 사용 가능", if (NoiseSuppressor.isAvailable()) "예" else "아니오")

        if (glassesA2dpDevice() == null) {
            log.warn("A2DP 출력으로 잡힌 블루투스 기기가 없다. 글래스가 미디어 기기로 연결됐는지 확인할 것.")
        }
        if (glassesScoDevice() == null) {
            log.warn("SCO(HFP) 통신 기기가 없다. HFP 대조 실험은 건너뛰게 된다.")
        }
    }

    // ---------------------------------------------------------------- 듀플렉스 측정

    /**
     * [mode] 경로에서 **재생과 캡처를 겹쳐** 3구간으로 측정한다.
     *
     * 1. 무음 2초 — 주변 소음 바닥값
     * 2. 톤 재생 4초 — 이 구간에서 캡처가 끊기면 듀플렉스 불가라는 뜻이다
     * 3. 정지 1.5초 — 톤이 실제로 멎는지(= 측정이 유효했는지) 확인
     *
     * 에코는 1 kHz 한 점의 에너지 비로 잰다. RMS 차이로 재면 주변 소음이 그대로 섞이는데,
     * 우리가 낸 톤은 주파수를 아니까 그 점만 뽑으면 카페 소음 속에서도 분리된다.
     */
    @SuppressLint("MissingPermission") // RECORD_AUDIO는 MainActivity에서 받은 뒤에만 호출된다.
    suspend fun runDuplex(mode: DuplexMode, aecRequested: Boolean) = withContext(Dispatchers.IO) {
        log.section("듀플렉스 측정 — ${mode.label}${if (aecRequested) " (AEC 켬)" else " (AEC 끔)"}")

        var record: AudioRecord? = null
        var track: AudioTrack? = null
        var aec: AcousticEchoCanceler? = null

        try {
            // ---- 1) 라우팅 준비
            if (mode == DuplexMode.HFP_GLASSES) {
                val sco = glassesScoDevice() ?: run {
                    log.fail("SCO 기기를 찾지 못했다. 글래스 연결 상태를 확인할 것.")
                    return@withContext
                }
                val t0 = System.currentTimeMillis()
                am.mode = AudioManager.MODE_IN_COMMUNICATION
                if (!am.setCommunicationDevice(sco)) {
                    log.fail("setCommunicationDevice 실패 — HFP 라우팅 불가")
                    return@withContext
                }
                // 라우트가 실제로 붙을 때까지 기다린다. Meta 문서가 iOS에서 ~2초 안정화를
                // 요구하니 안드로이드도 즉시 완료로 가정하면 안 된다. 이 대기 자체가 측정값이다.
                if (awaitCommunicationRoute(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, timeoutMs = 5_000) < 0) {
                    log.fail("5초 안에 SCO 라우트가 붙지 않았다.")
                    return@withContext
                }
                log.result("프로파일 전환(A2DP→HFP) 소요", "${System.currentTimeMillis() - t0} ms")
                log.line("※ 턴마다 이 값을 지불하는 설계(B안)라면 레이턴시 예산에 그대로 더해진다.")
            } else {
                // C안은 통신 모드를 쓰지 않는다. 글래스를 A2DP 미디어 싱크로 둔 채 폰 마이크를 쓴다.
                am.clearCommunicationDevice()
                am.mode = AudioManager.MODE_NORMAL
                delay(300) // 직전 실험이 SCO였다면 A2DP로 되돌아올 시간을 준다.
            }

            // ---- 2) 캡처 준비
            val captureRate = mode.captureSampleRate
            val minBuf = AudioRecord.getMinBufferSize(
                captureRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            if (minBuf <= 0) {
                log.fail("$captureRate Hz mono 캡처를 이 기기가 지원하지 않는다 (minBufferSize=$minBuf)")
                return@withContext
            }
            val r = AudioRecord(
                mode.audioSource,
                captureRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minBuf * 4,
            )
            record = r
            if (r.state != AudioRecord.STATE_INITIALIZED) {
                log.fail("AudioRecord 초기화 실패")
                return@withContext
            }
            if (mode == DuplexMode.A2DP_PHONE_MIC) {
                // 블루투스 기기가 붙어 있으면 입력이 그쪽으로 새는 경우가 있다.
                // 명시적으로 폰 마이크를 고정해야 C안을 재는 것이 된다.
                builtInMic()?.let { r.setPreferredDevice(it) }
            }

            aec = if (AcousticEchoCanceler.isAvailable()) {
                AcousticEchoCanceler.create(r.audioSessionId)?.also { it.enabled = aecRequested }
            } else {
                if (aecRequested) log.warn("이 기기는 AEC를 제공하지 않는다. AEC 켬/끔 비교는 무의미하다.")
                null
            }

            r.startRecording()
            delay(200) // 첫 버퍼가 채워지고 라우팅이 확정될 시간
            log.result("캡처 라우트", r.routedDevice?.let(::describe) ?: "알 수 없음")
            log.result("샘플레이트", "요청 $captureRate Hz / 실제 ${r.sampleRate} Hz")
            log.result("AEC 상태", aec?.let { if (it.enabled) "켜짐" else "꺼짐" } ?: "없음")

            // ---- 3) 구간 1: 무음
            val silence = capture(r, seconds = 2.0)
            logWindow("구간1 무음", silence, r.sampleRate)

            // ---- 4) 구간 2: 톤 재생 + 동시 캡처
            val t = buildTrack(mode)
            track = t
            t.play()
            delay(200)
            log.result("재생 라우트", t.routedDevice?.let(::describe) ?: "알 수 없음")
            if (mode == DuplexMode.A2DP_PHONE_MIC && t.routedDevice?.type != AudioDeviceInfo.TYPE_BLUETOOTH_A2DP) {
                log.warn("재생이 A2DP로 가지 않았다. 글래스가 미디어 출력으로 선택돼 있는지 확인할 것.")
            }

            val during = capture(r, seconds = 4.0)
            logWindow("구간2 재생중", during, r.sampleRate)

            t.stop()

            // ---- 5) 구간 3: 정지 후
            delay(300)
            val after = capture(r, seconds = 1.5)
            logWindow("구간3 정지후", after, r.sampleRate)

            // ---- 6) 판정
            log.section("판정 — ${mode.label}")

            val expected = (r.sampleRate * 4.0).roundToInt()
            val ratio = during.samples.toDouble() / expected
            log.result("재생 중 캡처 지속", "${during.samples} / $expected 샘플 (${(ratio * 100).roundToInt()}%)")
            when {
                ratio >= 0.9 -> log.result("듀플렉스", "가능 — 재생 중에도 캡처가 끊기지 않았다")
                ratio > 0.0 -> log.fail("듀플렉스 불안정 — 재생 중 캡처가 부분적으로 끊겼다")
                else -> log.fail("듀플렉스 불가 — 재생을 시작하자 캡처가 멈췄다")
            }

            val echoDb = Tone.db(during.probe, silence.probe)
            log.result("에코 경로 이득", "${fmt(echoDb)} dB (재생중 1 kHz / 무음 1 kHz)")
            log.line(
                when {
                    echoDb >= 20 -> "→ 매우 큼. 게이팅만으로는 못 막는다. 반이중 + 유사도 폐기가 필수."
                    echoDb >= 10 -> "→ 뚜렷함. 반이중 게이팅으로 막히지만 AEC를 켜 두는 편이 낫다."
                    echoDb >= 3 -> "→ 약함. 게이팅만으로 안전하다."
                    else -> "→ 사실상 없음. 재생 소리가 마이크로 거의 안 들어온다."
                }
            )

            val residualDb = Tone.db(after.probe, silence.probe)
            if (residualDb > 6) {
                log.warn("정지 후에도 1 kHz가 ${fmt(residualDb)} dB 남아있다. 버퍼 지연이거나 주변에 1 kHz 소음이 있다. 이번 측정은 신뢰도가 낮다.")
            }
        } catch (t: Throwable) {
            log.fail("예외: ${t::class.simpleName}: ${t.message}")
        } finally {
            runCatching { track?.stop() }
            runCatching { track?.release() }
            runCatching { aec?.release() }
            runCatching { record?.stop() }
            runCatching { record?.release() }
            // 이걸 빼면 폰이 통화 모드에 묶여 A2DP가 복구되지 않는다.
            runCatching {
                am.clearCommunicationDevice()
                am.mode = AudioManager.MODE_NORMAL
            }
        }
    }

    // ---------------------------------------------------------------- 마이크 감도 / 대역폭

    /**
     * [seconds] 동안 한 마이크로만 녹음해 감도와 대역폭을 잰다. **두 번 돌려 비교하는 용도다.**
     *
     * - **빔포밍 검증**: 같은 경로로 (1) 착용자가 말할 때 (2) 1 m 앞 상대가 말할 때 두 번 재고
     *   rms를 비교한다. 글래스 마이크는 착용자 목소리를 뽑고 주변음을 억제하도록 튜닝돼 있어서,
     *   상대 목소리가 크게 죽으면 "글래스 마이크로 상대를 받는다"는 원안이 무너진다.
     * - **대역폭 검증**: 스— 하는 치찰음을 길게 내면 5~8 kHz에 강한 에너지가 실린다.
     *   5.5 kHz / 1 kHz 비가 바닥이면 실제 링크는 협대역이다.
     *   16 kHz를 요청해 16 kHz로 받아도, 8 kHz를 업샘플링한 것이면 이 값이 바닥으로 떨어진다.
     */
    @SuppressLint("MissingPermission")
    suspend fun measureMic(source: MicSource, label: String, seconds: Double = 5.0) =
        withContext(Dispatchers.IO) {
            log.section("마이크 감도/대역폭 — ${source.label} / $label")

            var record: AudioRecord? = null
            try {
                if (source == MicSource.GLASSES_HFP) {
                    val sco = glassesScoDevice() ?: run {
                        log.fail("SCO 기기를 찾지 못했다.")
                        return@withContext
                    }
                    am.mode = AudioManager.MODE_IN_COMMUNICATION
                    if (!am.setCommunicationDevice(sco)) {
                        log.fail("setCommunicationDevice 실패")
                        return@withContext
                    }
                    if (awaitCommunicationRoute(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, 5_000) < 0) {
                        log.fail("SCO 라우트가 붙지 않았다.")
                        return@withContext
                    }
                } else {
                    am.clearCommunicationDevice()
                    am.mode = AudioManager.MODE_NORMAL
                    delay(300)
                }

                val rate = 16_000
                val minBuf = AudioRecord.getMinBufferSize(
                    rate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                )
                val r = AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    rate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    minBuf * 4,
                )
                record = r
                if (r.state != AudioRecord.STATE_INITIALIZED) {
                    log.fail("AudioRecord 초기화 실패")
                    return@withContext
                }
                if (source == MicSource.PHONE_BUILTIN) builtInMic()?.let { r.setPreferredDevice(it) }

                r.startRecording()
                delay(200)
                log.result("캡처 라우트", r.routedDevice?.let(::describe) ?: "알 수 없음")
                log.result("샘플레이트", "요청 $rate Hz / 실제 ${r.sampleRate} Hz")
                log.line("지금부터 ${seconds.toInt()}초 — 지시된 대로 발성할 것.")

                val w = capture(r, seconds)
                logWindow("측정", w, r.sampleRate)

                val bandDb = Tone.db(w.wideband, w.narrowRef)
                log.result("대역폭 지표 (5.5 kHz / 1 kHz)", "${fmt(bandDb)} dB")
                log.line(
                    if (bandDb < -30) "→ 고역이 거의 없다. 치찰음을 냈다면 협대역 링크로 봐야 한다."
                    else "→ 고역이 살아있다. 광대역 캡처로 보인다."
                )
                log.line("→ rms 값을 다른 회차와 비교할 것. 이 한 번만으로는 판정할 수 없다.")
            } catch (t: Throwable) {
                log.fail("예외: ${t::class.simpleName}: ${t.message}")
            } finally {
                runCatching { record?.stop() }
                runCatching { record?.release() }
                runCatching {
                    am.clearCommunicationDevice()
                    am.mode = AudioManager.MODE_NORMAL
                }
            }
        }

    // ---------------------------------------------------------------- 내부

    private class Window(
        val samples: Int,
        val rms: Double,
        val peak: Int,
        val probe: Double,
        val wideband: Double,
        val narrowRef: Double,
    )

    private suspend fun capture(record: AudioRecord, seconds: Double): Window {
        val rate = record.sampleRate
        val target = (rate * seconds).toInt()
        val buf = ShortArray(target)
        var filled = 0
        var peak = 0
        // 캡처가 죽어도 영원히 매달리지 않도록 벽시계 마감을 둔다.
        // 이 마감에 걸려서 나온 짧은 샘플 수가 곧 "듀플렉스 불가"의 증거다.
        val deadline = System.currentTimeMillis() + (seconds * 1000).toLong() + 1_000

        while (filled < target && System.currentTimeMillis() < deadline) {
            val n = record.read(buf, filled, target - filled)
            if (n <= 0) {
                if (n == AudioRecord.ERROR_INVALID_OPERATION || n == AudioRecord.ERROR_DEAD_OBJECT) break
                delay(5)
                continue
            }
            for (i in filled until filled + n) {
                val a = abs(buf[i].toInt())
                if (a > peak) peak = a
            }
            filled += n
        }

        return Window(
            samples = filled,
            rms = Tone.rms(buf, filled),
            peak = peak,
            probe = Tone.goertzel(buf, filled, rate, Tone.PROBE_HZ),
            wideband = Tone.goertzel(buf, filled, rate, Tone.WIDEBAND_PROBE_HZ),
            narrowRef = Tone.goertzel(buf, filled, rate, Tone.NARROWBAND_REF_HZ),
        )
    }

    private fun logWindow(name: String, w: Window, rate: Int) {
        log.line(
            "$name: ${w.samples}샘플(${fmt(w.samples.toDouble() / rate)}초) " +
                "rms=${fmt(w.rms)} peak=${w.peak} g1k=${fmt(w.probe)}"
        )
    }

    private fun buildTrack(mode: DuplexMode): AudioTrack {
        val rate = mode.playbackSampleRate
        // 정확히 1초(= 주기의 정수배) 길이라 무한 루프해도 이음매가 생기지 않는다.
        val pcm = Tone.sine(rate, Tone.PROBE_HZ, seconds = 1.0, amplitude = 0.45)

        val track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(mode.playbackUsage)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(rate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(pcm.size * 2)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build()

        track.write(pcm, 0, pcm.size)
        track.setLoopPoints(0, pcm.size, -1)
        return track
    }

    /** 라우트가 [type]으로 확정될 때까지 폴링한다. 확정되면 걸린 ms, 실패하면 -1. */
    private suspend fun awaitCommunicationRoute(type: Int, timeoutMs: Long): Long {
        val start = System.currentTimeMillis()
        while (System.currentTimeMillis() - start < timeoutMs) {
            if (am.communicationDevice?.type == type) return System.currentTimeMillis() - start
            delay(50)
        }
        return -1
    }

    private fun glassesScoDevice(): AudioDeviceInfo? =
        am.availableCommunicationDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }

    private fun glassesA2dpDevice(): AudioDeviceInfo? =
        am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            .firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP }

    private fun builtInMic(): AudioDeviceInfo? =
        am.getDevices(AudioManager.GET_DEVICES_INPUTS)
            .firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_MIC }

    private fun describe(d: AudioDeviceInfo): String {
        val rates = d.sampleRates.joinToString(",").ifEmpty { "미보고" }
        return "${typeName(d.type)} [${d.productName}] rates=$rates"
    }

    private fun typeName(type: Int): String = when (type) {
        AudioDeviceInfo.TYPE_BUILTIN_MIC -> "BUILTIN_MIC"
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "BUILTIN_SPEAKER"
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "BT_A2DP"
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "BT_SCO(HFP)"
        AudioDeviceInfo.TYPE_BLE_HEADSET -> "BLE_HEADSET"
        AudioDeviceInfo.TYPE_BLE_SPEAKER -> "BLE_SPEAKER"
        AudioDeviceInfo.TYPE_WIRED_HEADSET -> "WIRED_HEADSET"
        AudioDeviceInfo.TYPE_USB_HEADSET -> "USB_HEADSET"
        AudioDeviceInfo.TYPE_TELEPHONY -> "TELEPHONY"
        else -> "TYPE_$type"
    }

    private fun modeName(mode: Int): String = when (mode) {
        AudioManager.MODE_NORMAL -> "NORMAL"
        AudioManager.MODE_IN_COMMUNICATION -> "IN_COMMUNICATION"
        AudioManager.MODE_IN_CALL -> "IN_CALL"
        AudioManager.MODE_RINGTONE -> "RINGTONE"
        else -> "MODE_$mode"
    }

    private fun fmt(v: Double): String = String.format("%.2f", v)
}

/** 듀플렉스 실험의 두 경로. */
enum class DuplexMode(
    val label: String,
    val captureSampleRate: Int,
    val playbackSampleRate: Int,
    val audioSource: Int,
    val playbackUsage: Int,
) {
    /** 채택안(C). 출력은 글래스 A2DP 고음질, 입력은 폰 내장 마이크 16 kHz. 프로파일 전환이 없다. */
    A2DP_PHONE_MIC(
        label = "C안 · 글래스 A2DP 출력 + 폰 마이크",
        captureSampleRate = 16_000,
        playbackSampleRate = 44_100,
        // VOICE_RECOGNITION: STT용 입력. VOICE_COMMUNICATION과 달리 통화 모드로 끌고 가지 않아
        // A2DP 링크를 건드리지 않는다. 대신 OS 전처리가 자동으로 붙지 않으므로 AEC는 직접 켠다.
        audioSource = MediaRecorder.AudioSource.VOICE_RECOGNITION,
        playbackUsage = AudioAttributes.USAGE_MEDIA,
    ),

    /** 원안(A) 대조군. 마이크·스피커 모두 글래스, HFP 한 링크 안에서 양방향. */
    HFP_GLASSES(
        label = "A안 · 글래스 HFP 양방향",
        // 일부러 16 kHz를 요청해서 실제로 무엇이 오는지 본다.
        captureSampleRate = 16_000,
        playbackSampleRate = 16_000,
        audioSource = MediaRecorder.AudioSource.VOICE_COMMUNICATION,
        playbackUsage = AudioAttributes.USAGE_VOICE_COMMUNICATION,
    ),
}

/** 감도 실험에서 고를 마이크. */
enum class MicSource(val label: String) {
    PHONE_BUILTIN("폰 내장 마이크"),
    GLASSES_HFP("글래스 마이크(HFP)"),
}
