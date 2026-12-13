package com.storytaco.glassminutes

import android.app.Application
import android.util.Log
import java.io.File
import java.io.FileOutputStream
import kotlin.concurrent.thread

/**
 * 앱 시작 시 Vosk 한국어 모델을 assets에서 내부 저장소로 푼다.
 *
 * Vosk는 파일 경로를 요구하는데 assets는 경로가 없어서 한 번은 풀어야 한다.
 * **여기서 녹음을 시작하지 않는다** — 자동 시작 금지 원칙.
 */
class GlassMinutesApp : Application() {

    override fun onCreate() {
        super.onCreate()
        thread(name = "vosk-model-unpack") { unpackModelIfNeeded() }
    }

    private fun unpackModelIfNeeded() {
        val target = File(filesDir, MODEL_DIR)
        if (File(target, "README").exists() || target.resolve("am").exists()) return

        runCatching { copyAsset(MODEL_DIR, target) }
            .onFailure { Log.e(TAG, "Vosk 모델 압축 해제 실패", it) }
    }

    private fun copyAsset(assetPath: String, target: File) {
        val children = assets.list(assetPath) ?: emptyArray()

        if (children.isEmpty()) {
            target.parentFile?.mkdirs()
            assets.open(assetPath).use { input ->
                FileOutputStream(target).use { output -> input.copyTo(output) }
            }
            return
        }

        target.mkdirs()
        children.forEach { copyAsset("$assetPath/$it", File(target, it)) }
    }

    private companion object {
        const val TAG = "GlassMinutesApp"

        /** `app/src/main/assets/vosk-model-ko/` 에 vosk-model-small-ko 내용을 넣을 것. */
        const val MODEL_DIR = "vosk-model-ko"
    }
}
