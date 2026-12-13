// pluginManagement 는 settings 파일의 첫 구문이어야 한다.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        // DAT 1.0 부터 Maven Central 에 올라온다. GitHub Packages 토큰이 더 이상 필요 없다.
        mavenCentral()
    }
}

rootProject.name = "glass-coder"

include(":app")
