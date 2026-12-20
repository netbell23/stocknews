# 카카오톡 '나와의 채팅' 명령 브리지 (Windows, PC 카카오톡 로그인 + '나와의 채팅' 창을 띄워 둘 것)
. "$PSScriptRoot\_env.ps1"
Set-Location (Join-Path $Root 'backend')
& $Py -m app.kakao_bridge
