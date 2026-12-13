package com.storytaco.glasscoder

import android.content.Context

/** 서버 주소·토큰·토글. 토큰은 앱 전용 SharedPreferences 에만 둔다. */
class Prefs(ctx: Context) {
    private val sp = ctx.getSharedPreferences("glasscoder", Context.MODE_PRIVATE)

    var baseUrl: String
        get() = sp.getString("baseUrl", "") ?: ""
        set(v) = sp.edit().putString("baseUrl", v.trimEnd('/')).apply()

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

    /** 글래스 온디바이스 STT 사용 여부. 실험적 기능이라 기본 꺼짐. */
    var glassMic: Boolean
        get() = sp.getBoolean("glassMic", false)
        set(v) = sp.edit().putBoolean("glassMic", v).apply()

    val configured: Boolean get() = baseUrl.isNotBlank()
}
