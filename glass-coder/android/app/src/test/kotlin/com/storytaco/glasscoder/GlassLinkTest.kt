package com.storytaco.glasscoder

import android.Manifest
import android.app.Application
import android.os.Looper
import com.meta.wearable.dat.core.Wearables
import com.meta.wearable.dat.core.session.DeviceSession
import com.meta.wearable.dat.core.session.DeviceSessionState
import com.meta.wearable.dat.core.types.ChargingState
import com.meta.wearable.dat.core.types.DatResult
import com.meta.wearable.dat.core.types.Device
import com.meta.wearable.dat.core.types.DeviceCompatibility
import com.meta.wearable.dat.core.types.DeviceIdentifier
import com.meta.wearable.dat.core.types.DeviceSessionError
import com.meta.wearable.dat.core.types.DeviceType
import com.meta.wearable.dat.core.types.DonState
import com.meta.wearable.dat.core.types.HingeState
import com.meta.wearable.dat.core.types.LinkState
import com.meta.wearable.dat.core.types.RegistrationState
import com.meta.wearable.dat.core.types.ThermalLevel
import com.meta.wearable.dat.display.Display
import com.meta.wearable.dat.display.addDisplay
import com.meta.wearable.dat.display.removeDisplay
import com.meta.wearable.dat.display.types.DisplayError
import com.meta.wearable.dat.display.types.DisplayState
import com.meta.wearable.dat.display.views.ContentScope
import com.meta.wearable.dat.inputs.Inputs
import com.meta.wearable.dat.inputs.addInputs
import com.meta.wearable.dat.inputs.removeInputs
import com.meta.wearable.dat.inputs.types.InputsState
import com.meta.wearable.dat.speech.Speech
import com.meta.wearable.dat.speech.addSpeech
import com.meta.wearable.dat.speech.removeSpeech
import com.meta.wearable.dat.speech.types.SpeechError
import com.meta.wearable.dat.speech.types.TranscriptionResult
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkObject
import io.mockk.mockkStatic
import io.mockk.unmockkAll
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/**
 * 연결부의 수명주기 시험. SDK 의 바깥 경계(Wearables, 세션, 기능)만 가짜이고
 * 화면은 **진짜 SDK 의 빌더**로 만들어 결과 JSON 을 본다. 시간은 가상으로 흐른다.
 *
 * 가짜는 문서에 적힌 규칙을 흉내 낸다: STOPPED 는 되살릴 수 없고, 화면은 STARTED 에서만 받고,
 * 같은 기능을 두 번 붙이면 거절한다. 실제 글래스의 동작을 증명하지는 않는다.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class GlassLinkTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private lateinit var scope: CoroutineScope
    private lateinit var link: GlassLink

    private val id = DeviceIdentifier("glasses-1")
    private val worn = Device(
        "Meta Ray-Ban Display", LinkState.CONNECTED, DeviceType.META_RAYBAN_DISPLAY, "130.0",
        DeviceCompatibility.COMPATIBLE, ThermalLevel.entries.first(), 80, ChargingState.entries.first(),
        DonState.DONNED, HingeState.OPEN,
    )
    private val registration = MutableStateFlow(RegistrationState.REGISTERED)
    private val device = MutableStateFlow(worn)
    private val sessions = mutableListOf<FakeSession>()
    private val screens = mutableListOf<String>()
    private var failSends = 0
    private var initCalls = 0
    /** 다음 세션이 시작 대신 낼 오류. */
    private var startError: DeviceSessionError? = null

    private inner class FakeSession {
        val state = MutableStateFlow(DeviceSessionState.IDLE)
        val errors = MutableSharedFlow<DeviceSessionError>(extraBufferCapacity = 8)
        val display = MutableStateFlow(DisplayState.STARTING)
        var displays = 0
        var speeches = 0
        var inputsAdded = 0
        val heard = MutableStateFlow<TranscriptionResult?>(null)
        val speechErrors = MutableStateFlow<SpeechError?>(null)
        var speechStarts = 0
        var speechResult: DatResult<Unit, SpeechError> = DatResult.success(Unit)
        val mock = mockk<DeviceSession>()

        init {
            every { mock.state } returns state
            every { mock.errors } returns errors
            every { mock.deviceInfo } returns device
            every { mock.start() } answers {
                val e = startError
                if (e != null) { errors.tryEmit(e); state.value = DeviceSessionState.STOPPED }
                else state.value = DeviceSessionState.STARTED
            }
            every { mock.stop() } answers { state.value = DeviceSessionState.STOPPED }
            every { mock.resume() } answers { state.value = DeviceSessionState.STARTED }
            every { mock.addDisplay(any()) } answers {
                if (displays > 0) DatResult.failure(DeviceSessionError.CAPABILITY_ALREADY_ADDED)
                else { displays++; DatResult.success(fakeDisplay()) }
            }
            every { mock.removeDisplay() } answers { displays--; DatResult.success(Unit) }
            every { mock.addInputs(any()) } answers {
                if (inputsAdded > 0) DatResult.failure(DeviceSessionError.CAPABILITY_ALREADY_ADDED)
                else {
                    inputsAdded++
                    DatResult.success(mockk<Inputs> {
                        every { state } returns MutableStateFlow(InputsState.ACTIVE)
                        every { errors } returns MutableStateFlow(null)
                        every { events } returns MutableSharedFlow()
                    })
                }
            }
            every { mock.removeInputs() } answers { inputsAdded--; DatResult.success(Unit) }
            every { mock.addSpeech(any()) } answers {
                speeches++
                DatResult.success(mockk<Speech> {
                    every { transcriptions } returns heard
                    every { locale } returns MutableStateFlow("ko")
                    every { errors } returns speechErrors
                    every { start() } answers { speechStarts++; speechResult }
                    every { stop() } answers { }
                })
            }
            every { mock.removeSpeech() } answers { DatResult.success(Unit) }
        }

        private fun fakeDisplay() = mockk<Display> {
            every { state } returns display
            coEvery { sendContent(any()) } answers {
                check(display.value == DisplayState.STARTED) { "화면이 준비되기 전에 보냈다" }
                if (failSends > 0) { failSends--; DatResult.failure(DisplayError.UNEXPECTED_ERROR) }
                else {
                    val c = ContentScope::class.java.getDeclaredConstructor().newInstance()   // internal 생성자
                    firstArg<ContentScope.() -> Unit>().invoke(c)
                    screens += json(c)
                    DatResult.success(true)
                }
            }
        }
    }

    /** SDK 안쪽의 build() 를 불러 글래스로 갈 내용을 꺼낸다. */
    private fun json(c: ContentScope): String {
        val built = ContentScope::class.java.methods.first { it.name.startsWith("build") }.invoke(c)!!
        return built.javaClass.declaredFields.joinToString(" ") { it.isAccessible = true; it.get(built).toString() }
    }

    @Before fun setUp() {
        shadowOf(app).grantPermissions(Manifest.permission.BLUETOOTH_CONNECT)
        mockkObject(Wearables)
        mockkStatic(
            "com.meta.wearable.dat.display.SessionDisplayExtensionsKt",
            "com.meta.wearable.dat.inputs.SessionInputsExtensionsKt",
            "com.meta.wearable.dat.speech.SessionSpeechExtensionsKt",
        )
        every { Wearables.initialize(any()) } answers { initCalls++; DatResult.success(Unit) }
        every { Wearables.registrationState } returns registration
        every { Wearables.registrationErrorStream } returns MutableSharedFlow()
        every { Wearables.devices } returns MutableStateFlow(setOf(id))
        every { Wearables.devicesMetadata } returns mapOf(id to device)
        every { Wearables.createSession(any()) } answers {
            if (sessions.any { it.state.value != DeviceSessionState.STOPPED }) {
                DatResult.failure(DeviceSessionError.SESSION_ALREADY_EXISTS)
            } else FakeSession().let { sessions += it; DatResult.success(it.mock) }
        }
        scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        link = GlassLink(app, scope).apply { selector = { mockk() } }
    }

    @After fun tearDown() {
        link.stop()
        scope.cancel()
        unmockkAll()
    }

    private fun pass(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private val now get() = sessions.last()

    private fun view(text: String) = HudView("대기", "stocknews", text, "", listOf(HudAction.TALK, HudAction.REPLAY))

    private fun connect() {
        link.render(view("첫 화면"))
        assertTrue(link.start())
        pass(10)
        now.display.value = DisplayState.STARTED
        pass(500)
        assertEquals("${link.detail.value} / ${link.lastError.value}", GlassLink.Link.READY, link.link.value)
    }

    @Test fun `화면이 준비된 뒤에 보내고 기다리던 내용도 잃지 않는다`() {
        link.render(view("첫 화면"))
        link.start()
        pass(3_000)
        assertEquals(GlassLink.Link.CONNECTING, link.link.value)
        assertTrue(screens.isEmpty())
        now.display.value = DisplayState.STARTED
        pass(500)
        assertEquals(1, screens.size)
        listOf("첫 화면", "말하기", "다시 듣기").forEach { assertTrue(screens[0], screens[0].contains(it)) }
    }

    @Test fun `빠르게 바뀌면 마지막 것만 보낸다`() {
        connect()
        (1..20).forEach { link.render(view("갱신 $it")); pass(10) }
        pass(1_000)
        assertTrue(screens.last().contains("갱신 20"))
        assertTrue("${screens.size}장", screens.size <= 5)
    }

    @Test fun `전송이 실패하면 다시 보낸다`() {
        connect()
        failSends = 2
        link.render(view("중요한 보고"))
        pass(5_000)
        assertTrue(screens.last().contains("중요한 보고"))
    }

    @Test fun `세션이 끊기면 새 세션을 만들어 마지막 화면을 되살린다`() {
        connect()
        pass(60_000)
        now.state.value = DeviceSessionState.STOPPED
        pass(10)
        assertEquals(GlassLink.Link.WAITING, link.link.value)
        pass(3_000)
        assertEquals(2, sessions.size)
        now.display.value = DisplayState.STARTED
        pass(500)
        assertEquals(GlassLink.Link.READY, link.link.value)
        assertTrue(screens.last().contains("첫 화면"))
    }

    @Test fun `벗으면 기다렸다가 다시 쓰면 붙는다`() {
        connect()
        device.value = worn.copy(donState = DonState.DOFFED)
        now.errors.tryEmit(DeviceSessionError.DEVICE_NOT_WORN)
        now.state.value = DeviceSessionState.STOPPED
        pass(600_000)
        assertEquals("벗은 동안 세션을 만들었다", 1, sessions.size)
        device.value = worn
        pass(5_000)
        assertEquals(2, sessions.size)
    }

    @Test fun `글래스에서 끝낸 세션은 사용자가 부를 때만 되살아난다`() {
        connect()
        now.errors.tryEmit(DeviceSessionError.SESSION_ENDED_BY_DEVICE)
        now.state.value = DeviceSessionState.STOPPED
        pass(600_000)
        assertEquals(1, sessions.size)
        assertEquals(Fix.RECONNECT, link.fix.value)
        link.reconnect()
        pass(3_000)
        assertEquals(2, sessions.size)
    }

    @Test fun `계속 실패하면 재시도 간격이 벌어진다`() {
        startError = DeviceSessionError.UNEXPECTED_ERROR
        link.start()
        pass(60_000)
        assertTrue("1분에 ${sessions.size}번", sessions.size in 4..7)
    }

    @Test fun `일시정지에서 돌아오면 화면을 다시 보내고 기능을 두 번 붙이지 않는다`() {
        connect()
        val before = screens.size
        now.state.value = DeviceSessionState.PAUSED
        pass(100)
        assertEquals(GlassLink.Link.PAUSED, link.link.value)
        link.reconnect()
        pass(1_000)
        assertEquals(GlassLink.Link.READY, link.link.value)
        assertEquals(before + 1, screens.size)
        assertEquals(1, sessions.size)
        assertEquals(1, now.displays)
    }

    @Test fun `제스처를 켜면 버튼이 사라지고 재개 때 다시 붙는다`() {
        connect()
        link.setGestures(true)
        pass(1_000)
        assertTrue(screens.last().contains("핀치"))
        assertFalse(screens.last().contains("말하기\""))
        now.state.value = DeviceSessionState.PAUSED; pass(100)
        now.state.value = DeviceSessionState.STARTED; pass(1_000)
        assertEquals(1, now.inputsAdded)
        link.setGestures(false)
        pass(1_000)
        assertEquals(0, now.inputsAdded)
        assertTrue(screens.last().contains("말하기\""))
    }

    @Test fun `껐다 켜도 다시 붙는다`() {
        connect()
        link.stop()
        pass(100)
        assertEquals(GlassLink.Link.OFF, link.link.value)
        assertEquals(DeviceSessionState.STOPPED, now.state.value)
        connect()
        assertEquals(2, sessions.size)
    }

    @Test fun `등록이 풀리면 이유를 보여 주고 등록되면 붙는다`() {
        registration.value = RegistrationState.AVAILABLE
        link.start()
        pass(1_000)
        assertEquals(GlassLink.Link.NEED_REGISTER, link.link.value)
        assertEquals(Fix.REGISTER, link.fix.value)
        registration.value = RegistrationState.REGISTERED
        pass(1_000)
        assertEquals(1, sessions.size)
    }

    @Test fun `권한이 없으면 SDK 를 건드리지 않고 권한이 생기면 켜진다`() {
        shadowOf(app).denyPermissions(Manifest.permission.BLUETOOTH_CONNECT)
        assertFalse(link.start())
        assertEquals(0, initCalls)
        assertEquals(Fix.PERMISSION, link.fix.value)
        shadowOf(app).grantPermissions(Manifest.permission.BLUETOOTH_CONNECT)
        assertTrue(link.start())
    }

    // ── 글래스 자체 받아쓰기 ─────────────────────────────────────────────────
    private val finals = mutableListOf<String>()
    private val failures = mutableListOf<String>()

    private fun listen() {
        link.onFinal = { finals += it }
        link.onListenFailed = { failures += it }
        link.setSpeech(true)
        connect()
        assertTrue(link.canListen)
        assertTrue(link.startListening())
        pass(300)
    }

    @Test fun `최종 결과를 한 번만 넘긴다`() {
        listen()
        now.heard.value = TranscriptionResult("로그인", false, 0.5f); pass(200)
        now.heard.value = TranscriptionResult("로그인 고쳐줘", true, 0.9f); pass(200)
        now.heard.value = TranscriptionResult("뒤늦은 말", true, 0.9f); pass(5_000)
        assertEquals(listOf("로그인 고쳐줘"), finals)
        assertFalse(link.listening.value)
    }

    @Test fun `최종 결과가 안 와도 들은 데까지 넘긴다`() {
        listen()
        now.heard.value = TranscriptionResult("테스트 돌려줘", false, 0.5f)
        pass(6_000)
        assertEquals(listOf("테스트 돌려줘"), finals)
    }

    @Test fun `아무 말이 없으면 조용히 끝난다`() {
        listen()
        pass(10_000)
        assertEquals(listOf(""), finals)
        assertTrue(failures.isEmpty())
    }

    @Test fun `오류가 나면 폰 인식기로 넘기라고 알린다`() {
        listen()
        now.speechErrors.value = SpeechError.UNAVAILABLE
        pass(500)
        assertEquals(1, failures.size)
        assertTrue(finals.isEmpty())
        assertFalse(link.listening.value)
    }

    @Test fun `듣는 중에 세션이 끊기면 멈추고 알린다`() {
        listen()
        now.state.value = DeviceSessionState.STOPPED
        pass(500)
        assertFalse(link.listening.value)
        assertEquals(1, failures.size)
        assertFalse(link.canListen)
    }
}
