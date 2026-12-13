package com.storytaco.glassminutes.core.mention

/**
 * 사용자가 등록한 호칭. 이름과 직책을 나눠 두는 이유는 오탐 허용치가 다르기 때문이다.
 * 직책("팀장")은 회의에서 남을 가리킬 때도 쓰이므로 이름보다 근거가 약하다.
 */
data class MentionProfile(
    val names: List<String> = emptyList(),
    val titles: List<String> = emptyList(),
) {
    val isEmpty: Boolean get() = names.isEmpty() && titles.isEmpty()
}

/**
 * 기능 3: 내 이름·직책이 불렸는지 감지한다.
 *
 * ### 왜 정확히 일치시키지 않는가
 * 두 가지가 방해한다.
 * 1. 한국어는 호칭에 접사가 붙는다 — "철수**님**", "김팀장**님**", "박대리**가**"
 * 2. 글래스 오디오는 8 kHz라 고유명사를 자주 흘린다 — "김철수" → "김철主"
 *
 * 그래서 **접두 일치**를 기본으로 하고, 3자 이상 이름에 한해 **편집거리 1**까지 허용한다.
 * 2자 이름에 편집거리를 허용하면 회의 내내 오탐이 난다("지연" ↔ "지원").
 *
 * 오탐 비용이 낮지 않다는 점이 이 보수적 설계의 근거다 —
 * 이름이 불렸다는 표시는 HUD의 모든 것을 밀어내고 뜬다.
 */
class MentionDetector(
    private val profile: MentionProfile,
    /** 한 번 감지되면 이 시간 동안 다시 울리지 않는다. 연달아 이름이 나와도 한 번만. */
    private val cooldownMs: Long = 20_000,
) {

    private var lastFiredAtMs: Long? = null

    /** 감지되면 매칭된 호칭을 돌려준다. 없거나 쿨다운 중이면 null. */
    fun detect(text: String, nowMs: Long): String? {
        if (profile.isEmpty) return null
        lastFiredAtMs?.let { if (nowMs - it < cooldownMs) return null }

        val tokens = text.split(SPLIT).filter { it.isNotBlank() }
        if (tokens.isEmpty()) return null

        // 이름이 직책보다 근거가 강하므로 먼저 본다.
        for (name in profile.names) {
            if (tokens.any { matches(it, name, allowFuzzy = name.length >= FUZZY_MIN_LENGTH) }) {
                return name
            }
        }
        for (title in profile.titles) {
            // 직책은 오탐이 잦아 접두 일치만 허용한다.
            if (tokens.any { matches(it, title, allowFuzzy = false) }) return title
        }
        return null
    }

    /** 실제로 HUD에 띄웠을 때 호출한다. 쿨다운이 여기서 시작된다. */
    fun markFired(nowMs: Long) {
        lastFiredAtMs = nowMs
    }

    fun reset() {
        lastFiredAtMs = null
    }

    private fun matches(token: String, target: String, allowFuzzy: Boolean): Boolean {
        // "철수님", "김팀장님" 처럼 뒤에 접사가 붙는 경우를 잡는다.
        if (token.startsWith(target)) return true
        if (!allowFuzzy) return false

        // 접사를 감안해 앞부분만 잘라 비교한다. 뒤에 뭐가 붙든 이름 길이만큼만 본다.
        val head = token.take(target.length)
        return head.length == target.length && editDistance(head, target) <= 1
    }

    /** 편집거리 1을 넘는 순간 조기 종료하는 단순 DP. 이름 길이는 짧아 비용이 무시할 만하다. */
    private fun editDistance(a: String, b: String): Int {
        var prev = IntArray(b.length + 1) { it }
        for (i in 1..a.length) {
            val curr = IntArray(b.length + 1)
            curr[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                curr[j] = minOf(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
            }
            prev = curr
        }
        return prev[b.length]
    }

    private companion object {
        val SPLIT = Regex("[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9]+")

        /** 이 길이 미만의 이름에는 편집거리를 허용하지 않는다. */
        const val FUZZY_MIN_LENGTH = 3
    }
}
