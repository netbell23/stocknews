package com.storytaco.glasscoder

import android.util.Log
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * PC 릴레이 서버(server.py)와 말하는 쪽.
 *
 *  - 수신: SSE `/api/events` 를 전용 스레드에서 읽는다. 이벤트마다 id 가 붙으므로
 *          끊겼다 붙을 때 `since` 로 놓친 것만 받아온다(지하철에서 중요).
 *  - 송신: `/api/say`, `/api/control` POST.
 *
 * 의존성 없이 HttpURLConnection 만 쓴다. SSE 는 서버 ping 주기보다 긴 readTimeout 으로 연다.
 */
class RelayClient(
    private val onEvent: (JSONObject) -> Unit,
    private val onConnected: (Boolean) -> Unit,
    /** 명령을 못 보냈다. 화면을 안 보는 사용자에게는 이걸 소리로 알려야 한다. */
    private val onSendFailed: (String) -> Unit = {},
) {
    private val io = Executors.newSingleThreadExecutor()

    @Volatile private var base = ""
    @Volatile private var token = ""
    @Volatile private var running = false
    @Volatile private var lastId = 0L
    private var thread: Thread? = null

    /** 지금 유효한 수신 세대. 옛 스레드는 readLine 에 묶여 interrupt 로 안 죽으므로 이걸로 가른다. */
    private val gen = AtomicInteger()
    @Volatile private var live: HttpURLConnection? = null

    val isConfigured: Boolean get() = base.isNotBlank()

    fun configure(baseUrl: String, token: String) {
        val changed = base != baseUrl || this.token != token
        base = baseUrl.trimEnd('/')
        this.token = token
        if (changed) {
            lastId = 0
            if (running) { stop(); start() }
        }
    }

    fun start() {
        if (running || base.isBlank()) return
        running = true
        val g = gen.incrementAndGet()
        thread = Thread({ loop(g) }, "relay-sse").apply { isDaemon = true; start() }
    }

    fun stop() {
        running = false
        gen.incrementAndGet()
        thread?.interrupt()
        thread = null
        // 막혀 있는 readLine 은 소켓을 닫아야 풀린다. 메인 스레드에서 닫으면 안 된다.
        live?.let { c -> Thread { runCatching { c.disconnect() } }.start() }
        live = null
        onConnected(false)
    }

    // ── 수신 ────────────────────────────────────────────────────────────────
    private fun loop(g: Int) {
        var backoff = 1000L
        while (running && g == gen.get()) {
            var conn: HttpURLConnection? = null
            try {
                val url = URL(url("/api/events", "since=$lastId"))
                conn = (url.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 8000
                    // 서버가 15초마다 ping 을 보낸다. 그보다 오래 조용하면 죽은 연결이다(와이파이 이탈).
                    readTimeout = 45_000
                    setRequestProperty("Accept", "text/event-stream")
                    setRequestProperty("Cache-Control", "no-cache")
                }
                live = conn
                if (conn.responseCode != 200) throw IllegalStateException("HTTP ${conn.responseCode}")
                if (g != gen.get()) break
                onConnected(true)
                backoff = 1000L

                BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { r ->
                    while (running && g == gen.get()) {
                        val line = r.readLine() ?: break
                        when {
                            line.startsWith("id:") -> line.substring(3).trim().toLongOrNull()?.let { lastId = it }
                            line.startsWith("data:") -> {
                                val payload = line.substring(5).trim()
                                if (payload.isNotEmpty()) {
                                    runCatching { onEvent(JSONObject(payload)) }
                                        .onFailure { Log.w(TAG, "bad event", it) }
                                }
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                if (running) Log.w(TAG, "sse: ${e.message}")
            } finally {
                runCatching { conn?.disconnect() }
                if (g == gen.get()) onConnected(false)
            }
            if (!running || g != gen.get()) break
            try { Thread.sleep(backoff) } catch (e: InterruptedException) { break }
            backoff = (backoff * 2).coerceAtMost(8000L)
        }
    }

    // ── 송신 ────────────────────────────────────────────────────────────────
    fun say(text: String, project: String?) {
        val body = JSONObject().put("text", text)
        if (!project.isNullOrBlank()) body.put("project", project)
        post("/api/say", body)
    }

    fun control(action: String, project: String? = null, extra: Map<String, String> = emptyMap()) {
        val body = JSONObject().put("action", action)
        if (!project.isNullOrBlank()) body.put("project", project)
        extra.forEach { (k, v) -> body.put(k, v) }
        post("/api/control", body)
    }

    private fun post(path: String, body: JSONObject) {
        if (base.isBlank()) return
        io.execute {
            var conn: HttpURLConnection? = null
            try {
                conn = (URL(url(path)).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 15000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=utf-8")
                }
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                if (conn.responseCode == 401) throw IllegalStateException("토큰이 맞지 않습니다")
                conn.inputStream.use { it.readBytes() }
            } catch (e: Exception) {
                Log.w(TAG, "post $path: ${e.message}")
                onSendFailed(e.message ?: e.javaClass.simpleName)
            } finally {
                runCatching { conn?.disconnect() }
            }
        }
    }

    private fun url(path: String, query: String = ""): String {
        val sb = StringBuilder(base).append(path)
        val parts = ArrayList<String>(2)
        if (query.isNotEmpty()) parts += query
        if (token.isNotEmpty()) parts += "k=" + URLEncoder.encode(token, "UTF-8")
        if (parts.isNotEmpty()) sb.append('?').append(parts.joinToString("&"))
        return sb.toString()
    }

    private companion object { const val TAG = "RelayClient" }
}
