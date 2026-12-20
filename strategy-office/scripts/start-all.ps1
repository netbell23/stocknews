# API · 워커 · 웹(운영 빌드) · (선택) 카카오 브리지를 각각 새 창으로 띄운다.
#   powershell -ExecutionPolicy Bypass -File scripts\start-all.ps1            # 웹은 빌드 후 next start
#   powershell -ExecutionPolicy Bypass -File scripts\start-all.ps1 -Dev       # 웹을 개발 모드로
#   powershell -ExecutionPolicy Bypass -File scripts\start-all.ps1 -NoKakao   # 카카오 브리지 제외
param([switch]$Dev, [switch]$NoKakao)
$Root = Split-Path -Parent $PSScriptRoot
$ps = 'powershell.exe'
function Start-Part($name, $script) {
    Start-Process $ps -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-Command',
        "`$Host.UI.RawUI.WindowTitle='SO $name'; & '$PSScriptRoot\$script'" -WorkingDirectory $Root
}
Start-Part 'API' 'run-api.ps1'
Start-Part 'Worker' 'run-worker.ps1'
if (-not $NoKakao) { Start-Part 'Kakao' 'run-kakao-bridge.ps1' }
if ($Dev) {
    Start-Part 'Web' 'run-web.ps1'
} else {
    Push-Location (Join-Path $Root 'frontend')
    npm run build
    Pop-Location
    Start-Process $ps -ArgumentList '-NoProfile', '-NoExit', '-Command', "`$Host.UI.RawUI.WindowTitle='SO Web'; npm run start" -WorkingDirectory (Join-Path $Root 'frontend')
}
Write-Host '시작했습니다: http://localhost:3010  (각 창을 닫으면 해당 구성요소가 멈춥니다)'
