package com.storytaco.glassminutes.core.glossary

/**
 * 용어집 항목 하나.
 *
 * @param term       화면에 보여줄 표기 ("KPI", "런웨이")
 * @param definition 한 줄 뜻풀이. HUD 한 줄에 들어가야 하므로 짧게 쓰는 것이 사용자의 몫이다.
 * @param aliases    같은 뜻으로 불리는 다른 표기. STT가 영문 약어를 한글로 받아쓰는 경우가 많아
 *                   ("KPI" → "케이피아이") 실전에서 이게 정확도를 좌우한다.
 */
data class GlossaryEntry(
    val term: String,
    val definition: String,
    val aliases: List<String> = emptyList(),
)

/**
 * 사용자가 소유하는 로컬 용어집. **추가·수정 가능해야 한다**는 요구사항 때문에
 * 코드에 상수로 박지 않고 저장소(`app/glossary/GlossaryStore`)가 JSON에서 읽어 만든다.
 *
 * 조회는 정규화된 표면형 기준이다. 한국어 발화에는 조사가 붙고("API가", "KPI는"),
 * STT는 대소문자·띄어쓰기를 제멋대로 내놓기 때문에 원문 그대로 비교하면 거의 안 맞는다.
 */
class Glossary(val entries: List<GlossaryEntry>) {

    private val index: Map<String, GlossaryEntry> = buildMap {
        for (entry in entries) {
            (listOf(entry.term) + entry.aliases)
                .map(::normalize)
                .filter { it.isNotEmpty() }
                // 먼저 등록된 항목이 이긴다 — 사용자가 위에 쓴 것이 우선이라는 직관에 맞다.
                .forEach { putIfAbsent(it, entry) }
        }
    }

    val size: Int get() = entries.size

    fun lookup(surface: String): GlossaryEntry? = index[normalize(surface)]

    companion object {
        /** 대소문자·공백·구두점을 지운다. "K.P.I" / "kpi" / "K P I" 를 모두 같게 본다. */
        fun normalize(s: String): String =
            s.lowercase().filter { it.isLetterOrDigit() }

        val EMPTY = Glossary(emptyList())
    }
}
