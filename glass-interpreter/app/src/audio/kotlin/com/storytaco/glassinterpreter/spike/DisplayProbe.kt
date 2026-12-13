package com.storytaco.glassinterpreter.spike

/**
 * `audio` 플레이버용 대역(代役). **DAT SDK에 전혀 의존하지 않는다.**
 *
 * ### 왜 있는가
 * DAT 아티팩트는 GitHub Packages에 있고 개인 액세스 토큰이 있어야 내려받아진다.
 * 토큰 없이도 **M0의 결정적인 숫자는 전부 뽑을 수 있다** — 듀플렉스 지속률, 에코 경로 이득,
 * 빔포밍 rms 비는 모두 OS 오디오 API만으로 측정되기 때문이다.
 * 그래서 오디오 측정만 담은 APK를 먼저 낼 수 있게 같은 이름·같은 시그니처의 대역을 둔다.
 *
 * 디스플레이 실측(왕복 지연, 갱신 주기 하한, 문자수 상한)이 필요하면 `full` 플레이버로 빌드할 것.
 * 그쪽 [DisplayProbe]가 진짜 DAT를 호출한다.
 */
class DisplayProbe(private val log: SpikeLog) {

    val isConnected: Boolean get() = false

    suspend fun connect(): Boolean {
        unavailable()
        return false
    }

    suspend fun measureLatency(count: Int = 10) = unavailable()

    suspend fun measureRate(intervalMs: Long, count: Int = 20) = unavailable()

    suspend fun sendTextOfLength(chars: Int) = unavailable()

    suspend fun clear() = unavailable()

    suspend fun disconnect() = unavailable()

    private fun unavailable() {
        log.section("디스플레이 측정 — 이 빌드에는 없다")
        log.fail("audio 플레이버로 빌드된 APK다. DAT SDK가 들어있지 않다.")
        log.line("디스플레이 실측이 필요하면 GitHub PAT(read:packages)를 local.properties의")
        log.line("github_token 에 넣고 assembleFullDebug 로 다시 빌드할 것.")
    }
}
