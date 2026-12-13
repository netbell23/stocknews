package com.storytaco.glasscoder

import android.app.Activity
import android.content.Context
import android.os.SystemClock
import android.util.Log
import com.meta.wearable.dat.core.Wearables
import com.meta.wearable.dat.core.selectors.AutoDeviceSelector
import com.meta.wearable.dat.core.session.DeviceSession
import com.meta.wearable.dat.core.session.DeviceSessionState
import com.meta.wearable.dat.core.types.Permission
import com.meta.wearable.dat.core.types.PermissionStatus
import com.meta.wearable.dat.core.types.RegistrationState
import com.meta.wearable.dat.display.Display
import com.meta.wearable.dat.display.addDisplay
import com.meta.wearable.dat.display.removeDisplay
import com.meta.wearable.dat.display.types.DisplayConfiguration
import com.meta.wearable.dat.display.views.ContentScope
import com.meta.wearable.dat.display.views.Direction
import com.meta.wearable.dat.display.views.TextColor
import com.meta.wearable.dat.display.views.TextStyle
import com.meta.wearable.dat.inputs.Inputs
import com.meta.wearable.dat.inputs.addInputs
import com.meta.wearable.dat.inputs.removeInputs
import com.meta.wearable.dat.inputs.types.InputEvent
import com.meta.wearable.dat.inputs.types.InputsConfiguration
import com.meta.wearable.dat.speech.Speech
import com.meta.wearable.dat.speech.SpeechConfiguration
import com.meta.wearable.dat.speech.addSpeech
import com.meta.wearable.dat.speech.removeSpeech
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

/** 글래스 화면에 그릴 내용 한 장. sendContent 는 항상 전체 교체라 매번 통째로 넘긴다. */
data class HudView(
    val status: String,
    val project: String,
    val headline: String,
    val tool: String,
)

/**
 * Meta Wearables Device Access Toolkit 1.0.1 연결부.
 *
 * 여기서만 DAT 를 만진다. 글래스가 없거나 등록이 안 돼 있어도 앱은 폰 전용으로 돌아야 하므로
 * 모든 진입점이 실패를 삼키고 [link] 상태로만 알린다.
 *
 * 쓰는 기능 세 가지:
 *  - Display  : 600x600 HUD. sendContent 는 suspend 이고 호출마다 전체 교체.
 *  - Inputs   : 뉴럴 밴드/캡터치 제스처 (beta). Nav/Select 로 들어온다.
 *  - Speech   : 글래스 온디바이스 받아쓰기 (experimental, 개발·베타 채널 전용).
 */
class GlassLink(private val app: Context, private val scope: CoroutineScope) {

    enum class Link { OFF, NEED_REGISTER, CONNECTING, READY, ERROR }

    val link = MutableStateFlow(Link.OFF)
    val detail = MutableStateFlow("")

    var onInput: ((InputEvent) -> Unit)? = null
    var onTranscript: ((String, Boolean) -> Unit)? = null

    private var session: DeviceSession? = null
    private var display: Display? = null
    private var inputs: Inputs? = null
    private var speech: Speech? = null
    private var initialized = false
    private var wantGlassMic = false

    private val renders = Channel<HudView>(Channel.CONFLATED)
    private val jobs = mutableListOf<Job>()

    val isReady: Boolean get() = link.value == Link.READY

    // ── 수명주기 ─────────────────────────────────────────────────────────────
    /** DAT 초기화. 앱 ID 가 없거나 Meta AI 앱이 없으면 실패하고 false 를 돌려준다. */
    fun ensureInit(): Boolean {
        if (initialized) return true
        val r = runCatching { Wearables.initialize(app) }.getOrNull()
        if (r == null || r.isFailure) {
            link.value = Link.ERROR
            detail.value = "DAT 초기화 실패 (앱 ID / Meta AI 앱 확인)"
            return false
        }
        initialized = true
        jobs += scope.launch {
            Wearables.registrationState.collect { st ->
                when (st) {
                    RegistrationState.REGISTERED -> connect()
                    RegistrationState.AVAILABLE, RegistrationState.UNAVAILABLE -> {
                        if (link.value != Link.NEED_REGISTER) {
                            link.value = Link.NEED_REGISTER
                            detail.value = "글래스 등록이 필요합니다"
                        }
                    }
                    else -> Unit
                }
            }
        }
        return true
    }

    /** Meta AI 앱의 등록 플로우를 띄운다. Activity 가 필요하다. */
    fun register(activity: Activity) {
        if (!ensureInit()) return
        runCatching { Wearables.startRegistration(activity) }
            .onFailure { detail.value = "등록 화면을 열지 못했습니다: ${it.message}" }
    }

