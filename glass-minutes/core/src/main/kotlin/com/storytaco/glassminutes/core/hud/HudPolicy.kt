package com.storytaco.glassminutes.core.hud

/** HUD에 띄울 한 화면. 빈 프레임은 존재하지 않는다 — 띄울 게 없으면 [HudCommand.Clear]다. */
data class HudFrame(val lines: List<String>) {
    init {
        require(lines.isNotEmpty()) { "빈 프레임 대신 Clear를 쓸 것" }
    }
}

/**
 * HUD를 차지할 권리의 서열. 기능이 늘어날수록 화면 하나를 두고 경쟁하므로 중재 기준이 필요하다.
 *
 * 서열이 높으면 **최소 유지 시간을 무시하고 선점**한다.
 * 호명 감지가 "즉시" 떠야 한다는 요구는 3초 유지 규칙과 정면으로 충돌하는데,
 * 그 충돌을 여기서 명시적으로 푼다 — 이름이 불렸는데 3초를 기다리는 건 쓸모가 없다.
 */
enum class HudPriority {
    /** 기능 1: 배경처럼 흐르는 정보. 언제든 밀려도 된다. */
    KEYWORD,

    /** 기능 2: 모르는 용어가 나왔을 때. 키워드보다 급하다. */
    GLOSSARY,

    /** 기능 3: 내 이름이 불렸다. 무엇이든 밀어낸다. */
    MENTION,
}

sealed interface HudCommand {
    /** 이 프레임으로 화면을 교체한다. */
    data class Show(val frame: HudFrame) : HudCommand

    /** 화면을 비운다. 빈 화면이 기본 상태다. */
    data object Clear : HudCommand

    /** 아무것도 하지 않는다. `sendContent`를 호출하지 말 것. */
    data object NoChange : HudCommand
}

/**
 * HUD 디자인 제약의 **단일 진실 원천**.
 *
 * 렌더러(`DatGlassesLink`)는 여기서 나온 명령을 그대로 실행할 뿐 판단하지 않는다.
 * 정책을 한 곳에 모아 둔 이유는, 기능이 5개로 늘어나도 "3줄·20자·3초·빈화면" 규칙이
 * 각 기능마다 다시 구현되어 어긋나는 일을 막기 위해서다.
 *
 * 강제하는 규칙:
 * 1. 한 화면 최대 [maxLines]줄
 * 2. 한 줄 최대 [TextWidth.MAX_LINE_WIDTH] 폭 (초과 시 말줄임)
 * 3. 최소 [minHoldMs] 유지 후에만 교체·삭제 → 깜빡임 방지
 * 4. 띄울 정보가 없으면 비운다. 빈 화면이 기본
 * 5. 동일한 내용이면 `sendContent`를 다시 호출하지 않는다
 *    (`sendContent`는 화면 전체를 교체하므로 재호출 자체가 시각적 깜빡임이다)
 * 6. **서열이 높으면 3번을 무시하고 선점한다** — 단, 선점당한 쪽이 되돌아오지는 않는다
 */
class HudPolicy(
    private val maxLines: Int = 3,
    private val minHoldMs: Long = 3_000,
    private val maxLineWidth: Double = TextWidth.MAX_LINE_WIDTH,
) {

    var currentFrame: HudFrame? = null
        private set

    var currentPriority: HudPriority = HudPriority.KEYWORD
        private set

    private var shownAtMs: Long = 0

    /** 이 시각이 지나면 프레임은 "낡은" 것으로 보고 아래 서열에게 자리를 내준다. */
    private var expiresAtMs: Long = 0

    /**
     * 키워드 후보를 받아 무엇을 할지 결정한다.
     * [keywords]가 비면 "띄울 정보 없음"을 뜻한다.
     */
    fun requestKeywords(keywords: List<String>, nowMs: Long): HudCommand {
        val lines = keywords
            .asSequence()
            .filter { it.isNotBlank() }
            .take(maxLines)
            .map { TextWidth.truncate(it, maxLineWidth) }
            .toList()

        return if (lines.isEmpty()) requestClear(nowMs)
        else request(HudFrame(lines), HudPriority.KEYWORD, nowMs)
    }

    /**
     * 임의의 프레임 요청. 모든 기능이 이 문을 통과해야 한다.
     *
     * @param ttlMs 이 프레임을 붙들고 있을 시간. 지나면 아래 서열에게 자리를 내준다.
     *              기본값은 최소 유지 시간과 같다.
     */
    fun request(
        frame: HudFrame,
        priority: HudPriority = HudPriority.KEYWORD,
        nowMs: Long,
        ttlMs: Long = minHoldMs,
    ): HudCommand {
        require(frame.lines.size <= maxLines) {
            "HUD는 최대 ${maxLines}줄이다 (요청: ${frame.lines.size}줄)"
        }
        val safe = HudFrame(frame.lines.map { TextWidth.truncate(it, maxLineWidth) })

        val current = currentFrame ?: return show(safe, priority, nowMs, ttlMs)

        // 같은 내용을 같은 서열로 다시 요청 → sendContent 재호출은 그 자체가 깜빡임이다.
        if (current == safe && priority == currentPriority) return HudCommand.NoChange

        val allowed = when {
            // 위 서열은 유지 시간을 무시하고 선점한다.
            priority > currentPriority -> true
            // 같은 서열은 유지 시간을 지킨다.
            priority == currentPriority -> holdSatisfied(nowMs)
            // 아래 서열은 위 프레임이 수명을 다할 때까지 기다린다.
            else -> holdSatisfied(nowMs) && expired(nowMs)
        }

        return if (allowed) show(safe, priority, nowMs, ttlMs) else HudCommand.NoChange
    }

    fun requestClear(nowMs: Long): HudCommand {
        if (currentFrame == null) return HudCommand.NoChange
        // 수명이 남은 프레임(호명 요약 등)을 키워드 고갈 때문에 지워선 안 된다.
        if (!holdSatisfied(nowMs) || !expired(nowMs)) return HudCommand.NoChange

        currentFrame = null
        currentPriority = HudPriority.KEYWORD
        shownAtMs = nowMs
        expiresAtMs = nowMs
        return HudCommand.Clear
    }

    /** 세션 종료 등, 유지 시간을 무시하고 즉시 비워야 할 때. */
    fun forceClear(nowMs: Long): HudCommand {
        if (currentFrame == null) return HudCommand.NoChange
        currentFrame = null
        currentPriority = HudPriority.KEYWORD
        shownAtMs = nowMs
        expiresAtMs = nowMs
        return HudCommand.Clear
    }

    private fun show(frame: HudFrame, priority: HudPriority, nowMs: Long, ttlMs: Long): HudCommand {
        currentFrame = frame
        currentPriority = priority
        shownAtMs = nowMs
        expiresAtMs = nowMs + ttlMs
        return HudCommand.Show(frame)
    }

    private fun holdSatisfied(nowMs: Long): Boolean = nowMs - shownAtMs >= minHoldMs

    private fun expired(nowMs: Long): Boolean = nowMs >= expiresAtMs
}
