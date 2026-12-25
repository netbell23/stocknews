package com.storytaco.glasscoder

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import java.util.Locale

/**
 * 폰 마이크 받아쓰기(SpeechRecognizer)와 한국어 읽어주기(TextToSpeech).
 *
 * 규칙 하나가 제일 중요하다: **읽는 동안에는 절대 듣지 않는다.**
 * 안 지키면 스피커 소리를 자기가 받아써서 무한 루프가 돈다.
 * 글래스가 A2DP 로 붙어 있으면 이 TTS 가 그대로 안경 스피커에서 난다.
 * [useGlassesMic] 이면 듣는 동안만 글래스를 마이크로 잡는다([MicRoute]).
 *
 * SpeechRecognizer 는 메인 스레드에서만 만지면 된다 — 모든 호출을 메인 핸들러로 보낸다.
 */
class Voice(private val ctx: Context) {

    interface Listener {
        fun onPartial(text: String)
        fun onFinal(text: String)
        fun onListening(on: Boolean)
        fun onSpeaking(on: Boolean)
        fun onVoiceError(message: String, fatal: Boolean)
        /** 글래스 마이크로 바꾸는 중(0.5~3초). 이때 말하면 첫마디가 잘린다. */
        fun onOpening() {}
        /** 이번 받아쓰기가 글래스 마이크로 열렸는가. */
        fun onMicRoute(glasses: Boolean) {}
    }

    var listener: Listener? = null

    private val main = Handler(Looper.getMainLooper())
    private var sr: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    private val route = MicRoute(ctx)
    var useGlassesMic = false
    var glassesNames: () -> Set<String>
        get() = route.glassesNames
        set(v) { route.glassesNames = v }

    /** 마이크를 여는 중(블루투스 전환 포함). 두 번 눌러 인식기가 둘 생기는 것을 막는다. */
    private var opening = false

    @Volatile var listening = false; private set
    @Volatile var speaking = false; private set

    private val queue = ArrayDeque<String>()
    private var heard = StringBuilder()
    private var utteranceSeq = 0

    fun init() = main.post {
        if (tts == null) {
            tts = TextToSpeech(ctx) { status ->
                ttsReady = status == TextToSpeech.SUCCESS
                if (ttsReady) {
                    tts?.language = Locale.KOREAN
                    tts?.setSpeechRate(1.05f)
                }
            }.apply {
                setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onDone(utteranceId: String?) {
                        main.post { finishUtterance() }
                    }
                    override fun onError(utteranceId: String?) {
                        main.post { finishUtterance() }
                    }
                    override fun onError(utteranceId: String?, errorCode: Int) {
                        main.post { finishUtterance() }
                    }
                })
            }
        }
    }

    // ── 듣기 ────────────────────────────────────────────────────────────────
    fun startListening() = main.post {
        if (listening || speaking || opening || sr != null) return@post
        if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
            listener?.onVoiceError("이 기기에 음성 인식기가 없습니다. 타이핑으로 보내세요.", true)
            return@post
        }
        heard = StringBuilder()
        opening = true
        if (useGlassesMic) {
            listener?.onOpening()
            route.acquire { glasses ->
                if (opening) { listener?.onMicRoute(glasses); openRecognizer() } else route.release()
            }
        } else openRecognizer()
    }

    private fun openRecognizer() {
        opening = false
        val r = SpeechRecognizer.createSpeechRecognizer(ctx)
        sr = r
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                listening = true
                listener?.onListening(true)
            }
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}

            override fun onPartialResults(partialResults: Bundle?) {
                first(partialResults)?.let { listener?.onPartial(it) }
            }
            override fun onResults(results: Bundle?) {
                first(results)?.let { heard.append(it) }
                finishListening()
            }
            override fun onError(error: Int) {
                // NO_MATCH / SPEECH_TIMEOUT 은 "아무 말 안 했다" 일 뿐이라 조용히 끝낸다.
                val quiet = error == SpeechRecognizer.ERROR_NO_MATCH ||
                    error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                if (!quiet) listener?.onVoiceError(errorText(error), fatalError(error))
                finishListening()
            }
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ko-KR")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, ctx.packageName)
        }
        runCatching { r.startListening(intent) }
            .onFailure { listener?.onVoiceError("마이크를 열지 못했습니다: ${it.message}", false); finishListening() }
    }

    fun stopListening() = main.post {
        runCatching { sr?.stopListening() }
    }

    /** 결과를 버리고 즉시 닫는다(읽어주기 직전 등). */
    fun abortListening() = main.post {
        heard = StringBuilder()
        runCatching { sr?.cancel() }
        finishListening()
    }

    private fun finishListening() {
        opening = false
        runCatching { sr?.destroy() }
        sr = null
        route.release()
        if (listening) {
            listening = false
            listener?.onListening(false)
        }
        val text = heard.toString().trim()
        heard = StringBuilder()
        if (text.isNotEmpty()) listener?.onFinal(text)
    }

    // ── 읽어주기 ─────────────────────────────────────────────────────────────
    fun speak(text: String) = main.post {
        if (text.isBlank()) return@post
        queue.addLast(text)
        if (!speaking) drain()
    }

    private fun drain() {
        val next = queue.removeFirstOrNull()
        if (next == null) {
            if (speaking) {
                speaking = false
                listener?.onSpeaking(false)
            }
            return
        }
        if (!ttsReady) { // TTS 준비 전이면 조용히 버린다 — 화면에는 이미 떠 있다
            queue.clear()
            if (speaking) { speaking = false; listener?.onSpeaking(false) }
            return
        }
        if (!speaking) {
            speaking = true
            listener?.onSpeaking(true)
        }
        abortListening()
        val id = "u${utteranceSeq++}"
        val r = tts?.speak(next, TextToSpeech.QUEUE_ADD, null, id)
        if (r != TextToSpeech.SUCCESS) {
            Log.w(TAG, "tts speak failed")
            main.post { finishUtterance() }
        }
    }

    private fun finishUtterance() {
        if (queue.isNotEmpty()) drain()
        else if (speaking) {
            speaking = false
            listener?.onSpeaking(false)
        }
    }

    fun hush() = main.post {
        queue.clear()
        runCatching { tts?.stop() }
        if (speaking) {
            speaking = false
            listener?.onSpeaking(false)
        }
    }

    fun release() = main.post {
        abortListening()
        runCatching { tts?.stop() }
        runCatching { tts?.shutdown() }
        tts = null
        ttsReady = false
    }

    // ── 보조 ────────────────────────────────────────────────────────────────
    private fun first(b: Bundle?): String? =
        b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.takeIf { it.isNotBlank() }

    private fun fatalError(code: Int) =
        code == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS

    private fun errorText(code: Int) = when (code) {
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "마이크 권한이 없습니다."
        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
            "음성 인식 네트워크 오류 — 폰이 인터넷에 연결돼 있어야 합니다."
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "인식기가 사용 중입니다. 잠시 후 다시."
        SpeechRecognizer.ERROR_AUDIO -> "오디오 입력 오류."
        SpeechRecognizer.ERROR_CLIENT -> "인식기 내부 오류."
        else -> "음성 인식 오류 ($code)"
    }

    private companion object { const val TAG = "Voice" }
}
