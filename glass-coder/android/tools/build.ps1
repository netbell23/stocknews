# Glass Coder 안드로이드 앱 빌드
#
# 이 PC 전용 제약 (glass-interpreter 에서 확립):
#   JVM 이 AF_UNIX 소켓을 열지 못해 Gradle 데몬 / Kotlin 데몬 / 모든 워커가 기동 즉시 죽는다.
#   → gradle.properties 의 daemon=false + kotlin in-process + buildConfig=false 가 전제이고,
#     힙은 반드시 GRADLE_OPTS 로 런처 JVM 에 직접 준다(gradle.properties 에 두면 포크를 유발한다).
#
# 사용: powershell -ExecutionPolicy Bypass -File tools\build.ps1 [-Release | -Test]

param([switch]$Release, [switch]$Test)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

$env:JAVA_HOME = 'D:\tools\jdk'
$env:ANDROID_HOME = 'D:\tools\android-sdk'
$env:ANDROID_SDK_ROOT = 'D:\tools\android-sdk'
# JVM 의 Selector 가 쓰는 AF_UNIX 소켓이 기본 임시폴더에서는 connect 에 실패한다. 경로만 옮기면 워커/데몬이 모두 산다.
New-Item -ItemType Directory -Force 'D:\tools\tmp' | Out-Null
$env:JAVA_TOOL_OPTIONS = '-Djdk.net.unixdomain.tmpdir=D:\tools\tmp'
$env:GRADLE_OPTS = '-Xmx3g -XX:MaxMetaspaceSize=1g -Dfile.encoding=UTF-8'

# 데스크톱 앱 안에서 돌릴 때 섞여 들어오는 변수들은 Gradle 과 무관하지만 자식 프로세스를 어지럽힌다.
Get-ChildItem Env: | Where-Object { $_.Name -like 'CLAUDE_CODE_*' } | ForEach-Object {
  Remove-Item "Env:$($_.Name)" -ErrorAction SilentlyContinue
}

$gradle = 'D:\tools\gradle-8.11.1\bin\gradle.bat'
if (-not (Test-Path $gradle)) { throw "gradle 을 찾을 수 없습니다: $gradle" }

$task = if ($Test) { 'testDebugUnitTest' } elseif ($Release) { 'assembleRelease' } else { 'assembleDebug' }

Push-Location $root
try {
  & $gradle $task --no-daemon --console=plain
  if ($LASTEXITCODE -ne 0) { throw "빌드 실패 (exit $LASTEXITCODE)" }
  if ($Test) { return }
  Get-ChildItem -Recurse -Filter *.apk app\build\outputs | ForEach-Object {
    Write-Host ("APK: {0}  ({1:N1} MB)" -f $_.FullName, ($_.Length / 1MB))
  }
} finally {
  Pop-Location
}
