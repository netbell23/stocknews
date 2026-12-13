# Glass Coder — 로컬 HTTPS 자가서명 인증서 생성
#
# 왜 필요한가: Web Speech(마이크)는 보안 컨텍스트에서만 동작한다.
# http://192.168.x.x 는 보안 컨텍스트가 아니라 폰에서 마이크가 안 열린다.
# 레이반 웹앱 등록도 HTTPS URL 을 요구한다.
#
# 한계: 자가서명은 폰에서 "연결이 비공개가 아닙니다" 경고가 뜬다(고급 → 계속 진행하면 됨).
#       글래스 웹앱 런타임에는 경고를 넘길 UI 가 없으므로, 글래스까지 쓰려면
#       cloudflared / tailscale funnel 같은 정식 인증서 터널을 README 대로 쓴다.
#
# 사용: powershell -ExecutionPolicy Bypass -File tools\make-cert.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$certs = Join-Path $root 'certs'
New-Item -ItemType Directory -Force -Path $certs | Out-Null

# Git for Windows 가 들고 오는 openssl 을 쓴다.
$openssl = (Get-Command openssl -ErrorAction SilentlyContinue).Source
if (-not $openssl) {
  foreach ($p in @("$env:ProgramFiles\Git\usr\bin\openssl.exe", "$env:ProgramFiles\Git\mingw64\bin\openssl.exe")) {
    if (Test-Path $p) { $openssl = $p; break }
  }
}
if (-not $openssl) { throw 'openssl 을 찾을 수 없습니다. Git for Windows 를 설치하세요.' }

# 이 PC 의 LAN IP 를 SAN 에 넣는다(폰이 IP 로 접속하므로 필수).
$ips = @(Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
  Select-Object -ExpandProperty IPAddress)
$host4 = [System.Net.Dns]::GetHostName()

$san = @('DNS:localhost', "DNS:$host4", "DNS:$host4.local", 'IP:127.0.0.1')
foreach ($ip in $ips) { $san += "IP:$ip" }
$sanLine = ($san -join ',')

$conf = Join-Path $certs 'openssl.cnf'
@"
[req]
distinguished_name = dn
x509_extensions = v3
prompt = no
[dn]
CN = glass-coder
[v3]
subjectAltName = $sanLine
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
"@ | Set-Content -Path $conf -Encoding ascii

& $openssl req -x509 -newkey rsa:2048 -nodes -days 825 `
  -keyout (Join-Path $certs 'key.pem') `
  -out (Join-Path $certs 'cert.pem') `
  -config $conf | Out-Null

Write-Host "인증서 생성 완료: $certs"
Write-Host "SAN: $sanLine"
Write-Host ""
Write-Host "이제 server.py 를 다시 띄우면 https://<IP>:8802/ 가 열립니다."
Write-Host "폰에서 처음 들어가면 경고가 뜨니 '고급' → '계속 진행' 을 누르세요."
