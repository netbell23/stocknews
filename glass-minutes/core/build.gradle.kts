plugins {
    kotlin("jvm") version "2.0.21"
}

/**
 * 순수 JVM 모듈. Android도 DAT도 의존하지 않는다.
 *
 * 이 분리가 주는 실질적 이득: Android SDK 없이 `./gradlew :core:test`만으로
 * HUD 정책과 키워드 파이프라인의 동작을 증명할 수 있다.
 */
kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.9.0")

    testImplementation(kotlin("test"))
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
}

tasks.test {
    useJUnitPlatform()
    testLogging { events("passed", "failed", "skipped") }
}
