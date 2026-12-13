'use strict';
/* ═══════════════════════════════════════════════════════════
   어항 속 고양이들 v1.1 🫧💎
   바탕화면 어항에서 원화 속 고양이들을 돌보고,
   행복한 고양이가 잠결에 흘리는 '꿈눈물 보석'으로
   어항의 달빛 필터를 되살리는 힐링 컴패니언.
   (기획: DESIGN.md / 수치는 전부 BALANCE에서 조정)
   ═══════════════════════════════════════════════════════════ */

// ═══ 밸런스 — 모든 튜닝 수치는 여기서만 조정 ═══
const BALANCE = {
  // 스탯 감소 (시간당)
  hungerDrainHours: 6,     // 배고픔 100→0 시간
  happyDrainHours: 10,     // 행복 100→0 시간
  hungryPenaltyBelow: 30,  // 이 밑이면 행복 감소 가속
  hungryPenaltyMult: 2,
  sulkyBelow: 30,          // 시무룩 연출 기준 (수치 페널티 없음)
  offlineMinHunger: 5,     // 오프라인 최저 보장
  offlineMinHappy: 25,

  // 인터랙션
  petHappy: 2, petAff: 1, petCooldown: 1,
  feedCookies: 3, feedHunger: 14, feedAff: 1, feedCooldown: 8,

  // 거품 (별모래)
  bubbleWorth: 1, heartBubbleWorth: 2,
  bubbleIntervalMin: 1.3, bubbleIntervalMax: 2.6,
  coralBubbleMin: 0.8, coralBubbleMax: 1.8, // 산호 캣타워 보유 시
  rainbowChance: 0.05, rainbowMult: 5,      // 무지개 산호 보유 시

  // 수면
  sleep: { nightChance: 0.3, napChance: 0.05, durMin: 14, durMax: 26 },

  // 💎 꿈눈물 보석
  gem: {
    happyThreshold: 80,    // 좋은 꿈 최소 행복
    superThreshold: 90,    // 이 이상이면 확정 + 보너스 확률
    baseChance: 0.6,
    superBonusChance: 0.2, // 2개째 확률
    dailyCapPerCat: 2,     // 마리당 하루 상한
    napChanceMult: 0.3,    // 낮잠은 확률 30%만
    offlineBlockHours: 8,  // 이 이상 자리 비우면 밤새 꿈 판정 1회
    offlineMinHappy: 50,   // 오프라인 판정 최소 행복(떠날 때 기준)
    lanternSleepMult: 1.5, // 달빛 랜턴: 밤 수면 진입 확률 배율
  },

  // 데일리 퀘스트
  quests: { pet: 10, feed: 2, bubble: 30, rewardSand: 30, rewardGemAll: 1 },

  // 복귀 환영 버프
  returnBuff: { awayHours: 24, durHours: 12, petMult: 2 },

  // 성장
  levels: [
    { min: 0,  name: '아기냥', scale: 0.80 },
    { min: 12, name: '어린냥', scale: 0.95 },
    { min: 30, name: '어른냥', scale: 1.10 },
    { min: 60, name: '반짝냥', scale: 1.22 },
  ],
  expPerGem: 20,           // 반짝임 경험치 환산 (별모래 1 = 1)
  glowDivisor: 50,         // Lv = 1+√(exp/이 값)

  // 장식 효과
  decoRate: { shell_house: 0.3, glass_cave: 0.5, pearl_lamp: 0.7 }, // ✨/분
  hammockHappyPerMin: 1, hammockBelow: 70,
  offlinePassiveCapHours: 4,

  // 가격
  prices: {
    cats: { churu: 120, coco: 200, bubble: 300, kuku: 550, kkami: 900 },
    fish: 80,
    decos: { kelp_hammock: 50, coral_tower: 70, shell_house: 100, glass_cave: 150, pearl_lamp: 220 },
    gemDecos: { moon_lantern: 5, rainbow_coral: 10, pearl_swing: 20 },
  },
};

// ───── 유틸 ─────
const rand  = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp  = (a, b, t) => a + (b - a) * t;
const dist  = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
const pick  = arr => arr[Math.floor(Math.random() * arr.length)];
function hexToRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
function lerpColor(h1, h2, t) {
  const a = hexToRgb(h1), b = hexToRgb(h2);
  return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
}
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

// ═══ 도감 — 고양이는 전부 원화(assets/bg.png) 스프라이트 ═══
// sx/sy/sr: 원화 속 얼굴 크롭 (픽셀), tail: 꼬리·발 벡터 색
// sx/sy/rx/ry: 원화 속 고양이 '전신' 타원 크롭 (픽셀)
const CAT_DEFS = {
  mochi:  { name: '모찌냥', sx: 1060, sy: 295, rx: 105, ry: 105, icon: '🤍', desc: '하얗고 둥근 말랑이 리더' },
  churu:  { name: '츄르냥', sx: 1008, sy: 690, rx: 85,  ry: 88,  icon: '🧀', desc: '간식을 제일 좋아하는 치즈냥' },
  coco:   { name: '코코냥', sx: 515,  sy: 395, rx: 52,  ry: 48,  icon: '🍪', desc: '동굴에 사는 호기심 많은 막내' },
  bubble: { name: '버블냥', sx: 805,  sy: 470, rx: 118, ry: 112, icon: '🫧', desc: '실뭉치와 거품을 사랑하는 아기냥' },
  kuku:   { name: '쿠쿠냥', sx: 565,  sy: 195, rx: 140, ry: 95,  icon: '😴', desc: '잠이 제일 좋은 잠꾸러기 태비' },
  kkami:  { name: '까미냥', sx: 475,  sy: 640, rx: 95,  ry: 92,  icon: '🍩', desc: '도넛을 든 턱시도 신사' },
};
const FISH_DEF = { name: '토토피쉬', sx: 1146, sy: 733, sr: 40, icon: '🐟', desc: '소식을 전해주는 제일 친한 물고기' };
const DECO_DEFS = {
  kelp_hammock: { name: '해초 해먹',        desc: '말랑 해먹 — 행복이 천천히 차올라요', icon: '🌿' },
  coral_tower:  { name: '산호 캣타워',      desc: '알록달록 캣타워 — 거품이 더 자주 나요', icon: '🪸' },
  shell_house:  { name: '조개껍데기 하우스', desc: '진주가 반짝이는 조개집 (✨가 모여요)', icon: '🐚' },
  glass_cave:   { name: '유리굴',           desc: '몽글몽글 유리 동굴 (✨가 모여요)', icon: '🔮' },
  pearl_lamp:   { name: '진주 조명',        desc: '달빛 진주등 — 밤이 예뻐져요 (✨가 모여요)', icon: '💡' },
};
const GEM_DECO_DEFS = {
  moon_lantern:  { name: '달빛 랜턴',   desc: '밤 연출이 깊어지고 고양이가 더 잘 잠들어요', icon: '🏮' },
  rainbow_coral: { name: '무지개 산호', desc: '가끔 무지개 거품이 떠올라요 (✨×5)', icon: '🌈' },
  pearl_swing:   { name: '진주 그네',   desc: '새 쉼터 — 고양이가 그네를 타요', icon: '🪞' },
};

// ───── 대사 ─────
const LINES_NORMAL = ['뽀옹!', '둥실둥실~', '거품 잡기 놀이하자냥', '반짝이 발견이다냥!', '오늘도 평화롭다냥', '수염 인사할 사람~?', '오늘은 어디로 가볼까냥', '산호 마을 최고다냥'];
const LINES_HUNGRY = ['배고프다냥...', '별가루 쿠키 먹고싶다냥', '꼬르륵... 뽀옹...'];
const LINES_HAPPY  = ['행복하다냥~ 💕', '최고의 어항이다냥!', '골골골~', '오늘 밤 좋은 꿈 꿀 것 같다냥'];
const LINES_SULKY  = ['...시무룩', '조금 외로웠다냥', '어항이 흐릿하다냥...', '놀아줬으면 좋겠다냥'];
const LINES_PERCH  = ['여기 경치 최고다냥~', '높은 곳은 짜릿하다냥!', '어항이 다 보인다냥', '점프하면 신난다냥'];
const LINES_WALK   = ['모래가 보들보들하다냥', '산책 중이다냥~', '별모래 밟는 느낌 좋다냥', '타박타박~'];
const LINES_SWING  = ['그네 최고다냥~!', '흔들흔들 기분 좋다냥', '더 높이 굴러줘냥!'];
const GESTURE_LINES = { bounce: '뿅뿅!', stretch: '쭈-욱 늘어난다냥!', wiggle: '부르르~ 물 털기!', spin: '빙그르르~!' };
const SLEEP_SPOTS = ['구름다리 위', '통 지붕', '해초 사이', '조개집 앞', '별모래 밭', '유리굴 속'];

// ═══ 저장 (스키마 v2 + v1 마이그레이션) ═══
const SAVE_KEY = 'fishbowl-cats-v1'; // 키는 유지, 내부 version으로 구분
let state = null;
function defaultState() {
  return {
    version: 2,
    sand: 20, gems: 0,
    expSand: 20, expGems: 0,
    hunger: 80, happy: 80,
    cats: { mochi: { aff: 0, metAt: Date.now() } },
    fish: false,
    decos: {}, gemDecos: {},
    floorGems: 0,
    lastSeen: Date.now(), born: Date.now(),
    muted: false,
    daily: null, // ensureDaily()가 채움
    returnBuffUntil: 0,
    brief: { gems: 0, log: [] },
  };
}
function migrateV1(old) {
  const s = defaultState();
  s.sand = old.sparkles ?? 20;
  s.expSand = old.totalEarned ?? s.sand;
  s.hunger = old.hunger ?? 80;
  s.happy = old.happy ?? 80;
  s.fish = !!old.fish;
  s.decos = old.decos || {};
  s.lastSeen = old.lastSeen || Date.now();
  s.born = old.born || Date.now();
  s.muted = !!old.muted;
  const idMap = { mochi: 'mochi', churu: 'churu', bubble: 'bubble', tux: 'kkami' };
  s.cats = {};
  for (const [id, c] of Object.entries(old.cats || {})) {
    if (idMap[id]) s.cats[idMap[id]] = { aff: c.aff || 0, metAt: Date.now() };
    else if (id === 'pearl') s.sand += 600; // 은퇴한 진주냥은 별모래로 환급
  }
  if (!s.cats.mochi) s.cats.mochi = { aff: 0, metAt: Date.now() };
  return s;
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      state = data.version === 2 ? Object.assign(defaultState(), data) : migrateV1(data);
      return false;
    }
  } catch (e) {}
  state = defaultState();
  return true;
}
function save() {
  state.lastSeen = Date.now();
  state.floorGems = floorGems.length;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) {}
}
function ensureDaily() {
  const t = todayStr();
  if (!state.daily || state.daily.date !== t) {
    state.daily = { date: t, pet: 0, feed: 0, bubble: 0, claimed: {}, allClaimed: false, gemsByCat: {} };
  }
  return state.daily;
}

