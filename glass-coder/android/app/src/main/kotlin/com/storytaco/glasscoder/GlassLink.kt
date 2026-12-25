package com.storytaco.glasscoder

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import com.meta.wearable.dat.core.Wearables
import com.meta.wearable.dat.core.registration.RegistrationRequest
import com.meta.wearable.dat.core.selectors.AutoDeviceSelector
import com.meta.wearable.dat.core.selectors.DeviceSelector
import com.meta.wearable.dat.core.session.DeviceSession
import com.meta.wearable.dat.core.session.DeviceSessionState
import com.meta.wearable.dat.core.types.Device
import com.meta.wearable.dat.core.types.DeviceIdentifier
import com.meta.wearable.dat.core.types.DeviceSessionError
import com.meta.wearable.dat.core.types.DonState
import com.meta.wearable.dat.core.types.RegistrationState
import com.meta.wearable.dat.core.types.WearablesError
import com.meta.wearable.dat.display.Display
import com.meta.wearable.dat.display.addDisplay
import com.meta.wearable.dat.display.removeDisplay
import com.meta.wearable.dat.display.types.DisplayConfiguration
import com.meta.wearable.dat.display.types.DisplayState
import com.meta.wearable.dat.inputs.addInputs
import com.meta.wearable.dat.inputs.removeInputs
import com.meta.wearable.dat.inputs.types.InputEvent
import com.meta.wearable.dat.inputs.types.InputSource
import com.meta.wearable.dat.inputs.types.InputsConfiguration
import com.meta.wearable.dat.inputs.types.InputsState
import com.meta.wearable.dat.speech.Speech
import com.meta.wearable.dat.speech.SpeechConfiguration
import com.meta.wearable.dat.speech.addSpeech
import com.meta.wearable.dat.speech.removeSpeech
import com.meta.wearable.dat.speech.types.SpeechError
import com.meta.wearable.dat.speech.types.TranscriptionResult
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.transformWhile
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Meta Wearables Device Access Toolkit(DAT) 1.2.0 연결부. DAT 는 여기서만 만진다.
 *
 * 실기기에서 지켜야 하는 것들이 구조로 박혀 있다.
 *  - 초기화는 **BLUETOOTH_CONNECT 를 받은 뒤**에 한다.
 *  - 세션의 STOPPED 는 끝이다. 같은 세션을 다시 켤 수 없으므로 [superviseSessions] 가
 *    한 번에 하나씩 새 세션을 만들고, 벗기·접기·꺼짐에서 스스로 돌아온다.
 *  - 화면은 **DisplayState.STARTED** 일 때만 보내고, 실패는 예외가 아니라 DatResult 로 온다.
 *  - Display / Inputs / Speech 는 서로 독립이다. 실험 기능 둘이 거부돼도 HUD 는 산다.
 *
 * 글래스가 없어도 앱은 폰 전용으로 돌아야 하므로 실패는 [link]·[detail]·[fix] 로만 알린다.
 */
class GlassLink(private val app: Context, private val scope: CoroutineScope) {

    enum class Link { OFF, NEED_PERMISSION, NEED_REGISTER, NO_DEVICE, CONNECTING, PAUSED, READY, WAITING, ERROR }

    val link = MutableStateFlow(Link.OFF)
    val detail = MutableStateFlow("")
    val fix = MutableStateFlow(Fix.NONE)

    /** 진단 화면용. 폰만 보고도 어디서 막혔는지 알 수 있어야 한다. */
    val registration = MutableStateFlow<RegistrationState?>(null)
    val devices = MutableStateFlow<Map<DeviceIdentifier, Device>>(emptyMap())
    val sessionState = MutableStateFlow<DeviceSessionState?>(null)
    val displayState = MutableStateFlow<DisplayState?>(null)
    val gestureState = MutableStateFlow("꺼짐")
    val speechState = MutableStateFlow("꺼짐")
    val lastError = MutableStateFlow("")
    val framesSent = MutableStateFlow(0)

    /** 글래스 온디바이스 받아쓰기가 도는 중인가. */
    val listening = MutableStateFlow(false)

