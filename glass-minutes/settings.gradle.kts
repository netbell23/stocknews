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
        mavenCentral()

        // TODO(확인 필요): Meta Wearables DAT 아티팩트의 배포 저장소.
        //  좌표는 com.meta.wearable:mwdat-*:0.9.0 으로 확인했으나,
        //  저장소 URL은 공개 문서에서 확인하지 못했다. 추측해서 넣지 않는다.
        //  github.com/facebook/meta-wearables-dat-android 의 설치 안내를 따라 여기에 추가할 것.
        //  (Developer Center 계정으로 인증이 필요할 수 있다.)
    }
}

rootProject.name = "glass-minutes"

include(":core")
include(":app")
