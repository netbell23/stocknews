# Glass Coder 릴레이 서버 기동
#
# 중요: Claude Code 데스크톱 앱 안의 터미널이 아니라, 평범한 PowerShell 창에서 띄우세요.
#       데스크톱 앱이 심는 CLAUDE_CODE_* 환경변수가 자식 claude 의 로그인을 막습니다.
#       (server.py 가 걷어내긴 하지만, 깨끗한 창이 확실합니다.)
#
# 사전 1회: claude   를 그냥 실행해서 /login 으로 로그인해 두세요.
#
# 사용: powershell -ExecutionPolicy Bypass -File tools\start.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

# WindowsApps 스텁이 아닌 실제 python 을 찾는다.
$py = $null
$reg = 'HKCU:\SOFTWARE\Python\PythonCore'
if (Test-Path $reg) {
  $cand = Get-ChildItem $reg | ForEach-Object {
    $ip = Join-Path $_.PSPath 'InstallPath'
    if (Test-Path $ip) { (Get-ItemProperty $ip).ExecutablePath }
  } | Where-Object { $_ -and (Test-Path $_) }
  if ($cand) { $py = $cand | Select-Object -Last 1 }
}
if (-not $py) {
  $fallback = "$env:LOCALAPPDATA\Python\pythoncore-3.14-64\python.exe"
  if (Test-Path $fallback) { $py = $fallback }
}
if (-not $py) { throw 'python.exe 를 찾지 못했습니다.' }

# claude CLI 로그인 상태를 미리 확인해 준다.
$claude = (Get-Command claude -ErrorAction SilentlyContinue).Source
if (-not $claude) { Write-Warning 'claude CLI 가 PATH 에 없습니다.' }

Write-Host "python : $py"
Write-Host "claude : $claude"
Write-Host ""

Push-Location $root
try {
  & $py 'server.py' 'config.json'
} finally {
  Pop-Location
}