    var onAction: ((HudAction) -> Unit)? = null
    var onInput: ((InputEvent) -> Unit)? = null
    var onPartial: ((String) -> Unit)? = null
    var onFinal: ((String) -> Unit)? = null
    /** 글래스 받아쓰기를 못 하게 됐다. 폰 마이크로 넘기라는 뜻. */
    var onListenFailed: ((String) -> Unit)? = null

    /** 화면 있는 글래스만 고른다. 시험에서 바꿔 끼울 수 있게 밖에 둔다. */
    internal var selector: () -> DeviceSelector = { AutoDeviceSelector(filter = { it.isDisplayCapable() }) }

    private var root: Job? = null
    private var session: DeviceSession? = null
    private val wake = Channel<Unit>(Channel.CONFLATED)
    private val hud = MutableStateFlow<HudView?>(null)

    private val wantGestures = MutableStateFlow(false)
    private val wantSpeech = MutableStateFlow(false)
    private val gesturesActive = MutableStateFlow(false)

    /** 일시정지에서 돌아오거나 다시 썼을 때 오른다. HUD 재전송과 베타 기능 재부착의 신호. */
    private val resumeTick = MutableStateFlow(0)

    val isReady: Boolean get() = link.value == Link.READY
    val isRunning: Boolean get() = root != null

    // ── 수명주기 ─────────────────────────────────────────────────────────────
    /** 권한이 있으면 DAT 를 켜고 감시를 시작한다. 여러 번 불러도 된다. */
    fun start(): Boolean {
        if (root != null) return true
        if (ContextCompat.checkSelfPermission(app, Manifest.permission.BLUETOOTH_CONNECT)
            != PackageManager.PERMISSION_GRANTED
        ) {
            set(Link.NEED_PERMISSION, "'근처 기기' 권한이 있어야 글래스를 찾을 수 있습니다.", Fix.PERMISSION)
            return false
        }
        val r = runCatching { Wearables.initialize(app) }.getOrElse {
            note("DAT 초기화 예외", it.message)
            set(Link.ERROR, "DAT를 초기화하지 못했습니다: ${it.message}")
            return false
        }
        val e = r.errorOrNull()
        if (r.isFailure && e != WearablesError.ALREADY_INITIALIZED) {
            note("DAT 초기화", e?.description)
            set(Link.ERROR, "DAT를 초기화하지 못했습니다: ${e?.description ?: "앱 ID 확인"}")
            return false
        }
        val job = SupervisorJob()
        root = job
        val s = CoroutineScope(scope.coroutineContext + job + CoroutineExceptionHandler { _, t ->
            Log.e(TAG, "glass link", t)
            note("내부 오류", t.message)
        })
        s.launch { Wearables.registrationState.collect { registration.value = it } }
        s.launch {
            Wearables.registrationErrorStream.collect { err ->
                note("등록", err.description)
                detail.value = "등록 실패: ${err.description}"
            }
        }
        s.launch { watchDevices() }
        s.launch { superviseSessions() }
        return true
    }

    fun stop() {
        val job = root ?: return
        root = null
        runCatching { session?.stop() }
        session = null
        job.cancel()
        sessionState.value = null
        displayState.value = null
        listening.value = false
        gesturesActive.value = false
        set(Link.OFF, "")
    }

    /** Meta AI 앱의 등록 화면을 띄운다. 이미 등록된 상태에서 부르면 개발자 모드 표시가 꼬이므로 막는다. */
    fun register(activity: Activity) {
        if (!start()) return
        if (Wearables.registrationState.value == RegistrationState.REGISTERED) {
            reconnect()
            return
        }
        runCatching { Wearables.startRegistration(activity) }
            .onFailure { note("등록 화면", it.message); detail.value = "등록 화면을 열지 못했습니다: ${it.message}" }
    }

    fun unregister(activity: Activity) {
        if (registration.value != RegistrationState.REGISTERED) return
        runCatching { Wearables.startUnregistration(activity) }
            .onFailure { note("등록 해제", it.message) }
    }

