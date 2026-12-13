import { CONFIG } from './config.js';

// =============================================================================
// editor.js — 문어 디펜스 맵(경로) 에디터.
// 경로 웨이포인트를 시각적으로 편집하고, localStorage 에 저장/적용하거나
// config.js 스니펫으로 내보낸다. 게임은 'octo_active_map' 을 우선 사용한다.
// =============================================================================

const A = CONFIG.arena;
const W = CONFIG.width;
const H = CONFIG.height;
const GRID = 20;
const HANDLE_R = 8;
const towerClear = CONFIG.build.pathClearance + CONFIG.build.towerRadius;

const cv = document.getElementById('cv');
cv.width = W;
cv.height = H;
const ctx = cv.getContext('2d');

// --- 상태: 절대 좌표(픽셀)로 편집, 내보낼 때 0~1 로 정규화 ---
const normToAbs = (p) => ({ x: A.x + p.x * A.w, y: A.y + p.y * A.h });
const absToNorm = (p) => ({ x: (p.x - A.x) / A.w, y: (p.y - A.y) / A.h });

let pts = CONFIG.path.map(normToAbs); // 시작값 = 기본 경로
let selected = -1;
let dragging = false;
let snap = true;
let creepT = 0; // 샘플 크리프 진행도(0~1 per segment 누적)

// ---------- 입력 좌표 변환 ----------
function evToCanvas(e) {
  const r = cv.getBoundingClientRect();
  const sx = cv.width / r.width;
  const sy = cv.height / r.height;
  let x = (e.clientX - r.left) * sx;
  let y = (e.clientY - r.top) * sy;
  if (snap) { x = Math.round(x / GRID) * GRID; y = Math.round(y / GRID) * GRID; }
  return { x, y };
}
function hitHandle(x, y) {
  for (let i = pts.length - 1; i >= 0; i--) {
    if (Math.hypot(pts[i].x - x, pts[i].y - y) <= HANDLE_R + 4) return i;
  }
  return -1;
}
function distToSeg(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((px - a.x) * dx + (py - a.y) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy)), t };
}

// ---------- 마우스 ----------
cv.addEventListener('mousedown', (e) => {
  const { x, y } = evToCanvas(e);
  const h = hitHandle(x, y);
  if (h >= 0) { selected = h; dragging = true; }
  else { pts.push({ x, y }); selected = pts.length - 1; dragging = true; } // 빈 곳 = 새 점(코어)
  refreshExport();
});
window.addEventListener('mousemove', (e) => {
  if (!dragging || selected < 0) return;
  const { x, y } = evToCanvas(e);
  pts[selected] = { x: Math.max(0, Math.min(W, x)), y: Math.max(0, Math.min(H, y)) };
  refreshExport();
});
window.addEventListener('mouseup', () => { dragging = false; });
cv.addEventListener('dblclick', (e) => {
  const { x, y } = evToCanvas(e);
  // 가장 가까운 세그먼트에 점 삽입
  let best = -1, bestD = 14;
  for (let i = 0; i < pts.length - 1; i++) {
    const { d } = distToSeg(x, y, pts[i], pts[i + 1]);
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best >= 0) { pts.splice(best + 1, 0, { x, y }); selected = best + 1; refreshExport(); }
});
window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && selected >= 0) {
    pts.splice(selected, 1); selected = -1; refreshExport(); e.preventDefault();
  }
});