// ───── 캔버스 ─────
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ───── 배경 일러스트 + 스프라이트 ─────
const bgImg = new Image();
var bgReady = false;
bgImg.onload = () => { bgReady = true; buildSprites(); };
bgImg.onerror = () => { bgReady = false; };
bgImg.src = 'assets/bg.png';
const BG_C = { x: 795, y: 470, r: 430 }; // 원화 속 어항 내부 원

// 그림 속에서 숨쉬는 마을 친구들 (id 있는 고양이는 클릭 시 쓰다듬기와 연동)
const BG_ACTORS = [
  { id: 'kuku',  sx: 565,  sy: 210, r: 140, amp: 2.2, sp: 0.7,  kind: 'cat' },
  { id: 'mochi', sx: 1065, sy: 300, r: 120, amp: 3.0, sp: 1.05, kind: 'cat' },
  { id: 'bubble',sx: 810,  sy: 470, r: 115, amp: 3.4, sp: 1.25, kind: 'cat' },
  { id: 'kkami', sx: 480,  sy: 645, r: 105, amp: 2.4, sp: 0.9,  kind: 'cat' },
  { id: 'churu', sx: 1005, sy: 695, r: 95,  amp: 2.6, sp: 1.0,  kind: 'cat' },
  { id: 'coco',  sx: 512,  sy: 398, r: 58,  amp: 2.0, sp: 1.4,  kind: 'cat' },
  { sx: 850,  sy: 285, r: 32, amp: 4.5, sp: 1.8, kind: 'fish', dx: 8  },
  { sx: 628,  sy: 412, r: 34, amp: 4.0, sp: 1.5, kind: 'fish', dx: 10 },
  { sx: 1145, sy: 733, r: 36, amp: 3.5, sp: 1.2, kind: 'fish', dx: 9  },
];
let bgSprites = [];
const catSprites = {}; // id → 페더링된 얼굴 크롭 캔버스
let fishSprite = null;

function featherCrop(sx, sy, r, featherStart = 0.55) {
  const d = r * 2;
  const cv = document.createElement('canvas');
  cv.width = d; cv.height = d;
  const c2 = cv.getContext('2d');
  c2.drawImage(bgImg, sx - r, sy - r, d, d, 0, 0, d, d);
  const grad = c2.createRadialGradient(r, r, r * featherStart, r, r, r);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  c2.globalCompositeOperation = 'destination-in';
  c2.fillStyle = grad;
  c2.fillRect(0, 0, d, d);
  return cv;
}
function featherCropEllipse(sx, sy, rx, ry, featherStart = 0.62) {
  const cv = document.createElement('canvas');
  cv.width = rx * 2; cv.height = ry * 2;
  const c2 = cv.getContext('2d');
  c2.drawImage(bgImg, sx - rx, sy - ry, rx * 2, ry * 2, 0, 0, rx * 2, ry * 2);
  c2.globalCompositeOperation = 'destination-in';
  c2.save();
  c2.translate(rx, ry);
  c2.scale(1, ry / rx); // 원형 그라디언트 → 타원 페더
  const grad = c2.createRadialGradient(0, 0, rx * featherStart, 0, 0, rx);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  c2.fillStyle = grad;
  c2.fillRect(-rx, -rx * (rx / ry), rx * 2, rx * (rx / ry) * 2);
  c2.restore();
  return cv;
}
function buildSprites() {
  bgSprites = BG_ACTORS.map(a => ({ def: a, cv: featherCrop(a.sx, a.sy, a.r), phase: rand(0, 6.28), poke: 0 }));
  for (const [id, def] of Object.entries(CAT_DEFS)) catSprites[id] = featherCropEllipse(def.sx, def.sy, def.rx, def.ry);
  fishSprite = featherCrop(FISH_DEF.sx, FISH_DEF.sy, FISH_DEF.sr, 0.6);
}

// ───── 어항 지오메트리 ─────
const bowl = { bx: 0, by: 0, R: 0, waterY: 0, sandY: 0 };
function computeBowl() {
  bowl.bx = W / 2;
  bowl.by = H * 0.5;
  bowl.R = Math.min(W * 0.46, H * 0.40);
  bowl.waterY = bowl.by - bowl.R * (bgReady ? 0.70 : 0.52);
  bowl.sandY = bowl.by + bowl.R - Math.max(46, bowl.R * 0.28);
}
computeBowl();
const waterTop = () => bowl.waterY;
const sandTop  = () => bowl.sandY;
const OPEN = 0.55;
function bowlPath(inset = 0) {
  ctx.beginPath();
  ctx.arc(bowl.bx, bowl.by, bowl.R - inset, -Math.PI / 2 + OPEN, -Math.PI / 2 - OPEN + Math.PI * 2);
  ctx.closePath();
}
const chordHalf = y => {
  const dy = y - bowl.by;
  return Math.sqrt(Math.max(0, bowl.R * bowl.R - dy * dy));
};
const bxf = f => bowl.bx + f * bowl.R;
function clampToBowl(o, m) {
  const dx = o.x - bowl.bx, dy = o.y - bowl.by;
  const len = Math.hypot(dx, dy) || 1, max = bowl.R - m;
  if (len > max) { o.x = bowl.bx + dx / len * max; o.y = bowl.by + dy / len * max; }
  o.y = clamp(o.y, bowl.waterY + m * 0.7, bowl.sandY + 12);
}
function bgActorPos(a) {
  const k = bowl.R / BG_C.r;
  return { x: bowl.bx + (a.sx - BG_C.x) * k, y: bowl.by + (a.sy - BG_C.y) * k, r: a.r * k };
}

// ═══ 걷기 표면 — 원화 속 오브젝트 상판을 폴리라인으로 정의, 물리적으로 밟고 다님 ═══
const BG_PLATFORMS = [
  { pts: [[450, 275], [565, 268], [685, 265]] },                          // 버섯 지붕
  { pts: [[655, 505], [730, 532], [810, 546], [890, 530], [945, 502]] }, // 구름다리 상판 (가운데가 처짐)
  { pts: [[940, 410], [1060, 408], [1185, 412]] },                        // 나무 발판
  { pts: [[425, 562], [545, 555]] },                                      // 왼쪽 통 지붕
  { pts: [[945, 598], [1068, 590]] },                                     // 오른쪽 통 지붕
];
function platformsScreen() {
  if (!bgReady) return [];
  const k = bowl.R / BG_C.r;
  return BG_PLATFORMS.map(p => ({
    pts: p.pts.map(([sx, sy]) => [bowl.bx + (sx - BG_C.x) * k, bowl.by + (sy - BG_C.y) * k]),
  }));
}
function platSurfY(plat, x) { // x 위치의 표면 높이 (선분 보간)
  const pts = plat.pts;
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++)
    if (x <= pts[i + 1][0]) {
      const t = (x - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
      return lerp(pts[i][1], pts[i + 1][1], t);
    }
  return pts[pts.length - 1][1];
}
// c.plat: -9 = 물속, -2 = 모래바닥, 0+ = BG_PLATFORMS 인덱스
function groundY(c, x) {
  if (c.plat >= 0) {
    const ps = platformsScreen();
    if (ps[c.plat]) return platSurfY(ps[c.plat], x);
  }
  return sandTop() - 2;
}
function groundBounds(c) {
  if (c.plat >= 0) {
    const ps = platformsScreen();
    if (ps[c.plat]) {
      const pts = ps[c.plat].pts;
      return [pts[0][0] + 12, pts[pts.length - 1][0] - 12];
    }
  }
  const chw = chordHalf(sandTop() - 14) - 48;
  return [bowl.bx - chw, bowl.bx + chw];
}
// 스프라이트 중심 → 발끝 거리 (전신 크롭 하단, 페더 여백 감안)
const CAT_DISP_H = 84; // 기본 표시 높이(px), 레벨 스케일 곱해짐
function feetOff(c) { return CAT_DISP_H * catLevel(c).scale * 0.5 * 0.84; }
const swingPos = () => ({ x: bxf(-0.38), y: waterTop() + 95 });

// ───── 사운드 ─────
let AC = null;
function tone(freq, endFreq, dur, type = 'sine', vol = 0.12, delay = 0) {
  if (state.muted) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = AC.currentTime + delay;
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 30), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(AC.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  } catch (e) {}
}
const sndPop   = () => tone(520, 160, 0.12);
const sndPet   = () => { tone(660, 660, 0.08, 'sine', 0.08); tone(880, 880, 0.1, 'sine', 0.08, 0.07); };
const sndEat   = () => tone(300, 220, 0.09, 'square', 0.05);
const sndBuy   = () => { tone(520, 1040, 0.18, 'sine', 0.1); tone(780, 1560, 0.22, 'sine', 0.07, 0.05); };
const sndLevel = () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.14, 'sine', 0.1, i * 0.09)); };
const sndGem   = () => { [880, 1175, 1760].forEach((f, i) => tone(f, f, 0.22, 'sine', 0.09, i * 0.08)); };

// ───── 엔티티 ─────
let cats = [], fish = null;
let bubbles = [], cookies = [], parts = [], texts = [], ambient = [];
let tears = [], floorGems = [];
let bubbleTimer = 1, feedCd = 0, passiveAcc = 0;
let floorGemsToSpawn = 0;

function makeCat(id) {
  return {
    id, def: CAT_DEFS[id],
    x: bxf(rand(-0.5, 0.5)), y: rand(waterTop() + 60, sandTop() - 40),
    tx: 0, ty: 0, dir: Math.random() < 0.5 ? 1 : -1,
    phase: rand(0, 6.28), state: 'idle', st: rand(1, 3),
    squint: 0, petCd: 0,
    speech: null, speechT: rand(3, 9), cookie: null, heartT: rand(6, 14),
    next: null, walkPhase: 0, walkDir: 1, jump: null, gesture: null,
    plat: -9, platTarget: -1, sitT: 0, sleepGround: false,
    dream: null, // {left, t} 잠결 눈물 예약
  };
}
function catLevel(c) {
  const aff = state.cats[c.id].aff;
  let lv = BALANCE.levels[0];
  for (const l of BALANCE.levels) if (aff >= l.min) lv = l;
  return lv;
}
function makeFish() {
  return { x: W / 2, y: H / 2, tx: W / 2, ty: H / 2, dir: 1, phase: 0, st: 0, speed: 80 };
}
function spawnEntities() {
  cats = Object.keys(state.cats).filter(id => CAT_DEFS[id]).map(makeCat);
  fish = state.fish ? makeFish() : null;
  floorGemsToSpawn = state.floorGems || 0;
}

