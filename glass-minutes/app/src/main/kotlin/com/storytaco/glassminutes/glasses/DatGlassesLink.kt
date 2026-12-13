package com.storytaco.glassminutes.glasses

import android.util.Log
import com.meta.wearable.dat.core.Wearables
import com.meta.wearable.dat.core.selectors.AutoDeviceSelector
import com.meta.wearable.dat.core.session.DeviceSession
import com.meta.wearable.dat.core.session.DeviceSessionState
import com.meta.wearable.dat.display.Display
import com.meta.wearable.dat.display.types.DisplayConfiguration
import com.meta.wearable.dat.display.types.DisplayError
import com.meta.wearable.dat.display.views.Direction
import com.meta.wearable.dat.display.views.TextColor
import com.meta.wearable.dat.display.views.TextStyle
import com.storytaco.glassminutes.core.hud.DisplayResult
import com.storytaco.glassminutes.core.hud.GlassesDisplay
import com.storytaco.glassminutes.core.hud.HudFrame
import kotlinx.coroutines.flow.first

/**
 * ★ **DAT SDK를 호출하는 유일한 파일.**
 *
 * DAT는 개발자 프리뷰(v0.9)라 API가 바뀐다. 바뀌면 이 파일만 고친다.
 * 나머지 코드는 [GlassesDisplay] 인터페이스만 알고 있다.
 *
 * 문서로 확인한 사실 (`docs/DAT-CONSTRAINTS.md` 참조):
 * - 디스플레이 600×600, additive → **검정 배경 = 투명**. 배경을 칠하면 실물 시야를 가린다.
 * - `sendContent`는 **화면 전체를 교체**한다. 증분 갱신이 없으므로 호출 자체를 아껴야 한다.
 * - 20초 무활동 시 dim, 25초에 sleep. 세션은 유지되며 다음 `sendContent`로 깨어난다.
 *   → 조용한 회의에서 화면이 꺼지는 건 정상이자 의도된 동작이다.
 */
class DatGlassesLink : GlassesDisplay {

    private var session: DeviceSession? = null
    private var display: Display? = null

    /** 글래스에 연결하고 디스플레이를 확보한다. M1의 첫 단계. */
    suspend fun connect(): ConnectResult {
        return try {
            val s = Wearables.createSession(AutoDeviceSelector()).getOrThrow()
            s.start()
            // 세션이 실제로 STARTED가 될 때까지 기다린다. 이 대기를 빼면 addDisplay가 실패한다.
            s.state.first { it == DeviceSessionState.STARTED }

            val d = s.addDisplay(DisplayConfiguration()).getOrThrow()
            session = s
            display = d
            ConnectResult.Connected
        } catch (t: Throwable) {
            Log.e(TAG, "글래스 연결 실패", t)
            ConnectResult.Failed(t.message ?: "알 수 없는 오류", t)
        }
    }

    override suspend fun show(frame: HudFrame): DisplayResult {
        val d = display ?: return DisplayResult.Disconnected

        return runCatching {
            d.sendContent {
                // 배경 채우기 없음. additive 디스플레이에서는 칠하지 않은 곳이 투명하다.
                flexBox(
                    direction = Direction.COLUMN,
                    gap = 12,
                    paddingAll = 24,
                ) {
                    // 첫 줄이 주제(용어·호명 대상·핵심어), 나머지는 부연이다.
                    // 두 단계로 나눠야 흘끗 보는 순간 무엇이 중요한지 바로 잡힌다.
                    frame.lines.forEachIndexed { index, line ->
                        if (index == 0) {
                            text(line, style = TextStyle.HEADING, color = TextColor.PRIMARY)
                        } else {
                            text(line, style = TextStyle.BODY, color = TextColor.SECONDARY)
                        }
                    }
                }
            }.fold(
                onSuccess = { DisplayResult.Ok },
                onFailure = { error, _ -> error.toDisplayResult() },
            )
        }.getOrElse { DisplayResult.Failed(it.message ?: "sendContent 예외") }
    }

    /**
     * 화면을 비운다.
     *
     * DAT에 "clear" 전용 API는 문서화돼 있지 않다. `removeDisplay()`는 디스플레이 세션 자체를
     * 끝내 버리므로 쓸 수 없다(다음 표시 때 재연결 비용 발생).
     * 따라서 **자식 없는 flexBox를 보내** 빈 화면을 만든다.
     */
    override suspend fun clear(): DisplayResult {
        val d = display ?: return DisplayResult.Disconnected

        return runCatching {
            d.sendContent { flexBox(direction = Direction.COLUMN) { } }.fold(
                onSuccess = { DisplayResult.Ok },
                onFailure = { error, _ -> error.toDisplayResult() },
            )
        }.getOrElse { DisplayResult.Failed(it.message ?: "sendContent 예외") }
    }

    /**
     * DAT의 [DisplayError]를 core의 [DisplayResult]로 옮긴다.
     * `CAPABILITY_DENIED`는 Developer Center에서 Display capability가 승인되지 않은 경우다.
     */
    private fun DisplayError.toDisplayResult(): DisplayResult = when (this) {
        DisplayError.CAPABILITY_DENIED -> DisplayResult.CapabilityDenied
        DisplayError.DEVICE_DISCONNECTED -> DisplayResult.Disconnected
        else -> DisplayResult.Failed(name)
    }

    suspend fun disconnect() {
        runCatching {
            session?.removeDisplay()
            session?.stop()
        }.onFailure { Log.w(TAG, "연결 해제 중 오류", it) }
        display = null
        session = null
    }

    private companion object {
        const val TAG = "DatGlassesLink"
    }
}

sealed interface ConnectResult {
    data object Connected : ConnectResult
    data class Failed(val reason: String, val cause: Throwable? = null) : ConnectResult
}
