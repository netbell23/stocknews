package com.storytaco.glasscoder

import android.Manifest
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.FrameLayout
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.meta.wearable.dat.core.Wearables
import com.meta.wearable.dat.core.types.Permission
import com.meta.wearable.dat.core.types.PermissionStatus
import com.meta.wearable.dat.core.types.RegistrationState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private lateinit var spProject: Spinner
    private lateinit var tvStatus: TextView
    private lateinit var tvGlass: TextView
    private lateinit var tvInterim: TextView
    private lateinit var svFeed: ScrollView
    private lateinit var llFeed: LinearLayout
    private lateinit var llSettings: View
    private lateinit var etUrl: EditText
    private lateinit var etToken: EditText
    private lateinit var etTyped: EditText
    private lateinit var spMic: Spinner
    private lateinit var cbGestures: CheckBox
    private lateinit var tvGlassNote: TextView
    private lateinit var tvDiag: TextView
    private lateinit var btnFix: Button
    private lateinit var btnMic: Button
    private lateinit var btnHands: Button

    private var scope: CoroutineScope? = null
    private var projectAdapter: ArrayAdapter<String>? = null
    private var suppressSpinner = true

    // Activity Result 등록은 STARTED 전에 끝나야 하므로 필드로 둔다.
    private val askPhone = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        boot()
    }

    /** 글래스 마이크는 안드로이드 권한이 아니라 **Meta AI 앱이 띄우는 권한**이다. */
    private val askGlassMic = registerForActivityResult(Wearables.RequestPermissionContract()) { r ->
        val ok = r.getOrNull() is PermissionStatus.Granted
        if (ok) {
            Coder.setMic(MicSource.GLASS_DAT)
        } else {
            spMic.setSelection(Coder.prefs.mic.ordinal)
            alert("글래스 마이크 권한을 받지 못했습니다. ${r.errorOrNull()?.description.orEmpty()}")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        spProject = findViewById(R.id.spProject)
        tvStatus = findViewById(R.id.tvStatus)
        tvGlass = findViewById(R.id.tvGlass)
        tvInterim = findViewById(R.id.tvInterim)
        svFeed = findViewById(R.id.svFeed)
        llFeed = findViewById(R.id.llFeed)
        llSettings = findViewById(R.id.llSettings)
        etUrl = findViewById(R.id.etUrl)
        etToken = findViewById(R.id.etToken)
        etTyped = findViewById(R.id.etTyped)
        spMic = findViewById(R.id.spMic)
        cbGestures = findViewById(R.id.cbGestures)
        tvGlassNote = findViewById(R.id.tvGlassNote)
        tvDiag = findViewById(R.id.tvDiag)
        btnFix = findViewById(R.id.btnFix)
        btnMic = findViewById(R.id.btnMic)
        btnHands = findViewById(R.id.btnHands)

        Coder.init(applicationContext)
        requestPermissions()
        handleLink(intent)

        etUrl.setText(Coder.prefs.baseUrl)
        etToken.setText(Coder.prefs.token)
        cbGestures.isChecked = Coder.prefs.gestures
        setUpMicSpinner()
        syncHands()
        if (!Coder.prefs.configured) llSettings.visibility = View.VISIBLE

        projectAdapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, ArrayList())
        spProject.adapter = projectAdapter

        findViewById<Button>(R.id.btnSettings).setOnClickListener {
            llSettings.visibility =
                if (llSettings.visibility == View.VISIBLE) View.GONE else View.VISIBLE
        }
        findViewById<Button>(R.id.btnSave).setOnClickListener {
            Coder.prefs.baseUrl = etUrl.text.toString()
            Coder.prefs.token = etToken.text.toString()
            Coder.reconfigure()
            boot()
            llSettings.visibility = View.GONE
        }
        findViewById<Button>(R.id.btnGlasses).setOnClickListener { applyFix(Fix.REGISTER) }
        findViewById<Button>(R.id.btnReconnect).setOnClickListener { applyFix(Fix.RECONNECT) }
        btnFix.setOnClickListener { applyFix(Coder.ui.value.glassFix) }
        cbGestures.setOnCheckedChangeListener { _, on -> Coder.setGestures(on) }
        findViewById<Button>(R.id.btnMock).apply {
            visibility = if (MockGlasses.available) View.VISIBLE else View.GONE
            setOnClickListener {
                boot()
                text = if (MockGlasses.toggle(this@MainActivity, findViewById<FrameLayout>(R.id.flMock))) {
                    "모의 글래스 끄기"
                } else "모의 글래스로 미리보기"
                Coder.startGlasses()
            }
        }

        btnMic.setOnClickListener { boot(); Coder.toggleMic() }
        btnHands.setOnClickListener {
            boot()
            Coder.setHandsFree(!Coder.prefs.handsFree)
            syncHands()
        }
        findViewById<Button>(R.id.btnStop).setOnClickListener { Coder.cancel() }
        findViewById<Button>(R.id.btnSend).setOnClickListener { sendTyped() }
        etTyped.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_SEND) { sendTyped(); true } else false
        }

        spProject.onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
            override fun onItemSelected(p: android.widget.AdapterView<*>?, v: View?, pos: Int, id: Long) {
                if (suppressSpinner) return
                projectAdapter?.getItem(pos)?.let { Coder.selectProject(it) }
            }
            override fun onNothingSelected(p: android.widget.AdapterView<*>?) {}
        }

    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleLink(intent)
    }

    override fun onStart() {
        super.onStart()
        boot()   // 알림에서 "종료"한 뒤 앱을 다시 열면 여기서 살아난다
        val s = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        scope = s
        // feed 는 replay 를 들고 있으므로 비우고 다시 그리면 그대로 복원된다.
        llFeed.removeAllViews()
        s.launch { Coder.feed.collect { addLine(it) } }
        s.launch { Coder.ui.collectLatest { render(it) } }
        val g = Coder.glass
        s.launch {
            merge(
                g.registration, g.devices, g.sessionState, g.displayState,
                g.gestureState, g.speechState, g.lastError, g.framesSent, g.link,
            ).collect { tvDiag.text = diagnosis() }
        }
    }

    override fun onStop() {
        scope?.cancel()
        scope = null
        super.onStop()
    }

    // ── 렌더 ────────────────────────────────────────────────────────────────
    private fun render(s: Coder.UiState) {
        tvStatus.text = s.statusText
        tvStatus.setTextColor(
            when {
                !s.connected -> color(R.color.bad)
                s.busy || s.listening -> color(R.color.accent)
                else -> color(R.color.dim)
            }
        )
        tvGlass.text = when (s.glass) {
            GlassLink.Link.READY -> "글래스 ●"
            GlassLink.Link.CONNECTING, GlassLink.Link.WAITING -> "글래스 ◐"
            GlassLink.Link.PAUSED -> "글래스 ❚❚"
            GlassLink.Link.NEED_REGISTER -> "글래스 등록필요"
            GlassLink.Link.NEED_PERMISSION -> "글래스 권한필요"
            GlassLink.Link.ERROR -> "글래스 ✕"
            GlassLink.Link.OFF, GlassLink.Link.NO_DEVICE -> "글래스 –"
        }
        tvGlassNote.text = s.glassNote
        tvGlassNote.visibility = if (s.glassNote.isBlank()) View.GONE else View.VISIBLE
        val fixLabel = when (s.glassFix) {
            Fix.NONE -> null
            Fix.PERMISSION -> "권한 허용"
            Fix.REGISTER -> "글래스 등록"
            Fix.FIRMWARE -> "펌웨어 업데이트 열기"
            Fix.GLASSES_APP -> "글래스 앱 업데이트 열기"
            Fix.RECONNECT -> "다시 연결"
        }
        btnFix.text = fixLabel.orEmpty()
        btnFix.visibility = if (fixLabel == null) View.GONE else View.VISIBLE
        tvGlass.setTextColor(if (s.glass == GlassLink.Link.READY) color(R.color.ok) else color(R.color.dim))

        btnMic.text = when {
            s.listening -> "듣는 중… (누르면 끝)"
            s.speaking -> "읽는 중… (누르면 멈춤)"
            else -> "말하기"
        }
        btnMic.background = tinted(
            R.drawable.bg_mic,
            when {
                s.listening -> color(R.color.rec)
                s.speaking -> color(R.color.ok)
                else -> color(R.color.accent)
            }
        )

        if (s.interim.isBlank()) {
            tvInterim.visibility = View.GONE
        } else {
            tvInterim.visibility = View.VISIBLE
            tvInterim.text = s.interim
        }

        val a = projectAdapter
        if (a != null && s.projects.isNotEmpty()) {
            val same = a.count == s.projects.size &&
                (0 until a.count).all { a.getItem(it) == s.projects[it] }
            if (!same) {
                suppressSpinner = true
                a.clear(); a.addAll(s.projects); a.notifyDataSetChanged()
            }
            val idx = s.projects.indexOf(s.project)
            if (idx >= 0 && spProject.selectedItemPosition != idx) {
                suppressSpinner = true
                spProject.setSelection(idx)
            }
            spProject.post { suppressSpinner = false }
        }
    }

    private fun addLine(line: Coder.Line) {
        val tv = TextView(this)
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, if (line.kind == "note" || line.kind == "tool") 13f else 15f)
        tv.setTextIsSelectable(true)
        val lp = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(8) }

        when (line.kind) {
            "user" -> {
                tv.text = line.text
                tv.background = tinted(R.drawable.bg_round, color(R.color.user_bg))
                tv.setTextColor(color(R.color.fg))
                lp.gravity = Gravity.END
                tv.setPadding(dp(12), dp(10), dp(12), dp(10))
            }
            "ai" -> {
                tv.text = line.text
                tv.setBackgroundResource(R.drawable.bg_round)
                tv.setTextColor(color(R.color.fg))
                lp.width = LinearLayout.LayoutParams.MATCH_PARENT
                tv.setPadding(dp(12), dp(10), dp(12), dp(10))
            }
            "speak" -> {
                tv.text = "🔊 " + line.text
                tv.background = tinted(R.drawable.bg_round, color(R.color.speak_bg))
                tv.setTextColor(color(R.color.fg))
                lp.width = LinearLayout.LayoutParams.MATCH_PARENT
                tv.setPadding(dp(12), dp(10), dp(12), dp(10))
            }
            "tool" -> {
                tv.text = "▸ " + line.text
                tv.setTextColor(color(R.color.dim))
                tv.typeface = Typeface.MONOSPACE
            }
            "err" -> {
                tv.text = line.text
                tv.background = tinted(R.drawable.bg_round, Color.parseColor("#3A1A1A"))
                tv.setTextColor(Color.parseColor("#FFC9C9"))
                lp.width = LinearLayout.LayoutParams.MATCH_PARENT
                tv.setPadding(dp(12), dp(10), dp(12), dp(10))
            }
            else -> {
                tv.text = line.text
                tv.setTextColor(color(R.color.dim))
                lp.gravity = Gravity.CENTER_HORIZONTAL
            }
        }
        tv.layoutParams = lp
        llFeed.addView(tv)
        while (llFeed.childCount > 300) llFeed.removeViewAt(0)
        svFeed.post { svFeed.fullScroll(View.FOCUS_DOWN) }
    }

    // ── 보조 ────────────────────────────────────────────────────────────────
    private fun sendTyped() {
        val t = etTyped.text.toString().trim()
        if (t.isEmpty()) return
        etTyped.setText("")
        Coder.handleUtterance(t)
    }

    private fun syncHands() {
        val on = Coder.prefs.handsFree
        btnHands.setTextColor(if (on) color(R.color.accent) else color(R.color.dim))
        btnHands.text = if (on) "연속 ON" else "연속 대화"
    }

    /** 권한이 갖춰진 만큼만 켠다. 몇 번을 불러도 된다. */
    private fun boot() {
        Coder.init(applicationContext)
        Coder.startGlasses()
        CoderService.start(this)
    }

    private fun applyFix(f: Fix) {
        boot()
        val g = Coder.glass
        when (f) {
            Fix.NONE -> Unit
            Fix.PERMISSION -> requestPermissions()
            Fix.REGISTER ->
                if (granted(Manifest.permission.BLUETOOTH_CONNECT)) g.register(this) else requestPermissions()
            Fix.FIRMWARE -> g.openFirmwareUpdate(this)
            Fix.GLASSES_APP -> g.openGlassesAppUpdate(this)
            Fix.RECONNECT -> g.reconnect()
        }
    }

    private fun setUpMicSpinner() {
        spMic.adapter = ArrayAdapter(
            this, android.R.layout.simple_spinner_dropdown_item, MicSource.entries.map { it.label },
        )
        spMic.setSelection(Coder.prefs.mic.ordinal)
        spMic.onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
            override fun onItemSelected(p: android.widget.AdapterView<*>?, v: View?, pos: Int, id: Long) {
                val m = MicSource.entries[pos]
                if (m == Coder.prefs.mic) return
                if (m != MicSource.GLASS_DAT) { Coder.setMic(m); return }
                if (Coder.glass.registration.value != RegistrationState.REGISTERED) {
                    spMic.setSelection(Coder.prefs.mic.ordinal)
                    alert("먼저 글래스를 등록해 주세요.")
                } else {
                    runCatching { askGlassMic.launch(Permission.MICROPHONE) }.onFailure {
                        spMic.setSelection(Coder.prefs.mic.ordinal)
                        alert("권한 화면을 열지 못했습니다: ${it.message}")
                    }
                }
            }
            override fun onNothingSelected(p: android.widget.AdapterView<*>?) {}
        }
    }

    /**
     * Meta AI 앱이 등록 도중 부르는 `glasscoder://` 링크. 아무 웹페이지나 부를 수 있는 주소이므로
     * 등록을 이어 가기 전에 반드시 사용자에게 묻는다.
     */
    private fun handleLink(intent: Intent?) {
        if (intent?.action != Intent.ACTION_VIEW || intent.data == null) return
        Coder.startGlasses()
        Coder.glass.handleIntent(intent) { req ->
            AlertDialog.Builder(this)
                .setMessage("Meta AI 앱이 글래스 등록을 요청했습니다. 계속할까요?")
                .setPositiveButton("등록") { _, _ -> req.continueRegistration(this) }
                .setNegativeButton("취소") { _, _ -> req.cancelRegistration() }
                .setOnCancelListener { req.cancelRegistration() }
                .show()
        }
        intent.data = null   // 화면을 돌릴 때 같은 링크를 두 번 처리하지 않게
    }

    /** 글래스가 안 붙을 때 이 글만 보면 어디서 막혔는지 알 수 있게 한다. */
    private fun diagnosis(): String {
        val g = Coder.glass
        val yes = { b: Boolean -> if (b) "✓" else "✗" }
        val meta = runCatching { packageManager.getPackageInfo("com.facebook.stella", 0).versionName }.getOrNull()
        val old = meta != null && (meta.substringBefore('.').toIntOrNull() ?: META_AI_MIN) < META_AI_MIN
        return buildString {
            appendLine("DAT SDK 1.2.0 · 앱 ID ${getString(R.string.dat_application_id)}")
            appendLine("${yes(granted(Manifest.permission.BLUETOOTH_CONNECT))} 근처 기기 권한   ${yes(granted(Manifest.permission.RECORD_AUDIO))} 마이크 권한")
            appendLine(
                when {
                    meta == null -> "✗ Meta AI 앱이 없습니다"
                    old -> "✗ Meta AI 앱 $meta — $META_AI_MIN 이상으로 업데이트하세요"
                    else -> "✓ Meta AI 앱 $meta"
                }
            )
            val dev = if (g.isRunning) runCatching { Wearables.isDevMode }.getOrDefault(false) else false
            appendLine("${yes(g.registration.value == RegistrationState.REGISTERED)} 등록 ${g.registration.value ?: "–"}   ${yes(dev)} 개발자 모드")
            if (g.devices.value.isEmpty()) appendLine("✗ 발견된 글래스 없음")
            g.devices.value.values.forEach { d ->
                appendLine("• ${d.name} (${d.deviceType}) 펌웨어 ${d.firmwareInfo ?: "?"} · 배터리 ${d.batteryLevel}%")
                appendLine("   ${d.linkState} · ${d.donState} · ${d.hingeState} · ${d.compatibility} · 화면 ${yes(d.isDisplayCapable())}")
            }
            appendLine("세션 ${g.sessionState.value ?: "–"} · 화면 ${g.displayState.value ?: "–"} · 전송 ${g.framesSent.value}장")
            appendLine("제스처 ${g.gestureState.value} · 자체 받아쓰기 ${g.speechState.value}")
            if (g.lastError.value.isNotBlank()) append("마지막 오류: ${g.lastError.value}")
        }.trimEnd()
    }

    private fun alert(msg: String) {
        AlertDialog.Builder(this).setMessage(msg).setPositiveButton("확인", null).show()
    }

    private fun granted(p: String) =
        ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED

    private fun requestPermissions() {
        val need = ArrayList<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) need += Manifest.permission.RECORD_AUDIO
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) need += Manifest.permission.POST_NOTIFICATIONS
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT)
            != PackageManager.PERMISSION_GRANTED
        ) need += Manifest.permission.BLUETOOTH_CONNECT
        if (need.isNotEmpty()) askPhone.launch(need.toTypedArray())
    }

    /** 같은 drawable 리소스를 여러 뷰가 공유하므로 mutate() 하지 않으면 틴트가 서로 번진다. */
    private fun tinted(resId: Int, tint: Int): Drawable =
        ContextCompat.getDrawable(this, resId)!!.mutate().also { it.setTint(tint) }

    private fun color(id: Int) = ContextCompat.getColor(this, id)
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private companion object {
        /** DAT 1.2.0 이 요구하는 Meta AI 앱 최소 버전. */
        const val META_AI_MIN = 302
    }
}
