package com.storytaco.glassinterpreter

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.storytaco.glassinterpreter.spike.AudioProbe
import com.storytaco.glassinterpreter.spike.DisplayProbe
import com.storytaco.glassinterpreter.spike.DuplexMode
import com.storytaco.glassinterpreter.spike.MicSource
import com.storytaco.glassinterpreter.spike.SpikeLog
import kotlinx.coroutines.launch
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * M0 기술 검증 스파이크의 유일한 화면.
 *
 * 제품 UI가 아니다. **측정 버튼과 로그가 전부다.** 통역 기능은 한 줄도 없다.
 * 여기서 나온 숫자로 오디오 경로를 확정한 뒤에 M1을 시작한다.
 *
 * 실행 절차는 `docs/M0-SPIKE.md` 를 따를 것. 순서를 지키지 않으면 값이 오염된다.
 */
class MainActivity : ComponentActivity() {

    private val log = SpikeLog()
    private lateinit var audio: AudioProbe
    private lateinit var displayProbe: DisplayProbe

    private val requestMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) log.result("마이크 권한", "허용됨") else log.fail("마이크 권한이 거부됐다. 오디오 측정을 할 수 없다.")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        audio = AudioProbe(this, log)
        displayProbe = DisplayProbe(log)

        log.section("M0 스파이크")
        log.line("측정 절차는 docs/M0-SPIKE.md 를 따를 것.")

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            requestMic.launch(Manifest.permission.RECORD_AUDIO)
        }

        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    SpikeScreen(
                        log = log,
                        audio = audio,
                        display = displayProbe,
                        onCopy = ::copyLogToClipboard,
                        onSave = ::saveLog,
                    )
                }
            }
        }
    }

    private fun copyLogToClipboard() {
        val cm = getSystemService(ClipboardManager::class.java)
        cm.setPrimaryClip(ClipData.newPlainText("M0 spike log", log.toText()))
        log.result("클립보드", "로그를 복사했다")
    }

    /** 앱 전용 외부 디렉터리에 남긴다. 다른 앱이 못 읽고, 앱을 지우면 같이 사라진다. */
    private fun saveLog() {
        val name = "m0-" + SimpleDateFormat("yyyyMMdd-HHmmss", Locale.KOREA).format(Date()) + ".txt"
        val f = File(getExternalFilesDir(null), name)
        runCatching { f.writeText(log.toText()) }
            .onSuccess { log.result("저장", f.absolutePath) }
            .onFailure { log.fail("저장 실패: ${it.message}") }
    }
}

