# Glass Coder 안드로이드 앱 빌드
#
# 이 PC 전용 제약 (glass-interpreter 에서 확립):
#   JVM 이 AF_UNIX 소켓을 열지 못해 Gradle 데몬 / Kotlin 데몬 / 모든 워커가 기동 즉시 죽는다.
#   → gradle.properties 의 daemon=false + kotlin in-process + buildConfig=false 가 전제이고,
#     힙은 반드시 GRADLE_OPTS 로 런처 JVM 에 직접 준다(gradle.properties 에 두면 포크를 유발한다).
#
# 사용: powershell -ExecutionPolicy Bypass -File tools\build.ps1 [-Release]

param([switch]$Release)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

$env:JAVA_HOME = 'D:\tools\jdk'
$env:ANDROID_HOME = 'D:\tools\android-sdk'
$env:ANDROID_SDK_ROOT = 'D:\tools\android-sdk'
$env:GRADLE_OPTS = '-Xmx3g -XX:MaxMetaspaceSize=1g -Dfile.encoding=UTF-8'

# 데스크톱 앱 안에서 돌릴 때 섞여 들어오는 변수들은 Gradle 과 무관하지만 자식 프로세스를 어지럽힌다.
Get-ChildItem Env: | Where-Object { $_.Name -like 'CLAUDE_CODE_*' } | ForEach-Object {
  Remove-Item "Env:$($_.Name)" -ErrorAction SilentlyContinue
}

$gradle = 'D:\tools\gradle-8.10.2\bin\gradle.bat'
if (-not (Test-Path $gradle)) { throw "gradle 을 찾을 수 없습니다: $gradle" }

$task = if ($Release) { 'assembleRelease' } else { 'assembleDebug' }

Push-Location $root
try {
  & $gradle $task --no-daemon --console=plain --stacktrace
  if ($LASTEXITCODE -ne 0) { throw "빌드 실패 (exit $LASTEXITCODE)" }
  Get-ChildItem -Recurse -Filter *.apk app\build\outputs | ForEach-Object {
    Write-Host ("APK: {0}  ({1:N1} MB)" -f $_.FullName, ($_.Length / 1MB))
  }
} finally {
  Pop-Location
}
