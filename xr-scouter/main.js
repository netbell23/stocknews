// ============================================================
// XR SCOUTER — 전투력 측정기 (Meta Ray-Ban Display 웹앱)
//  600×600 / 검정=투명(AR 오버레이) / 뉴럴밴드 D-pad=화살표키
//  카메라 가능 환경(폰·데스크톱): coco-ssd 실시간 사물인식 (CAM)
//  카메라 불가 환경(글라스): 시뮬레이션 스캔 (SIM)
// ============================================================
'use strict';

const W = 600, H = 600, CX = 300, CY = 300;
const canvas = document.getElementById('hud');
const ctx = canvas.getContext('2d');
const video = document.getElementById('cam');
const stage = document.getElementById('stage');

const state = {
  mode: 'SIM',            // 'CAM' | 'SIM'
  phase: 'BOOT',          // BOOT | IDLE | SCANNING | RESULT | CRACKED
  bootT: 0,
  targets: [],            // CAM 인식 결과 [{cls,score,x,y,w,h}]
  lockedIdx: 0,
  scan: null,             // {t0, dur, final, result, target}
  result: null,           // {name, catKo, color, power, grade, burst}
  resultUntil: 0,
  cracked: false,
  detStatus: '',          // 모델 로딩 상태 표기
  lastBeep: 0,
  time: 0,
};

// ── 오디오 (삐삐삐) ─────────────────────────────────────────
let actx = null;
function audio() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (actx && actx.state === 'suspended') actx.resume();
  return actx;
}
function beep(freq, dur = 0.05, vol = 0.15, type = 'square') {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
  o.connect(g); g.connect(a.destination);
  o.start(); o.stop(a.currentTime + dur);
}
function lockTone()  { beep(1200, 0.06, 0.18); setTimeout(() => beep(1600, 0.1, 0.18), 70); }
function alarmTone() {
  let n = 0;
  const iv = setInterval(() => { beep(n % 2 ? 620 : 880, 0.12, 0.22, 'sawtooth'); if (++n >= 8) clearInterval(iv); }, 140);
}
function crackTone() {
  const a = audio(); if (!a) return;
  const len = a.sampleRate * 0.3, buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(), g = a.createGain();
  g.gain.value = 0.25; src.buffer = buf; src.connect(g); g.connect(a.destination); src.start();
}

// ── 카메라 + 사물인식 (가능한 환경에서만) ───────────────────
let detModel = null, detBusy = false;
async function tryCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: 640, height: 640 }, audio: false,
    });
    video.srcObject = stream;
    video.style.display = 'block';
    state.mode = 'CAM';
    state.detStatus = '인식모델 로딩중...';
    await loadDetector();
  } catch (e) { /* 글라스/권한거부 → SIM 유지 */ }
}
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
}
async function loadDetector() {
  try {
    await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js');
    detModel = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
    state.detStatus = '';
    detectLoop();
  } catch (e) {
    state.detStatus = '모델 로딩 실패 — SIM 전환';
    state.mode = 'SIM';
    setTimeout(() => { state.detStatus = ''; }, 3000);
  }
}
async function detectLoop() {
  if (!detModel) return;
  if (!detBusy && video.readyState >= 2) {
    detBusy = true;
    try {
      const preds = await detModel.detect(video);
      const vw = video.videoWidth || 640, vh = video.videoHeight || 640;
      // object-fit:cover 기준 좌표 변환
      const scale = Math.max(W / vw, H / vh);
      const ox = (W - vw * scale) / 2, oy = (H - vh * scale) / 2;
      state.targets = preds
        .filter(p => p.score > 0.45 && POWER_DB[p.class])
        .map(p => ({
          cls: p.class, score: p.score,
          x: p.bbox[0] * scale + ox, y: p.bbox[1] * scale + oy,
          w: p.bbox[2] * scale, h: p.bbox[3] * scale,
        }));
      if (state.lockedIdx >= state.targets.length) state.lockedIdx = 0;
    } catch (e) {}
    detBusy = false;
  }
  setTimeout(detectLoop, 350);
}