    /** Meta AI 앱이 등록 흐름 중에 이 앱을 다시 부르는 딥링크. */
    fun handleIntent(intent: Intent, onRequest: (RegistrationRequest) -> Unit): Boolean {
        if (root == null) return false
        return runCatching { Wearables.handleIntent(intent) { onRequest(it) }.getOrNull() == true }
            .getOrDefault(false)
    }

    fun openFirmwareUpdate(activity: Activity) {
        Wearables.openFirmwareUpdate(activity).onFailure { e, _ -> note("펌웨어 업데이트", e.description) }
    }

    fun openGlassesAppUpdate(activity: Activity) {
        Wearables.openDATGlassesAppUpdate(activity).onFailure { e, _ -> note("글래스 앱 업데이트", e.description) }
    }

    /** 사용자가 누른 "다시 연결". 일시정지면 재개, 아니면 재시도 대기를 깨운다. */
    fun reconnect() {
        if (root == null) { start(); return }
        if (sessionState.value == DeviceSessionState.PAUSED) session?.resume() else wake.trySend(Unit)
    }

    private fun set(l: Link, msg: String, f: Fix = Fix.NONE) {
        link.value = l
        detail.value = msg
        fix.value = f
    }

    private fun note(what: String, why: String?) {
        Log.w(TAG, "$what: $why")
        lastError.value = "$what: ${why ?: "알 수 없음"}"
    }

    // ── 기기 감시 ────────────────────────────────────────────────────────────
    private suspend fun watchDevices(): Unit = supervisorScope {
        val watchers = HashMap<DeviceIdentifier, Job>()
        Wearables.devices.collect { ids ->
            (watchers.keys - ids).forEach { watchers.remove(it)?.cancel() }
            devices.value = devices.value.filterKeys { it in ids }
            for (id in ids - watchers.keys) {
                val meta = Wearables.devicesMetadata[id] ?: continue
                watchers[id] = launch {
                    meta.collect { d ->
                        val before = devices.value[id]
                        devices.value = devices.value + (id to d)
                        if (becameUsable(before, d)) wake.trySend(Unit)
                    }
                }
            }
        }
    }

    // ── 세션 ─────────────────────────────────────────────────────────────────
    /** 이 코루틴 하나만 세션을 만든다. 그래서 세션이 둘 생기거나 옛 작업이 남는 일이 없다. */
    private suspend fun superviseSessions() {
        var failures = 0
        while (true) {
            combine(registration, devices) { r, d ->
                sessionBlocker(r == RegistrationState.REGISTERED, d.values)
            }.distinctUntilChanged().first { b ->
                if (b != null) set(b.link, b.message, b.fix)
                b == null
            }
            val began = SystemClock.elapsedRealtime()
            // SDK 가 예외를 던져도 여기서 멈추면 다시는 못 붙는다. 실패한 세션 하나로 친다.
            val error = try {
                runSession()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.e(TAG, "session", e)
                note("세션 예외", e.toString())
                DeviceSessionError.UNEXPECTED_ERROR
            }
            wake.tryReceive()   // 세션 도중에 쌓인 신호로 곧바로 되살아나지 않게 비운다
            // 한참 잘 돌다 끊긴 것은 실패가 아니다.
            failures = if (SystemClock.elapsedRealtime() - began > 30_000) 1 else failures + 1
            val retry = retryAfter(error, failures)
            set(Link.WAITING, retry.message, retry.fix)
            delay(MIN_RETRY_MS)
            // 대기 중에 등록이 풀리면 바로 깨어나 그 이유를 보여 준다.
            val left = retry.waitMs?.minus(MIN_RETRY_MS) ?: Long.MAX_VALUE
            if (left > 0) withTimeoutOrNull(left) {
                merge(
                    wake.receiveAsFlow(),
                    registration.filter { it != RegistrationState.REGISTERED }.map { },
                ).first()
            }
        }
    }

