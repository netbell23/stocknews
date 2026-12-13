# 백그라운드 워커 + 스케줄러 (API 와 별도 프로세스)
. "$PSScriptRoot\_env.ps1"
Set-Location (Join-Path $Root 'backend')
& $Py -m app.worker