// ── 스캔 (전투력 측정) ──────────────────────────────────────
function startScan() {
  if (state.phase === 'SCANNING') return;
  if (state.cracked) { // 재부팅
    state.cracked = false; state.phase = 'BOOT'; state.bootT = performance.now();
    state.result = null; beep(900, 0.08); return;
  }
  let cls, areaRatio, target = null;
  if (state.mode === 'CAM' && state.targets.length > 0) {
    target = state.targets[state.lockedIdx] || state.targets[0];
    cls = target.cls;
    areaRatio = (target.w * target.h) / (W * H);
  } else {
    cls = pickSimTarget();
    areaRatio = 0.02 + Math.random() * 0.25;
  }
  const r = computePower(cls, areaRatio);
  state.scan = {
    t0: performance.now(), dur: 2400,
    final: r.power,
    result: {
      name: r.info.ko, catKo: CAT_INFO[r.info.cat].ko,
      color: CAT_INFO[r.info.cat].color,
      power: r.power, grade: gradeOf(r.power), burst: r.burst,
    },
    target,
  };
  state.phase = 'SCANNING';
  state.lastBeep = 0;
  beep(700, 0.08, 0.18);
}
function finishScan() {
  const s = state.scan;
  state.result = s.result;
  state.phase = 'RESULT';
  state.resultUntil = performance.now() + 6000;
  if (s.final > 9000) {
    state.cracked = true; state.phase = 'CRACKED';
    alarmTone(); setTimeout(crackTone, 600);
  } else {
    lockTone();
  }
  state.scan = null;
}

// ── 입력 (뉴럴밴드 D-pad = 화살표키 / 탭 = Enter) ───────────
window.addEventListener('keydown', (e) => {
  audio();
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startScan(); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    if (state.targets.length > 1) {
      const d = e.key === 'ArrowRight' ? 1 : -1;
      state.lockedIdx = (state.lockedIdx + d + state.targets.length) % state.targets.length;
      beep(1000, 0.04, 0.12);
    }
  }
});
stage.addEventListener('click', () => { audio(); startScan(); });

// ── 렌더링 ──────────────────────────────────────────────────
const GREEN = '#00ff66', DIM = 'rgba(0,255,102,0.45)', RED = '#ff3344';

