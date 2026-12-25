package com.storytaco.glasscoder

import com.meta.wearable.dat.display.views.ActionRole
import com.meta.wearable.dat.display.views.ButtonStyle
import com.meta.wearable.dat.display.views.ContentScope
import com.meta.wearable.dat.display.views.Direction
import com.meta.wearable.dat.display.views.IconName
import com.meta.wearable.dat.display.views.TextColor
import com.meta.wearable.dat.display.views.TextStyle

/**
 * HUD 버튼이 하는 일. "토글"이 아니라 **하나의 뜻**만 갖게 한다 —
 * 화면이 한 박자 늦게 갱신돼도 옛 버튼을 눌러 반대로 동작하는 일이 없다.
 */
enum class HudAction(val label: String, val icon: IconName) {
    TALK("말하기", IconName.SPEECH_BUBBLE),
    FINISH("끝내기", IconName.CHECKMARK),
    ABANDON("취소", IconName.X),
    HUSH("그만 읽기", IconName.SPEAKER_OFF),
    ABORT("중단", IconName.X),
    REPLAY("다시 듣기", IconName.TWO_ARROWS_CLOCKWISE),
}

/** 글래스 화면 한 장. sendContent 는 항상 전체 교체라 매번 통째로 넘긴다. */
data class HudView(
    val status: String,
    val project: String,
    val headline: String,
    val tool: String,
    val actions: List<HudAction>,
)

/** 상태 → 버튼. 첫 번째가 처음 초점을 받는다(ActionRole.PRIMARY). */
internal fun hudActions(listening: Boolean, speaking: Boolean, busy: Boolean, canReplay: Boolean): List<HudAction> =
    when {
        listening -> listOf(HudAction.FINISH, HudAction.ABANDON)
        speaking -> if (busy) listOf(HudAction.HUSH, HudAction.ABORT) else listOf(HudAction.HUSH)
        busy -> listOf(HudAction.TALK, HudAction.ABORT)
        canReplay -> listOf(HudAction.TALK, HudAction.REPLAY)
        else -> listOf(HudAction.TALK)
    }

/** 600x600 에서 읽을 수 있는 길이로 자른다. 전문은 폰에 있다. */
internal fun clip(text: String, max: Int): String {
    val one = text.replace(Regex("\\s+"), " ").trim()
    return if (one.length <= max) one else one.take(max - 1).trimEnd() + "…"
}

internal const val HEADING_MAX = 44
internal const val BODY_MAX = 150

/**
 * @param buttons false 면 버튼 대신 제스처 안내만 그린다. Inputs 를 켠 상태에서 버튼까지 두면
 *                핀치 한 번이 버튼과 제스처 양쪽으로 들어온다.
 */
internal fun ContentScope.drawHud(v: HudView, buttons: Boolean, onAction: (HudAction) -> Unit) {
    flexBox(direction = Direction.COLUMN, gap = 14, padding = 20) {
        flexBox(direction = Direction.ROW, gap = 12) {
            text(v.status, style = TextStyle.META, color = TextColor.PRIMARY)
            if (v.project.isNotEmpty()) {
                text(clip(v.project, 24), style = TextStyle.META, color = TextColor.SECONDARY)
            }
        }
        val headline = clip(v.headline, BODY_MAX)
        text(headline, style = if (headline.length <= HEADING_MAX) TextStyle.HEADING else TextStyle.BODY)
        if (v.tool.isNotEmpty()) {
            text(clip(v.tool, 48), style = TextStyle.META, color = TextColor.SECONDARY)
        }
        if (!buttons) {
            text("핀치 말하기 · ← 중단 · → 다시 듣기", style = TextStyle.META, color = TextColor.SECONDARY)
        } else if (v.actions.isNotEmpty()) {
            buttonGroup {
                v.actions.forEachIndexed { i, a ->
                    button(
                        label = a.label,
                        style = if (i == 0) ButtonStyle.PRIMARY else ButtonStyle.SECONDARY,
                        iconName = a.icon,
                        onClick = { onAction(a) },
                        actionRole = if (i == 0) ActionRole.PRIMARY else null,
                    )
                }
            }
        }
    }
}