    fun connect() {
        if (!ensureInit() || session != null) return
        val res = Wearables.createSession(AutoDeviceSelector())
        val s = res.getOrNull()
        if (s == null) {
            link.value = Link.ERROR
            detail.value = "세션 생성 실패: ${res.errorOrNull()}"
            return
        }
        session = s
        link.value = Link.CONNECTING
        detail.value = "연결 중"
        jobs += scope.launch {
            s.state.collect { st ->
                when (st) {
                    DeviceSessionState.STARTED -> attach(s)
                    DeviceSessionState.STOPPED -> {
                        detachCapabilities()
                        if (link.value != Link.NEED_REGISTER) link.value = Link.OFF
                    }
                    else -> Unit
                }
            }
        }
        jobs += scope.launch {
            s.errors.collect { detail.value = "세션 오류: $it" }
        }
        s.start()
    }

    fun disconnect() {
        detachCapabilities()
        runCatching { session?.stop() }
        session = null
        jobs.forEach { it.cancel() }
        jobs.clear()
        link.value = Link.OFF
    }

    private fun attach(s: DeviceSession) {
        if (display == null) {
            val d = s.addDisplay(DisplayConfiguration()).getOrNull()
            if (d != null) {
                display = d
                jobs += scope.launch { renderLoop(d) }
            } else {
                detail.value = "디스플레이를 붙이지 못했습니다"
            }
        }
        if (inputs == null) {
            // 기본 설정이면 캡터치·뉴럴밴드·버튼을 모두 받는다.
            val i = s.addInputs(InputsConfiguration()).getOrNull()
            if (i != null) {
                inputs = i
                jobs += scope.launch { i.events.collect { ev -> onInput?.invoke(ev) } }
            }
        }
        if (wantGlassMic) attachSpeech(s)
        link.value = Link.READY
        detail.value = ""
    }

    private fun detachCapabilities() {
        val s = session
        if (s != null) {
            runCatching { s.removeDisplay() }
            runCatching { s.removeInputs() }
            runCatching { s.removeSpeech() }
        }
        display = null
        inputs = null
        speech = null
    }

    // ── HUD ─────────────────────────────────────────────────────────────────
    /** 최신 한 장만 살아남는다(CONFLATED). 블루투스로 과하게 밀어넣지 않기 위한 장치. */
    fun render(view: HudView) {
        renders.trySend(view)
    }

    private suspend fun renderLoop(d: Display) {
        var last = 0L
        for (v in renders) {
            val wait = MIN_RENDER_GAP_MS - (SystemClock.elapsedRealtime() - last)
            if (wait > 0) delay(wait)
            last = SystemClock.elapsedRealtime()
            runCatching { d.sendContent { hud(v) } }
                .onFailure { Log.w(TAG, "sendContent: ${it.message}") }
        }
    }

    private fun ContentScope.hud(v: HudView) {
        flexBox(direction = Direction.COLUMN, gap = 12, padding = 16) {
            flexBox(direction = Direction.ROW, gap = 10) {
                text(v.status, style = TextStyle.META, color = TextColor.SECONDARY)
                if (v.project.isNotEmpty()) {
                    text(v.project, style = TextStyle.META, color = TextColor.SECONDARY)
                }
            }
            text(v.headline, style = TextStyle.HEADING)
            if (v.tool.isNotEmpty()) {
                text(v.tool, style = TextStyle.META, color = TextColor.SECONDARY)
            }
        }
    }

    // ── 글래스 마이크(실험적) ────────────────────────────────────────────────
    fun setGlassMic(enabled: Boolean) {
        wantGlassMic = enabled
        val s = session ?: return
        if (enabled) attachSpeech(s) else {
            runCatching { speech?.stop() }
            runCatching { s.removeSpeech() }
            speech = null
        }
    }

    private fun attachSpeech(s: DeviceSession) {
        if (speech != null) return
        val sp = s.addSpeech(SpeechConfiguration()).getOrNull()
        if (sp == null) {
            detail.value = "글래스 마이크를 쓸 수 없습니다(개발 채널 전용)"
            return
        }
        speech = sp
        jobs += scope.launch {
            // 첫 값은 null 이다(아직 발화 전).
            sp.transcriptions.collect { t ->
                if (t != null && t.text.isNotBlank()) onTranscript?.invoke(t.text, t.isFinal)
            }
        }
    }

    /** 글래스 받아쓰기 한 번 시작. 결과는 onTranscript 로 흘러온다. */
    fun startGlassListening(): Boolean {
        val sp = speech ?: return false
        return sp.start().isSuccess
    }

    fun stopGlassListening() {
        runCatching { speech?.stop() }
    }

    /** 글래스 마이크 권한 상태 확인(Meta AI 앱 쪽 권한). */
    suspend fun micPermissionGranted(): Boolean {
        val r = runCatching { Wearables.checkPermissionStatus(Permission.MICROPHONE) }.getOrNull()
        return r?.getOrNull() is PermissionStatus.Granted
    }

    private companion object {
        const val TAG = "GlassLink"
        const val MIN_RENDER_GAP_MS = 350L
    }
}
