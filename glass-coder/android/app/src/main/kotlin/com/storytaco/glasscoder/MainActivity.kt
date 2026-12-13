package com.storytaco.glasscoder

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

class MainActivity : Activity() {

    private lateinit var spProject: Spinner
    private lateinit var tvStatus: TextView
    private lateinit var tvGlass: TextView
    private lateinit var tvInterim: TextView
    private lateinit var svFeed: ScrollView
    private lateinit var llFeed: LinearLayout
    private lateinit var llSettings: LinearLayout
    private lateinit var etUrl: EditText
    private lateinit var etToken: EditText
    private lateinit var etTyped: EditText
    private lateinit var cbGlassMic: CheckBox
    private lateinit var btnMic: Button
    private lateinit var btnHands: Button

    private var scope: CoroutineScope? = null
    private var projectAdapter: ArrayAdapter<String>? = null
    private var suppressSpinner = true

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
        cbGlassMic = findViewById(R.id.cbGlassMic)
        btnMic = findViewById(R.id.btnMic)
        btnHands = findViewById(R.id.btnHands)

        Coder.init(applicationContext)
        requestPermissions()

        etUrl.setText(Coder.prefs.baseUrl)
        etToken.setText(Coder.prefs.token)
        cbGlassMic.isChecked = Coder.prefs.glassMic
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
            CoderService.start(this)
            llSettings.visibility = View.GONE
        }
        findViewById<Button>(R.id.btnGlasses).setOnClickListener { Coder.registerGlasses(this) }
        cbGlassMic.setOnCheckedChangeListener { _, on -> Coder.setGlassMic(on) }

        btnMic.setOnClickListener { Coder.toggleMic() }
        btnHands.setOnClickListener {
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

        if (Coder.prefs.configured) CoderService.start(this)
    }

    override fun onStart() {
        super.onStart()
        val s = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        scope = s
        // feed 는 replay 를 들고 있으므로 비우고 다시 그리면 그대로 복원된다.
        llFeed.removeAllViews()
        s.launch { Coder.feed.collect { addLine(it) } }
        s.launch { Coder.ui.collectLatest { render(it) } }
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
            GlassLink.Link.CONNECTING -> "글래스 ◐"
            GlassLink.Link.NEED_REGISTER -> "글래스 등록필요"
            GlassLink.Link.ERROR -> "글래스 ✕"
            GlassLink.Link.OFF -> "글래스 –"
        }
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

    private fun requestPermissions() {
        val need = ArrayList<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) need += Manifest.permission.RECORD_AUDIO
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) need += Manifest.permission.POST_NOTIFICATIONS
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT)
            != PackageManager.PERMISSION_GRANTED
        ) need += Manifest.permission.BLUETOOTH_CONNECT
        if (need.isNotEmpty()) requestPermissions(need.toTypedArray(), 42)
    }

    /** 같은 drawable 리소스를 여러 뷰가 공유하므로 mutate() 하지 않으면 틴트가 서로 번진다. */
    private fun tinted(resId: Int, tint: Int): Drawable =
        ContextCompat.getDrawable(this, resId)!!.mutate().also { it.setTint(tint) }

    private fun color(id: Int) = ContextCompat.getColor(this, id)
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
}
