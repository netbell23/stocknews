# 어항 속 고양이들 — 바탕화면 바로가기 생성
# Edge(또는 Chrome) 앱 모드로 주소창 없는 작은 창을 띄웁니다.
$game = Join-Path $PSScriptRoot 'index.html'
if (-not (Test-Path $game)) { Write-Error "index.html을 찾을 수 없습니다: $game"; exit 1 }

$candidates = @(
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
)
$browser = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { Write-Error 'Edge 또는 Chrome을 찾지 못했습니다.'; exit 1 }

$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desktop '어항 속 고양이들.lnk'
$electron = Join-Path $PSScriptRoot 'node_modules\electron\dist\electron.exe'

$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut($lnk)
if (Test-Path $electron) {
  # 투명 어항 위젯 (Electron)
  $s.TargetPath = $electron
  $s.Arguments = "`"$PSScriptRoot`""
  $s.IconLocation = "$electron,0"
} else {
  # 폴백: Edge 앱 모드 + 항상 위 런처
  $launcher = Join-Path $PSScriptRoot 'launch_topmost.ps1'
  $s.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcher`""
  $s.IconLocation = "$browser,0"
  $s.WindowStyle = 7
}
$s.WorkingDirectory = $PSScriptRoot
$s.Description = '어항 속 고양이들 - 바탕화면 투명 어항 위젯'
$s.Save()

Write-Host "바로가기 생성 완료: $lnk"
Write-Host "실행 브라우저: $browser"
