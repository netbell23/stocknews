import java.util.Properties

plugins {
    id("com.android.application") version "8.7.2"
    kotlin("android") version "2.0.21"
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21"
}

// 비밀값은 local.properties 에서만 읽는다. 소스에 상수로 박지 않는다.
// M0에는 API 키가 없지만(네트워크를 안 쓴다) DAT 앱 ID부터 같은 규칙을 적용해 둔다.
val localProperties = Properties().apply {
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun secret(key: String, default: String = ""): String =
    (localProperties.getProperty(key) ?: System.getenv(key.uppercase()) ?: default)

android {
    namespace = "com.storytaco.glassinterpreter"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.storytaco.glassinterpreter"
        // API 31+ 고정: AudioManager.setCommunicationDevice / clearCommunicationDevice 가 요구한다.
        // 이보다 낮추면 HFP 대조 실험 자체를 못 한다.
        minSdk = 31
        targetSdk = 35
        versionCode = 1
        versionName = "0.0.1-m0"

        resValue("string", "dat_application_id", secret("dat_application_id", "0"))
    }

    // DAT 아티팩트는 GitHub Packages에 있어 개인 토큰이 있어야 받아진다.
    // 토큰이 없어도 M0의 결정적인 숫자(듀플렉스·에코·빔포밍)는 전부 뽑을 수 있으므로,
    // DAT를 빼고도 빌드되는 플레이버를 따로 둔다.
    flavorDimensions += "dat"
    productFlavors {
        create("audio") {
            dimension = "dat"
            // 오디오 측정만. 외부 저장소 의존 없음 → 토큰 없이 빌드된다.
            versionNameSuffix = "-audio"
        }
        create("full") {
            dimension = "dat"
            // 디스플레이 실측 포함. local.properties 의 github_token 이 필요하다.
            versionNameSuffix = "-full"
        }
    }

    buildFeatures {
        compose = true
        // buildConfig 를 켜면 BuildConfig.java 가 생기고, 그 하나 때문에 javac 태스크가 돈다.
        // 이 PC에서는 javac 가 Gradle 워커 프로세스로 포크되면서 죽는다(AF_UNIX 소켓 불가).
        // M0 코드는 BuildConfig 를 쓰지 않으므로 꺼서 Java 소스를 0개로 만든다
        // → compileJavaWithJavac 가 NO-SOURCE 로 건너뛰어진다.
        // M1에서 API 키를 BuildConfig 로 주입할 때 이 문제를 다시 만나게 된다(아래 주석 참조).
        buildConfig = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // src/main/kotlin, src/audio/kotlin, src/full/kotlin 은 Kotlin 플러그인이 알아서 포함한다.
    // srcDir 를 손으로 추가하면 AGP 버전에 따라 설정 단계에서 깨진다.

    buildTypes {
        release { isMinifyEnabled = false }
    }
}

// 이 PC의 JVM은 로컬 루프백 소켓을 열지 못한다("Unable to establish loopback connection").
// Gradle 워커 프로세스는 그 소켓으로 런처와 통신하므로, 포크하는 순간 죽는다.
// javac를 런처 JVM 안에서 돌려 워커 자체를 만들지 않는다.
tasks.withType<JavaCompile>().configureEach {
    options.isFork = false
}

dependencies {
    // --- Meta Wearables Device Access Toolkit v0.9.0 (full 플레이버 전용) ---
    // 오디오 아티팩트는 존재하지 않는다. 마이크/스피커는 전부 OS AudioManager 경유다.
    // DAT를 호출하는 파일은 src/full 의 DisplayProbe.kt 하나뿐이다.
    "fullImplementation"("com.meta.wearable:mwdat-core:0.9.0")
    "fullImplementation"("com.meta.wearable:mwdat-display:0.9.0")
    // 플레이버+빌드타입 조합 설정(fullDebugImplementation)은 이 시점에 아직 만들어지지 않는다.
    // 플레이버 레벨로 넣는다 — 스파이크 앱이라 release에 mock이 섞여도 문제되지 않는다.
    "fullImplementation"("com.meta.wearable:mwdat-mockdevice:0.9.0")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation(platform("androidx.compose:compose-bom:2024.10.01"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