// ───── 파티클 ─────
function addPart(p) { parts.push(Object.assign({ life: 1, maxLife: 1, vx: 0, vy: 0 }, p)); }
function burstHearts(x, y, n = 4) {
  for (let i = 0; i < n; i++)
    addPart({ type: 'heart', x: x + rand(-14, 14), y: y + rand(-10, 4), vy: -rand(22, 42), vx: rand(-8, 8), maxLife: rand(0.9, 1.5), life: 1.2, size: rand(6, 10) });
}
function burstRing(x, y, color = 'rgba(255,255,255,.8)') {
  addPart({ type: 'ring', x, y, maxLife: 0.4, life: 0.4, size: 6, color });
}
function burstCrumbs(x, y) {
  for (let i = 0; i < 6; i++)
    addPart({ type: 'crumb', x, y, vx: rand(-30, 30), vy: rand(-40, 10), maxLife: 0.8, life: 0.8, size: rand(1.5, 3) });
}
function burstStars(x, y, n = 8) {
  for (let i = 0; i < n; i++)
    addPart({ type: 'star', x: x + rand(-18, 18), y: y + rand(-18, 18), vy: -rand(10, 30), vx: rand(-15, 15), maxLife: rand(0.8, 1.4), life: 1.1, size: rand(2, 4) });
}
function addText(x, y, str) { texts.push({ x, y, str, t: 1.2 }); }

// ───── 거품 ─────
function spawnBubble(x, y, type = 'norm') {
  const r = type === 'heart' ? rand(8, 11) : type === 'rainbow' ? rand(9, 13) : rand(5, 12);
  bubbles.push({ x, y, r, type, phase: rand(0, 6.28), vy: 13 + r * 1.1 });
}
function popBubble(b, byPlayer) {
  b.dead = true;
  let worth = b.type === 'heart' ? BALANCE.heartBubbleWorth
            : b.type === 'rainbow' ? BALANCE.bubbleWorth * BALANCE.rainbowMult
            : BALANCE.bubbleWorth;
  if (byPlayer) {
    state.sand += worth; state.expSand += worth;
    addText(b.x, b.y - 6, `+${worth}✨`);
    sndPop();
    const d = ensureDaily();
    if (d.bubble < BALANCE.quests.bubble) { d.bubble++; checkQuests(); }
  }
  burstRing(b.x, b.y, b.type === 'heart' ? 'rgba(255,150,190,.9)' : b.type === 'rainbow' ? 'rgba(255,220,120,.95)' : 'rgba(255,255,255,.85)');
}

// ───── 밤낮 / 반짝임 ─────
function nightFactor() {
  const d = new Date(); const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 20 || h < 6) return 1;
  if (h >= 18) return (h - 18) / 2;
  if (h < 8)  return 1 - (h - 6) / 2;
  return 0;
}
function glowExp() { return state.expSand + state.expGems * BALANCE.expPerGem; }
function glowLv() { return 1 + Math.floor(Math.sqrt(glowExp() / BALANCE.glowDivisor)); }

// ═══ 오프라인 경과 + 아침 브리핑 ═══
function applyOffline(sec) {
  const happyAtLeave = state.happy;
  state.hunger = clamp(state.hunger - sec * 100 / (BALANCE.hungerDrainHours * 3600), BALANCE.offlineMinHunger, 100);
  state.happy  = clamp(state.happy  - sec * 100 / (BALANCE.happyDrainHours * 3600),  BALANCE.offlineMinHappy, 100);

  // 장식 패시브 ✨
  const capped = Math.min(sec, BALANCE.offlinePassiveCapHours * 3600);
  let rate = 0;
  for (const k in BALANCE.decoRate) if (state.decos[k]) rate += BALANCE.decoRate[k];
  if (rate > 0) {
    const earn = Math.floor(capped / 60 * rate);
    if (earn > 0) { state.sand += earn; state.expSand += earn; }
  }

  // 밤새 꿈눈물 판정 (기획 §5-2: 오프라인 보석은 아침 선물로 이월)
  const g = BALANCE.gem;
  if (sec >= g.offlineBlockHours * 3600 && happyAtLeave >= g.offlineMinHappy) {
    const d = ensureDaily();
    for (const id of Object.keys(state.cats)) {
      if (!CAT_DEFS[id]) continue;
      const got = d.gemsByCat[id] || 0;
      if (got >= g.dailyCapPerCat) continue;
      if (Math.random() < g.baseChance) {
        d.gemsByCat[id] = got + 1;
        state.gems += 1; state.expGems += 1;
        state.brief.gems += 1;
        state.brief.log.push(`💎 ${CAT_DEFS[id].name}이(가) 좋은 꿈을 꾸며 눈물을 흘렸어요`);
      } else {
        state.brief.log.push(`😴 ${CAT_DEFS[id].name}은(는) ${pick(SLEEP_SPOTS)}에서 잤어요`);
      }
    }
  }

  // 복귀 환영 버프
  if (sec >= BALANCE.returnBuff.awayHours * 3600) {
    state.returnBuffUntil = Date.now() + BALANCE.returnBuff.durHours * 3600 * 1000;
    state.brief.log.push('💗 오랜만이라 반가워요! 당분간 쓰다듬기 효과 2배');
  }

  if (sec > 1800 && !state.brief.log.length) {
    toast(`🫧 다녀오셨다냥! (${(sec / 3600).toFixed(1)}시간 만이에요)`);
  }
}

// ═══ 시뮬레이션 ═══
function updateSim(dt) {
  ensureDaily();
  state.hunger = clamp(state.hunger - dt * 100 / (BALANCE.hungerDrainHours * 3600), 0, 100);
  let hd = dt * 100 / (BALANCE.happyDrainHours * 3600);
  if (state.hunger < BALANCE.hungryPenaltyBelow) hd *= BALANCE.hungryPenaltyMult;
  state.happy = clamp(state.happy - hd, 0, 100);
  if (state.decos.kelp_hammock && state.happy < BALANCE.hammockBelow)
    state.happy = clamp(state.happy + dt * BALANCE.hammockHappyPerMin / 60, 0, 100);

  let rate = 0;
  for (const k in BALANCE.decoRate) if (state.decos[k]) rate += BALANCE.decoRate[k];
  if (rate > 0) {
    passiveAcc += dt / 60 * rate;
    if (passiveAcc >= 1) {
      const g = Math.floor(passiveAcc); passiveAcc -= g;
      state.sand += g; state.expSand += g;
    }
  }

  bubbleTimer -= dt;
  if (bubbleTimer <= 0) {
    bubbleTimer = state.decos.coral_tower ? rand(BALANCE.coralBubbleMin, BALANCE.coralBubbleMax) : rand(BALANCE.bubbleIntervalMin, BALANCE.bubbleIntervalMax);
    let x = bxf(rand(-0.65, 0.65)), y = sandTop() - 4;
    if (state.decos.coral_tower && Math.random() < 0.35) { x = bxf(0.55) + rand(-14, 14); y = sandTop() - 46; }
    let type = 'norm';
    if (state.gemDecos.rainbow_coral && Math.random() < BALANCE.rainbowChance) type = 'rainbow';
    spawnBubble(x, y, type);
  }

  feedCd = Math.max(0, feedCd - dt);
}

// ═══ 고양이 AI ═══
function chooseNext(c, nf) {
  const lanternMult = state.gemDecos.moon_lantern ? BALANCE.gem.lanternSleepMult : 1;
  if (nf > 0.7 && Math.random() < BALANCE.sleep.nightChance * lanternMult) { startSleep(c, true, false); return; }
  if (nf <= 0.7 && Math.random() < BALANCE.sleep.napChance) { startSleep(c, false, false); return; }
  const ps = platformsScreen();
  const r = Math.random();
  if (r < 0.2) { // 자유 헤엄
    c.state = 'swim'; c.next = null;
    c.tx = bxf(rand(-0.7, 0.7)); c.ty = rand(waterTop() + 50, sandTop() - 30);
  } else if (r < 0.42) { // 모래밭으로 내려가 걷기
    c.state = 'swim'; c.next = 'landSand';
    const chw = chordHalf(sandTop() - 14) - 50;
    c.tx = bowl.bx + rand(-chw, chw); c.ty = sandTop() - 40;
  } else if (r < 0.72 && ps.length) { // 오브젝트 위로 올라가 밟고 다니기
    c.platTarget = Math.floor(rand(0, ps.length));
    const plat = ps[c.platTarget];
    const [x0, x1] = [plat.pts[0][0] + 16, plat.pts[plat.pts.length - 1][0] - 16];
    const tx = rand(x0, x1);
    c.state = 'swim'; c.next = 'landPlat';
    c.tx = tx;
    c.ty = Math.max(waterTop() + 45, platSurfY(plat, tx) - 75);
  } else if (r < 0.8 && state.gemDecos.pearl_swing && !cats.some(o => o !== c && o.state === 'swing')) {
    const sp = swingPos();
    c.state = 'swim'; c.next = 'landSwing';
    c.tx = sp.x + 40; c.ty = sp.y + 20;
  } else if (r < 0.92) {
    startGesture(c);
    c.state = 'idle'; c.st = rand(2.5, 4);
  } else {
    c.state = 'swim'; c.next = null;
    c.tx = bxf(rand(-0.7, 0.7)); c.ty = rand(waterTop() + 50, sandTop() - 30);
  }
}

function startWalk(c) {
  c.state = 'walk';
  c.st = rand(4, 9);
  c.walkDir = Math.random() < 0.5 ? 1 : -1;
}

// 플랫폼 끝에서: 이웃 발판으로 폴짝 건너뛰거나, 다이빙하거나, 돌아서기
function hopFrom(c) {
  const ps = platformsScreen();
  const footY = c.y + feetOff(c);
  let best = null, bd = 1e9;
  for (let i = 0; i < ps.length; i++) {
    if (i === c.plat) continue;
    const pts = ps[i].pts;
    for (const end of [pts[0], pts[pts.length - 1]]) {
      const d = dist(c.x, footY, end[0], end[1]);
      if (d < 130 && d < bd) { bd = d; best = { i, x: end[0] + (end === pts[0] ? 18 : -18) }; }
    }
  }
  if (best) {
    const plat = ps[best.i];
    c.plat = best.i;
    startJump(c, best.x, platSurfY(plat, best.x) - feetOff(c), { type: 'ground' });
  } else if (Math.random() < 0.5) { // 물속으로 다이빙
    const sgn = c.x > bowl.bx ? -1 : 1;
    c.plat = -9;
    startJump(c, c.x + sgn * rand(60, 110), Math.min(c.y + rand(70, 130), sandTop() - 30), { type: 'splash' });
  } else c.walkDir *= -1;
}

