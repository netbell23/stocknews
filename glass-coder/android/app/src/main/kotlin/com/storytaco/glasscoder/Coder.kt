package com.storytaco.glasscoder

import android.app.Activity
import android.content.Context
import com.meta.wearable.dat.inputs.types.InputEvent
import com.meta.wearable.dat.inputs.types.NavDirection
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * 앱 전체의 오케스트레이터. 서비스도 액티비티도 전부 여기를 본다.
 *
 * 흐름: 음성/제스처 → [handleUtterance] → 릴레이 → SSE 이벤트 → 화면 + TTS + 글래스 HUD
 */
object Coder {

    data class Line(val kind: String, val text: String)   // user | ai | tool | speak | note | err

    data class UiState(
        val connected: Boolean = false,
        val busy: Boolean = false,
        val queue: Int = 0,
        val listening: Boolean = false,
        val speaking: Boolean = false,
        val interim: String = "",
        val projects: List<String> = emptyList(),
        val project: String = "",
        val glass: GlassLink.Link = GlassLink.Link.OFF,
        val glassNote: String = "",
    ) {
        val statusText: String get() = when {
            !connected -> "연결 끊김"
            listening -> "듣는 중"
            speaking -> "읽는 중"
            busy -> if (queue > 0) "작업 중 +$queue" else "작업 중"
            else -> "대기"
        }
    }

    val feed = MutableSharedFlow<Line>(replay = 200, extraBufferCapacity = 128)
    val ui = MutableStateFlow(UiState())

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    lateinit var prefs: Prefs; private set
    private lateinit var voice: Voice
    private lateinit var relay: RelayClient
    lateinit var glass: GlassLink; private set

    private var started = false
    private var lastHeadline = "대기 중"
    private var lastTool = ""

    // ── 기동 ────────────────────────────────────────────────────────────────
    fun init(app: Context) {
        if (started) return
        started = true
        prefs = Prefs(app)

        voice = Voice(app).also { it.listener = voiceListener() }
        voice.init()

        relay = RelayClient(onEvent = { ev -> scope.launch { onEvent(ev) } },
                            onConnected = { c -> scope.launch { setUi { copy(connected = c) } } })
        relay.configure(prefs.baseUrl, prefs.token)
        relay.start()

        glass = GlassLink(app, scope).apply {
            onInput = { ev -> scope.launch { onGlassInput(ev) } }
            onTranscript = { text, isFinal -> scope.launch { onGlassTranscript(text, isFinal) } }
        }
        scope.launch { glass.link.collect { l -> setUi { copy(glass = l) }; pushHud() } }
        scope.launch { glass.detail.collect { d -> setUi { copy(glassNote = d) } } }
        if (prefs.configured) glass.ensureInit()
        glass.setGlassMic(prefs.glassMic)
    }

    fun reconfigure() {
        relay.configure(prefs.baseUrl, prefs.token)
        relay.start()
        glass.ensureInit()
    }

    fun registerGlasses(activity: Activity) = glass.register(activity)

    fun shutdown() {
        relay.stop()
        voice.release()
        glass.disconnect()
    }

    // ── 입력 ────────────────────────────────────────────────────────────────
    fun toggleMic() {
        val s = ui.value
        when {
            s.speaking -> voice.hush()
            s.listening -> voice.stopListening()
            else -> voice.startListening()
        }
    }

    fun startListening() = voice.startListening()

    fun setHandsFree(on: Boolean) {
        prefs.handsFree = on
        if (on && !ui.value.listening && !ui.value.busy) voice.startListening()
        if (!on) voice.abortListening()
    }

    fun setGlassMic(on: Boolean) {
        prefs.glassMic = on
        glass.setGlassMic(on)
    }

    fun selectProject(name: String) {
        if (name.isBlank() || name == ui.value.project) return
        prefs.project = name
        relay.control("switch", extra = mapOf("to" to name))
    }

    fun cancel() {
        voice.hush()
        voice.abortListening()
        relay.control("cancel", ui.value.project)
    }

    /** 음성이든 타이핑이든 여기로 들어온다. */
    fun handleUtterance(raw: String) {
        val text = fixDictation(raw)
        if (text.isBlank()) return
        val ctl = CONTROL.firstOrNull { it.first.matches(text) }
        if (ctl != null) {
            emit("note", "제어: $text")
            when (ctl.second) {
                "cancel" -> cancel()
                "restart" -> { voice.hush(); relay.control("restart", ui.value.project) }
                "mute" -> { prefs.ttsOn = false; voice.hush(); emit("note", "읽어주기 끔") }
                "unmute" -> { prefs.ttsOn = true; emit("note", "읽어주기 켬") }
            }
            if (prefs.handsFree && !ui.value.busy) voice.startListening()
            return
        }
        relay.say(text, ui.value.project.ifBlank { null })
    }

    // ── 글래스 제스처 ────────────────────────────────────────────────────────
    private fun onGlassInput(ev: InputEvent) {
        when (ev) {
            // 더블탭(캡터치) 또는 뉴럴밴드 핀치 = 말하기 토글.
            // 한 손가락 탭/탭홀드는 기기가 세션 제어로 가져가므로 우리에게 오지 않는다.
            is InputEvent.Select -> toggleMic()
            is InputEvent.Nav -> when (ev.direction) {
                NavDirection.LEFT -> cancel()
                NavDirection.RIGHT -> { lastHeadline = lastSpoken; pushHud() }
                else -> Unit
            }
            is InputEvent.Capture -> cancel()
            else -> Unit
        }
    }

    private var glassInterim = ""
    private var lastSpoken = "대기 중"

