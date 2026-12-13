# 최초 1회: 백엔드 가상환경 + 패키지, 프런트엔드 패키지 설치
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$SysPy = if ($env:SO_PYTHON) { $env:SO_PYTHON } else { 'py' }
Push-Location (Join-Path $Root 'backend')
if (-not (Test-Path '.venv')) { & $SysPy -m venv .venv }
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (-not (Test-Path '.env')) { Copy-Item ..\.env.example .env; Write-Host 'backend\.env 를 만들었습니다. 필요하면 키를 넣으세요.' }
Pop-Location
Push-Location (Join-Path $Root 'frontend')
npm install
Pop-Location
