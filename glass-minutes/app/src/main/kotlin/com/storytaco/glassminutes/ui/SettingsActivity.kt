package com.storytaco.glassminutes.ui

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.weight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.storytaco.glassminutes.core.glossary.GlossaryEntry
import com.storytaco.glassminutes.core.mention.MentionProfile
import com.storytaco.glassminutes.glossary.GlossaryStore
import com.storytaco.glassminutes.settings.ProfileStore

/**
 * 용어집(기능 2)과 호명 프로필(기능 3)을 사용자가 직접 고치는 화면.
 *
 * 요구사항이 "용어집은 사용자가 추가·수정 가능"이므로 이 화면이 기능 2의 필수 구성요소다.
 * 저장은 즉시 파일에 반영되지만, **진행 중인 회의에는 적용되지 않는다** —
 * 회의 도중 HUD 규칙이 바뀌면 사용자가 혼란스럽다. 다음 세션부터 적용된다.
 */
class SettingsActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val glossaryStore = GlossaryStore(this)
        val profileStore = ProfileStore(this)

        setContent {
            MaterialTheme {
                SettingsScreen(
                    initialProfile = profileStore.load(),
                    initialEntries = glossaryStore.load().entries,
                    onProfileChange = profileStore::save,
                    onEntriesChange = glossaryStore::save,
                )
            }
        }
    }
}

@Composable
private fun SettingsScreen(
    initialProfile: MentionProfile,
    initialEntries: List<GlossaryEntry>,
    onProfileChange: (MentionProfile) -> Unit,
    onEntriesChange: (List<GlossaryEntry>) -> Unit,
) {
    var names by remember { mutableStateOf(initialProfile.names.joinToString(", ")) }
    var titles by remember { mutableStateOf(initialProfile.titles.joinToString(", ")) }
    var entries by remember { mutableStateOf(initialEntries) }

    fun persistProfile() {
        onProfileChange(MentionProfile(names = names.splitList(), titles = titles.splitList()))
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Text("호명 감지", style = MaterialTheme.typography.titleMedium)
        Text(
            "회의 중 이 이름이나 직책이 불리면 HUD에 즉시 표시됩니다. 쉼표로 구분하세요.",
            style = MaterialTheme.typography.bodySmall,
        )
        OutlinedTextField(
            value = names,
            onValueChange = { names = it; persistProfile() },
            label = { Text("내 이름") },
            placeholder = { Text("김철수") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = titles,
            onValueChange = { titles = it; persistProfile() },
            label = { Text("내 직책") },
            placeholder = { Text("기획팀장") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )

        HorizontalDivider()

        Text("용어집 (${entries.size})", style = MaterialTheme.typography.titleMedium)
        Text(
            "등록한 용어가 나오면 한 줄 뜻풀이가 표시됩니다. HUD는 한 줄 20자까지라 뜻풀이는 짧을수록 좋습니다.",
            style = MaterialTheme.typography.bodySmall,
        )

        entries.forEach { entry ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(entry.term, style = MaterialTheme.typography.bodyLarge)
                        Text(entry.definition, style = MaterialTheme.typography.bodyMedium)
                        if (entry.aliases.isNotEmpty()) {
                            Text(
                                "별칭: ${entry.aliases.joinToString(", ")}",
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }
                    }
                    TextButton(onClick = {
                        entries = entries.filterNot { it.term == entry.term }
                        onEntriesChange(entries)
                    }) { Text("삭제") }
                }
            }
        }

        AddEntryForm { newEntry ->
            // 같은 용어를 다시 넣으면 덮어쓴다 — 사용자에게는 그게 "수정"이다.
            entries = entries.filterNot { it.term.equals(newEntry.term, ignoreCase = true) } + newEntry
            onEntriesChange(entries)
        }
    }
}

@Composable
private fun AddEntryForm(onAdd: (GlossaryEntry) -> Unit) {
    var term by remember { mutableStateOf("") }
    var definition by remember { mutableStateOf("") }
    var aliases by remember { mutableStateOf("") }

    Card(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("용어 추가", style = MaterialTheme.typography.titleSmall)
            OutlinedTextField(
                value = term,
                onValueChange = { term = it },
                label = { Text("용어") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = definition,
                onValueChange = { definition = it },
                label = { Text("뜻풀이 (20자 이내 권장)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = aliases,
                onValueChange = { aliases = it },
                // STT가 영문 약어를 한글로 받아쓰는 일이 잦아 별칭이 정확도를 크게 좌우한다.
                label = { Text("별칭 (쉼표 구분, 예: 케이피아이)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = {
                    onAdd(GlossaryEntry(term.trim(), definition.trim(), aliases.splitList()))
                    term = ""; definition = ""; aliases = ""
                },
                enabled = term.isNotBlank() && definition.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
            ) { Text("추가") }
        }
    }
}

private fun String.splitList(): List<String> =
    split(",").map { it.trim() }.filter { it.isNotEmpty() }