    private fun onGlassTranscript(text: String, isFinal: Boolean) {
        if (isFinal) {
            glassInterim = ""
            setUi { copy(interim = "") }
            glass.stopGlassListening()
            handleUtterance(text)
        } else {
            glassInterim = text
            setUi { copy(interim = text) }
            lastHeadline = text
            pushHud()
        }
    }

    // ── 릴레이 이벤트 ────────────────────────────────────────────────────────
    private fun onEvent(ev: JSONObject) {
        when (ev.optString("type")) {
            "hello" -> {
                val names = ev.optJSONObject("projects")?.keys()?.asSequence()?.toList().orEmpty()
                val cur = ev.optString("current").ifBlank { prefs.project }
                setUi { copy(projects = names, project = cur, connected = true) }
                pushHud()
            }
            "switch" -> {
                setUi { copy(project = ev.optString("project")) }
                emit("note", "프로젝트 → ${ev.optString("project")}")
                pushHud()
            }
            "state" -> {
                val busy = ev.optBoolean("busy")
                setUi { copy(busy = busy, queue = ev.optInt("queue"), project = ev.optString("project", project)) }
                if (!busy) lastTool = ""
                pushHud()
                if (!busy && prefs.handsFree && !ui.value.listening && !ui.value.speaking) {
                    voice.startListening()
                }
            }
            "user" -> {
                emit("user", ev.optString("text"))
                lastHeadline = "“${ev.optString("text")}”"
                lastTool = ""
                pushHud()
            }
            "text" -> emit("ai", ev.optString("text"))
            "tool" -> {
                val name = ev.optString("name")
                val detail = ev.optString("detail")
                lastTool = if (detail.isBlank()) name else "$name · $detail"
                emit("tool", lastTool)
                pushHud()
            }
            "speak" -> {
                val t = ev.optString("text")
                emit("speak", t)
                lastSpoken = t
                lastHeadline = t
                pushHud()
                if (prefs.ttsOn) voice.speak(t)
            }
            "result" -> {
                val ms = ev.optLong("ms")
                if (ms > 0) {
                    val cost = ev.optDouble("cost", 0.0)
                    val money = if (cost > 0) " · \$%.4f".format(cost) else ""
                    emit("note", "완료 · %.1f초%s".format(ms / 1000.0, money))
                }
            }
            "error" -> {
                emit("err", ev.optString("text"))
                lastHeadline = ev.optString("text")
                pushHud()
                if (prefs.ttsOn) voice.speak("오류가 났습니다. 화면을 확인하세요.")
            }
            "log" -> emit("note", ev.optString("text"))
            "cmd" -> if (ev.optString("action") == "mic") voice.startListening()
        }
    }

    // ── 보조 ────────────────────────────────────────────────────────────────
    private fun voiceListener() = object : Voice.Listener {
        override fun onPartial(text: String) {
            setUi { copy(interim = text) }
        }
        override fun onFinal(text: String) {
            setUi { copy(interim = "") }
            handleUtterance(text)
        }
        override fun onListening(on: Boolean) {
            setUi { copy(listening = on, interim = if (on) interim else "") }
            if (on) lastHeadline = "듣고 있습니다"
            pushHud()
        }
        override fun onSpeaking(on: Boolean) {
            setUi { copy(speaking = on) }
            pushHud()
            // 읽어주기가 끝난 바로 그 순간이 연속 대화의 이음매다.
            if (!on && prefs.handsFree && !ui.value.busy) voice.startListening()
        }
        override fun onVoiceError(message: String, fatal: Boolean) {
            emit("err", message)
            if (fatal) prefs.handsFree = false
        }
    }

    private fun setUi(block: UiState.() -> UiState) {
        ui.value = ui.value.block()
    }

    private fun emit(kind: String, text: String) {
        if (text.isBlank()) return
        feed.tryEmit(Line(kind, text))
    }

    private fun pushHud() {
        if (!glass.isReady) return
        val s = ui.value
        glass.render(
            HudView(
                status = s.statusText,
                project = s.project,
                headline = lastHeadline,
                tool = lastTool,
            )
        )
    }

    /** 로컬에서 즉시 처리하는 제어어. 모델에게 "중단"을 말로 부탁하면 늦다. */
    private val CONTROL = listOf(
        Regex("^(중단|취소|스톱|스탑|그만|멈춰|정지)[.!]?$") to "cancel",
        Regex("^(새 ?세션|세션 ?초기화|리셋|초기화)[.!]?$") to "restart",
        Regex("^(조용히|읽지 ?마|음소거)[.!]?$") to "mute",
        Regex("^(읽어줘|소리 ?켜)[.!]?$") to "unmute",
    )

    /** 한국어 STT 가 개발 용어에서 자주 틀리는 것들. 나머지는 서버 시스템 프롬프트가 교정한다. */
    private val FIXES = listOf(
        Regex("깃 ?허브|깃헙|기텁") to "GitHub",
        Regex("풀 ?리퀘스트|피 ?알\\b") to "PR",
        Regex("푸쉬") to "push",
        Regex("리액트") to "React",
        Regex("파이 ?썬") to "Python",
        Regex("타입 ?스크립트") to "TypeScript",
        Regex("자바스크립트|제이에스") to "JavaScript",
        Regex("제이슨") to "JSON",
        Regex("에이피아이") to "API",
        Regex("씨에스에스") to "CSS",
        Regex("에이치티엠엘") to "HTML",
        Regex("클로드") to "Claude",
    )

    private fun fixDictation(s: String): String =
        FIXES.fold(s) { acc, (re, to) -> re.replace(acc, to) }.trim()
}