function startSleep(c, isNight, onGround) {
  c.state = 'sleep';
  c.sleepGround = !!onGround;
  c.st = rand(BALANCE.sleep.durMin, BALANCE.sleep.durMax);
  c.speech = { text: 'zzZ...', t: 2 };
  // 💎 좋은 꿈 판정 (기획 §5-2)
  const g = BALANCE.gem;
  const d = ensureDaily();
  const got = d.gemsByCat[c.id] || 0;
  const allowed = g.dailyCapPerCat - got;
  if (allowed <= 0 || state.happy < g.happyThreshold) return;
  let chance = state.happy >= g.superThreshold ? 1 : g.baseChance;
  if (!isNight) chance *= g.napChanceMult;
  if (Math.random() < chance) {
    let n = 1;
    if (state.happy >= g.superThreshold && allowed >= 2 && Math.random() < g.superBonusChance) n = 2;
    d.gemsByCat[c.id] = got + n;
    c.dream = { left: n, t: rand(4, 7) };
  }
}
function cancelDream(c) { // 잠 깨면 남은 눈물은 없던 일로 (상한 반환)
  if (c.dream && c.dream.left > 0) {
    const d = ensureDaily();
    d.gemsByCat[c.id] = Math.max(0, (d.gemsByCat[c.id] || 0) - c.dream.left);
  }
  c.dream = null;
}

function startGesture(c, type) {
  const g = type || pick(['bounce', 'stretch', 'wiggle', 'spin']);
  c.gesture = { type: g, t: 0, dur: g === 'stretch' ? 1.4 : g === 'spin' ? 1.2 : rand(1.4, 2.2) };
  if (Math.random() < 0.5) c.speech = { text: GESTURE_LINES[g], t: 2.2 };
}
function startJump(c, ex, ey, land) {
  c.state = 'jump';
  c.gesture = null;
  c.jump = { sx: c.x, sy: c.y, ex, ey, t: 0, dur: rand(0.6, 0.8), h: rand(36, 60), land };
  c.dir = ex > c.x ? 1 : -1;
}

function updateCats(dt) {
  const nf = nightFactor();
  for (const c of cats) {
    c.phase += dt;
    c.petCd = Math.max(0, c.petCd - dt);
    c.squint = Math.max(0, c.squint - dt);
    if (c.gesture) { c.gesture.t += dt; if (c.gesture.t >= c.gesture.dur) c.gesture = null; }

    if (c.state === 'idle') {
      c.st -= dt;
      c.x += Math.sin(c.phase * 0.7) * 3 * dt;
      if (c.st <= 0) chooseNext(c, nf);
    } else if (c.state === 'swim') {
      const d = dist(c.x, c.y, c.tx, c.ty);
      if (d < 8) {
        if (c.next === 'landSand') { c.plat = -2; startWalk(c); }
        else if (c.next === 'landPlat') {
          const ps = platformsScreen();
          const plat = ps[c.platTarget];
          if (plat) {
            c.plat = c.platTarget;
            const lx = clamp(c.x, plat.pts[0][0] + 14, plat.pts[plat.pts.length - 1][0] - 14);
            startJump(c, lx, platSurfY(plat, lx) - feetOff(c), { type: 'ground' });
          } else { c.state = 'idle'; c.st = 2; }
        }
        else if (c.next === 'landSwing') {
          const sp = swingPos();
          startJump(c, sp.x, sp.y - feetOff(c), { type: 'swing' });
        }
        else { c.state = 'idle'; c.st = rand(2, 5); }
        c.next = null;
      } else {
        const sp = 26;
        c.x += (c.tx - c.x) / d * sp * dt;
        c.y += (c.ty - c.y) / d * sp * dt;
        if (Math.abs(c.tx - c.x) > 4) c.dir = c.tx > c.x ? 1 : -1;
      }
    } else if (c.state === 'walk') {
      // 표면(모래·다리·지붕)을 밟고 총총
      c.walkPhase += dt * 7;
      c.x += c.walkDir * 26 * dt;
      c.dir = c.walkDir;
      const gy = groundY(c, c.x) - feetOff(c);
      c.y += (gy - c.y) * Math.min(1, dt * 10);
      const [minX, maxX] = groundBounds(c);
      let atEnd = false;
      if (c.x >= maxX) { c.x = maxX; atEnd = true; }
      if (c.x <= minX) { c.x = minX; atEnd = true; }
      if (atEnd) {
        if (c.plat >= 0 && Math.random() < 0.6) hopFrom(c);
        else c.walkDir *= -1;
      }
      if (c.state === 'walk') { // hopFrom이 상태를 바꿨을 수 있음
        c.st -= dt;
        if (c.st <= 0) {
          const r2 = Math.random();
          if (r2 < 0.45) { c.state = 'sit'; c.sitT = rand(5, 12); if (Math.random() < 0.4) startGesture(c); }
          else if (r2 < 0.7) { c.st = rand(3, 7); if (Math.random() < 0.5) c.walkDir *= -1; }
          else { c.plat = -9; c.state = 'idle'; c.st = rand(1, 3); } // 둥실 물속으로
        }
      }
    } else if (c.state === 'sit') {
      const gy = groundY(c, c.x) - feetOff(c);
      c.y += (gy - c.y) * Math.min(1, dt * 10);
      if (!c.gesture && Math.random() < dt * 0.1) startGesture(c);
      c.sitT -= dt;
      if (nf > 0.7 && Math.random() < dt * 0.05) startSleep(c, true, true); // 발판 위에서 잠들기
      else if (c.sitT <= 0) {
        if (Math.random() < 0.6) startWalk(c);
        else if (c.plat >= 0) hopFrom(c);
        else { c.plat = -9; c.state = 'idle'; c.st = 2; }
      }
    } else if (c.state === 'swing') {
      const sp = swingPos();
      const sway = Math.sin(c.phase * 1.6) * 12;
      c.x = sp.x + sway;
      c.y = sp.y - feetOff(c) + Math.abs(sway) * 0.06;
      c.dir = sway > 0 ? 1 : -1;
      if (!c.gesture && Math.random() < dt * 0.08) startGesture(c);
      c.sitT -= dt;
      if (c.sitT <= 0) {
        c.plat = -9;
        startJump(c, c.x + rand(-80, 80), Math.min(c.y + rand(70, 120), sandTop() - 30), { type: 'splash' });
      }
    } else if (c.state === 'jump') {
      const j = c.jump;
      j.t += dt;
      const p = Math.min(1, j.t / j.dur);
      c.x = lerp(j.sx, j.ex, p);
      c.y = lerp(j.sy, j.ey, p) - Math.sin(Math.PI * p) * j.h;
      if (p >= 1) {
        c.x = j.ex; c.y = j.ey; c.jump = null;
        if (j.land.type === 'ground') {
          startWalk(c); c.st = rand(2, 6);
          burstRing(c.x, c.y + feetOff(c) - 6, 'rgba(255,255,255,.5)');
          if (Math.random() < 0.4) c.speech = { text: pick(LINES_PERCH), t: 2.4 };
        } else if (j.land.type === 'swing') {
          c.state = 'swing'; c.sitT = rand(10, 20);
          if (Math.random() < 0.5) c.speech = { text: pick(LINES_SWING), t: 2.4 };
        } else { // 첨벙!
          c.state = 'idle'; c.st = rand(1.5, 3.5); c.plat = -9;
          burstRing(c.x, c.y, 'rgba(220,240,255,.8)');
          for (let i = 0; i < 6; i++)
            addPart({ type: 'splash', x: c.x + rand(-14, 14), y: c.y + rand(-4, 8), vx: rand(-22, 22), vy: -rand(20, 55), maxLife: rand(0.5, 0.9), life: 0.7, size: rand(1.5, 3) });
        }
      }
    } else if (c.state === 'chase') {
      const k = c.cookie;
      if (!k || k.dead) { c.state = 'idle'; c.st = 1; c.cookie = null; }
      else {
        const d = dist(c.x, c.y, k.x, k.y);
        if (d < 22) {
          k.dead = true; c.cookie = null; c.state = 'idle'; c.st = rand(2, 4);
          state.hunger = clamp(state.hunger + BALANCE.feedHunger, 0, 100);
          gainAff(c, BALANCE.feedAff);
          burstCrumbs(k.x, k.y); sndEat();
          c.speech = { text: pick(['냠냠 맛있다냥!', '별가루 최고다냥!', '고맙다냥~']), t: 2.2 };
        } else {
          const sp = 75;
          c.x += (k.x - c.x) / d * sp * dt;
          c.y += (k.y - c.y) / d * sp * dt;
          c.dir = k.x > c.x ? 1 : -1;
        }
      }
    } else if (c.state === 'sleep') {
      c.st -= dt;
      if (c.sleepGround) { // 발판/모래 위 식빵 자세 유지
        const gy = groundY(c, c.x) - feetOff(c);
        c.y += (gy - c.y) * Math.min(1, dt * 8);
      }
      if (Math.random() < dt * 0.5) addPart({ type: 'zzz', x: c.x + 18, y: c.y - 26, vy: -14, maxLife: 1.6, life: 1.6, size: 10 });
      // 💎 잠결 눈물 → 보석
      if (c.dream) {
        c.dream.t -= dt;
        if (c.dream.t <= 0 && c.dream.left > 0) {
          tears.push({ x: c.x + 8, y: c.y - 2, vy: 22, phase: rand(0, 6.28) });
          burstStars(c.x + 8, c.y - 4, 3);
          c.dream.left--;
          c.dream.t = rand(3.5, 6);
          if (c.dream.left <= 0) c.dream = null;
        }
      }
      if (c.st <= 0 || (nf < 0.5 && c.st < BALANCE.sleep.durMin * 0.3)) {
        cancelDream(c);
        if (c.sleepGround) { c.state = 'sit'; c.sitT = rand(3, 6); }
        else { c.state = 'idle'; c.st = 1; }
        c.sleepGround = false;
      }
    }

    // 물속 상태만 어항 원형 경계로 제한 (지면 위에서는 표면이 위치를 결정)
    if (c.state === 'idle' || c.state === 'swim' || c.state === 'chase' || (c.state === 'sleep' && !c.sleepGround))
      clampToBowl(c, 42);

    // 혼잣말 (상황·기분별)
    if (c.state !== 'sleep') {
      c.speechT -= dt;
      if (c.speechT <= 0) {
        c.speechT = rand(8, 18);
        let pool = LINES_NORMAL;
        if (state.hunger < 35) pool = LINES_HUNGRY;
        else if (state.happy < BALANCE.sulkyBelow) pool = LINES_SULKY;
        else if (c.state === 'swing') pool = LINES_SWING;
        else if ((c.state === 'sit' || c.state === 'walk') && c.plat >= 0) pool = LINES_PERCH;
        else if (c.state === 'walk' || c.state === 'sit') pool = LINES_WALK;
        else if (state.happy > 75 && Math.random() < 0.5) pool = LINES_HAPPY;
        c.speech = { text: pick(pool), t: 2.6 };
      }
    }
    if (c.speech) { c.speech.t -= dt; if (c.speech.t <= 0) c.speech = null; }

    // 행복하면 하트 거품
    c.heartT -= dt;
    if (c.heartT <= 0) {
      c.heartT = rand(10, 20);
      if (state.happy > 65 && c.state !== 'sleep') spawnBubble(c.x + rand(-8, 8), c.y - 20, 'heart');
    }
  }

  // 쿠키 추적 배정
  for (const k of cookies) {
    if (k.dead || k.owner) continue;
    let best = null, bd = 1e9;
    for (const c of cats) {
      if (c.state === 'chase' || c.state === 'sleep' || c.state === 'jump') continue;
      const d = dist(c.x, c.y, k.x, k.y);
      if (d < bd) { bd = d; best = c; }
    }
    if (best && state.hunger < 99) {
      k.owner = best; best.cookie = k; best.state = 'chase';
      best.plat = -9; best.next = null; best.gesture = null; best.sleepGround = false;
    }
  }
}

