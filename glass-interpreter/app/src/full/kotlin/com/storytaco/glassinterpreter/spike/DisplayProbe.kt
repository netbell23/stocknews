package com.storytaco.glassinterpreter.spike

import com.meta.wearable.dat.core.Wearables
import com.meta.wearable.dat.core.selectors.AutoDeviceSelector
import com.meta.wearable.dat.core.session.DeviceSession
import com.meta.wearable.dat.core.session.DeviceSessionState
import com.meta.wearable.dat.display.Display
import com.meta.wearable.dat.display.types.DisplayConfiguration
import com.meta.wearable.dat.display.views.Direction
import com.meta.wearable.dat.display.views.TextColor
import com.meta.wearable.dat.display.views.TextStyle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/**
 * ★ **DAT SDK를 호출하는 유일한 파일.** 빌드가 깨지면 여기만 고치면 된다.
 *
 * ### 왜 격리하는가
 * DAT는 개발자 프리뷰(v0.9.0)라 시그니처가 바뀐다. 게다가 이 코드는 공개 문서와
 * 형제 프로젝트(glass-minutes)에서 옮겨온 것이고 **이 PC에는 JDK/Android SDK가 없어
 * 컴파일로 검증하지 못했다.** 오디오 측정(M0의 핵심)은 이 파일이 안 붙어도 돌아가야 하므로
 * DAT 호출을 한 곳에 몰아 둔다.
 *
 * ### 문서로 확인한 제약
 * - `sendContent`는 **화면 전체를 교체**한다. 증분 갱신이 없다.
 * - 20초 무활동 시 dim, 25초에 sleep. 세션은 유지되고 다음 전송으로 깨어난다.
 * - 600×600. 세로 스크롤만.
 * - **문자수 상한과 갱신 rate limit은 공식 문서에 없다.** 그래서 여기서 실측한다.
 */
class DisplayProbe(private val log: SpikeLog) {

    private var session: DeviceSession? = null
    private var display: Display? = null

    val isConnected: Boolean get() = display != null

    suspend fun connect(): Boolean {
        log.section("글래스 디스플레이 연결")
        return try {
            val s = Wearables.createSession(AutoDeviceSelector()).getOrThrow()
            s.start()
            // 세션이 STARTED가 될 때까지 기다린다. 이 대기를 빼면 addDisplay가 실패한다.
            val started = withTimeoutOrNull(15_000) {
                s.state.first { it == DeviceSessionState.STARTED }
            }
            if (started == null) {
                log.fail("15초 안에 세션이 STARTED가 되지 않았다. 메타 AI 앱 페어링과 개발자 모드를 확인할 것.")
                return false
            }
            val d = s.addDisplay(DisplayConfiguration()).getOrThrow()
            session = s
            display = d
            log.result("연결", "성공")
            true
        } catch (t: Throwable) {
            log.fail("연결 실패: ${t::class.simpleName}: ${t.message}")
            log.line("→ CAPABILITY_DENIED 계열이면 Developer Center에서 Display capability 승인 여부를 볼 것.")
            false
        }
    }

    /**
     * 같은 내용을 [count]회 연속 전송해 **왕복 지연**을 잰다.
     *
     * 자막을 STT 부분결과로 갱신하려면 이 값이 갱신 주기의 하한이다.
     * 여기서 나온 중앙값이 200 ms를 넘으면 "partial마다 즉시 갱신" 전략은 성립하지 않는다.
     */
    suspend fun measureLatency(count: Int = 10) {
        val d = display ?: run { log.fail("연결되지 않았다."); return }
        log.section("디스플레이 왕복 지연 (${count}회 연속)")

        val timings = mutableListOf<Long>()
        var failures = 0

        repeat(count) { i ->
            val t0 = System.currentTimeMillis()
            val ok = send(d, listOf("지연 측정", "${i + 1} / $count"))
            val dt = System.currentTimeMillis() - t0
            if (ok) timings += dt else failures++
            delay(50)
        }

        if (timings.isEmpty()) {
            log.fail("전송이 전부 실패했다.")
            return
        }
        val sorted = timings.sorted()
        log.result("전송 지연", "min=${sorted.first()} / 중앙값=${sorted[sorted.size / 2]} / max=${sorted.last()} ms")
        log.result("실패", "$failures / $count")
        log.line(
            if (sorted[sorted.size / 2] > 200) {
                "→ 중앙값이 200 ms를 넘는다. 자막을 partial마다 갱신하면 큐가 밀린다. 갱신을 묶어야 한다."
            } else {
                "→ partial 기반 즉시 갱신이 가능한 수준이다."
            }
        )
    }

