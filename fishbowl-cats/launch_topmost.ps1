# 어항 속 고양이들 — 항상 위 고정 런처
# Edge 앱 창을 띄운 뒤 창을 최상위(TOPMOST)로 고정합니다.
$game = Join-Path $PSScriptRoot 'index.html'
$url = 'file:///' + ($game -replace '\\', '/')

$candidates = @(
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
)
$browser = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { exit 1 }
$procName = [IO.Path]::GetFileNameWithoutExtension($browser)

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class FishbowlWin32 {
  [DllImport("user32.dll")]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")]
  public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
}
"@

Start-Process $browser "--app=$url --window-size=420,640"

# 게임 창이 뜰 때까지 대기 (최대 15초) 후 TOPMOST 고정
$HWND_TOPMOST = [IntPtr](-1)
$FLAGS = 0x0001 -bor 0x0002 -bor 0x0040   # NOSIZE | NOMOVE | SHOWWINDOW
for ($i = 0; $i -lt 38; $i++) {
  Start-Sleep -Milliseconds 400
  $p = Get-Process $procName -ErrorAction SilentlyContinue |
       Where-Object { $_.MainWindowTitle -like '*어항 속 고양이들*' } |
       Select-Object -First 1
  if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero) {
    [FishbowlWin32]::SetWindowPos($p.MainWindowHandle, $HWND_TOPMOST, 0, 0, 0, 0, $FLAGS) | Out-Null
    # 확인: WS_EX_TOPMOST(0x8) 플래그
    $ex = [FishbowlWin32]::GetWindowLong($p.MainWindowHandle, -20)
    if ($ex -band 0x8) { exit 0 }
  }
}
exit 0