function gainAff(c, n) {
  const before = catLevel(c).name;
  state.cats[c.id].aff += n;
  const after = catLevel(c);
  if (after.name !== before) {
    toast(`🎉 ${c.def.name}이(가) ${after.name}으로 자랐어요! 💎+1`);
    state.gems += 1; state.expGems += 1; // 레벨업 보상 (기획 §5-3)
    sndLevel();
    burstStars(c.x, c.y, 10);
  }
}

// 쓰다듬기 (chibi·원화 클릭 공통)
function petCat(c, px, py) {
  if (c.petCd > 0) return true;
  c.petCd = BALANCE.petCooldown;
  c.squint = 1.3;
  const mult = Date.now() < state.returnBuffUntil ? BALANCE.returnBuff.petMult : 1;
  state.happy = clamp(state.happy + BALANCE.petHappy * mult, 0, 100);
  gainAff(c, BALANCE.petAff);
  burstHearts(px, py - 16);
  sndPet();
  if (c.state === 'sleep') {
    cancelDream(c);
    if (c.sleepGround) { c.state = 'sit'; c.sitT = rand(3, 6); }
    else { c.state = 'idle'; c.st = 1; }
    c.sleepGround = false;
    c.speech = { text: '뽀냐...? 잘 잤다냥', t: 2 };
  }
  else if (Math.random() < 0.35) c.speech = { text: pick(['골골골~ 💕', '기분 좋다냥', '뽀옹~!']), t: 2 };
  const d = ensureDaily();
  if (d.pet < BALANCE.quests.pet) { d.pet++; checkQuests(); }
  saveSoon();
  return true;
}

function updateFish(dt) {
  if (!fish) return;
  fish.phase += dt;
  const d = dist(fish.x, fish.y, fish.tx, fish.ty);
  if (d < 12 || fish.st <= 0) {
    fish.tx = bxf(rand(-0.75, 0.75)); fish.ty = rand(waterTop() + 40, sandTop() - 20);
    fish.st = rand(2, 5); fish.speed = Math.random() < 0.25 ? 160 : 80;
  }
  fish.st -= dt;
  if (d > 1) {
    fish.x += (fish.tx - fish.x) / d * fish.speed * dt;
    fish.y += (fish.ty - fish.y) / d * fish.speed * dt;
    if (Math.abs(fish.tx - fish.x) > 3) fish.dir = fish.tx > fish.x ? 1 : -1;
  }
  clampToBowl(fish, 24);
}

function updateWorld(dt) {
  for (const b of bubbles) {
    b.phase += dt;
    b.y -= b.vy * dt;
    b.x += Math.sin(b.phase * 2.2) * 8 * dt;
    if (b.y < waterTop() + b.r + 4) popBubble(b, false);
  }
  bubbles = bubbles.filter(b => !b.dead);

  for (const k of cookies) {
    if (k.dead) continue;
    k.phase += dt;
    if (k.y < sandTop() - 10) { k.y += 22 * dt; k.x += Math.sin(k.phase * 1.8) * 12 * dt; }
    const chw = chordHalf(Math.max(k.y, bowl.waterY + 20));
    k.x = clamp(k.x, bowl.bx - chw + 16, bowl.bx + chw - 16);
    k.age += dt;
    if (k.age > 90) { k.dead = true; burstCrumbs(k.x, k.y); }
  }
  cookies = cookies.filter(k => !k.dead);

  // 💧 떨어지는 눈물 → 바닥에서 보석으로 굳음
  for (const tr of tears) {
    tr.phase += dt;
    tr.y += tr.vy * dt;
    tr.x += Math.sin(tr.phase * 3) * 4 * dt;
    if (tr.y >= sandTop() + 6) {
      tr.dead = true;
      floorGems.push({ x: tr.x, y: sandTop() + 8 + rand(0, 8), spin: rand(0, 6.28) });
      burstStars(tr.x, sandTop() + 6, 5);
      sndGem();
    }
  }
  tears = tears.filter(t => !t.dead);

  if (floorGemsToSpawn > 0 && bowl.R > 0) { // 지난 세션 보석 복원
    for (let i = 0; i < floorGemsToSpawn; i++)
      floorGems.push({ x: bxf(rand(-0.5, 0.5)), y: sandTop() + 8 + rand(0, 8), spin: rand(0, 6.28) });
    floorGemsToSpawn = 0;
  }

  for (const p of parts) {
    p.life -= dt;
    p.x += (p.vx || 0) * dt;
    p.y += (p.vy || 0) * dt;
    if (p.type === 'heart') p.x += Math.sin(p.life * 8) * 12 * dt;
    if (p.type === 'crumb') p.vy += 60 * dt;
  }
  parts = parts.filter(p => p.life > 0);

  for (const t of texts) { t.t -= dt; t.y -= 26 * dt; }
  texts = texts.filter(t => t.t > 0);

  for (const s of bgSprites) s.poke = Math.max(0, s.poke - dt * 2.2);

  const want = Math.min(26, 4 + glowLv() * 3);
  while (ambient.length < want) ambient.push({ x: bxf(rand(-0.85, 0.85)), y: rand(waterTop() + 10, sandTop()), phase: rand(0, 6.28), r: rand(1, 2.2) });
  if (ambient.length > want) ambient.length = want;
  for (const a of ambient) { a.phase += dt; a.y -= 3 * dt; if (a.y < waterTop() + 8) { a.y = sandTop() - 5; a.x = bxf(rand(-0.85, 0.85)); } }
}

// ═══ 그리기 ═══
function draw(t) {
  const nf = nightFactor();
  ctx.clearRect(0, 0, W, H);

  bowlPath();
  ctx.fillStyle = `rgba(205,232,255,${0.10 - nf * 0.04})`;
  ctx.fill();

  ctx.save();
  bowlPath(2);
  ctx.clip();

  const bowlBottom = bowl.by + bowl.R;
  if (bgReady) {
    ctx.drawImage(bgImg,
      BG_C.x - BG_C.r, BG_C.y - BG_C.r, BG_C.r * 2, BG_C.r * 2,
      bowl.bx - bowl.R, bowl.by - bowl.R, bowl.R * 2, bowl.R * 2);
    drawBgActors(t);
    if (nf > 0) {
      ctx.fillStyle = `rgba(24,30,80,${nf * 0.42})`;
      ctx.fillRect(bowl.bx - bowl.R, bowl.by - bowl.R, bowl.R * 2, bowl.R * 2);
    }
  } else {
    const g = ctx.createLinearGradient(0, bowl.waterY, 0, bowlBottom);
    g.addColorStop(0, lerpColor('#aee9ff', '#2b3f77', nf));
    g.addColorStop(0.5, lerpColor('#7cc7f7', '#232f5e', nf));
    g.addColorStop(1, lerpColor('#5aa6ea', '#1a2347', nf));
    ctx.fillStyle = g;
    ctx.fillRect(bowl.bx - bowl.R, bowl.waterY, bowl.R * 2, bowl.R * 2);
  }

  // 햇살 (낮)
  if (nf < 0.8) {
    ctx.save();
    ctx.globalAlpha = 0.07 * (1 - nf);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) {
      const bx = bxf(-0.5 + i * 0.5) + Math.sin(t * 0.3 + i * 2) * 20;
      ctx.beginPath();
      ctx.moveTo(bx - 18, bowl.waterY); ctx.lineTo(bx + 18, bowl.waterY);
      ctx.lineTo(bx + 70, bowlBottom); ctx.lineTo(bx - 40, bowlBottom);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // 달 (밤)
  if (nf > 0.3) {
    ctx.save();
    ctx.globalAlpha = (nf - 0.3) / 0.7;
    const mx = bxf(0.45), my = bowl.waterY + 42;
    const mg = ctx.createRadialGradient(mx, my, 4, mx, my, 46);
    mg.addColorStop(0, 'rgba(255,250,210,.9)');
    mg.addColorStop(0.35, 'rgba(255,250,210,.25)');
    mg.addColorStop(1, 'rgba(255,250,210,0)');
    ctx.fillStyle = mg;
    ctx.beginPath(); ctx.arc(mx, my, 46, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,252,230,.95)';
    ctx.beginPath(); ctx.arc(mx, my, 14, 0, 7); ctx.fill();
    ctx.restore();
  }

  for (const a of ambient) {
    const al = 0.25 + 0.55 * Math.abs(Math.sin(a.phase * 1.6));
    ctx.globalAlpha = al * (0.6 + nf * 0.4);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (!bgReady) drawVectorScene(t, nf);
  drawDecos(t, nf);
  drawGemDecos(t, nf);

  for (const k of cookies) drawCookie(k, t);
  if (fish) drawFish(fish);
  for (const c of cats) drawCat(c);
  for (const tr of tears) drawTear(tr, t);
  for (let i = 0; i < floorGems.length; i++) drawFloorGem(floorGems[i], t, i);
  for (const b of bubbles) drawBubble(b, t);
  drawParts();
  if (!bgReady) drawSurface(t, nf);
  ctx.restore();

  for (const c of cats) drawSpeech(c);
  drawTexts();
  drawBowlGlass(t, nf);
}

function drawBgActors(t) {
  for (const s of bgSprites) {
    const a = s.def;
    const p = bgActorPos(a);
    const bobY = Math.sin(t * a.sp + s.phase) * a.amp;
    const bobX = a.kind === 'fish'
      ? Math.sin(t * a.sp * 0.6 + s.phase) * (a.dx || 6)
      : Math.sin(t * a.sp * 0.45 + s.phase) * 1.2;
    const pulse = 1.06 + Math.sin(t * a.sp * 1.6 + s.phase) * 0.014 + s.poke * 0.07;
    const dr = p.r * pulse;
    ctx.drawImage(s.cv, p.x - dr + bobX, p.y - dr + bobY, dr * 2, dr * 2);
  }
}

// 벡터 폴백 배경 (일러스트가 없을 때만)
function drawVectorScene(t, nf) {
  const sy = sandTop();
  const bL = bowl.bx - bowl.R, bR = bowl.bx + bowl.R, bowlBottom = bowl.by + bowl.R;
  ctx.fillStyle = lerpColor('#f2debc', '#8a7d9e', nf * 0.8);
  ctx.beginPath();
  ctx.moveTo(bL, bowlBottom); ctx.lineTo(bL, sy + 14);
  ctx.quadraticCurveTo(bxf(-0.4), sy - 6, bxf(0.1), sy + 8);
  ctx.quadraticCurveTo(bxf(0.6), sy + 18, bR, sy + 4);
  ctx.lineTo(bR, bowlBottom); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.75)';
  for (let i = 0; i < 7; i++) {
    const sx = bxf(-0.7 + i * 0.23);
    ctx.globalAlpha = 0.3 + Math.abs(Math.sin(t * 1.2 + i * 1.7)) * 0.5;
    drawStar(sx, sy + 16 + (i % 3) * 7, 2.2);
  }
  ctx.globalAlpha = 1;
  const col = lerpColor('#4fbf8f', '#2e6e63', nf * 0.7);
  ctx.strokeStyle = col; ctx.lineCap = 'round';
  [[-0.72, 52, 3], [0.05, 40, 2.5], [0.74, 58, 3.5]].forEach(([f, len, w], si) => {
    const bx = bxf(f);
    ctx.lineWidth = w * 2;
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(bx + s * 5, sy + 6);
      const sway = Math.sin(t * 1.1 + si * 2 + s) * 9;
      ctx.quadraticCurveTo(bx + s * 5 + sway * 0.5, sy - len * 0.55, bx + s * 5 + sway, sy - len);
      ctx.stroke();
    }
  });
}

