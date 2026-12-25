package com.storytaco.glasscoder

import android.app.Activity
import android.widget.FrameLayout
import com.meta.wearable.dat.mockdevice.MockDeviceKit
import com.meta.wearable.dat.mockdevice.api.GlassesModel
import com.meta.wearable.dat.mockdevice.api.MockDeviceKitConfig

/**
 * 글래스 없이 HUD 를 확인하는 모의 Ray-Ban Display. 등록·세션·화면이 실제 DAT 경로를 그대로 탄다.
 * 켜져 있는 동안 진짜 글래스는 보이지 않는다.
 */
object MockGlasses {
    const val available = true

    /** 켜졌으면 true. 앱이 보낸 HUD 가 [host] 안에 그려지고, 버튼도 눌린다. */
    fun toggle(activity: Activity, host: FrameLayout): Boolean {
        val kit = MockDeviceKit.getInstance(activity.applicationContext)
        host.removeAllViews()
        // 모의 환경은 Wearables 내부를 통째로 갈아 끼운다. 연결부를 새로 시작해야 새 쪽을 본다.
        Coder.glass.stop()
        if (kit.isEnabled) {
            kit.disable()
            return false
        }
        kit.enable(MockDeviceKitConfig(initiallyRegistered = true, initialPermissionsGranted = true))
        val glasses = kit.pairGlasses(GlassesModel.META_RAYBAN_DISPLAY).getOrNull() ?: run {
            kit.disable()
            return false
        }
        glasses.powerOn()
        glasses.unfold()
        glasses.don()
        val size = (280 * activity.resources.displayMetrics.density).toInt()
        host.addView(glasses.services.display.createPreviewView(activity), FrameLayout.LayoutParams(size, size))
        return true
    }
}
