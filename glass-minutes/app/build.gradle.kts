plugins {
    id("com.android.application") version "8.7.2"
    kotlin("android") version "2.0.21"
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21"
}

android {
    namespace = "com.storytaco.glassminutes"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.storytaco.glassminutes"
        // API 31+: AudioManager.setCommunicationDevice가 요구하는 최소 버전.
        // 이보다 낮추면 글래스 마이크 라우팅 자체가 불가능하다.
        minSdk = 31
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0-m1"
    }

    buildFeatures {
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlin {
        jvmToolchain(17)
    }

    sourceSets["main"].kotlin.srcDir("src/main/kotlin")

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
}

dependencies {
    implementation(project(":core"))

    // --- Meta Wearables Device Access Toolkit (v0.9.0) ---
    // core: 세션·기기 선택 / display: HUD 렌더 / mockdevice: 실기기 없는 테스트
    // 오디오 아티팩트는 존재하지 않는다 — 마이크는 OS의 Bluetooth HFP 경유다.
    implementation("com.meta.wearable:mwdat-core:0.9.0")
    implementation("com.meta.wearable:mwdat-display:0.9.0")
    debugImplementation("com.meta.wearable:mwdat-mockdevice:0.9.0")

    // 온디바이스 한국어 STT. 오디오가 기기를 벗어나지 않게 하는 핵심 선택.
    implementation("com.alphacephei:vosk-android:0.3.47@aar")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation(platform("androidx.compose:compose-bom:2024.10.01"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
}
