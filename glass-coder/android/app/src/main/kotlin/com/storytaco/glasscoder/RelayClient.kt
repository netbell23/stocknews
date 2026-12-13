package com.storytaco.glasscoder

import android.util.Log
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

/**
 * PC 릴레이 서버(server.py)와 말하는 쪽.
 *
 *  - 수신: SSE `/api/events` 를 전용 스레드에서 읽는다. 이벤트마다 id 가 붙으므로
 *          끊겼다 붙을 때 `since` 로 놓친 것만 받아온다(지하철에서 중요).
 *  - 송신: `/api/say`, `/api/control` POST.
 *
 * 의존성 없이 HttpURLConnection 만 쓴다. SSE 는 readTimeout 0 으로 열어둬야 한다.
 */
class RelayClient(
    private val onEvent: (JSONObject) -> Unit,
    private val onConnected: (Boolean) -> Unit,
) {
    private val io = Executors.newSingleThreadExecutor()

    @Volatile private var base = ""
    @Volatile private var token = ""
    @Volatile private var running = false
    @Volatile private var lastId = 0L
    private var thread: Thread? = null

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
        thread = Thread(::loop, "relay-sse").apply { isDaemon = true; start() }
    }

    fun stop() {
        running = false
        thread?.interrupt()
        thread = null
        onConnected(false)
    }

    // ── 수신 ────────────────────────────────────────────────────────────────
    private fun loop() {
        var backoff = 1000L
        while (running) {
            var conn: HttpURLConnection? = null
            try {
                val url = URL(url("/api/events", "since=$lastId"))
                conn = (url.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 8000
                    readTimeout = 0          // SSE 는 계속 열려 있다
                    setRequestProperty("Accept", "text/event-stream")
                    setRequestProperty("Cache-Control", "no-cache")
                }
                if (conn.responseCode != 200) throw IllegalStateException("HTTP ${conn.responseCode}")
                onConnected(true)
                backoff = 1000L

                BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { r ->
                    while (running) {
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
                onConnected(false)
            }
            if (!running) break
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
                conn.inputStream.use { it.readBytes() }
            } catch (e: Exception) {
                Log.w(TAG, "post $path: ${e.message}")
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
