# DB + 업로드 + 생성 문서를 backend\data\backups\ 에 zip 으로 백업
. "$PSScriptRoot\_env.ps1"
Set-Location (Join-Path $Root 'backend')
& $Py -m app.cli backup
