package com.storytaco.glasscoder

import android.content.Context

/** 어느 마이크로 받아쓸지. */
enum class MicSource(val label: String) {
    /** 글래스를 블루투스 헤드셋으로 써서 폰의 한국어 인식기에 넣는다. 글래스가 없으면 폰 마이크. */
    GLASS_BT("글래스 마이크 (블루투스, 권장)"),
    PHONE("폰 마이크"),
    /** DAT Speech. 실험 기능이라 개발 채널 전용이고 언어를 고를 수 없다. */
    GLASS_DAT("글래스 자체 받아쓰기 (실험)"),
}

/** 서버 주소·토큰·토글. 토큰은 앱 전용 SharedPreferences 에만 둔다. */
class Prefs(ctx: Context) {
    private val sp = ctx.getSharedPreferences("glasscoder", Context.MODE_PRIVATE)

    var baseUrl: String
        get() = sp.getString("baseUrl", "") ?: ""
        set(v) = sp.edit().putString("baseUrl", v.trim().trimEnd('/')).apply()

    var token: String
        get() = sp.getString("token", "") ?: ""
        set(v) = sp.edit().putString("token", v.trim()).apply()

    var project: String
        get() = sp.getString("project", "") ?: ""
        set(v) = sp.edit().putString("project", v).apply()

    var handsFree: Boolean
        get() = sp.getBoolean("handsFree", false)
        set(v) = sp.edit().putBoolean("handsFree", v).apply()

    var ttsOn: Boolean
        get() = sp.getBoolean("ttsOn", true)
        set(v) = sp.edit().putBoolean("ttsOn", v).apply()

    var mic: MicSource
        get() = runCatching { MicSource.valueOf(sp.getString("mic", null) ?: "") }.getOrDefault(MicSource.GLASS_BT)
        set(v) = sp.edit().putString("mic", v.name).apply()

    /** 뉴럴밴드·캡터치 제스처(DAT Inputs, 실험). 기본은 HUD 버튼. */
    var gestures: Boolean
        get() = sp.getBoolean("gestures", false)
        set(v) = sp.edit().putBoolean("gestures", v).apply()

    val configured: Boolean get() = baseUrl.isNotBlank()
}
