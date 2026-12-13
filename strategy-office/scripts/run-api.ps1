# API 서버 (http://127.0.0.1:8810)
. "$PSScriptRoot\_env.ps1"
Set-Location (Join-Path $Root 'backend')
& $Py -m uvicorn app.main:app --host 127.0.0.1 --port 8810