function drawStar(x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const rr = i % 2 === 0 ? r : r * 0.4;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
}

function drawDecos(t, nf) {
  const sy = sandTop();
  if (!bgReady && state.decos.kelp_hammock) {
    const x = bxf(-0.5);
    ctx.strokeStyle = lerpColor('#3fae7f', '#2a6357', nf * 0.6); ctx.lineWidth = 5; ctx.lineCap = 'round';
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath(); ctx.moveTo(x + s * 26, sy + 4);
      ctx.quadraticCurveTo(x + s * 26 + Math.sin(t + s) * 6, sy - 40, x + s * 24 + Math.sin(t + s) * 10, sy - 72);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,240,250,.8)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x - 24, sy - 52);
    ctx.quadraticCurveTo(x, sy - 30 + Math.sin(t * 1.3) * 3, x + 24, sy - 52);
    ctx.stroke();
  }
  if (!bgReady && state.decos.coral_tower) {
    const x = bxf(0.55);
    ctx.fillStyle = lerpColor('#e88c6a', '#7d5560', nf * 0.6);
    ctx.fillRect(x - 4, sy - 52, 8, 56);
    [['#ff9db5', 26, -8], ['#ffc36e', 20, -30], ['#9fe0b7', 15, -50]].forEach(([col, r, oy]) => {
      ctx.fillStyle = lerpColor(col, '#6e5a78', nf * 0.55);
      ctx.beginPath(); ctx.ellipse(x, sy + oy, r, r * 0.38, 0, 0, 7); ctx.fill();
    });
    ctx.fillStyle = 'rgba(255,255,220,.9)';
    drawStar(x, sy - 62, 4 + Math.sin(t * 2) * 0.7);
  }
  if (state.decos.pearl_lamp) {
    const x = bxf(-0.68), y = waterTop() + 52;
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, waterTop()); ctx.lineTo(x, y - 10); ctx.stroke();
    const glow = 0.35 + nf * 0.55;
    const lg = ctx.createRadialGradient(x, y, 2, x, y, 52);
    lg.addColorStop(0, `rgba(255,240,200,${glow})`);
    lg.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.arc(x, y, 52, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff6dd';
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill();
  }
}

