package com.storytaco.glasscoder

import android.content.Context
import com.meta.wearable.dat.inputs.types.InputEvent
import com.meta.wearable.dat.inputs.types.NavDirection
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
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
        val glassFix: Fix = Fix.NONE,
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

    /** [init]~[shutdown] 사이에만 사는 작업들. 서비스를 껐다 켜도 겹치지 않는다. */
    private var run: Job? = null
    val started: Boolean get() = run != null

    private const val IDLE_HEADLINE = "무엇을 할까요?"
    private var lastHeadline = IDLE_HEADLINE
    private var lastSpoken = ""
    private var lastTool = ""

    /** 접속 직후 서버가 되감아 주는 지난 이벤트를 받는 중인가. 이때는 소리를 내지 않는다. */
    private var replaying = true
    private var everConnected = false
    private var missedSpeak: String? = null

    // ── 기동 ────────────────────────────────────────────────────────────────
    /** 서비스·액티비티 어느 쪽이 먼저 불러도 된다. [shutdown] 뒤에 다시 불러도 된다. */
    fun init(app: Context) {
        if (started) return
        val job = SupervisorJob()
        run = job
        val s = CoroutineScope(scope.coroutineContext + job)
        prefs = Prefs(app)
        replaying = true
        everConnected = false

        glass = GlassLink(app, scope).apply {
            onAction = ::onHudAction
            onInput = ::onGlassInput
            onPartial = ::showInterim
            onFinal = ::onHeard
            onListenFailed = { why ->
                emit("note", "글래스 받아쓰기 실패($why) — 폰 인식기로 전환합니다")
                if (started && !ui.value.speaking) voice.startListening()
            }
        }

        voice = Voice(app).also {
            it.listener = voiceListener()
            it.useGlassesMic = prefs.mic == MicSource.GLASS_BT
            it.glassesNames = { glass.devices.value.values.map { d -> d.name }.toSet() }
        }
        voice.init()

        relay = RelayClient(
            onEvent = { ev -> s.launch { onEvent(ev) } },
            onConnected = { c ->
                s.launch {
                    if (c) { replaying = true; missedSpeak = null }
                    setUi { copy(connected = c) }
                    pushHud()
                }
            },
            onSendFailed = { why -> s.launch { onSendFailed(why) } },
        )
        relay.configure(prefs.baseUrl, prefs.token)
        relay.start()

        s.launch { glass.link.collect { l -> setUi { copy(glass = l) } } }
        s.launch { glass.detail.collect { d -> setUi { copy(glassNote = d) } } }
        s.launch { glass.fix.collect { f -> setUi { copy(glassFix = f) } } }
        s.launch {
            glass.listening.collect { on ->
                setUi { copy(listening = on, interim = if (on) interim else "") }
                if (on) lastHeadline = "듣고 있습니다"
                pushHud()
            }
        }
        glass.setGestures(prefs.gestures)
        glass.setSpeech(prefs.mic == MicSource.GLASS_DAT)
        startGlasses()
        pushHud()
    }

    /** 블루투스 권한을 받은 뒤에도 불러야 한다. 이미 켜져 있으면 아무 일도 없다. */
    fun startGlasses() { if (started) glass.start() }

    fun reconfigure() {
        relay.configure(prefs.baseUrl, prefs.token)
        relay.start()
        startGlasses()
    }

    fun shutdown() {
        val job = run ?: return
        run = null
        relay.stop()
        voice.release()
        glass.stop()
        job.cancel()
        ui.value = UiState()
    }

    // ── 입력 ────────────────────────────────────────────────────────────────
    fun toggleMic() {
        if (!started) return
        val s = ui.value
        when {
            s.speaking -> voice.hush()
            s.listening -> finishListening()
            else -> startListening()
        }
    }

    /** 설정한 마이크로 듣는다. 글래스 자체 받아쓰기가 준비 안 됐으면 폰 인식기로 넘어간다. */
    fun startListening() {
        if (!started || ui.value.listening || ui.value.speaking) return
        if (prefs.mic == MicSource.GLASS_DAT && glass.canListen && glass.startListening()) return
        voice.startListening()
    }

    private fun finishListening() {
        if (glass.listening.value) glass.finishListening() else voice.stopListening()
    }

    private fun abortListening() {
        glass.cancelListening()
        voice.abortListening()
    }

    fun setHandsFree(on: Boolean) {
        prefs.handsFree = on
        if (on && !ui.value.busy) startListening()
        if (!on) abortListening()
    }

    fun setMic(m: MicSource) {
        prefs.mic = m
        if (!started) return
        voice.useGlassesMic = m == MicSource.GLASS_BT
        glass.setSpeech(m == MicSource.GLASS_DAT)
    }

    fun setGestures(on: Boolean) {
        prefs.gestures = on
        if (started) glass.setGestures(on)
    }

    private fun onHudAction(a: HudAction) {
        if (!started) return
        when (a) {
            HudAction.TALK -> startListening()
            HudAction.FINISH -> finishListening()
            HudAction.ABANDON -> { abortListening(); lastHeadline = lastSpoken.ifBlank { IDLE_HEADLINE }; pushHud() }
            HudAction.HUSH -> voice.hush()
            HudAction.ABORT -> cancel()
            HudAction.REPLAY -> replay()
        }
    }

    private fun replay() {
        if (lastSpoken.isBlank() || ui.value.listening) return
        lastHeadline = lastSpoken
        pushHud()
        voice.speak(lastSpoken)
    }

    fun selectProject(name: String) {
        if (name.isBlank() || name == ui.value.project) return
        prefs.project = name
        if (!started) return
        relay.control("switch", extra = mapOf("to" to name))
    }

    fun cancel() {
        if (!started) return
        voice.hush()
        abortListening()
        relay.control("cancel", ui.value.project)
    }

    /** 음성이든 타이핑이든 여기로 들어온다. */
    fun handleUtterance(raw: String) {
        if (!started) return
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
            if (prefs.handsFree && !ui.value.busy) startListening()
            return
        }
        lastHeadline = "“$text”"
        pushHud()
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
                NavDirection.RIGHT -> replay()
                else -> Unit
            }
            is InputEvent.Capture -> cancel()
            else -> Unit
        }
    }

    private fun showInterim(text: String) {
        setUi { copy(interim = text) }
        lastHeadline = text
        pushHud()
    }

    /** 폰이든 글래스든 받아쓰기가 끝나면 여기로 온다. 빈 문자열은 "아무 말도 못 들었다". */
    private fun onHeard(text: String) {
        setUi { copy(interim = "") }
        if (text.isBlank()) {
            lastHeadline = lastSpoken.ifBlank { IDLE_HEADLINE }
            pushHud()
        } else handleUtterance(text)
    }

    private fun onSendFailed(why: String) {
        emit("err", "PC로 보내지 못했습니다: $why")
        lastHeadline = "PC로 보내지 못했습니다"
        pushHud()
        if (prefs.ttsOn) voice.speak("PC에 연결할 수 없습니다.")
    }

    // ── 릴레이 이벤트 ────────────────────────────────────────────────────────
    private fun onEvent(ev: JSONObject) {
        when (ev.optString("type")) {
            "hello" -> {
                val names = ev.optJSONObject("projects")?.keys()?.asSequence()?.toList().orEmpty()
                val cur = ev.optString("current").ifBlank { prefs.project }
                setUi { copy(projects = names, project = cur, connected = true) }
                // 여기까지가 되감기다. 처음 접속이면 지난 보고는 읽지 않고,
                // 끊겼다 붙은 것이면 놓친 마지막 보고 하나만 읽는다.
                replaying = false
                val missed = missedSpeak
                missedSpeak = null
                if (everConnected && missed != null && prefs.ttsOn) voice.speak(missed)
                everConnected = true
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
                if (!replaying && !busy && prefs.handsFree) startListening()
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
                if (replaying) missedSpeak = t else if (prefs.ttsOn) voice.speak(t)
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
                if (!replaying && prefs.ttsOn) voice.speak("오류가 났습니다. 화면을 확인하세요.")
            }
            "log" -> emit("note", ev.optString("text"))
            "cmd" -> if (!replaying && ev.optString("action") == "mic") startListening()
        }
    }

    // ── 보조 ────────────────────────────────────────────────────────────────
    private var lastRouteGlasses: Boolean? = null

    private fun voiceListener() = object : Voice.Listener {
        override fun onPartial(text: String) = showInterim(text)
        override fun onFinal(text: String) = onHeard(text)
        override fun onOpening() {
            lastHeadline = "마이크를 여는 중…"
            pushHud()
        }
        override fun onMicRoute(glasses: Boolean) {
            if (glasses != lastRouteGlasses) {
                lastRouteGlasses = glasses
                emit("note", if (glasses) "글래스 마이크로 듣습니다" else "글래스 마이크를 못 찾아 폰 마이크로 듣습니다")
            }
        }
        override fun onListening(on: Boolean) {
            setUi { copy(listening = on, interim = if (on) interim else "") }
            // 아무 말 없이 끝났으면 "듣고 있습니다"가 남지 않게 되돌린다. 말이 있었으면 onFinal 이 덮는다.
            lastHeadline = if (on) "듣고 있습니다" else lastSpoken.ifBlank { IDLE_HEADLINE }
            pushHud()
        }
        override fun onSpeaking(on: Boolean) {
            // 규칙: 읽는 동안에는 절대 듣지 않는다. 글래스 쪽 받아쓰기도 마찬가지.
            if (on) glass.cancelListening()
            setUi { copy(speaking = on) }
            pushHud()
            // 읽어주기가 끝난 바로 그 순간이 연속 대화의 이음매다.
            if (!on && started && prefs.handsFree && !ui.value.busy) startListening()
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
        if (!started) return
        val s = ui.value
        glass.render(
            HudView(
                status = s.statusText,
                project = s.project,
                headline = lastHeadline,
                tool = lastTool,
                actions = hudActions(s.listening, s.speaking, s.busy, lastSpoken.isNotBlank()),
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
