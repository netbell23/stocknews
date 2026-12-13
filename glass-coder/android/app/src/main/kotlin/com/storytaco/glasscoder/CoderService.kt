package com.storytaco.glasscoder

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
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

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
        startForeground(NOTIF_ID, buildNotification("준비 중"))
        Coder.init(applicationContext)
        watcher = scope.launch {
            Coder.ui.collectLatest { s ->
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
        return START_STICKY
    }

    override fun onDestroy() {
        watcher?.cancel()
        Coder.shutdown()
        super.onDestroy()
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

        fun start(ctx: Context) {
            ctx.startForegroundService(Intent(ctx, CoderService::class.java))
        }
    }
}
