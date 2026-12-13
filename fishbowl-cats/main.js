// 어항 속 고양이들 — 투명 데스크탑 위젯 (Electron)
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('fs');
const path = require('path');

const posFile = () => path.join(app.getPath('userData'), 'winpos.json');
function loadPos() {
  try { return JSON.parse(fs.readFileSync(posFile(), 'utf8')); } catch (e) { return null; }
}
function savePos(win) {
  try {
    const [x, y] = win.getPosition();
    fs.writeFileSync(posFile(), JSON.stringify({ x, y }));
  } catch (e) {}
}

function createWindow() {
  const pos = loadPos();
  const win = new BrowserWindow({
    width: 460,
    height: 620,
    ...(pos ? { x: pos.x, y: pos.y } : {}),
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      backgroundThrottling: false, // 포커스 없어도 계속 헤엄치게
      nodeIntegration: true,       // 렌더러에서 ipcRenderer로 창 드래그
      contextIsolation: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setMenuBarVisibility(false);
  win.loadFile('index.html');

  // 어항 아무 데나 잡고 드래그 → 커서를 따라 창 이동
  let dragTimer = null, dragOff = null;
  ipcMain.on('bowl-drag-start', () => {
    const pt = screen.getCursorScreenPoint();
    const [wx, wy] = win.getPosition();
    dragOff = { x: pt.x - wx, y: pt.y - wy };
    clearInterval(dragTimer);
    dragTimer = setInterval(() => {
      const p = screen.getCursorScreenPoint();
      win.setPosition(p.x - dragOff.x, p.y - dragOff.y);
    }, 16);
  });
  ipcMain.on('bowl-drag-end', () => {
    clearInterval(dragTimer);
    dragTimer = null;
    savePos(win);
  });

  win.on('close', () => savePos(win));
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
