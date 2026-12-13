package com.storytaco.glassinterpreter.spike

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 측정용 신호 생성과 분석. 순수 함수만 있고 안드로이드 의존이 없다.
 *
 * ### 왜 RMS가 아니라 Goertzel인가
 * 에코를 "재생 중 RMS − 무음 RMS"로 재면 주변 소음이 그대로 섞인다.
 * 우리가 낸 톤은 주파수를 아니까, **그 주파수 한 점의 에너지만** 뽑으면
 * 카페 소음 속에서도 에코 경로 이득을 분리해 잴 수 있다. Goertzel은 그 한 점을
 * FFT 없이 O(N)으로 계산한다.
 */
object Tone {

    /** 에코 측정용 톤. 8 kHz 협대역(HFP)에서도 온전히 통과하도록 낮게 잡았다. */
    const val PROBE_HZ = 1_000.0

    /**
     * 대역폭 판정용. HFP 협대역(CVSD, 실효 ~3.4 kHz)이면 여기 에너지가 바닥으로 떨어진다.
     * 16 kHz를 요청해도 안드로이드가 8 kHz를 업샘플링해 주는 것뿐이라면 마찬가지다.
     */
    const val WIDEBAND_PROBE_HZ = 5_500.0

    /** 대역폭 비교의 기준점. 사람 목소리와 톤 모두 확실히 존재하는 대역. */
    const val NARROWBAND_REF_HZ = 1_000.0

    /** 진폭 [amplitude](0..1)의 사인파 1주기 정수배 버퍼를 만든다. 이어붙여 재생해도 이음매가 안 생긴다. */
    fun sine(sampleRate: Int, freqHz: Double, seconds: Double, amplitude: Double = 0.5): ShortArray {
        val total = (sampleRate * seconds).toInt()
        val out = ShortArray(total)
        val step = 2.0 * PI * freqHz / sampleRate
        for (i in 0 until total) {
            out[i] = (sin(step * i) * amplitude * Short.MAX_VALUE).toInt().toShort()
        }
        return out
    }

    /** 전체 대역 실효값(0..32767). 사람이 감각으로 대조하기 좋은 값이라 같이 남긴다. */
    fun rms(pcm: ShortArray, count: Int = pcm.size): Double {
        if (count <= 0) return 0.0
        var sum = 0.0
        for (i in 0 until count) {
            val v = pcm[i].toDouble()
            sum += v * v
        }
        return sqrt(sum / count)
    }

    /**
     * [freqHz] 한 점의 크기. 창 길이로 나눠 정규화해서 길이가 달라도 비교 가능하게 한다.
     * 신호가 없으면 잡음 바닥 수준의 작은 값이 나온다(0이 아니다).
     */
    fun goertzel(pcm: ShortArray, count: Int, sampleRate: Int, freqHz: Double): Double {
        if (count <= 0) return 0.0
        val k = (0.5 + count * freqHz / sampleRate).toInt()
        val omega = 2.0 * PI * k / count
        val coeff = 2.0 * cos(omega)

        var s1 = 0.0
        var s2 = 0.0
        for (i in 0 until count) {
            val s = pcm[i].toDouble() + coeff * s1 - s2
            s2 = s1
            s1 = s
        }
        val magSq = s1 * s1 + s2 * s2 - coeff * s1 * s2
        return sqrt(if (magSq < 0.0) 0.0 else magSq) / count
    }

    /** 비를 dB로. 분모가 0에 가까우면 -inf 대신 바닥값을 준다. */
    fun db(numerator: Double, denominator: Double): Double {
        if (denominator <= 1e-9) return if (numerator <= 1e-9) 0.0 else 99.0
        val ratio = numerator / denominator
        if (ratio <= 1e-9) return -99.0
        return 20.0 * kotlin.math.log10(ratio)
    }
}