@Composable
private fun SpikeScreen(
    log: SpikeLog,
    audio: AudioProbe,
    display: DisplayProbe,
    onCopy: () -> Unit,
    onSave: () -> Unit,
) {
    val lines by log.lines.collectAsState()
    val listState = rememberLazyListState()
    // 측정끼리 겹치면 오디오 라우팅이 서로를 덮어써서 나온 숫자가 무엇을 잰 것인지
    // 알 수 없게 된다. 하나가 도는 동안 모든 버튼을 잠근다.
    val busy = remember { mutableStateOf(false) }
    var textLen by remember { mutableIntStateOf(20) }

    LaunchedEffect(lines.size) {
        if (lines.isNotEmpty()) listState.animateScrollToItem(lines.size - 1)
    }

    Column(modifier = Modifier.fillMaxSize().padding(12.dp)) {

        SectionLabel("1. 라우트 확인")
        ProbeButton("오디오 라우트 덤프", busy) { audio.dumpRoutes() }

        SectionLabel("2. 듀플렉스 — C안 (채택안)")
        ProbeButton("C안 · A2DP 출력 + 폰 마이크 (AEC 끔)", busy) {
            audio.runDuplex(DuplexMode.A2DP_PHONE_MIC, aecRequested = false)
        }
        ProbeButton("C안 · A2DP 출력 + 폰 마이크 (AEC 켬)", busy) {
            audio.runDuplex(DuplexMode.A2DP_PHONE_MIC, aecRequested = true)
        }

        SectionLabel("3. 듀플렉스 — A안 (대조군)")
        ProbeButton("A안 · 글래스 HFP 양방향 (AEC 끔)", busy) {
            audio.runDuplex(DuplexMode.HFP_GLASSES, aecRequested = false)
        }
        ProbeButton("A안 · 글래스 HFP 양방향 (AEC 켬)", busy) {
            audio.runDuplex(DuplexMode.HFP_GLASSES, aecRequested = true)
        }

        SectionLabel("4. 마이크 감도 — 같은 문장을 같은 크기로 읽을 것")
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            ProbeButton("폰마이크·내가", busy, Modifier.weight(1f)) {
                audio.measureMic(MicSource.PHONE_BUILTIN, "착용자 발화")
            }
            ProbeButton("폰마이크·상대", busy, Modifier.weight(1f)) {
                audio.measureMic(MicSource.PHONE_BUILTIN, "1m 앞 상대 발화")
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            ProbeButton("글래스·내가", busy, Modifier.weight(1f)) {
                audio.measureMic(MicSource.GLASSES_HFP, "착용자 발화")
            }
            ProbeButton("글래스·상대", busy, Modifier.weight(1f)) {
                audio.measureMic(MicSource.GLASSES_HFP, "1m 앞 상대 발화")
            }
        }

        SectionLabel("5. 디스플레이 실측")
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            ProbeButton("연결", busy, Modifier.weight(1f)) { display.connect() }
            ProbeButton("지연 10회", busy, Modifier.weight(1f)) { display.measureLatency() }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            ProbeButton("500ms", busy, Modifier.weight(1f)) { display.measureRate(500) }
            ProbeButton("300ms", busy, Modifier.weight(1f)) { display.measureRate(300) }
            ProbeButton("150ms", busy, Modifier.weight(1f)) { display.measureRate(150) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            ProbeButton("${textLen}자 전송", busy, Modifier.weight(1f)) { display.sendTextOfLength(textLen) }
            OutlinedButton(onClick = { textLen += 10 }, modifier = Modifier.weight(0.4f)) { Text("+10") }
            OutlinedButton(onClick = { textLen = maxOf(10, textLen - 10) }, modifier = Modifier.weight(0.4f)) { Text("-10") }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            ProbeButton("화면 비우기", busy, Modifier.weight(1f)) { display.clear() }
            ProbeButton("연결 해제", busy, Modifier.weight(1f)) { display.disconnect() }
        }

        SectionLabel("결과")
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(onClick = onCopy, modifier = Modifier.weight(1f)) { Text("로그 복사") }
            OutlinedButton(onClick = onSave, modifier = Modifier.weight(1f)) { Text("파일 저장") }
            OutlinedButton(onClick = { log.clear() }, modifier = Modifier.weight(1f)) { Text("지우기") }
        }

        HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp))

        // weight(1f): 버튼들은 제 높이만 쓰고 남는 공간을 로그가 전부 가져간다.
        // fillMaxSize를 주면 버튼 영역을 밀어내서 아래쪽 버튼이 잘린다.
        LazyColumn(state = listState, modifier = Modifier.weight(1f).fillMaxWidth()) {
            items(lines) { line ->
                Text(text = line, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
            }
        }
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelLarge,
        modifier = Modifier.padding(top = 10.dp, bottom = 4.dp),
    )
}

/**
 * 측정 하나를 돌리는 버튼. [busy]는 화면 전체가 공유한다.
 *
 * 코루틴은 이 화면의 스코프에서 돈다 — 측정 중에 화면을 벗어나면 취소된다.
 * 절반만 측정된 값을 남기는 것보다 아무것도 안 남기는 편이 낫다.
 */
@Composable
private fun ProbeButton(
    label: String,
    busy: MutableState<Boolean>,
    modifier: Modifier = Modifier.fillMaxWidth(),
    action: suspend () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var running by remember { mutableStateOf(false) }
    Button(
        onClick = {
            if (busy.value) return@Button
            busy.value = true
            running = true
            scope.launch {
                try {
                    action()
                } finally {
                    running = false
                    busy.value = false
                }
            }
        },
        enabled = !busy.value,
        modifier = modifier,
    ) {
        Text(if (running) "측정 중…" else label, fontSize = 13.sp)
    }
}
