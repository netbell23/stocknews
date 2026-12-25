package com.storytaco.glasscoder

import android.Manifest
import android.app.Application
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.view.View
import android.widget.Button
import android.widget.TextView
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowTextToSpeech
import java.io.File
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/** 화면·서비스·중계를 실제 코드로 띄운다. 글래스는 없는 상태(폰 단독)다. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = Application::class, qualifiers = "w400dp-h860dp-xhdpi")
class AppTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private lateinit var server: MiniServer
    private val streams = CopyOnWriteArrayList<OutputStream>()
    private val posts = CopyOnWriteArrayList<String>()
    @Volatile private var backlog = ""

    @Before fun setUp() {
        ShadowTextToSpeech.reset()
        server = MiniServer()
    }

    @After fun tearDown() {
        Coder.shutdown()
        idle(50)
        server.close()
    }

    /** server.py 의 SSE 와 POST 만 흉내 낸다. */
    private inner class MiniServer {
        private val ss = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
        val port = ss.localPort
        private val open = CopyOnWriteArrayList<Socket>()

        init {
            thread(isDaemon = true) {
                while (true) {
                    val s = runCatching { ss.accept() }.getOrNull() ?: break
                    open += s
                    thread(isDaemon = true) { runCatching { serve(s) } }
                }
            }
        }

        private fun serve(s: Socket) {
            val r = s.getInputStream().bufferedReader()
            val path = r.readLine().split(" ")[1]
            var length = 0
            while (true) {
                val h = r.readLine()
                if (h.isNullOrEmpty()) break
                if (h.startsWith("Content-Length:", true)) length = h.substringAfter(':').trim().toInt()
            }
            val out = s.getOutputStream()
            if (path.startsWith("/api/events")) {
                out.write("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n".toByteArray())
                out.write((backlog + event(100, """{"type":"hello","current":"stocknews","projects":{"stocknews":{}}}""")).toByteArray())
                out.flush()
                streams += out
            } else {
                // Content-Length 는 바이트 수, reader 는 글자 수라 JSON 이 닫힐 때까지 읽는다.
                val body = StringBuilder()
                while (length > 0 && !body.endsWith("}")) body.append(r.read().toChar())
                posts += body.toString()
                out.write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}".toByteArray())
                s.close()
            }
        }

        fun close() { runCatching { ss.close() }; open.forEach { runCatching { it.close() } } }
    }

    private fun event(id: Int, json: String) = "id: $id\ndata: $json\n\n"
    private fun push(id: Int, json: String) = streams.last().run { write(event(id, json).toByteArray()); flush() }
    private fun idle(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun until(what: String, ok: () -> Boolean) {
        repeat(200) { wakeTts(); idle(20); if (ok()) return; Thread.sleep(20) }
        throw AssertionError("$what 를 기다리다 시간 초과 — ui=${Coder.ui.value}")
    }
    /** 가짜 엔진은 준비 완료를 스스로 알리지 않는다. */
    private var readyTts: TextToSpeech? = null
    private fun wakeTts() {
        val t = ShadowTextToSpeech.getLastTextToSpeechInstance() ?: return
        if (t === readyTts) return
        readyTts = t
        shadowOf(t).onInitListener.onInit(TextToSpeech.SUCCESS)
    }
    private fun configure() {
        Prefs(app).baseUrl = "http://127.0.0.1:${server.port}"
    }
    private fun grant(vararg p: String) = shadowOf(app).grantPermissions(*p)
    private fun spoken() = ShadowTextToSpeech.getLastTextToSpeechInstance()?.let { shadowOf(it).spokenTextList }.orEmpty()

    private fun shot(v: View, name: String) {
        val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
        v.draw(Canvas(b))
        val f = File("build/reports/screens/$name.png").apply { parentFile!!.mkdirs() }
        f.outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun `권한이 하나도 없는 첫 실행에서도 죽지 않는다`() {
        val c = Robolectric.buildActivity(MainActivity::class.java).setup()
        val a = c.get()
        idle(500)
        assertEquals(View.VISIBLE, a.findViewById<View>(R.id.llSettings).visibility)
        assertEquals("권한 허용", a.findViewById<Button>(R.id.btnFix).text)
        assertNull("권한 없이 서비스를 띄웠다", shadowOf(app).peekNextStartedService())
        shot(a.window.decorView, "1-first-run")
        c.pause().stop().destroy()
    }

    @Test fun `연결되면 지난 보고는 읽지 않고 새 보고만 읽는다`() {
        grant(Manifest.permission.RECORD_AUDIO)
        configure()
        backlog = event(1, """{"type":"speak","text":"어제 보고"}""")
        val c = Robolectric.buildActivity(MainActivity::class.java).setup()
        until("접속") { Coder.ui.value.project == "stocknews" }
        idle(300)
        assertFalse(spoken().toString(), spoken().contains("어제 보고"))
        push(101, """{"type":"state","project":"stocknews","busy":true,"queue":0}""")
        push(102, """{"type":"tool","name":"Edit","detail":"login.tsx"}""")
        push(103, """{"type":"speak","text":"로그인 화면을 고쳤습니다"}""")
        until("읽기") { spoken().contains("로그인 화면을 고쳤습니다") }
        shot(c.get().window.decorView, "2-working")
        c.get().findViewById<Button>(R.id.btnSettings).performClick()
        idle(300)
        assertTrue(c.get().findViewById<TextView>(R.id.tvDiag).text.contains("Meta AI 앱이 없습니다"))
        shot(c.get().window.decorView, "3-settings")
        c.pause().stop().destroy()
    }

    @Test fun `말한 것은 서버로 가고 못 보내면 소리로 알린다`() {
        grant(Manifest.permission.RECORD_AUDIO)
        configure()
        Coder.init(app)
        until("접속") { Coder.ui.value.project == "stocknews" }
        Coder.handleUtterance("깃허브에 푸쉬해줘")
        until("전송") { posts.isNotEmpty() }
        assertTrue(posts[0], posts[0].contains("GitHub에 push해줘"))
        server.close()
        Coder.handleUtterance("테스트 돌려줘")
        until("실패 안내") { spoken().any { it.contains("PC에 연결할 수 없습니다") } }
    }

    @Test fun `서버 주소를 바꿔도 수신이 두 겹이 되지 않는다`() {
        configure()
        Coder.init(app)
        until("접속") { Coder.ui.value.project == "stocknews" }
        Coder.prefs.token = "new"
        Coder.reconfigure()
        until("재접속") { streams.size == 2 }
        idle(200)
        push(104, """{"type":"speak","text":"한 번만"}""")
        runCatching { streams[0].write(event(104, """{"type":"speak","text":"한 번만"}""").toByteArray()); streams[0].flush() }
        until("읽기") { spoken().contains("한 번만") }
        idle(500); Thread.sleep(200); idle(500)
        assertEquals(1, spoken().count { it == "한 번만" })
    }

    @Test fun `종료했다가 다시 켜도 살아난다`() {
        configure()
        Coder.init(app)
        until("접속") { Coder.ui.value.connected }
        Coder.shutdown()
        idle(200)
        assertFalse(Coder.started)
        Coder.toggleMic(); Coder.cancel()      // 꺼진 동안 눌러도 죽지 않는다
        Coder.init(app)
        until("재접속") { Coder.ui.value.project == "stocknews" }
        push(105, """{"type":"speak","text":"살아났다"}""")
        until("읽기") { spoken().contains("살아났다") }
    }

    @Test fun `서비스는 가진 권한의 종류로만 올라간다`() {
        grant(Manifest.permission.RECORD_AUDIO)
        val s = Robolectric.buildService(CoderService::class.java).create().startCommand(0, 1)
        assertEquals(ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE, s.get().foregroundServiceType)
        s.destroy()
    }

    @Test fun `엉뚱한 딥링크로 열려도 죽지 않는다`() {
        val i = Intent(Intent.ACTION_VIEW, Uri.parse("glasscoder://x?y=1"))
        Robolectric.buildActivity(MainActivity::class.java, i).setup().pause().stop().destroy()
    }
}
