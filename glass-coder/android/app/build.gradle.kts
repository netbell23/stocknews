import java.util.Properties

plugins {
    id("com.android.application") version "8.10.1"
    // DAT 1.2.0 은 Kotlin 2.2 로 컴파일돼 있다(메타데이터 2.2.0).
    // 2.0.x 컴파일러로는 "Internal compiler error" 가 나므로 2.2 이상이어야 한다.
    kotlin("android") version "2.2.20"
}

val localProperties = Properties().apply {
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun secret(key: String, default: String = ""): String =
    localProperties.getProperty(key) ?: System.getenv(key.uppercase()) ?: default

android {
    namespace = "com.storytaco.glasscoder"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.storytaco.glasscoder"
        minSdk = 31
        targetSdk = 35
        versionCode = 3
        versionName = "2.0.1"

        // DAT 앱 ID 는 매니페스트 meta-data 로 들어간다.
        // BuildConfig 를 켜면 이 PC 에서 빌드가 죽으므로(아래 참고) resValue 로 넣는다.
        resValue("string", "dat_application_id", secret("dat_application_id", "0"))
        resValue("string", "dat_client_token", secret("dat_client_token", "0"))
    }

    buildFeatures {
        // buildConfig 를 켜면 BuildConfig.java 하나 때문에 javac 태스크가 돌고,
        // 이 PC 에서는 javac 가 워커로 포크되면서 죽는다. Java 소스를 0개로 유지한다.
        // 같은 이유로 viewBinding / dataBinding 도 쓰지 않는다(둘 다 Java 를 생성한다).
        buildConfig = false
        viewBinding = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
        // Speech 는 @Unpublishable 로 표시돼 있다(개발/베타 채널 전용).
        freeCompilerArgs += listOf("-opt-in=com.meta.wearable.dat.annotations.Unpublishable")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // 링크로 나눠 주는 APK. 디버그 빌드와 달리 debuggable 이 꺼지고 모의 기기가 빠진다.
            // 서명은 2.0 과 같은 키를 쓴다. 키가 바뀌면 이미 설치한 폰에서 업데이트가 안 된다.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    testOptions {
        unitTests.isIncludeAndroidResources = true
    }

    packaging {
        resources.excludes += setOf("META-INF/*.kotlin_module", "META-INF/DEPENDENCIES")
    }
}

// 워커 포크 금지 (위 gradle.properties 주석 참고)
tasks.withType<JavaCompile>().configureEach {
    options.isFork = false
}

dependencies {
    // --- Meta Wearables Device Access Toolkit 1.2.0 (Maven Central, 토큰 불필요) ---
    val mwdat = "1.2.0"
    implementation("com.meta.wearable:mwdat-core:$mwdat")
    implementation("com.meta.wearable:mwdat-display:$mwdat")   // 600x600 HUD
    implementation("com.meta.wearable:mwdat-inputs:$mwdat")    // 뉴럴 밴드/캡터치 제스처 (beta)
    implementation("com.meta.wearable:mwdat-speech:$mwdat")    // 글래스 온디바이스 STT (experimental)

    // 글래스 없이 HUD 를 폰 화면에 띄워 보는 모의 기기. 디버그 빌드에만 들어간다.
    debugImplementation("com.meta.wearable:mwdat-mockdevice:$mwdat")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("androidx.core:core-ktx:1.18.0")
    implementation("androidx.activity:activity:1.13.0")

    // SDK 경계만 가짜로 바꿔 연결부를 JVM 에서 돌린다: tools\build.ps1 -Test
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.16")
    testImplementation("io.mockk:mockk:1.14.5")
}
