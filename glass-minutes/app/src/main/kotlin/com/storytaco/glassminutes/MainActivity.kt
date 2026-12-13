package com.storytaco.glassminutes

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.storytaco.glassminutes.session.MeetingService
import com.storytaco.glassminutes.ui.SettingsActivity

/**
 * 녹음 고지 + **명시적 시작**. 자동 시작 경로는 앱 어디에도 없다.
 *
 * 이 화면을 거치지 않고 [MeetingService]가 시작되는 일이 없어야 한다.
 * (서비스는 `START_NOT_STICKY`라 시스템 재시작으로도 살아나지 않는다.)
 */
class MainActivity : ComponentActivity() {

    private var recording by mutableStateOf(false)

    private val requestPermissions = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { granted ->
        if (granted.values.all { it }) beginSession()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                ConsentScreen(
                    recording = recording,
                    onStart = ::onStartRequested,
                    onStop = ::onStopRequested,
                    onOpenSettings = {
                        startActivity(Intent(this, SettingsActivity::class.java))
                    },
                )
            }
        }
    }

    private fun onStartRequested() {
        val missing = requiredPermissions().filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) beginSession() else requestPermissions.launch(missing.toTypedArray())
    }

    private fun beginSession() {
        MeetingService.start(this)
        recording = true
    }

    private fun onStopRequested() {
        MeetingService.stop(this)
        recording = false
    }

    private fun requiredPermissions(): List<String> = buildList {
        add(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            add(Manifest.permission.POST_NOTIFICATIONS) // 녹음 인디케이터가 보이려면 필요
        }
    }
}

@Composable
private fun ConsentScreen(
    recording: Boolean,
    onStart: () -> Unit,
    onStop: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            text = stringRes(R.string.consent_title),
            style = MaterialTheme.typography.headlineSmall,
        )

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                ConsentLine(R.string.consent_recording)
                ConsentLine(R.string.consent_audio_local)
                ConsentLine(R.string.consent_text_only)
                ConsentLine(R.string.consent_indicator)
                ConsentLine(R.string.consent_no_face)
            }
        }

        Text(
            text = stringRes(R.string.consent_notice_others),
            style = MaterialTheme.typography.bodySmall,
        )

        if (recording) {
            OutlinedButton(onClick = onStop, modifier = Modifier.fillMaxWidth()) {
                Text(stringRes(R.string.action_stop))
            }
        } else {
            Button(onClick = onStart, modifier = Modifier.fillMaxWidth()) {
                Text(stringRes(R.string.action_start))
            }
            // 녹음 중에는 설정을 감춘다. 진행 중 세션에는 어차피 반영되지 않으므로
            // 열어 두면 "고쳤는데 왜 안 되지"라는 오해만 만든다.
            TextButton(onClick = onOpenSettings, modifier = Modifier.fillMaxWidth()) {
                Text(stringRes(R.string.action_settings))
            }
        }
    }
}

@Composable
private fun ConsentLine(resId: Int) {
    Text(text = "• " + stringRes(resId), style = MaterialTheme.typography.bodyMedium)
}

@Composable
private fun stringRes(id: Int): String =
    androidx.compose.ui.platform.LocalContext.current.getString(id)