// ---------- 렌더 ----------
function draw() {
  // 배경(바다)
  const grad = ctx.createLinearGradient(0, A.y, 0, A.y + A.h);
  grad.addColorStop(0, '#0d4a5a'); grad.addColorStop(1, '#041426');
  ctx.fillStyle = '#02101c'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = grad; ctx.fillRect(A.x, A.y, A.w, A.h);
  ctx.strokeStyle = '#1f6678'; ctx.lineWidth = 2; ctx.strokeRect(A.x, A.y, A.w, A.h);

  // 격자
  ctx.strokeStyle = 'rgba(90,130,160,0.12)'; ctx.lineWidth = 1;
  for (let gx = A.x; gx <= A.x + A.w; gx += GRID) { ctx.beginPath(); ctx.moveTo(gx, A.y); ctx.lineTo(gx, A.y + A.h); ctx.stroke(); }
  for (let gy = A.y; gy <= A.y + A.h; gy += GRID) { ctx.beginPath(); ctx.moveTo(A.x, gy); ctx.lineTo(A.x + A.w, gy); ctx.stroke(); }

  if (pts.length >= 2) {
    // 타워 금지 영역(경로 주변 클리어런스)
    ctx.strokeStyle = 'rgba(255,77,109,0.12)';
    ctx.lineWidth = towerClear * 2;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    strokePath();
    // 경로 트렌치
    ctx.strokeStyle = '#0a2a38'; ctx.lineWidth = 30; strokePath();
    ctx.strokeStyle = 'rgba(42,144,176,0.5)'; ctx.lineWidth = 3; strokePath();
    // 샘플 크리프
    drawSampleCreep();
  }

  // 웨이포인트 핸들
  pts.forEach((p, i) => {
    const isEntry = i === 0, isCore = i === pts.length - 1;
    ctx.beginPath(); ctx.arc(p.x, p.y, HANDLE_R, 0, Math.PI * 2);
    ctx.fillStyle = i === selected ? '#ffffff' : isEntry ? '#5cff8a' : isCore ? '#33d6ff' : '#ffcf4d';
    ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = i === selected ? '#ff3b5c' : '#0a1626'; ctx.stroke();
    ctx.fillStyle = '#dff'; ctx.font = '11px monospace'; ctx.textAlign = 'center';
    ctx.fillText(isEntry ? '진입' : isCore ? '코어' : String(i), p.x, p.y - 12);
  });
}
function strokePath() {
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}
function drawSampleCreep() {
  // 전체 경로 길이 기준으로 위치 계산
  const segLens = []; let total = 0;
  for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y); segLens.push(l); total += l; }
  if (total === 0) return;
  let d = (creepT % 1) * total;
  let x = pts[0].x, y = pts[0].y;
  for (let i = 0; i < segLens.length; i++) {
    if (d <= segLens[i]) { const t = segLens[i] === 0 ? 0 : d / segLens[i]; x = pts[i].x + (pts[i + 1].x - pts[i].x) * t; y = pts[i].y + (pts[i + 1].y - pts[i].y) * t; break; }
    d -= segLens[i];
  }
  ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fillStyle = '#ff8a5c'; ctx.fill();
  ctx.beginPath(); ctx.arc(x - 3, y - 3, 4, 0, Math.PI * 2); ctx.fillStyle = '#ffb38a'; ctx.fill();
}

function loop() { creepT += 0.0025; draw(); requestAnimationFrame(loop); }
loop();

// ---------- 내보내기 ----------
function normalizedPath() { return pts.map((p) => { const n = absToNorm(p); return { x: +n.x.toFixed(3), y: +n.y.toFixed(3) }; }); }
function refreshExport() {
  const np = normalizedPath();
  const lines = np.map((p) => `    { x: ${p.x}, y: ${p.y} },`).join('\n');
  document.getElementById('exportBox').value = `path: [\n${lines}\n  ],`;
}

// ---------- localStorage 맵 관리 ----------
const MAPS_KEY = 'octo_maps';
const ACTIVE_KEY = 'octo_active_map';
const ACTIVE_NAME_KEY = 'octo_active_map_name';
function getMaps() { try { return JSON.parse(localStorage.getItem(MAPS_KEY)) || {}; } catch (e) { return {}; } }
function setMaps(m) { localStorage.setItem(MAPS_KEY, JSON.stringify(m)); }
function activeName() { return localStorage.getItem(ACTIVE_NAME_KEY) || ''; }

