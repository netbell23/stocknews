package com.storytaco.glassinterpreter.spike

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 측정 로그. 화면에 그대로 뿌리고, 파일로 내보내 그대로 보고서가 되게 한다.
 *
 * M0의 산출물은 "동작하는 앱"이 아니라 **숫자**다. 그래서 로그가 곧 결과물이고,
 * 눈으로 읽고 그대로 복사해 붙일 수 있는 평문을 유지한다.
 */
class SpikeLog {

    private val _lines = MutableStateFlow<List<String>>(emptyList())
    val lines: StateFlow<List<String>> = _lines

    private val stamp = SimpleDateFormat("HH:mm:ss.SSS", Locale.KOREA)

    fun section(title: String) {
        append("")
        append("── $title ─────────────────")
    }

    fun line(text: String) = append("  $text")

    /** 판정에 직접 쓰이는 값. 눈에 띄게 표시한다. */
    fun result(label: String, value: String) = append("  ▶ $label : $value")

    fun warn(text: String) = append("  ⚠ $text")

    fun fail(text: String) = append("  ✗ $text")

    fun clear() {
        _lines.value = emptyList()
    }

    fun toText(): String = _lines.value.joinToString("\n")

    private fun append(text: String) {
        val prefixed = if (text.isBlank()) "" else "${stamp.format(Date())} $text"
        _lines.value = _lines.value + prefixed
    }
}
