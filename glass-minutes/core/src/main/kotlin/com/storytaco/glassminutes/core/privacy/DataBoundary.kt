package com.storytaco.glassminutes.core.privacy

/**
 * 이 데이터·구현은 기기를 절대 벗어나지 않는다.
 * 오디오 원본을 다루는 모든 타입은 반드시 이 마커를 갖는다.
 */
@Retention(AnnotationRetention.SOURCE)
@Target(AnnotationTarget.CLASS, AnnotationTarget.FUNCTION, AnnotationTarget.PROPERTY)
annotation class LocalOnly(val reason: String)

/**
 * 이 구현은 데이터를 기기 밖으로 보낸다.
 *
 * [payload]에 무엇이 나가는지 명시할 것. 프라이버시 경계를 코드에서 눈으로 찾을 수 있게 하는 것이 목적이다.
 * `payload = TRANSCRIPT_TEXT`만 기본 허용이며, `RAW_AUDIO`는 사용자 opt-in 없이는 쓰지 않는다.
 */
@Retention(AnnotationRetention.SOURCE)
@Target(AnnotationTarget.CLASS, AnnotationTarget.FUNCTION)
annotation class LeavesDevice(val payload: Payload, val destination: String) {
    enum class Payload {
        /** 전사된 텍스트만. 기본 허용. */
        TRANSCRIPT_TEXT,

        /** 오디오 원본. 명시적 opt-in + 별도 고지 없이는 금지. */
        RAW_AUDIO,
    }
}