function drawGemDecos(t, nf) {
  const sy = sandTop();
  if (state.gemDecos.moon_lantern) { // 🏮 달빛 랜턴
    const x = bxf(0.66), y = waterTop() + 66;
    ctx.strokeStyle = 'rgba(255,230,200,.5)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, waterTop()); ctx.lineTo(x, y - 16); ctx.stroke();
    const glow = 0.25 + nf * 0.6;
    const lg = ctx.createRadialGradient(x, y, 2, x, y, 60);
    lg.addColorStop(0, `rgba(255,200,150,${glow})`);
    lg.addColorStop(1, 'rgba(255,200,150,0)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.arc(x, y, 60, 0, 7); ctx.fill();
    ctx.fillStyle = '#e86a4a';
    ctx.beginPath(); ctx.ellipse(x, y, 8, 11, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd9a0';
    ctx.beginPath(); ctx.ellipse(x, y, 4.5, 7, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#a84a30'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - 6, y - 10); ctx.lineTo(x + 6, y - 10); ctx.stroke();
  }
  if (state.gemDecos.rainbow_coral) { // 🌈 무지개 산호
    const x = bxf(0.05), y = sy + 6;
    for (let i = 0; i < 5; i++) {
      const hue = (t * 40 + i * 60) % 360;
      ctx.strokeStyle = `hsla(${hue}, 80%, 70%, .9)`;
      ctx.lineWidth = 4; ctx.lineCap = 'round';
      const a = -Math.PI / 2 + (i - 2) * 0.35 + Math.sin(t + i) * 0.05;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12, x + Math.cos(a) * 22, y + Math.sin(a) * 22);
      ctx.stroke();
    }
  }
  if (state.gemDecos.pearl_swing) { // 🪞 진주 그네
    const x = bxf(-0.38), y = waterTop() + 95;
    const sway = Math.sin(t * 1.6) * 6;
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - 20, waterTop() + 4); ctx.lineTo(x - 16 + sway, y - 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 20, waterTop() + 4); ctx.lineTo(x + 16 + sway, y - 4); ctx.stroke();
    ctx.fillStyle = 'rgba(255,240,250,.9)';
    ctx.beginPath(); ctx.ellipse(x + sway, y, 22, 5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#fdf3ff';
    ctx.beginPath(); ctx.arc(x - 20, waterTop() + 4, 4, 0, 7); ctx.arc(x + 20, waterTop() + 4, 4, 0, 7); ctx.fill();
  }
}

function drawCookie(k, t) {
  ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(Math.sin(k.phase * 1.5) * 0.25);
  ctx.fillStyle = '#f7c96b';
  drawStar(0, 0, 9);
  ctx.fillStyle = '#a06a2c';
  [[-2, -2], [3, 1], [-1, 3]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(dx, dy, 1.1, 0, 7); ctx.fill(); });
  ctx.restore();
}

function drawFish(f) {
  if (!fishSprite) return;
  const bob = Math.sin(f.phase * 2) * 2;
  ctx.save();
  ctx.translate(f.x, f.y + bob);
  ctx.scale(f.dir, 1);
  ctx.rotate(Math.sin(f.phase * 6) * 0.08);
  const dr = 20;
  ctx.drawImage(fishSprite, -dr, -dr, dr * 2, dr * 2);
  ctx.restore();
}

// ═══ 원화 전신 스프라이트 고양이 — 배경 원화 속 모습 그대로 ═══
function drawCat(c) {
  const spr = catSprites[c.id];
  if (!spr) return;
  const s = catLevel(c).scale;
  const def = c.def;
  const g = c.gesture;
  const sleeping = c.state === 'sleep';
  const dispH = CAT_DISP_H * s;
  const dispW = dispH * (def.rx / def.ry);
  const feet = feetOff(c);

  let bob = 0, tilt = 0;
  if (c.state === 'walk') { // 총총걸음
    bob = -Math.abs(Math.sin(c.walkPhase)) * 3;
    tilt = Math.sin(c.walkPhase) * 0.06;
  } else if (c.state === 'swing') tilt = Math.sin(c.phase * 1.6) * 0.12;
  else if (c.state === 'jump' && c.jump) {
    const p = Math.min(1, c.jump.t / c.jump.dur);
    tilt = lerp(-0.3, 0.32, p);
  } else if (c.state === 'sit' || (sleeping && c.sleepGround)) bob = Math.sin(c.phase * 1.1) * 1;
  else bob = Math.sin(c.phase * 1.3) * 3; // 물속 둥실
  if (g) {
    if (g.type === 'wiggle') tilt += Math.sin(g.t * 26) * 0.13;
    if (g.type === 'spin') tilt += (g.t / g.dur) * Math.PI * 2;
    if (g.type === 'bounce') bob -= Math.abs(Math.sin(g.t / g.dur * Math.PI * 3)) * 7;
  }
  const breathe = 1 + Math.sin(c.phase * 1.7) * 0.012; // 숨쉬기

  ctx.save();
  ctx.translate(c.x, c.y + bob);
  // 발밑 그림자
  ctx.fillStyle = 'rgba(20,40,90,.13)';
  ctx.beginPath(); ctx.ellipse(0, feet + 3, dispW * 0.4, 5 * s, 0, 0, 7); ctx.fill();
  ctx.scale(c.dir, 1);
  if (tilt) ctx.rotate(tilt);
  let sx2 = breathe, sy2 = 1 / breathe;
  if (g && g.type === 'stretch') {
    const e = Math.sin(Math.PI * Math.min(1, g.t / g.dur));
    sx2 *= 1 + e * 0.16; sy2 *= 1 - e * 0.12;
  }
  if (c.squint > 0) { // 쓰다듬으면 말랑
    const e = Math.sin(Math.PI * clamp(c.squint / 1.3, 0, 1));
    sx2 *= 1 + e * 0.07; sy2 *= 1 - e * 0.07;
  }
  ctx.scale(sx2, sy2);
  ctx.drawImage(spr, -dispW / 2, -dispH / 2, dispW, dispH);
  // 시무룩 — 푸른 그늘
  if (state.happy < BALANCE.sulkyBelow && !sleeping) {
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = '#3e4f86';
    ctx.beginPath(); ctx.ellipse(0, 0, dispW * 0.52, dispH * 0.52, 0, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  if (sleeping) {
    if (!c.sleepGround) { // 물속 수면은 구름 베개
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.beginPath();
      ctx.arc(c.x - dispW * 0.18, c.y + bob + feet * 0.95, 9 * s, 0, 7);
      ctx.arc(c.x, c.y + bob + feet, 11 * s, 0, 7);
      ctx.arc(c.x + dispW * 0.2, c.y + bob + feet * 0.95, 8 * s, 0, 7);
      ctx.fill();
    }
    if (c.dream) { // 좋은 꿈 — 눈가 반짝임
      const al = Math.abs(Math.sin(c.phase * 3));
      ctx.globalAlpha = 0.5 + al * 0.5;
      ctx.fillStyle = '#cfefff';
      drawStar(c.x + dispW * 0.14, c.y + bob - dispH * 0.12, 3);
      ctx.globalAlpha = 1;
    }
  }
  if (catLevel(c).name === '반짝냥' && Math.random() < 0.05)
    addPart({ type: 'star', x: c.x + rand(-dispW / 2, dispW / 2), y: c.y + rand(-dispH / 2, dispH / 2), vy: -8, maxLife: 0.7, life: 0.7, size: rand(1.5, 3) });
}

function drawTear(tr, t) {
  ctx.save();
  const al = 0.75 + Math.sin(tr.phase * 6) * 0.25;
  ctx.globalAlpha = al;
  const g = ctx.createRadialGradient(tr.x, tr.y, 0.5, tr.x, tr.y, 6);
  g.addColorStop(0, 'rgba(240,252,255,.95)');
  g.addColorStop(1, 'rgba(150,220,255,.15)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(tr.x, tr.y - 7);
  ctx.quadraticCurveTo(tr.x + 5, tr.y - 1, tr.x + 4, tr.y + 2);
  ctx.arc(tr.x, tr.y + 2, 4, 0, Math.PI);
  ctx.quadraticCurveTo(tr.x - 5, tr.y - 1, tr.x, tr.y - 7);
  ctx.fill();
  ctx.restore();
}

function drawFloorGem(gem, t, i) {
  const tw = Math.sin(t * 2 + gem.spin);
  ctx.save();
  ctx.translate(gem.x, gem.y);
  ctx.rotate(gem.spin * 0.2 + tw * 0.1);
  const r = 8;
  const grad = ctx.createLinearGradient(-r, -r, r, r);
  grad.addColorStop(0, '#d9b8ff');
  grad.addColorStop(0.5, '#8fd0ff');
  grad.addColorStop(1, '#ffb8e0');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.2); ctx.lineTo(r, 0); ctx.lineTo(0, r * 1.2); ctx.lineTo(-r, 0);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.globalAlpha = 0.5 + Math.abs(tw) * 0.5;
  ctx.fillStyle = '#ffffff';
  drawStar(0, 0, 3);
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawSpeech(c) {
  if (!c.speech) return;
  const s = catLevel(c).scale;
  const alpha = clamp(c.speech.t / 0.4, 0, 1);
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.font = 'bold 11px "Malgun Gothic", sans-serif';
  const tw = ctx.measureText(c.speech.text).width;
  const bw = tw + 16, bh = 22;
  let bx = clamp(c.x - bw / 2, 4, W - bw - 4);
  let by = c.y - 34 * s - 30;
  if (by < waterTop() - 20) by = waterTop() - 20;
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  roundRect(bx, by, bw, bh, 11); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(c.x - 4, by + bh); ctx.lineTo(c.x + 4, by + bh); ctx.lineTo(c.x, by + bh + 6);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#55545e';
  ctx.textAlign = 'left';
  ctx.fillText(c.speech.text, bx + 8, by + 15);
  ctx.restore();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBubble(b, t) {
  ctx.save();
  const heart = b.type === 'heart', rainbow = b.type === 'rainbow';
  if (rainbow) {
    const hue = (t * 120 + b.phase * 60) % 360;
    ctx.strokeStyle = `hsla(${hue}, 90%, 70%, .95)`;
    ctx.fillStyle = `hsla(${(hue + 60) % 360}, 90%, 80%, .25)`;
  } else {
    ctx.strokeStyle = heart ? 'rgba(255,140,185,.9)' : 'rgba(255,255,255,.75)';
    ctx.fillStyle = heart ? 'rgba(255,190,215,.25)' : 'rgba(255,255,255,.1)';
  }
  ctx.lineWidth = rainbow ? 2.2 : 1.6;
  ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.beginPath(); ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.35, Math.PI * 0.9, Math.PI * 1.6); ctx.stroke();
  if (heart) {
    ctx.fillStyle = 'rgba(255,110,165,.95)';
    drawHeart(b.x, b.y, b.r * 0.55);
  }
  ctx.restore();
}
function drawHeart(x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.4, y - r * 0.2, x - r * 0.7, y - r * 1.2, x, y - r * 0.4);
  ctx.bezierCurveTo(x + r * 0.7, y - r * 1.2, x + r * 1.4, y - r * 0.2, x, y + r * 0.9);
  ctx.fill();
}

function drawParts() {
  for (const p of parts) {
    const a = clamp(p.life / p.maxLife, 0, 1);
    ctx.globalAlpha = a;
    if (p.type === 'heart') {
      ctx.fillStyle = '#ff6fa8';
      drawHeart(p.x, p.y, p.size * 0.6);
    } else if (p.type === 'ring') {
      const pr = p.size + (1 - a) * 18;
      ctx.strokeStyle = p.color; ctx.lineWidth = 2 * a;
      ctx.beginPath(); ctx.arc(p.x, p.y, pr, 0, 7); ctx.stroke();
    } else if (p.type === 'crumb') {
      ctx.fillStyle = '#f2c46a';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
    } else if (p.type === 'zzz') {
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.font = `bold ${p.size}px sans-serif`;
      ctx.fillText('z', p.x, p.y);
    } else if (p.type === 'star') {
      ctx.fillStyle = '#fff3ae';
      drawStar(p.x, p.y, p.size);
    } else if (p.type === 'splash') {
      ctx.fillStyle = 'rgba(220,242,255,.85)';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function drawTexts() {
  ctx.save();
  ctx.font = 'bold 13px "Malgun Gothic", sans-serif';
  ctx.textAlign = 'center';
  for (const t of texts) {
    ctx.globalAlpha = clamp(t.t, 0, 1);
    ctx.fillStyle = 'rgba(30,50,100,.5)';
    ctx.fillText(t.str, t.x + 1, t.y + 1);
    ctx.fillStyle = '#fffbe8';
    ctx.fillText(t.str, t.x, t.y);
  }
  ctx.restore();
}

function drawSurface(t, nf) {
  const wy = bowl.waterY, ch = chordHalf(wy);
  ctx.fillStyle = `rgba(215,240,255,${0.12 - nf * 0.06})`;
  ctx.fillRect(bowl.bx - bowl.R, bowl.by - bowl.R - 8, bowl.R * 2, wy - (bowl.by - bowl.R) + 8);
  ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(bowl.bx - ch, wy);
  for (let x = -ch; x <= ch; x += 12)
    ctx.lineTo(bowl.bx + x, wy + Math.sin(x * 0.05 + t * 1.8) * 2.5);
  ctx.stroke();
}

function drawBowlGlass(t, nf) {
  const { bx, by, R } = bowl;
  const a0 = -Math.PI / 2 + OPEN, a1 = -Math.PI / 2 - OPEN + Math.PI * 2;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.fillStyle = 'rgba(0,0,25,.22)';
  ctx.beginPath(); ctx.ellipse(bx, by + R + 10, R * 0.5, 8, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(190,220,250,.4)';
  ctx.beginPath(); ctx.ellipse(bx, by + R + 2, R * 0.38, 9, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.arc(bx, by, R + 4, a0, a1); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.arc(bx, by, R, a0, a1); ctx.stroke();
  const p1x = bx + Math.cos(a0) * R, p1y = by + Math.sin(a0) * R;
  const p2x = bx + Math.cos(-Math.PI / 2 - OPEN) * R;
  ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(bx, p1y, Math.abs(p1x - p2x) / 2, Math.max(6, R * 0.07), 0, 0, 7);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  ctx.beginPath(); ctx.arc(p1x, p1y, 3.5, 0, 7); ctx.arc(p2x, p1y, 3.5, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(bx, by, R - 16, Math.PI * 0.72, Math.PI * 0.92); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(bx, by, R - 14, Math.PI * 0.12, Math.PI * 0.3); ctx.stroke();
  ctx.restore();
}

// ═══ 입력 ═══
function tryInteract(x, y) {
  // 💎 바닥 보석 수확 (최우선)
  for (let i = floorGems.length - 1; i >= 0; i--) {
    const gem = floorGems[i];
    if (dist(x, y, gem.x, gem.y) < 18) {
      floorGems.splice(i, 1);
      state.gems += 1; state.expGems += 1;
      addText(gem.x, gem.y - 10, '+1 💎');
      burstStars(gem.x, gem.y, 8);
      sndGem();
      saveSoon();
      return true;
    }
  }
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    if (dist(x, y, b.x, b.y) < b.r + 12) { popBubble(b, true); saveSoon(); return true; }
  }
  for (let i = cats.length - 1; i >= 0; i--) {
    const c = cats[i];
    if (dist(x, y, c.x, c.y) < 34 * catLevel(c).scale) return petCat(c, c.x, c.y);
  }
  if (fish && dist(x, y, fish.x, fish.y) < 24) {
    fish.tx = bxf(rand(-0.75, 0.75)); fish.ty = rand(waterTop() + 40, sandTop() - 20);
    fish.speed = 200; fish.st = 2;
    addText(fish.x, fish.y - 16, '뽀르르!');
    sndPop();
    return true;
  }
  return false;
}

// 그림 속 친구 콕 찌르기 (원화 고양이 = 같은 캐릭터라 쓰다듬기 연동)
function pokeBgActor(x, y) {
  if (!bgReady) return false;
  for (const s of bgSprites) {
    const a = s.def;
    const p = bgActorPos(a);
    if (dist(x, y, p.x, p.y) < p.r * (a.kind === 'fish' ? 1.1 : 0.72)) {
      s.poke = 1;
      if (a.kind === 'cat') {
        if (a.id && state.cats[a.id]) {
          const c = cats.find(cc => cc.id === a.id);
          if (c) petCat(c, p.x, p.y - 8);
        } else {
          addText(p.x, p.y - p.r * 0.5, `${CAT_DEFS[a.id]?.name || '친구'}: 같이 놀고 싶다냥...`);
          burstRing(p.x, p.y);
          sndPop();
        }
      } else {
        burstRing(p.x, p.y);
        addText(p.x, p.y - 14, '뽀르르!');
        sndPop();
      }
      return true;
    }
  }
  return false;
}

let ipc = null;
try { ipc = require('electron').ipcRenderer; } catch (e) {}
let pressPos = null, winDragging = false;

canvas.addEventListener('pointerdown', e => {
  const x = e.clientX, y = e.clientY;
  if (tryInteract(x, y)) return;
  pressPos = { x, y };
  winDragging = false;
});
canvas.addEventListener('pointermove', e => {
  if (!pressPos || winDragging) return;
  if (dist(e.clientX, e.clientY, pressPos.x, pressPos.y) > 5) {
    winDragging = true;
    if (ipc) ipc.send('bowl-drag-start');
  }
});
window.addEventListener('pointerup', () => {
  if (winDragging) { if (ipc) ipc.send('bowl-drag-end'); }
  else if (pressPos) {
    if (!pokeBgActor(pressPos.x, pressPos.y))
      burstRing(pressPos.x, pressPos.y, 'rgba(255,255,255,.4)');
  }
  pressPos = null; winDragging = false;
});
window.addEventListener('blur', () => {
  if (winDragging && ipc) ipc.send('bowl-drag-end');
  pressPos = null; winDragging = false;
});

// ───── 밥주기 ─────
const feedBtn = document.getElementById('feedBtn');
feedBtn.addEventListener('click', () => {
  if (feedCd > 0) return;
  if (state.hunger >= 98) { toast('배불러서 못 먹겠다냥! 🐱'); return; }
  feedCd = BALANCE.feedCooldown;
  for (let i = 0; i < BALANCE.feedCookies; i++)
    cookies.push({ x: bxf(rand(-0.55, 0.55)), y: waterTop() + 14, phase: rand(0, 6), age: 0, owner: null, dead: false });
  tone(440, 620, 0.12, 'sine', 0.08);
  const d = ensureDaily();
  if (d.feed < BALANCE.quests.feed) { d.feed++; checkQuests(); }
  saveSoon();
});

// ═══ 데일리 퀘스트 ═══
const QUEST_DEFS = [
  { key: 'pet',    icon: '🐾', name: '쓰다듬기',   goal: () => BALANCE.quests.pet },
  { key: 'feed',   icon: '🍪', name: '밥주기',     goal: () => BALANCE.quests.feed },
  { key: 'bubble', icon: '🫧', name: '거품 터뜨리기', goal: () => BALANCE.quests.bubble },
];
function checkQuests() {
  const d = ensureDaily();
  for (const q of QUEST_DEFS) {
    if (!d.claimed[q.key] && d[q.key] >= q.goal()) {
      d.claimed[q.key] = true;
      state.sand += BALANCE.quests.rewardSand;
      state.expSand += BALANCE.quests.rewardSand;
      toast(`📜 퀘스트 완료! ${q.icon} ${q.name} — ✨${BALANCE.quests.rewardSand}`);
      sndBuy();
    }
  }
  if (!d.allClaimed && QUEST_DEFS.every(q => d.claimed[q.key])) {
    d.allClaimed = true;
    state.gems += BALANCE.quests.rewardGemAll;
    state.expGems += BALANCE.quests.rewardGemAll;
    toast(`🌟 오늘의 퀘스트 올클리어! 💎+${BALANCE.quests.rewardGemAll}`);
    sndGem();
  }
  renderQuests();
  saveSoon();
}
const questPanel = document.getElementById('questPanel');
document.getElementById('questBtn').addEventListener('click', () => {
  questPanel.classList.toggle('hidden');
  if (!questPanel.classList.contains('hidden')) renderQuests();
});
document.getElementById('questClose').addEventListener('click', () => questPanel.classList.add('hidden'));
function renderQuests() {
  if (questPanel.classList.contains('hidden')) return;
  const d = ensureDaily();
  const list = document.getElementById('questList');
  list.innerHTML = '';
  for (const q of QUEST_DEFS) {
    const goal = q.goal(), cur = Math.min(d[q.key], goal);
    const row = document.createElement('div');
    row.className = 'quest-item' + (d.claimed[q.key] ? ' done' : '');
    row.innerHTML = `
      <span class="q-icon">${q.icon}</span>
      <div class="q-info">
        <div class="q-name">${q.name} <b>${cur}/${goal}</b></div>
        <div class="q-track"><div class="q-fill" style="width:${cur / goal * 100}%"></div></div>
      </div>
      <span class="q-reward">${d.claimed[q.key] ? '✅' : `✨${BALANCE.quests.rewardSand}`}</span>`;
    list.appendChild(row);
  }
  document.getElementById('questAll').textContent =
    d.allClaimed ? '🌟 올클리어 보상 획득! 💎' : `3개 모두 완료 시 💎+${BALANCE.quests.rewardGemAll}`;
}

// ═══ 아침 브리핑 ═══
const briefModal = document.getElementById('briefModal');
function showBriefing() {
  const logEl = document.getElementById('briefLog');
  logEl.innerHTML = '';
  for (const line of state.brief.log) {
    const li = document.createElement('li');
    li.textContent = line;
    logEl.appendChild(li);
  }
  document.getElementById('briefGems').textContent =
    state.brief.gems > 0 ? `밤사이 꿈눈물 보석 💎×${state.brief.gems}를 받았어요!` : '오늘도 좋은 하루 보내세요!';
  briefModal.classList.remove('hidden');
}
document.getElementById('briefClose').addEventListener('click', () => {
  briefModal.classList.add('hidden');
  state.brief = { gems: 0, log: [] };
  save();
});

// ═══ 상점 (3탭: 친구 / 꾸미기✨ / 보석💎) ═══
const shopPanel = document.getElementById('shopPanel');
const shopList = document.getElementById('shopList');
let shopTab = 'friends';
document.getElementById('shopBtn').addEventListener('click', () => {
  shopPanel.classList.toggle('hidden');
  if (!shopPanel.classList.contains('hidden')) renderShop();
});
document.getElementById('shopClose').addEventListener('click', () => shopPanel.classList.add('hidden'));
document.querySelectorAll('.shop-tabs .tab').forEach(btn => {
  btn.addEventListener('click', () => {
    shopTab = btn.dataset.tab;
    document.querySelectorAll('.shop-tabs .tab').forEach(b => b.classList.toggle('active', b === btn));
    renderShop();
  });
});
function shopItems() {
  if (shopTab === 'friends') {
    const items = Object.entries(CAT_DEFS)
      .filter(([id]) => id !== 'mochi')
      .map(([id, d]) => ({ kind: 'cat', id, ...d, price: BALANCE.prices.cats[id], cur: 'sand', owned: !!state.cats[id] }))
      .sort((a, b) => a.price - b.price);
    items.push({ kind: 'fish', id: 'toto', ...FISH_DEF, price: BALANCE.prices.fish, cur: 'sand', owned: state.fish });
    return items;
  }
  if (shopTab === 'decos') {
    return Object.entries(DECO_DEFS).map(([id, d]) => ({ kind: 'deco', id, ...d, price: BALANCE.prices.decos[id], cur: 'sand', owned: !!state.decos[id] }));
  }
  return Object.entries(GEM_DECO_DEFS).map(([id, d]) => ({ kind: 'gemDeco', id, ...d, price: BALANCE.prices.gemDecos[id], cur: 'gems', owned: !!state.gemDecos[id] }));
}
function renderShop() {
  document.getElementById('glowLevel').textContent =
    `🌙 반짝임 Lv.${glowLv()} · 달빛 필터 ${Math.min(100, glowLv() * 8)}%`;
  shopList.innerHTML = '';
  for (const it of shopItems()) {
    const wallet = it.cur === 'gems' ? state.gems : state.sand;
    const curIcon = it.cur === 'gems' ? '💎' : '✨';
    const canBuy = wallet >= it.price;
    const row = document.createElement('div');
    row.className = 'shop-item';
    row.innerHTML = `
      <div class="icon">${it.icon}</div>
      <div class="info"><div class="name">${it.name}</div><div class="desc">${it.desc}</div></div>
      <button class="buy ${it.owned ? 'owned' : ''}" ${it.owned || !canBuy ? 'disabled' : ''}>
        ${it.owned ? '함께해요💗' : `${curIcon}${it.price}`}
      </button>`;
    if (!it.owned && canBuy) row.querySelector('.buy').addEventListener('click', () => buyItem(it));
    shopList.appendChild(row);
  }
}
function buyItem(it) {
  const wallet = it.cur === 'gems' ? state.gems : state.sand;
  if (wallet < it.price) return;
  if (it.cur === 'gems') state.gems -= it.price; else state.sand -= it.price;
  if (it.kind === 'cat') {
    state.cats[it.id] = { aff: 0, metAt: Date.now() };
    const c = makeCat(it.id);
    c.y = waterTop() + 60;
    cats.push(c);
    burstRing(c.x, c.y);
    toast(`${it.name}이(가) 어항에 퐁당! 🫧`);
  } else if (it.kind === 'fish') {
    state.fish = true;
    fish = makeFish();
    toast('토토피쉬가 헤엄쳐 왔어요! 🐟');
  } else if (it.kind === 'gemDeco') {
    state.gemDecos[it.id] = true;
    toast(`💎 ${it.name} 설치! 어항이 더 반짝여요`);
  } else {
    state.decos[it.id] = true;
    toast(`${it.name} 설치 완료! ✨`);
  }
  sndBuy();
  save();
  renderShop();
}

// ───── UI ─────
const toastEl = document.getElementById('toast');
let toastTimer = null;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3200);
}
const muteBtn = document.getElementById('muteBtn');
function syncMute() { muteBtn.textContent = state.muted ? '🔇' : '🔊'; }
muteBtn.addEventListener('click', () => { state.muted = !state.muted; syncMute(); save(); });

let hudT = 0;
function updateHud(dt) {
  hudT -= dt;
  if (hudT > 0) return;
  hudT = 0.25;
  document.getElementById('sandCount').textContent = Math.floor(state.sand);
  document.getElementById('gemCount').textContent = state.gems;
  document.getElementById('hungerBar').style.width = state.hunger + '%';
  document.getElementById('happyBar').style.width = state.happy + '%';
  if (feedCd > 0) {
    feedBtn.classList.add('cooldown');
    feedBtn.textContent = `🍪 ${Math.ceil(feedCd)}초...`;
  } else {
    feedBtn.classList.remove('cooldown');
    feedBtn.textContent = '🍪 밥주기';
  }
}

// ───── Electron 위젯 ─────
if (navigator.userAgent.includes('Electron')) document.body.classList.add('electron');
document.getElementById('closeBtn').addEventListener('click', () => window.close());

// ───── 저장 타이밍 ─────
let saveT = 0, saveQueued = false;
function saveSoon() { saveQueued = true; }
window.addEventListener('beforeunload', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

// ───── 메인 루프 ─────
let lastT = performance.now();
function tick(now) {
  const rawDt = (now - lastT) / 1000;
  lastT = now;
  if (W !== window.innerWidth || H !== window.innerHeight) resize();
  computeBowl();
  if (rawDt > 5) applyOffline(rawDt);
  const dt = Math.min(rawDt, 0.05);

  updateSim(dt);
  updateCats(dt);
  updateFish(dt);
  updateWorld(dt);
  updateHud(dt);

  saveT += dt;
  if (saveT > 10 || (saveQueued && saveT > 2)) { saveT = 0; saveQueued = false; save(); }

  draw(now / 1000);
  requestAnimationFrame(tick);
}

// ───── 시작 ─────
const isNew = load();
const prevDate = state.daily ? state.daily.date : null;
const offline = (Date.now() - state.lastSeen) / 1000;
if (!isNew && offline > 60) applyOffline(offline);
ensureDaily();
spawnEntities();
syncMute();
if (isNew) {
  setTimeout(() => toast('모찌냥과 어항 생활 시작이다냥! 🫧 거품을 톡톡 터뜨려 보세요'), 800);
} else if (state.brief.log.length > 0 || (prevDate && prevDate !== todayStr() && offline > 6 * 3600)) {
  setTimeout(showBriefing, 700);
} else if (offline <= 1800) {
  setTimeout(() => toast('어서오세요! 고양이들이 기다리고 있었어요 🐱'), 800);
}
requestAnimationFrame(tick);
