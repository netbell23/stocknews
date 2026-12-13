package com.storytaco.glassminutes.session

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.storytaco.glassminutes.MainActivity
import com.storytaco.glassminutes.R
import com.storytaco.glassminutes.audio.HfpAudioSource
import com.storytaco.glassminutes.glasses.ConnectResult
import com.storytaco.glassminutes.glasses.DatGlassesLink
import com.storytaco.glassminutes.core.pipeline.RealtimeTrack
import com.storytaco.glassminutes.glossary.GlossaryStore
import com.storytaco.glassminutes.pipeline.MeetingSession
import com.storytaco.glassminutes.settings.ProfileStore
import com.storytaco.glassminutes.stt.VoskSttEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.File

/**
 * 회의 세션을 포그라운드 서비스로 돌린다.
 *
 * 포그라운드로 만든 이유는 두 가지고, 둘 다 중요하다:
 * 1. 기술적 — 화면이 꺼져도 오디오 캡처가 계속되어야 한다
 * 2. **프라이버시 — 제거할 수 없는 알림이 곧 "녹음 중" 상시 인디케이터다.**
 *    사용자와 주변 사람 모두가 녹음 상태를 언제든 확인할 수 있어야 한다.
 */
class MeetingService : Service() {

    private val scope = CoroutineScope(SupervisorJob())
    private var session: MeetingSession? = null
    private val glasses = DatGlassesLink()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSession()
                return START_NOT_STICKY
            }
        }

        startForegroundWithIndicator()
        startSession()
        // START_NOT_STICKY: 시스템이 마음대로 재시작해선 안 된다.
        // 녹음은 반드시 사용자의 명시적 동작으로만 시작된다.
        return START_NOT_STICKY
    }

    private fun startSession() {
        if (session != null) return

        scope.launch {
            when (val r = glasses.connect()) {
                is ConnectResult.Failed -> {
                    updateNotification(getString(R.string.notif_glasses_failed, r.reason))
                    return@launch
                }
                ConnectResult.Connected -> Unit
            }

            // 사용자 데이터는 세션 시작 시점에 읽는다. 회의 도중 용어집을 고쳐도
            // 다음 회의부터 반영되는 편이 예측 가능하다 — 진행 중 HUD가 갑자기 바뀌지 않는다.
            val s = MeetingSession(
                audioSource = HfpAudioSource(this@MeetingService),
                sttEngine = VoskSttEngine(modelPath = voskModelPath()),
                display = glasses,
                realtimeTrack = RealtimeTrack(
                    glossary = GlossaryStore(this@MeetingService).load(),
                    mentionProfile = ProfileStore(this@MeetingService).load(),
                ),
            )
            session = s

            when (val state = s.start(scope)) {
                is MeetingSession.State.Failed -> updateNotification(state.reason)
                else -> updateNotification(getString(R.string.notif_recording))
            }
        }
    }

    private fun stopSession() {
        scope.launch {
            session?.stop()
            session = null
            glasses.disconnect()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    /** Vosk 한국어 모델 경로. 최초 실행 시 assets에서 풀어 둔 위치. */
    private fun voskModelPath(): String = File(filesDir, VOSK_MODEL_DIR).absolutePath

    // ---- 녹음 인디케이터 -------------------------------------------------

    private fun startForegroundWithIndicator() {
        createChannel()
        val notification = buildNotification(getString(R.string.notif_connecting))

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun buildNotification(text: String): Notification {
        val openApp = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val stop = PendingIntent.getService(
            this,
            1,
            Intent(this, MeetingService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE,
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.notif_title))
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_recording)
            .setContentIntent(openApp)
            .addAction(0, getString(R.string.notif_stop), stop)
            .setOngoing(true) // 스와이프로 지울 수 없다 — 인디케이터의 핵심
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build()
    }

    private fun updateNotification(text: String) {
        getSystemService(NotificationManager::class.java)
            .notify(NOTIFICATION_ID, buildNotification(text))
    }

    private fun createChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.notif_channel_name),
            // HIGH가 아니라 LOW: 소리 없이, 그러나 항상 보이게.
            NotificationManager.IMPORTANCE_LOW,
        ).apply { description = getString(R.string.notif_channel_desc) }

        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    companion object {
        const val ACTION_STOP = "com.storytaco.glassminutes.STOP"
        private const val CHANNEL_ID = "meeting_recording"
        private const val NOTIFICATION_ID = 1001
        const val VOSK_MODEL_DIR = "vosk-model-ko"

        /** 반드시 사용자의 명시적 시작 동작에서만 호출할 것. */
        fun start(context: Context) {
            context.startForegroundService(Intent(context, MeetingService::class.java))
        }

        fun stop(context: Context) {
            context.startService(
                Intent(context, MeetingService::class.java).setAction(ACTION_STOP)
            )
        }
    }
}
