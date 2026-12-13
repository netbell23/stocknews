package com.storytaco.glassminutes.core.keyword

/**
 * 경량 한국어 명사 후보 추출기. **순수 함수 — 상태 없음.**
 *
 * 형태소 분석기를 쓰지 않는다. 실시간 트랙의 지연 예산이 10 ms이고,
 * 입력이 8 kHz STT partial이라 어차피 노이즈가 많아 정밀 분석의 이득이 작기 때문이다.
 *
 * 한계(알고 쓴다): 조사 제거는 규칙 기반이라 "손잡이" → "손잡" 같은 오절단이 가능하다.
 * 어간 2자 미만이면 절단을 포기하는 규칙으로 대부분("회의" → "회" 방지)은 막는다.
 * 정확도가 문제가 되면 이 클래스만 형태소 분석기 구현으로 교체하면 된다.
 */
class KeywordExtractor(
    private val stopwords: Set<String> = DEFAULT_STOPWORDS,
    private val josa: List<String> = DEFAULT_JOSA,
) {

    /** [text]에서 명사 후보를 등장 순서대로 뽑는다. 중복은 유지한다(빈도 계산은 호출자 몫). */
    fun extract(text: String): List<String> =
        text.split(DELIMITERS)
            .asSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .map(::stripJosa)
            .filter(::isCandidate)
            .toList()

    /**
     * 조사를 뗀다. **첫 매칭(가장 긴 조사)에서 판단을 끝낸다** — 더 짧은 조사로 재시도하지 않는다.
     *
     * 재시도하면 "명으로"가 `으로` 매칭에 실패한 뒤 `로`에 걸려 "명으"라는 쓰레기 토큰이 된다.
     * 가장 긴 매칭이 올바른 분절이므로, 그게 실패했다면 다른 분절을 찾을 게 아니라 결론을 내야 한다.
     */
    private fun stripJosa(token: String): String {
        for (j in josa) {
            if (token.length <= j.length || !token.endsWith(j)) continue

            val stem = token.dropLast(j.length)
            return when {
                // 정상: 조사를 뗀 명사가 남았다.
                stem.length >= 2 -> stem

                // 2자 이상 조사 + 1자 어간 → "명으로"의 "명" 같은 단위명사. HUD에 띄울 가치가 없다.
                j.length >= 2 -> ""

                // 1자 조사 + 1자 어간 → "회의"의 "의"처럼 조사가 아니라 단어의 일부였다.
                else -> token
            }
        }
        return token
    }

    private fun isCandidate(token: String): Boolean {
        if (token.length < 2) return false
        if (token in stopwords) return false
        if (token.all { it.isDigit() }) return false
        if (looksVerbal(token)) return false
        // 한글이나 라틴 문자를 하나도 포함하지 않으면 버린다.
        return token.any { TOKEN_CHARS.matches(it.toString()) }
    }

    /**
     * 용언(동사·형용사)을 걸러낸다. 요구사항은 "핵심 **명사**"인데
     * 조사만 떼면 "필요합니다", "진행합니다" 같은 서술어가 그대로 남아 HUD를 잡아먹는다.
     *
     * 3자 이상이면서 `다`/`요`로 끝나면 활용형으로 본다.
     * 2자 제한을 둔 이유는 "수요", "소다" 같은 진짜 명사를 살리기 위해서다.
     */
    private fun looksVerbal(token: String): Boolean {
        if (token in SHORT_VERBS) return true
        return token.length >= 3 && (token.endsWith("다") || token.endsWith("요"))
    }

    companion object {
        private val DELIMITERS = Regex("[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9]+")
        private val TOKEN_CHARS = Regex("[가-힣a-zA-Z]")

        /** 긴 것부터 검사해야 "에서는"이 "는"보다 먼저 걸린다. */
        val DEFAULT_JOSA: List<String> = listOf(
            "에서는", "에게서", "으로써", "으로서", "이라고", "에서도", "부터는", "까지는",
            "에게는", "한테는", "으로는", "이라는", "라는", "에서", "에게", "한테", "부터",
            "까지", "으로", "라고", "처럼", "보다", "마다", "조차", "밖에", "대로", "만큼",
            "이나", "든지", "이란", "은", "는", "이", "가", "을", "를", "의", "도", "만",
            "와", "과", "로", "에",
        )

        /** `다`/`요` 규칙이 3자 이상만 잡으므로, 2자 활용형은 여기서 명시적으로 거른다. */
        val SHORT_VERBS: Set<String> = setOf(
            "했다", "한다", "된다", "이다", "있다", "없다", "같다", "맞다", "본다",
            "싶다", "좋다", "크다", "적다", "많다", "낸다", "든다", "준다", "온다",
            // `야`로 끝나는 활용형. "분야" 같은 진짜 명사를 죽이지 않으려고 규칙 대신 열거한다.
            "봐야", "해야", "돼야", "가야", "와야", "써야", "놔야", "받아야", "넣어야",
            // 관형형에서 어미를 뗀 뒤 남는 용언 어간. "줄이는" → "줄이" 처럼 새어 나온다.
            // 규칙으로 잡으려면 "길이"·"높이" 같은 진짜 명사까지 죽어서 열거로 간다.
            "줄이", "늘이", "보이", "쓰이", "놓이", "모이", "쌓이", "만드", "이루",
            "지키", "다루", "거치", "미치", "나누", "옮기", "맡기", "남기", "바꾸",
        )

        /**
         * 필러·지시어만 담는다. 의미 있는 명사(문제·사람·일정 등)는 빼지 않는다.
         * HUD에 띄울 가치가 없는 말만 거른다는 원칙.
         */
        val DEFAULT_STOPWORDS: Set<String> = setOf(
            // 시점 지시어 — 단독으로는 정보가 없다 ("다음"만 떠 있으면 무슨 뜻인지 알 수 없다)
            "다음", "이번", "지난", "오늘", "내일", "어제", "먼저", "나중", "당시",
            // 관형형 용언 — 명사처럼 보이지만 수식어다
            "가진", "있는", "없는", "하는", "되는", "많은", "다른", "새로운", "필요한",
            "그래서", "그러니까", "그니까", "그런데", "하지만", "그리고", "그러면", "그럼",
            "이제", "약간", "진짜", "정말", "되게", "너무", "아주", "조금", "이거", "그거",
            "저거", "이것", "그것", "저것", "여기", "거기", "저기", "이런", "그런", "저런",
            "우리", "저희", "제가", "내가", "너가", "네가", "다들", "모두", "각자",
            "때문", "경우", "정도", "관련", "대해", "통해", "위해", "따라", "대한",
            "생각", "얘기", "이야기", "말씀", "부분", "가지", "하나", "사실", "일단",
            "그냥", "혹시", "아마", "역시", "물론", "만약", "예를", "같은", "같이",
        )
    }
}
