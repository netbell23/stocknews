package com.storytaco.glasscoder

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * 화면을 꺼도 SSE 연결과 받아쓰기가 살아 있도록 붙잡아 두는 포그라운드 서비스.
 * 실제 로직은 전부 [Coder] 에 있고, 여기는 수명과 알림만 맡는다.
 */
class CoderService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var watcher: Job? = null
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
        if (!promote()) { stopSelf(); return }
        Coder.init(applicationContext)
        val wake = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "glasscoder:work").apply { setReferenceCounted(false) }
        wakeLock = wake
        watcher = scope.launch {
            Coder.ui.collectLatest { s ->
                // 폰이 주머니에서 잠들면 결과 수신과 글래스 전송이 늦어진다. 일하는 동안만 깨워 둔다.
                if (s.busy || s.listening || s.speaking) wake.acquire(30 * 60_000L)
                else if (wake.isHeld) wake.release()
                val glass = when (s.glass) {
                    GlassLink.Link.READY -> " · 글래스 연결됨"
                    GlassLink.Link.CONNECTING -> " · 글래스 연결 중"
                    else -> ""
                }
                notify(s.statusText + (if (s.project.isNotBlank()) " · ${s.project}" else "") + glass)
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        // 처음 시작한 뒤에 권한이 더 생겼을 수 있다. 다시 불러 서비스 종류를 넓힌다.
        if (!promote()) { stopSelf(); return START_NOT_STICKY }
        Coder.startGlasses()
        return START_STICKY
    }

    override fun onDestroy() {
        watcher?.cancel()
        wakeLock?.let { if (it.isHeld) it.release() }
        Coder.shutdown()
        super.onDestroy()
    }

    /**
     * 안드로이드 14 부터 **권한이 있는 종류로만** 포그라운드에 올라갈 수 있다. 없는 종류를 넣으면
     * SecurityException 으로 앱이 죽는다. 백그라운드에서 되살아날 때는 마이크 종류도 막히므로
     * 그때는 글래스 연결만으로 올라간다.
     */
    private fun promote(): Boolean {
        val mic = if (granted(this, Manifest.permission.RECORD_AUDIO)) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
        val dev = if (granted(this, Manifest.permission.BLUETOOTH_CONNECT)) ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0
        for (type in listOf(mic or dev, dev, mic).distinct()) {
            if (type == 0) continue
            val ok = runCatching { startForeground(NOTIF_ID, buildNotification("준비 중"), type) }
                .onFailure { Log.w("CoderService", "foreground type $type: ${it.message}") }
                .isSuccess
            if (ok) return true
        }
        return false
    }

    // ── 알림 ────────────────────────────────────────────────────────────────
    private fun createChannel() {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, "Glass Coder", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "음성 작업 릴레이 연결 유지"
                    setShowBadge(false)
                }
            )
        }
    }

    private fun buildNotification(text: String): Notification {
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val stop = PendingIntent.getService(
            this, 1,
            Intent(this, CoderService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("Glass Coder")
            .setContentText(text)
            .setContentIntent(open)
            .addAction(Notification.Action.Builder(null, "종료", stop).build())
            .setOngoing(true)
            .build()
    }

    private fun notify(text: String) {
        getSystemService(NotificationManager::class.java).notify(NOTIF_ID, buildNotification(text))
    }

    companion object {
        private const val CHANNEL = "glasscoder"
        private const val NOTIF_ID = 1
        const val ACTION_STOP = "com.storytaco.glasscoder.STOP"

        private fun granted(ctx: Context, p: String) =
            ContextCompat.checkSelfPermission(ctx, p) == PackageManager.PERMISSION_GRANTED

        /** 권한이 하나도 없으면 띄우지 않는다 — startForeground 를 못 부르면 앱이 죽는다. */
        fun start(ctx: Context) {
            if (!granted(ctx, Manifest.permission.RECORD_AUDIO) &&
                !granted(ctx, Manifest.permission.BLUETOOTH_CONNECT)
            ) return
            runCatching { ctx.startForegroundService(Intent(ctx, CoderService::class.java)) }
                .onFailure { Log.w("CoderService", "start: ${it.message}") }
        }
    }
}
