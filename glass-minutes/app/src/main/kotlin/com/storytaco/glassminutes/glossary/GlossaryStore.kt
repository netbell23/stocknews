package com.storytaco.glassminutes.glossary

import android.content.Context
import android.util.Log
import com.storytaco.glassminutes.core.glossary.Glossary
import com.storytaco.glassminutes.core.glossary.GlossaryEntry
import com.storytaco.glassminutes.core.privacy.LocalOnly
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * 사용자 용어집의 로컬 JSON 저장소.
 *
 * 요구사항이 "사용자가 추가·수정 가능"이므로 코드 상수가 아니라 **파일**이 진실이다.
 * 평범한 JSON 파일 하나이므로 사용자가 앱 UI 없이 직접 편집하거나 백업할 수도 있다.
 *
 * 형식:
 * ```json
 * [
 *   { "term": "KPI", "definition": "핵심성과지표", "aliases": ["케이피아이"] }
 * ]
 * ```
 */
@LocalOnly("용어집은 사용자 소유 데이터다. 서버로 보내지 않는다")
class GlossaryStore(context: Context) {

    private val file = File(context.filesDir, FILE_NAME)

    /** 파일이 없거나 깨졌으면 기본 용어집으로 되돌린다. 읽기가 실패해도 회의는 진행돼야 한다. */
    fun load(): Glossary {
        if (!file.exists()) {
            save(DEFAULTS)
            return Glossary(DEFAULTS)
        }
        return runCatching { Glossary(parse(file.readText())) }
            .getOrElse {
                Log.e(TAG, "용어집을 읽지 못했다. 기본값을 쓴다.", it)
                Glossary(DEFAULTS)
            }
    }

    fun save(entries: List<GlossaryEntry>) {
        runCatching { file.writeText(serialize(entries)) }
            .onFailure { Log.e(TAG, "용어집 저장 실패", it) }
    }

    fun add(entry: GlossaryEntry) {
        // 같은 용어를 다시 추가하면 덮어쓴다 — 사용자에게는 그게 "수정"이다.
        val next = load().entries.filterNot { it.term.equals(entry.term, ignoreCase = true) } + entry
        save(next)
    }

    fun remove(term: String) {
        save(load().entries.filterNot { it.term.equals(term, ignoreCase = true) })
    }

    private fun parse(json: String): List<GlossaryEntry> {
        val array = JSONArray(json)
        return buildList {
            for (i in 0 until array.length()) {
                val o = array.optJSONObject(i) ?: continue
                val term = o.optString("term").trim()
                val definition = o.optString("definition").trim()
                // 둘 중 하나라도 비면 HUD에 띄울 수 없다. 조용히 건너뛴다.
                if (term.isEmpty() || definition.isEmpty()) continue

                val aliases = o.optJSONArray("aliases")?.let { arr ->
                    (0 until arr.length()).mapNotNull { arr.optString(it).trim().ifEmpty { null } }
                } ?: emptyList()

                add(GlossaryEntry(term, definition, aliases))
            }
        }
    }

    private fun serialize(entries: List<GlossaryEntry>): String =
        JSONArray().apply {
            entries.forEach { e ->
                put(
                    JSONObject()
                        .put("term", e.term)
                        .put("definition", e.definition)
                        .put("aliases", JSONArray(e.aliases))
                )
            }
        }.toString(2)

    companion object {
        private const val TAG = "GlossaryStore"
        const val FILE_NAME = "glossary.json"

        /**
         * 첫 실행용 씨앗. 뜻풀이는 HUD 한 줄(20자)에 들어가도록 짧게 썼다 —
         * 사용자가 추가할 때 참고할 본보기 역할도 한다.
         */
        val DEFAULTS = listOf(
            GlossaryEntry("KPI", "핵심성과지표", listOf("케이피아이")),
            GlossaryEntry("OKR", "목표와 핵심결과", listOf("오케이알")),
            GlossaryEntry("런웨이", "자금 소진까지 기간"),
            GlossaryEntry("번 레이트", "월간 현금 소모액", listOf("번레이트")),
            GlossaryEntry("MAU", "월간 활성 사용자", listOf("엠에이유")),
            GlossaryEntry("리텐션", "사용자 잔존율"),
        )
    }
}
