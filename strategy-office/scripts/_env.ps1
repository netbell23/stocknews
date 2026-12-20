# 공통: 사용자(User) 범위 환경변수에만 있는 API 키를 현재 프로세스로 가져온다. 값은 출력하지 않는다.
# 카카오는 앱 키만 가져온다(사용자 토큰은 Strategy Office 전용으로 따로 발급·암호화 저장).
foreach ($name in 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'KAKAO_REST_API_KEY', 'KAKAO_CLIENT_SECRET') {
    if (-not [Environment]::GetEnvironmentVariable($name, 'Process')) {
        $v = [Environment]::GetEnvironmentVariable($name, 'User')
        if ($v) { [Environment]::SetEnvironmentVariable($name, $v, 'Process') }
    }
}
$env:PYTHONUTF8 = '1'
$Root = Split-Path -Parent $PSScriptRoot
$Py = Join-Path $Root 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $Py)) { throw "가상환경이 없습니다. scripts\setup.ps1 을 먼저 실행하세요." }
