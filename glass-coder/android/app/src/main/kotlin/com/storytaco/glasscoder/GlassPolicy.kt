package com.storytaco.glasscoder

import com.meta.wearable.dat.core.types.Device
import com.meta.wearable.dat.core.types.DeviceCompatibility
import com.meta.wearable.dat.core.types.DeviceSessionError
import com.meta.wearable.dat.core.types.DonState
import com.meta.wearable.dat.core.types.HingeState
import com.meta.wearable.dat.core.types.LinkState

/** 사용자가 직접 해야 풀리는 일. 폰 화면의 버튼과 1:1 로 이어진다. */
enum class Fix { NONE, PERMISSION, REGISTER, FIRMWARE, GLASSES_APP, RECONNECT }

data class Blocker(val link: GlassLink.Link, val message: String, val fix: Fix = Fix.NONE)

/** 지금 세션을 열 수 있는가. 열 수 없으면 이유를, 있으면 null 을 준다. */
internal fun sessionBlocker(registered: Boolean, devices: Collection<Device>): Blocker? {
    if (!registered) {
        return Blocker(GlassLink.Link.NEED_REGISTER, "글래스 등록이 필요합니다. '글래스 등록'을 눌러 주세요.", Fix.REGISTER)
    }
    if (devices.isEmpty()) {
        return Blocker(GlassLink.Link.NO_DEVICE, "연결된 글래스가 없습니다. Meta AI 앱에서 글래스가 연결돼 있는지 확인해 주세요.")
    }
    val able = devices.filter { it.isDisplayCapable() }
    if (able.isEmpty()) {
        return Blocker(
            GlassLink.Link.NO_DEVICE,
            "${devices.first().name}에는 화면이 없습니다. 음성(블루투스)으로는 쓸 수 있습니다.",
        )
    }
    able.firstOrNull { it.compatibility == DeviceCompatibility.DEVICE_UPDATE_REQUIRED }?.let {
        return Blocker(GlassLink.Link.ERROR, "글래스 펌웨어 업데이트가 필요합니다 (현재 ${it.firmwareInfo ?: "?"}).", Fix.FIRMWARE)
    }
    if (able.any { it.compatibility == DeviceCompatibility.SDK_UPDATE_REQUIRED }) {
        return Blocker(GlassLink.Link.ERROR, "글래스가 더 새 버전의 SDK를 요구합니다. 앱을 새 DAT SDK로 다시 빌드해야 합니다.")
    }
    // SDK 의 선택기도 linkState == CONNECTED 인 기기만 고른다.
    val on = able.filter { it.linkState == LinkState.CONNECTED }
    if (on.isEmpty()) {
        return Blocker(GlassLink.Link.NO_DEVICE, "글래스가 꺼져 있거나 멀리 있습니다. 전원과 블루투스를 확인해 주세요.")
    }
    if (on.all { it.hingeState == HingeState.CLOSED }) {
        return Blocker(GlassLink.Link.NO_DEVICE, "글래스 다리가 접혀 있습니다. 펴서 써 주세요.")
    }
    if (on.all { it.donState == DonState.DOFFED }) {
        return Blocker(GlassLink.Link.NO_DEVICE, "글래스를 써 주세요. 쓰면 자동으로 연결됩니다.")
    }
    return null
}

/** 세션이 끝난 뒤 어떻게 할지. waitMs == null 이면 시간으로는 재시도하지 않는다. */
data class Retry(val waitMs: Long?, val message: String, val fix: Fix = Fix.NONE)

internal fun retryAfter(error: DeviceSessionError?, failures: Int): Retry {
    val backoff = (2_000L shl (failures - 1).coerceIn(0, 5)).coerceAtMost(60_000L)
    return when (error) {
        // 글래스에서 길게 눌러 끝낸 경우. 2초 만에 다시 켜지면 끌 방법이 없는 셈이다.
        DeviceSessionError.SESSION_ENDED_BY_DEVICE ->
            Retry(null, "글래스에서 종료했습니다. 다시 쓰려면 '다시 연결'을 눌러 주세요.", Fix.RECONNECT)
        DeviceSessionError.DEVICE_NOT_WORN ->
            Retry(null, "글래스를 써 주세요. 쓰면 자동으로 연결됩니다.", Fix.RECONNECT)
        DeviceSessionError.DAT_APP_ON_THE_GLASSES_UPDATE_REQUIRED ->
            Retry(null, "글래스 안의 DAT 앱을 업데이트해야 합니다.", Fix.GLASSES_APP)
        DeviceSessionError.INSUFFICIENT_SDK_VERSION ->
            Retry(null, "앱의 DAT SDK가 오래됐습니다. 새 SDK로 다시 빌드해야 합니다.")
        DeviceSessionError.CAPABILITY_DENIED ->
            Retry(null, "글래스가 이 앱의 접근을 거부했습니다. Meta AI 앱의 개발자 모드와 앱 연결을 확인해 주세요.", Fix.RECONNECT)
        DeviceSessionError.THERMAL_CRITICAL, DeviceSessionError.THERMAL_EMERGENCY ->
            Retry(300_000L, "글래스가 뜨거워 잠시 쉬는 중입니다.", Fix.RECONNECT)
        DeviceSessionError.BATTERY_CRITICAL, DeviceSessionError.PEAK_POWER_SHUTDOWN ->
            Retry(300_000L, "글래스 배터리가 부족합니다. 충전해 주세요.", Fix.RECONNECT)
        DeviceSessionError.SESSION_ALREADY_EXISTS ->
            Retry(backoff, "글래스가 이전 세션을 정리하는 중입니다.", Fix.RECONNECT)
        null -> Retry(backoff, "글래스 연결이 끊겨 다시 시도합니다.", Fix.RECONNECT)
        else -> Retry(backoff, "글래스 연결 실패: ${error.description}", Fix.RECONNECT)
    }
}

/** 상태가 "쓸 수 있는 쪽"으로 바뀌었는가 — 재시도 대기를 깨우는 조건. */
internal fun becameUsable(before: Device?, after: Device): Boolean =
    before == null ||
        (before.donState != DonState.DONNED && after.donState == DonState.DONNED) ||
        (before.hingeState != HingeState.OPEN && after.hingeState == HingeState.OPEN) ||
        (before.linkState != LinkState.CONNECTED && after.linkState == LinkState.CONNECTED) ||
        (before.compatibility != after.compatibility && after.compatibility == DeviceCompatibility.COMPATIBLE)