function renderMapList() {
  const maps = getMaps();
  const ul = document.getElementById('mapList');
  const names = Object.keys(maps);
  const act = activeName();
  document.getElementById('activeInfo').textContent = act ? `현재 게임 적용 맵: ${act}` : '현재 게임 적용 맵: 기본(config)';
  if (names.length === 0) { ul.innerHTML = '<li class="muted">저장된 맵 없음</li>'; return; }
  ul.innerHTML = '';
  for (const nm of names) {
    const li = document.createElement('li');
    if (nm === act) li.classList.add('active');
    li.innerHTML = `<span class="nm">${nm}${nm === act ? ' <span class="tag">●적용중</span>' : ''}</span>`;
    const bLoad = btn('편집', 'small', () => { pts = maps[nm].map(normToAbs); selected = -1; refreshExport(); });
    const bApply = btn('적용', 'small primary', () => { localStorage.setItem(ACTIVE_KEY, JSON.stringify(maps[nm])); localStorage.setItem(ACTIVE_NAME_KEY, nm); renderMapList(); });
    const bDel = btn('✕', 'small danger', () => { const m = getMaps(); delete m[nm]; setMaps(m); if (activeName() === nm) { localStorage.removeItem(ACTIVE_KEY); localStorage.removeItem(ACTIVE_NAME_KEY); } renderMapList(); });
    li.append(bLoad, bApply, bDel);
    ul.appendChild(li);
  }
}
function btn(label, cls, fn) { const b = document.createElement('button'); b.textContent = label; b.className = cls; b.onclick = fn; return b; }

// ---------- 버튼 핸들러 ----------
document.getElementById('btnDelete').onclick = () => { if (selected >= 0) { pts.splice(selected, 1); selected = -1; refreshExport(); } };
document.getElementById('btnClear').onclick = () => { pts = []; selected = -1; refreshExport(); };
document.getElementById('btnLoadConfig').onclick = () => { pts = CONFIG.path.map(normToAbs); selected = -1; refreshExport(); };
document.getElementById('snap').onchange = (e) => { snap = e.target.checked; };

document.getElementById('btnSave').onclick = () => {
  const nm = (document.getElementById('mapName').value || '').trim();
  if (!nm) { alert('맵 이름을 입력하세요.'); return; }
  if (pts.length < 2) { alert('경로 점이 2개 이상이어야 합니다.'); return; }
  const maps = getMaps(); maps[nm] = normalizedPath(); setMaps(maps); renderMapList();
};
document.getElementById('btnUseDefault').onclick = () => {
  localStorage.removeItem(ACTIVE_KEY); localStorage.removeItem(ACTIVE_NAME_KEY); renderMapList();
};
document.getElementById('btnCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(document.getElementById('exportBox').value); flash('복사됨!'); } catch (e) { document.getElementById('exportBox').select(); }
};
document.getElementById('btnDownload').onclick = () => {
  const blob = new Blob([JSON.stringify(normalizedPath(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'map.json'; a.click();
};
document.getElementById('btnImport').onclick = () => {
  const raw = document.getElementById('importBox').value.trim();
  try {
    let arr;
    const jsonStart = raw.indexOf('[');
    arr = JSON.parse(raw.slice(jsonStart, raw.lastIndexOf(']') + 1));
    if (!Array.isArray(arr) || arr.length < 2) throw 0;
    pts = arr.map((p) => normToAbs({ x: +p.x, y: +p.y }));
    selected = -1; refreshExport(); flash('불러옴!');
  } catch (e) { alert('파싱 실패: JSON 배열 [{x,y},...] 형식인지 확인하세요.'); }
};

function flash(msg) {
  const el = document.getElementById('activeInfo'); const old = el.textContent;
  el.textContent = msg; el.style.color = '#7fffd0';
  setTimeout(() => { el.style.color = ''; renderMapList(); }, 1000);
}

refreshExport();
renderMapList();
