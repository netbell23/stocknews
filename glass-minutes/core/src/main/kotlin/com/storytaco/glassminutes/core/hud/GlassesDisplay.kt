package com.storytaco.glassminutes.core.hud

/**
 * 글래스 HUD 출력 추상화. 구현은 `app`의 `DatGlassesLink`(실기기)와 테스트용 Fake 두 가지다.
 * `core`가 DAT SDK를 모르게 하는 경계선.
 */
interface GlassesDisplay {
    suspend fun show(frame: HudFrame): DisplayResult
    suspend fun clear(): DisplayResult
}

sealed interface DisplayResult {
    data object Ok : DisplayResult

    /** Developer Center에서 Display capability가 승인되지 않음. */
    data object CapabilityDenied : DisplayResult

    data object Disconnected : DisplayResult

    data class Failed(val reason: String) : DisplayResult
}

/** [HudCommand]를 실제 출력에 반영한다. [HudCommand.NoChange]면 아무 호출도 하지 않는다. */
suspend fun GlassesDisplay.apply(command: HudCommand): DisplayResult? = when (command) {
    is HudCommand.Show -> show(command.frame)
    HudCommand.Clear -> clear()
    HudCommand.NoChange -> null
}