    private suspend fun runSession(): DeviceSessionError? = supervisorScope {
        set(Link.CONNECTING, "글래스에 연결하는 중입니다.")
        val created = Wearables.createSession(selector())
        val s = created.getOrNull()
        if (s == null) {
            val e = created.errorOrNull()
            note("세션 생성", e?.description)
            return@supervisorScope e
        }
        session = s
        var error: DeviceSessionError? = null
        var caps: Job? = null
        var paused = false

        // start() 의 실패는 이 스트림으로만 온다. 반드시 먼저 듣는다.
        val errors = launch(start = CoroutineStart.UNDISPATCHED) {
            s.errors.collect { e ->
                note("세션", e.description)
                if (e != DeviceSessionError.DWA_OUT_OF_STU_RANGE) error = e
            }
        }
        val wear = launch {
            var before: DonState? = null
            s.deviceInfo.collect { d ->
                if (before == DonState.DOFFED && d.donState == DonState.DONNED) resumeTick.value++
                before = d.donState
            }
        }
        val watchdog = launch {
            delay(START_TIMEOUT_MS)
            if (caps == null) { note("세션", "시작 응답 없음"); s.stop() }
        }
        try {
            s.start()
            s.state.first { st ->
                sessionState.value = st
                when (st) {
                    DeviceSessionState.STARTED -> {
                        if (caps == null) caps = launch { runCapabilities(s) }
                        if (paused) { paused = false; resumeTick.value++; onDisplayUp() }
                    }
                    DeviceSessionState.PAUSED -> {
                        paused = true
                        set(Link.PAUSED, "글래스에서 일시정지했습니다. 안경다리를 탭하거나 '다시 연결'을 누르세요.", Fix.RECONNECT)
                    }
                    else -> Unit
                }
                st == DeviceSessionState.STOPPED
            }
        } finally {
            listOf(errors, wear, watchdog, caps).forEach { it?.cancel() }
            if (s.state.value != DeviceSessionState.STOPPED) runCatching { s.stop() }
            if (session === s) session = null
            sessionState.value = null
            displayState.value = null
        }
        error
    }

    private suspend fun runCapabilities(s: DeviceSession) = supervisorScope {
        launch { displayLoop(s) }
        launch { gestureLoop(s) }
        launch { speechLoop(s) }
    }

    // ── 화면 ─────────────────────────────────────────────────────────────────
    /** 최신 한 장만 보낸다. 같은 화면이면 StateFlow 가 알아서 건너뛴다. */
    fun render(view: HudView) { hud.value = view }

    private fun onDisplayUp() {
        if (displayState.value == DisplayState.STARTED && sessionState.value == DeviceSessionState.STARTED) {
            set(Link.READY, "")
        }
    }

    private suspend fun displayLoop(s: DeviceSession) {
        repeat(DISPLAY_ATTEMPTS) { attempt ->
            val r = s.addDisplay(DisplayConfiguration())
            val d = r.getOrNull()
            if (d == null) {
                note("화면 추가", r.errorOrNull()?.description)
                set(Link.ERROR, "글래스 화면을 열지 못했습니다: ${r.errorOrNull()?.description}", Fix.RECONNECT)
            } else {
                try {
                    runDisplay(d)
                } finally {
                    runCatching { s.removeDisplay() }
                    displayState.value = null
                }
                if (link.value == Link.READY) set(Link.CONNECTING, "글래스 화면을 다시 여는 중입니다.")
            }
            delay(2_000L * (attempt + 1))
        }
        // 화면이 계속 안 열리면 세션째 새로 시작한다.
        note("화면", "여러 번 실패해 세션을 다시 시작합니다")
        runCatching { s.stop() }
    }

    /** 화면 하나의 일생. STOPPED/CLOSED 가 되면 돌아온다. */
    private suspend fun runDisplay(d: Display) {
        var seen = false
        d.state.transformWhile { st ->
            emit(st)
            if (st == DisplayState.STARTING || st == DisplayState.STARTED) seen = true
            !(st == DisplayState.CLOSED || (seen && st == DisplayState.STOPPED))
        }.collectLatest { st ->
            displayState.value = st
            if (st != DisplayState.STARTED) return@collectLatest
            onDisplayUp()
            combine(hud.filterNotNull(), gesturesActive, resumeTick) { v, g, _ -> v to !g }
                .conflate()
                .collect { (v, buttons) -> paint(d, v, buttons) }
        }
    }