    /**
     * [intervalMs] 간격으로 [count]회 전송해 **갱신 주기 하한**을 찾는다.
     *
     * 문서에 rate limit이 명시돼 있지 않으므로, 실패가 나거나 실제 소요가 요청 간격보다
     * 크게 벌어지기 시작하는 지점이 사실상의 상한이다. 간격을 바꿔가며 여러 번 돌릴 것.
     */
    suspend fun measureRate(intervalMs: Long, count: Int = 20) {
        val d = display ?: run { log.fail("연결되지 않았다."); return }
        log.section("갱신 주기 탐색 — ${intervalMs} ms 간격 × ${count}회")

        val t0 = System.currentTimeMillis()
        var failures = 0
        var slowest = 0L

        repeat(count) { i ->
            val s0 = System.currentTimeMillis()
            if (!send(d, listOf("주기 ${intervalMs}ms", "${i + 1} / $count"))) failures++
            val dt = System.currentTimeMillis() - s0
            if (dt > slowest) slowest = dt
            val remain = intervalMs - dt
            if (remain > 0) delay(remain)
        }

        val total = System.currentTimeMillis() - t0
        val ideal = intervalMs * count
        log.result("총 소요", "$total ms (이상적 $ideal ms)")
        log.result("가장 느린 1회", "$slowest ms")
        log.result("실패", "$failures / $count")
        log.line(
            when {
                failures > 0 -> "→ 이 간격은 너무 빠르다. 실패가 발생한다."
                total > ideal * 1.3 -> "→ 밀리기 시작했다. 이 간격이 사실상의 하한 근처다."
                else -> "→ 이 간격은 여유 있게 소화된다. 더 짧은 간격으로 다시 시도할 것."
            }
        )
    }

    /**
     * 길이 [chars]의 텍스트를 두 줄로 보낸다. **앱이 화면을 되읽을 수 없으므로 판정은 눈으로 한다.**
     *
     * 문서에 문자수 상한이 없으니 추정하지 않는다. 길이를 올려가며 직접 보고,
     * 잘리거나 줄바꿈이 무너지는 지점을 기록할 것.
     */
    suspend fun sendTextOfLength(chars: Int) {
        val d = display ?: run { log.fail("연결되지 않았다."); return }
        // 글자수를 눈으로 세기 쉽게 10자마다 자릿수를 찍는다.
        val filler = buildString {
            var i = 1
            while (length < chars) {
                append(if (i % 10 == 0) (i / 10 % 10).toString() else "가")
                i++
            }
        }
        val ok = send(d, listOf("길이 ${chars}자", filler))
        log.result("${chars}자 전송", if (ok) "성공 — 글래스에서 잘림/줄바꿈을 눈으로 확인할 것" else "실패")
    }

    suspend fun clear() {
        val d = display ?: return
        // DAT에 clear 전용 API는 문서화돼 있지 않다. removeDisplay()는 세션 자체를 끝내므로
        // 다음 표시에 재연결 비용이 든다. 그래서 자식 없는 flexBox를 보내 빈 화면을 만든다.
        runCatching {
            d.sendContent { flexBox(direction = Direction.COLUMN) { } }
        }.onFailure { log.fail("clear 실패: ${it.message}") }
    }

    suspend fun disconnect() {
        runCatching {
            session?.removeDisplay()
            session?.stop()
        }.onFailure { log.fail("연결 해제 중 오류: ${it.message}") }
        display = null
        session = null
        log.result("연결 해제", "완료")
    }

    /** 전송 성공 여부만 돌려준다. 실패 사유는 로그에 남긴다. */
    private suspend fun send(d: Display, lines: List<String>): Boolean =
        runCatching {
            d.sendContent {
                flexBox(direction = Direction.COLUMN, gap = 12, paddingAll = 24) {
                    lines.forEachIndexed { index, line ->
                        if (index == 0) {
                            text(line, style = TextStyle.HEADING, color = TextColor.PRIMARY)
                        } else {
                            text(line, style = TextStyle.BODY, color = TextColor.PRIMARY)
                        }
                    }
                }
            }.fold(
                onSuccess = { true },
                onFailure = { error, _ ->
                    log.fail("sendContent 실패: $error")
                    false
                },
            )
        }.getOrElse {
            log.fail("sendContent 예외: ${it::class.simpleName}: ${it.message}")
            false
        }
}
