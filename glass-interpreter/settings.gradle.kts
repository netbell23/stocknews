import java.util.Properties

// 주의: pluginManagement 는 settings 파일의 "첫 구문"이어야 한다.
// 변수 선언조차 이 앞에 오면 Gradle이 거부한다.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

// DAT 아티팩트는 GitHub Packages에 있고 인증이 필요하다.
// 토큰은 저장소에 커밋하지 않는다 — local.properties(gitignore됨) 또는 환경변수로 넣는다.
val localProperties = Properties().apply {
    val f = rootDir.resolve("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val githubToken: String? = System.getenv("GITHUB_TOKEN")
    ?: localProperties.getProperty("github_token")

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()

        // 토큰이 있을 때만 등록한다.
        // 빈 자격증명으로 저장소를 걸어두면 Gradle이 설정 단계에서 거부해서,
        // DAT를 쓰지 않는 audio 플레이버까지 같이 못 빌드하게 된다.
        if (!githubToken.isNullOrBlank()) {
            maven {
                url = uri("https://maven.pkg.github.com/facebook/meta-wearables-dat-android")
                credentials {
                    // GitHub Packages는 사용자명을 보지 않고 토큰만 확인한다.
                    username = "token"
                    password = githubToken
                }
            }
        }
    }
}

rootProject.name = "glass-interpreter"

include(":app")