    private suspend fun paint(d: Display, v: HudView, buttons: Boolean) {
        for (attempt in 1..3) {
            val r = d.sendContent { drawHud(v, buttons) { a -> scope.launch { onAction?.invoke(a) } } }
            if (r.isSuccess) {
                framesSent.value++
                delay(MIN_RENDER_GAP_MS)   // 블루투스 대역폭. 이 사이의 갱신은 conflate 가 합친다.
                return
            }
            note("화면 전송", r.errorOrNull()?.description)
            delay(600L * attempt)
        }
    }

    // ── 제스처(실험) ─────────────────────────────────────────────────────────
    fun setGestures(on: Boolean) { wantGestures.value = on }

    private suspend fun gestureLoop(s: DeviceSession) {
        // 벗었다 쓰거나 재개하면 입력이 조용히 끊기는 것이 알려진 문제라, 그때마다 다시 붙인다.
        combine(wantGestures, resumeTick) { on, _ -> on }.collectLatest { on ->
            gesturesActive.value = false
            if (!on) { gestureState.value = "꺼짐"; return@collectLatest }
            val r = s.addInputs(
                InputsConfiguration(
                    sources = setOf(InputSource.CAPTOUCH, InputSource.NEURAL_BAND, InputSource.CAPTURE_BUTTON),
                )
            )
            val i = r.getOrNull()
            if (i == null) {
                gestureState.value = "사용 불가: ${r.errorOrNull()?.description}"
                note("제스처", r.errorOrNull()?.description)
                return@collectLatest
            }
            try {
                coroutineScope {
                    launch { i.events.collect { onInput?.invoke(it) } }
                    launch {
                        i.errors.filterNotNull().collect {
                            gestureState.value = "오류: ${it.description}"
                            note("제스처", it.description)
                        }
                    }
                    i.state.collect { st ->
                        gesturesActive.value = st == InputsState.ACTIVE
                        if (st == InputsState.ACTIVE) gestureState.value = "켜짐"
                        else if (st == InputsState.ACTIVATING) gestureState.value = "켜는 중"
                    }
                }
            } finally {
                gesturesActive.value = false
                runCatching { s.removeInputs() }
            }
        }
    }

    // ── 글래스 온디바이스 받아쓰기(실험) ───────────────────────────────────────
    private var speech: Speech? = null
    private var listenJob: Job? = null
    private var finish: CompletableDeferred<Unit>? = null
    private val heard = MutableSharedFlow<TranscriptionResult>(extraBufferCapacity = 64)

    val canListen: Boolean get() = speech != null && isReady

    fun setSpeech(on: Boolean) { wantSpeech.value = on }

    private suspend fun speechLoop(s: DeviceSession) {
        combine(wantSpeech, resumeTick) { on, _ -> on }.collectLatest { on ->
            if (!on) { speechState.value = "꺼짐"; return@collectLatest }
            val r = s.addSpeech(SpeechConfiguration())
            val sp = r.getOrNull()
            if (sp == null) {
                speechState.value = "사용 불가: ${r.errorOrNull()?.description}"
                note("글래스 받아쓰기", r.errorOrNull()?.description)
                return@collectLatest
            }
            speech = sp
            try {
                coroutineScope {
                    launch { sp.transcriptions.filterNotNull().collect { heard.emit(it) } }
                    launch { sp.locale.collect { speechState.value = "준비됨 · 언어 ${it?.ifBlank { null } ?: "확인 전"}" } }
                    awaitCancellation()
                }
            } finally {
                speech = null
                if (listenJob?.isActive == true) {
                    listenJob?.cancel()
                    listening.value = false
                    onListenFailed?.invoke("글래스 연결이 바뀌어 받아쓰기를 멈췄습니다.")
                }
                runCatching { s.removeSpeech() }
            }
        }
    }

