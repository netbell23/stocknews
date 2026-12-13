# 웹 화면 (http://localhost:3010). 개발 모드. 운영은 npm run build 후 npm run start
$Root = Split-Path -Parent $PSScriptRoot
Set-Location (Join-Path $Root 'frontend')
npm run dev
