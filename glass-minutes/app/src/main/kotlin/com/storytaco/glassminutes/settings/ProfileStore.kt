package com.storytaco.glassminutes.settings

import android.content.Context
import com.storytaco.glassminutes.core.mention.MentionProfile
import com.storytaco.glassminutes.core.privacy.LocalOnly

/**
 * 호명 감지에 쓸 내 이름·직책. 기능 3이 동작하려면 사용자가 먼저 등록해야 한다.
 *
 * 등록 전에는 [MentionProfile.isEmpty]가 true라 감지기가 조용히 아무것도 하지 않는다 —
 * 빈 프로필로 아무 이름에나 반응하는 것보다 낫다.
 */
@LocalOnly("이름·직책은 개인정보다. 기기에만 둔다")
class ProfileStore(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun load(): MentionProfile = MentionProfile(
        names = prefs.getString(KEY_NAMES, "").orEmpty().toList(),
        titles = prefs.getString(KEY_TITLES, "").orEmpty().toList(),
    )

    fun save(profile: MentionProfile) {
        prefs.edit()
            .putString(KEY_NAMES, profile.names.joinToString(SEPARATOR))
            .putString(KEY_TITLES, profile.titles.joinToString(SEPARATOR))
            .apply()
    }

    private fun String.toList(): List<String> =
        split(SEPARATOR).map { it.trim() }.filter { it.isNotEmpty() }

    private companion object {
        const val PREFS = "profile"
        const val KEY_NAMES = "names"
        const val KEY_TITLES = "titles"
        const val SEPARATOR = ","
    }
}