function drawText(txt, x, y, size, color, align = 'left', bold = false) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px "Consolas","Courier New",monospace`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(txt, x, y);
}
function corner(x, y, dx, dy, len, color) {
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
  ctx.moveTo(x + dx * len, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * len);
  ctx.stroke();
}
function bracket(x, y, w, h, color, lw = 2) {
  const len = Math.min(18, w / 3, h / 3);
  ctx.strokeStyle = color; ctx.lineWidth = lw;
  [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]
    .forEach(([cx2, cy2, sx, sy]) => {
      ctx.beginPath();
      ctx.moveTo(cx2 + sx * len, cy2); ctx.lineTo(cx2, cy2); ctx.lineTo(cx2, cy2 + sy * len);
      ctx.stroke();
    });
}

function render(now) {
  state.time = now;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); // 검정 = 투명

  if (state.phase === 'BOOT') { renderBoot(now); return; }

  // 프레임 코너
  corner(14, 14, 1, 1, 40, DIM); corner(W - 14, 14, -1, 1, 40, DIM);
  corner(14, H - 14, 1, -1, 40, DIM); corner(W - 14, H - 14, -1, -1, 40, DIM);

  // 상단 상태바
  drawText('SCOUTER v5.0', 30, 34, 14, GREEN, 'left', true);
  drawText(`MODE:${state.mode}`, W - 30, 34, 14, state.mode === 'CAM' ? GREEN : '#ffaa00', 'right', true);
  if (state.detStatus) drawText(state.detStatus, CX, 56, 12, '#ffaa00', 'center');

  // CAM: 인식된 대상 브래킷
  if (state.mode === 'CAM') {
    state.targets.forEach((t, i) => {
      const info = POWER_DB[t.cls];
      const col = i === state.lockedIdx ? CAT_INFO[info.cat].color : DIM;
      bracket(t.x, t.y, t.w, t.h, col, i === state.lockedIdx ? 3 : 1.5);
      if (i === state.lockedIdx) {
        drawText(`${info.ko} [${CAT_INFO[info.cat].ko}]`, t.x + t.w / 2, t.y - 12, 14, col, 'center', true);
      }
    });
    if (state.targets.length > 1) {
      drawText(`◀ ▶ 대상 전환 ${state.lockedIdx + 1}/${state.targets.length}`, CX, H - 62, 12, DIM, 'center');
    }
  }

  // 중앙 레티클
  const spin = now / 600;
  ctx.strokeStyle = state.phase === 'SCANNING' ? GREEN : DIM;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(CX, CY, 46, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(CX - 62, CY); ctx.lineTo(CX - 36, CY);
  ctx.moveTo(CX + 36, CY); ctx.lineTo(CX + 62, CY);
  ctx.moveTo(CX, CY - 62); ctx.lineTo(CX, CY - 36);
  ctx.moveTo(CX, CY + 36); ctx.lineTo(CX, CY + 62);
  ctx.stroke();
  if (state.phase === 'SCANNING') {
    ctx.beginPath(); ctx.arc(CX, CY, 56, spin, spin + Math.PI * 0.7); ctx.stroke();
    ctx.beginPath(); ctx.arc(CX, CY, 56, spin + Math.PI, spin + Math.PI * 1.7); ctx.stroke();
  }

  if (state.phase === 'SCANNING') renderScanning(now);
  else if ((state.phase === 'RESULT' || state.phase === 'CRACKED') && state.result) renderResult(now);
  else drawText('탭(Enter) = 전투력 측정', CX, H - 36, 15, DIM, 'center');

  if (state.cracked) renderCrack(now);
}

function renderBoot(now) {
  if (!state.bootT) state.bootT = now;
  const p = Math.min(1, (now - state.bootT) / 1500);
  drawText('SCOUTER SYSTEM', CX, 250, 24, GREEN, 'center', true);
  drawText('전투력 측정 시스템 기동중', CX, 290, 15, DIM, 'center');
  ctx.strokeStyle = DIM; ctx.strokeRect(180, 320, 240, 14);
  ctx.fillStyle = GREEN; ctx.fillRect(182, 322, 236 * p, 10);
  if (p >= 1) { state.phase = 'IDLE'; beep(1400, 0.1, 0.15); }
}

function renderScanning(now) {
  const s = state.scan;
  const p = Math.min(1, (now - s.t0) / s.dur);
  // 삐삐삐: 진행될수록 빨라지고 높아지는 비프
  const interval = 300 - 240 * p;
  if (now - state.lastBeep > interval) {
    state.lastBeep = now;
    beep(700 + 900 * p, 0.05, 0.15);
  }
  // 숫자 카운트업 (지수 이징 + 지터)
  const ease = 1 - Math.pow(2, -8 * p);
  let val = Math.round(s.final * ease * (0.9 + Math.random() * 0.2));
  if (p >= 1) { finishScan(); return; }
  drawText('측정중', CX, 396, 16, GREEN, 'center', true);
  drawText(String(val), CX, 448, 52, GREEN, 'center', true);
  // 스캔라인
  const sy = (now / 4) % H;
  ctx.fillStyle = 'rgba(0,255,102,0.12)'; ctx.fillRect(0, sy, W, 3);
}

function renderResult(now) {
  const r = state.result;
  const over = r.power > 9000;
  const col = over ? RED : r.color;
  const blink = over && Math.floor(now / 250) % 2 === 0;

  // 좌측 판독 패널
  drawText(`분류: ${r.catKo}`, 36, 120, 15, col, 'left', true);
  drawText(`대상: ${r.name}`, 36, 145, 15, col, 'left', true);
  drawText(`등급: ${r.grade}`, 36, 170, 15, col, 'left', true);
  if (r.burst && !over) drawText('⚠ 잠재력 폭주 감지!', 36, 195, 14, '#ffaa00', 'left', true);

  // 전투력 숫자
  drawText('전투력', CX, 396, 18, col, 'center', true);
  if (over) {
    if (!blink) drawText(String(r.power), CX, 452, 56, RED, 'center', true);
    drawText('전투력이... 9000이 넘잖아?!', CX, 508, 20, RED, 'center', true);
    drawText('측정 불가 — 탭(Enter)으로 재부팅', CX, 540, 13, '#ffaa00', 'center');
  } else {
    drawText(String(r.power), CX, 452, 56, col, 'center', true);
    if (!state.cracked && now > state.resultUntil) { state.result = null; state.phase = 'IDLE'; }
  }
}

function renderCrack(now) {
  // 스카우터 유리 균열
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.5;
  const seed = [[300, 300, 8], [180, 220, 5], [430, 380, 6]];
  seed.forEach(([sx, sy, n], k) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + k;
      ctx.beginPath(); ctx.moveTo(sx, sy);
      let x = sx, y = sy;
      for (let j = 0; j < 3; j++) {
        x += Math.cos(a + Math.sin(j * 7 + k * 3) * 0.5) * (30 + j * 25);
        y += Math.sin(a + Math.cos(j * 5 + k * 2) * 0.5) * (30 + j * 25);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
}

// ── 메인 루프 (숨김 탭 폴백 포함) ───────────────────────────
function loop() {
  render(performance.now());
  if (document.hidden) setTimeout(loop, 33);
  else requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) setTimeout(loop, 33); });

// ── 디버그 핸들 ─────────────────────────────────────────────
window.__scouter = {
  state,
  scan: startScan,
  // 특정 대상 강제 스캔 (테스트용): __scouter.forceScan('elephant', 0.4)
  forceScan(cls, areaRatio = 0.1) {
    const r = computePower(cls, areaRatio);
    state.scan = {
      t0: performance.now(), dur: 600, final: r.power,
      result: {
        name: r.info.ko, catKo: CAT_INFO[r.info.cat].ko,
        color: CAT_INFO[r.info.cat].color,
        power: r.power, grade: gradeOf(r.power), burst: r.burst,
      },
      target: null,
    };
    state.phase = 'SCANNING'; state.lastBeep = 0;
    return r;
  },
  compute: computePower,
};

// 시작
stage.focus();
state.bootT = performance.now();
tryCamera();
loop();
