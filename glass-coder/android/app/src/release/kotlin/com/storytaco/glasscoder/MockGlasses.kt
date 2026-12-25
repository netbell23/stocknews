package com.storytaco.glasscoder

import android.app.Activity
import android.widget.FrameLayout

/** 배포 빌드에는 모의 기기가 들어가지 않는다. */
object MockGlasses {
    const val available = false
    fun toggle(activity: Activity, host: FrameLayout): Boolean = false
}
