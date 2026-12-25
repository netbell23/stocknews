package com.storytaco.glasscoder

import com.meta.wearable.dat.core.types.ChargingState
import com.meta.wearable.dat.core.types.Device
import com.meta.wearable.dat.core.types.DeviceCompatibility
import com.meta.wearable.dat.core.types.DeviceSessionError
import com.meta.wearable.dat.core.types.DeviceType
import com.meta.wearable.dat.core.types.DonState
import com.meta.wearable.dat.core.types.HingeState
import com.meta.wearable.dat.core.types.LinkState
import com.meta.wearable.dat.core.types.ThermalLevel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PolicyTest {
    private val ok = Device(
        "Meta Ray-Ban Display", LinkState.CONNECTED, DeviceType.META_RAYBAN_DISPLAY, "130.0",
        DeviceCompatibility.COMPATIBLE, ThermalLevel.entries.first(), 80, ChargingState.entries.first(),
        DonState.DONNED, HingeState.OPEN,
    )

    private fun link(registered: Boolean, vararg d: Device) = sessionBlocker(registered, d.toList())?.link

    @Test fun `쓸 수 있는 글래스면 막지 않는다`() {
        assertNull(link(true, ok))
        // 상태를 모르는 것은 막을 이유가 아니다.
        assertNull(link(true, ok.copy(donState = DonState.UNKNOWN, hingeState = HingeState.UNKNOWN)))
    }

    @Test fun `막힌 이유를 구분한다`() {
        assertEquals(GlassLink.Link.NEED_REGISTER, link(false, ok))
        assertEquals(GlassLink.Link.NO_DEVICE, link(true))
        assertEquals(GlassLink.Link.NO_DEVICE, link(true, ok.copy(linkState = LinkState.DISCONNECTED)))
        assertEquals(GlassLink.Link.NO_DEVICE, link(true, ok.copy(donState = DonState.DOFFED)))
        assertEquals(GlassLink.Link.NO_DEVICE, link(true, ok.copy(hingeState = HingeState.CLOSED)))
        assertTrue(sessionBlocker(true, listOf(ok.copy(deviceType = DeviceType.RAYBAN_META)))!!.message.contains("화면이 없"))
        assertEquals(
            Fix.FIRMWARE,
            sessionBlocker(true, listOf(ok.copy(compatibility = DeviceCompatibility.DEVICE_UPDATE_REQUIRED)))!!.fix,
        )
    }

    @Test fun `끊기면 점점 길게 다시 시도한다`() {
        assertEquals(listOf(2000L, 4000L, 8000L, 16000L, 32000L, 60000L, 60000L), (1..7).map { retryAfter(null, it).waitMs })
    }

    @Test fun `사용자가 끝낸 세션과 업데이트 요구는 멋대로 재시도하지 않는다`() {
        assertNull(retryAfter(DeviceSessionError.SESSION_ENDED_BY_DEVICE, 1).waitMs)
        assertNull(retryAfter(DeviceSessionError.DEVICE_NOT_WORN, 1).waitMs)
        assertEquals(Fix.GLASSES_APP, retryAfter(DeviceSessionError.DAT_APP_ON_THE_GLASSES_UPDATE_REQUIRED, 1).fix)
    }

    @Test fun `다시 쓰면 깨운다`() {
        assertTrue(becameUsable(ok.copy(donState = DonState.DOFFED), ok))
        assertFalse(becameUsable(ok, ok.copy(batteryLevel = 10)))
        assertFalse(becameUsable(ok, ok.copy(donState = DonState.DOFFED)))
    }

    @Test fun `버튼은 상태마다 하나의 뜻만 갖는다`() {
        assertEquals(listOf(HudAction.TALK), hudActions(false, false, false, false))
        assertEquals(listOf(HudAction.TALK, HudAction.REPLAY), hudActions(false, false, false, true))
        assertEquals(listOf(HudAction.FINISH, HudAction.ABANDON), hudActions(true, false, true, true))
        assertEquals(listOf(HudAction.TALK, HudAction.ABORT), hudActions(false, false, true, true))
    }

    @Test fun `이어폰을 글래스로 착각하지 않는다`() {
        assertTrue(looksLikeGlasses("Ray-Ban Meta 01AB", emptySet()))
        assertTrue(looksLikeGlasses("내 안경", setOf("내 안경")))
        assertFalse(looksLikeGlasses("Galaxy Buds3 Pro", setOf("내 안경")))
        assertFalse(looksLikeGlasses("", setOf("")))
    }
}