    /** 한 번 듣고 결과를 [onFinal] 로 준다. 쓸 수 없으면 false. */
    fun startListening(): Boolean {
        val sp = speech ?: return false
        if (!isReady || listening.value) return listening.value
        listening.value = true
        val fin = CompletableDeferred<Unit>()
        finish = fin
        listenJob = scope.launch {
            val out = try { listenOnce(sp, fin) } finally { runCatching { sp.stop() } }
            listening.value = false
            when (out) {
                is Heard.Text -> onFinal?.invoke(out.text)
                is Heard.Failed -> { note("글래스 받아쓰기", out.why); onListenFailed?.invoke(out.why) }
                Heard.Silence -> onFinal?.invoke("")
            }
        }
        return true
    }

    /** 말을 다 했다. 최종 결과를 잠깐 기다렸다가 없으면 들은 데까지 쓴다. */
    fun finishListening() { finish?.complete(Unit) }

    /** 결과를 버린다(읽어주기 직전, 취소). */
    fun cancelListening() {
        if (!listening.value) return
        listenJob?.cancel()
        listenJob = null
        listening.value = false
    }

    private sealed interface Heard {
        data class Text(val text: String) : Heard
        data class Failed(val why: String) : Heard
        data object Silence : Heard
    }

    private suspend fun listenOnce(sp: Speech, fin: CompletableDeferred<Unit>): Heard = coroutineScope {
        var partial = ""
        var lastChange = SystemClock.elapsedRealtime()
        val done = CompletableDeferred<Heard>()
        val jobs = listOf(
            launch(start = CoroutineStart.UNDISPATCHED) {
                heard.collect { t ->
                    val text = t.text.trim()
                    if (text.isEmpty()) return@collect
                    if (text != partial) lastChange = SystemClock.elapsedRealtime()
                    partial = text
                    if (t.isFinal) done.complete(Heard.Text(text)) else onPartial?.invoke(text)
                }
            },
            // errors 는 StateFlow 라 지난번 오류가 남아 있다. 지금 값은 건너뛴다.
            launch(start = CoroutineStart.UNDISPATCHED) {
                sp.errors.drop(1).filterNotNull().collect { done.complete(Heard.Failed(it.description)) }
            },
            launch {
                fin.await()
                sp.stop()
                delay(FINAL_GRACE_MS)
                done.complete(if (partial.isEmpty()) Heard.Silence else Heard.Text(partial))
            },
            launch {
                val began = SystemClock.elapsedRealtime()
                while (true) {
                    delay(250)
                    val now = SystemClock.elapsedRealtime()
                    when {
                        partial.isEmpty() && now - began > SILENCE_MS -> done.complete(Heard.Silence)
                        // 최종 결과가 오지 않는 경우의 안전망.
                        partial.isNotEmpty() && now - lastChange > STABLE_MS -> done.complete(Heard.Text(partial))
                        // 시작 후 1분이 지나면 글래스가 말없이 전송을 멈춘다(알려진 문제). 그 전에 끊는다.
                        now - began > LISTEN_LIMIT_MS -> done.complete(Heard.Text(partial))
                    }
                }
            },
        )
        var r = sp.start()
        if (r.errorOrNull() == SpeechError.ALREADY_LISTENING) {
            sp.stop()
            delay(300)
            r = sp.start()
        }
        val out = if (r.isFailure) Heard.Failed(r.errorOrNull()?.description ?: "시작 실패") else done.await()
        jobs.forEach { it.cancel() }
        out
    }

    private companion object {
        const val TAG = "GlassLink"
        const val MIN_RENDER_GAP_MS = 350L
        const val MIN_RETRY_MS = 1_500L
        const val START_TIMEOUT_MS = 45_000L
        const val DISPLAY_ATTEMPTS = 3
        const val FINAL_GRACE_MS = 1_200L
        const val SILENCE_MS = 8_000L
        const val STABLE_MS = 4_000L
        const val LISTEN_LIMIT_MS = 50_000L
    }
}
