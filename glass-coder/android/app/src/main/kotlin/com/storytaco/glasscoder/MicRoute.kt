package com.storytaco.glasscoder

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Handler
import android.os.Looper

/**
 * 글래스를 블루투스 마이크로 잡았다 놓는다.
 *
 * 폰은 주머니에 있고 말은 안경에 대고 한다. 통신 장치를 글래스로 바꾸면 폰의 음성 인식기가
 * 안경 마이크를 쓴다 — 실험 API 없이 한국어 인식이 된다. 대신 이 동안은 음악용 고음질(A2DP)이
 * 끊기므로, 듣기가 끝나면 **반드시** [release] 해야 읽어주기가 제 음질로 나온다.
 */
class MicRoute(ctx: Context) {
    private val am = ctx.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var held = false
    private var pending: (() -> Unit)? = null

    /** DAT 가 알려 준 글래스 이름. 사용자가 이름을 바꿨을 수 있어 제품명과 함께 본다. */
    var glassesNames: () -> Set<String> = { emptySet() }

    fun find(): AudioDeviceInfo? = runCatching {
        am.availableCommunicationDevices.firstOrNull {
            (it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_BLE_HEADSET) &&
                looksLikeGlasses(it.productName?.toString().orEmpty(), glassesNames())
        }
    }.getOrNull()

    /** 글래스 마이크로 바꾼 뒤 [ready]. 글래스가 없으면 곧바로 false 로 부른다. */
    fun acquire(ready: (Boolean) -> Unit) {
        val dev = find()
        if (dev == null || !runCatching { am.setCommunicationDevice(dev) }.getOrDefault(false)) {
            ready(false)
            return
        }
        held = true
        // SCO 링크가 실제로 붙는 데 0.5~1.5초 걸린다. 그 전에 인식기를 열면 첫마디가 잘린다.
        val began = System.nanoTime()
        fun poll() {
            if (pending == null) return
            val on = am.communicationDevice?.id == dev.id
            val ms = (System.nanoTime() - began) / 1_000_000
            if ((on && ms >= SETTLE_MS) || ms > LIMIT_MS) {
                pending = null
                if (!on) release()
                ready(on)
            } else main.postDelayed(::poll, 100)
        }
        pending = {}
        poll()
    }

    fun release() {
        pending = null
        if (!held) return
        held = false
        runCatching { am.clearCommunicationDevice() }
    }

    private companion object {
        const val SETTLE_MS = 500L
        const val LIMIT_MS = 3_000L
    }
}

/** 이어폰을 글래스로 착각해 가로채지 않도록 이름으로 거른다. */
internal fun looksLikeGlasses(product: String, known: Set<String>): Boolean {
    val p = product.lowercase()
    if (p.isBlank()) return false
    return known.any { it.isNotBlank() && it.equals(product, ignoreCase = true) } ||
        listOf("ray-ban", "rayban", "ray ban", "oakley meta", "meta glasses", "meta ray").any { it in p }
}
