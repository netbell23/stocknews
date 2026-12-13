// =============================================================================
// config.js — 모든 게임 튜닝 파라미터를 한곳에 모은다.
// 플레이테스트로 조정할 값은 전부 여기서 바꾼다. (사양서 "튜닝 파라미터" 표 기준)
// 마일스톤이 올라가도 값의 "집" 은 항상 이 파일 하나다.
// =============================================================================

export const CONFIG = {
  // ---- 캔버스 / 아레나 -------------------------------------------------------
  width: 960,
  height: 720,
  // 실제 플레이가 일어나는 사각 영역 (HUD/여백 제외)
  arena: { x: 40, y: 48, w: 880, h: 600 },

  // ---- 고정 timestep 루프 ----------------------------------------------------
  // 탄막 패턴이 프레임레이트와 무관하게 결정론적으로 재현되도록 시뮬레이션은
  // 항상 이 고정 간격으로만 전진시킨다. (렌더는 매 프레임)
  fixedStepMs: 1000 / 60, // 16.6667ms = 60Hz 시뮬레이션
  maxAccumulatorMs: 250, // 한 프레임에 처리할 최대 누적 (spiral of death 방지)

  // ---- 플레이어(문어) --------------------------------------------------------
  player: {
    speed: 260, // px/s (8방향 자유 이동)
    hitboxRadius: 4, // 실제 피탄 판정 = 머리 중심의 아주 작은 원
    grazeRadius: 18, // 그레이즈 링
    absorbRadius: 60, // Shift 흡수 필드 반경 (M4)
    absorbSlowMul: 0.5, // 흡수 중 이동속도 배율 (M4)
    absorbPullSpeed: 460, // 흡수 시 탄이 끌려오는 속도 px/s (M4)
    startLives: 3,
    invulnMs: 1000, // 피탄 후 무적 시간 (M2)
    // 시각용 (판정과 무관) — 문어 몸/다리는 크고 화려, 판정은 작은 점뿐
    bodyRadius: 20,
    legCount: 8,
    legLength: 40, // 더 길게 — 흐느적거리는 촉수
  },

  // ---- 경제(에너지) ----------------------------------------------------------
  energy: {
    start: 40, // 첫 빌드 페이즈에 타워 1기 배치할 종잣돈
    perGraze: 1, // 그레이즈당 (M2)
    perAbsorbBullet: 3, // 흡수 1탄당 (M4)
    perCreepKill: 5, // 크리프 처치 시 소량 (M3)
  },

  // ---- 코어 -----------------------------------------------------------------
  core: {
    hp: 20,
    radius: 28,
  },

  // ---- 적 탄(불릿) ----------------------------------------------------------
  bullet: {
    poolSize: 2000, // 풀링: 생성/삭제 없이 재사용
    radius: 5,
  },

  // ---- 크리프(적) — M1/M2 기본값 --------------------------------------------
  creep: {
    hp: 10,
    speed: 60, // px/s
    radius: 13,
    coreDamage: 1, // 코어 도달 시 깎는 HP
    spawnIntervalMs: 1800, // 일정 간격으로 한 마리씩 (코어 HP 소진 확인용)
    // M2: 전진하며 뿜는 탄막. 지금은 조준탄(aimed) 한 종류.
    fire: { type: 'aimed', intervalMs: 1400, speed: 150, count: 1, spreadDeg: 0 },
  },

  // ---- 타워 3종 (역할 분리) -------------------------------------------------
  //  아이스: 느리게(둔화) 위주, 데미지 약함
  //  탄    : 단일 표적 주력 데미지
  //  전기  : 지지직 — 느린 연사·적은 데미지지만 사거리 내 "전부"에 광역 타격
  towers: {
    ice: { label: '아이스', cost: 45, range: 140, dmg: 1, fireMs: 480, slowMul: 0.45, slowMs: 1500, color: 0x6fd0ff },
    cannon: { label: '탄', cost: 55, range: 150, dmg: 10, fireMs: 700, color: 0xffcf4d },
    electric: { label: '전기', cost: 70, range: 130, dmg: 3, fireMs: 950, areaZap: true, color: 0xc77bff },
  },
  // 숫자키 선택 순서: 1=아이스 2=탄 3=전기
  towerOrder: ['ice', 'cannon', 'electric'],

  // ---- 빌드/배치 (M3~) ------------------------------------------------------
  build: {
    towerRadius: 14, // 타워 시각/충돌 반경
    pathClearance: 26, // 경로 중심선에서 이만큼은 떨어져야 배치 가능(도로 위 금지)
  },

  // ---- 웨이브 (M3 폴백) -----------------------------------------------------
  waves: {
    creepCount: 8,
    spawnIntervalMs: 1100,
    countGrowth: 2,
  },

  // ---- 5웨이브 리듬 (M4) ----------------------------------------------------
  // 매 웨이브 한 축만 강조해 인지 부하를 한 곳으로 모은다.
  //   focus 'bullet' = 탄막 폭풍(크리프 약함·탄 빽빽 → 흡수/그레이즈로 한밑천)
  //   focus 'creep'  = 크리프 러시(탄 옅음·물량 → 타워 배치가 관건)
  // creep.fire 의 type: aimed | ring | fan | spiral
  waveList: [
    {
      name: '탄막 폭풍', focus: 'bullet', count: 5, spawnMs: 1500,
      creep: { hp: 6, speed: 52, radius: 13,
        fire: { type: 'spiral', speed: 120, arms: 2, intervalMs: 150, phaseStep: 0.45 } },
    },
    {
      name: '크리프 러시', focus: 'creep', count: 16, spawnMs: 560,
      creep: { hp: 14, speed: 76, radius: 12,
        fire: { type: 'aimed', speed: 145, count: 1, intervalMs: 1700 } },
    },
    {
      name: '탄막 폭풍', focus: 'bullet', count: 6, spawnMs: 1400,
      creep: { hp: 9, speed: 54, radius: 13,
        fire: { type: 'fan', speed: 135, count: 5, spreadDeg: 52, intervalMs: 850 } },
    },
    {
      name: '크리프 러시', focus: 'creep', count: 22, spawnMs: 460,
      creep: { hp: 17, speed: 82, radius: 12,
        fire: { type: 'aimed', speed: 150, count: 1, intervalMs: 1900 } },
    },
    {
      name: '혼전', focus: 'mixed', count: 14, spawnMs: 650,
      creep: { hp: 18, speed: 70, radius: 13,
        fire: { type: 'ring', speed: 110, count: 10, intervalMs: 1100, phaseStep: 0.3 } },
    },
    {
      // 보스 웨이브: 1보스 + 호위 잡몹 7. 보스는 큰 단일 표적 → fang(송곳니) 활약.
      name: '보스 — 심해의 분노', focus: 'boss', count: 8, spawnMs: 900,
      // 호위 잡몹 사양
      creep: { hp: 12, speed: 70, radius: 12,
        fire: { type: 'aimed', speed: 150, count: 1, intervalMs: 1600 } },
      // 보스 사양(첫 스폰). 탄을 대량으로 뿜는 회전 나선.
      boss: {
        hp: 900, speed: 26, radius: 34, coreDamage: 8,
        fire: { type: 'spiral', arms: 5, speed: 130, intervalMs: 95, phaseStep: 0.5 },
      },
    },
  ],

  // ---- 문어 빨판/아이템 로드아웃 (M5) ---------------------------------------
  tentacles: {
    count: 8, // 다리 = 강화 라인 수
    maxSuckersPerLine: 3,
    startSuckers: 1,
  },
  items: {
    suction: { autoPullRadius: 50 },
    ink: { radius: 120, cooldownMs: 6000 },
  },
  loadout: {
    slotsStart: 1, // 라인당 시작 빨판
    slotsMax: 3, // 라인당 최대 빨판
    slotUnlockCost: 25, // (미사용) 빨판 칸 해금 비용
    dropsPerWave: 2, // (미사용)
    // 동시에 장착 가능한 아이템 상한: 웨이브1=5, 웨이브마다 +2
    attachCapBase: 5,
    attachCapPerWave: 2,
    // 첫 빌드부터 만져볼 수 있게 시작 인벤토리 지급
    startInventory: { suction: 2, deflect: 2, ink: 1, fang: 1, speed: 1, graze: 1 },
    // 드랍 풀(가중치)
    dropPool: ['suction', 'deflect', 'ink', 'fang', 'suction', 'deflect', 'speed', 'graze', 'power'],
    // 카테고리별 파라미터 (스택 수와 진화로 강화)
    categories: {
      // --- 액티브/탄레이어 제어 (잡몹 HP 안 깎음) ---
      suction: { color: 0x35e0ff, baseRadius: 40, perStack: 16, pull: 300, evoRadius: 150, evoPull: 540 },
      deflect: { color: 0x9d7bff, basePoints: 2, perStack: 1, radius: 48, rotSpeed: 3.4, destroyR: 12, evoPoints: 10 },
      ink: { color: 0x4dd0a0, baseRadius: 95, perStack: 28, cooldownMs: 7000, perStackCdReduce: 1200, minCooldownMs: 2500 },
      fang: { color: 0xff5c7a, baseDmg: 14, perStack: 10, range: 170, fireMs: 280, evoDmgMul: 2 },
      // --- 패시브 ---
      speed: { color: 0xffe08a, perStack: 0.12 }, // 이동속도 +12%/스택
      graze: { color: 0x8affc0, perStack: 9 }, // 그레이즈 반경 +9/스택
      power: { color: 0xffa0d0, perStack: 0.25 }, // 탄 경제 에너지 배수 +25%/스택
    },
  },

  // ---- 아이템 픽업 (적 탄막 사이에 섞여 날아옴 → 주우면 빨판 자동 부착) -------
  itemDrop: {
    intervalMs: 7000, // 웨이브 중 이 간격마다 아이템 탄 1개 (빈도 ↓)
    speed: 68, // 느리게 날아와 잡기 쉽게
    radius: 9, // 아이템 탄 크기(=히트 판정 표시용)
    pickupRadius: 30, // 이 거리 안에 들어오면 획득
    // 역할이 분명한 4종만 드랍 (흡입/방어/먹물/송곳니)
    pool: ['suction', 'deflect', 'ink', 'fang'],
  },

  // ---- 난이도 램프 (초보자 적응 → 시간 흐름에 따라 탄막 증가) ----------------
  // 전투 누적 시간에 따라 적 탄 발사 빈도 배수가 startMul→endMul 로 상승.
  ramp: {
    startMul: 0.45, // 시작: 탄 밀도 45% (초반은 쉽게)
    endMul: 1.35, // 후반: 135% (빽빽하게)
    rampSeconds: 150, // 이 전투 누적 시간에 걸쳐 선형 상승
  },

  // ---- 문어 등급 업그레이드 (1~12) -----------------------------------------
  // 빌드 페이즈에서 [U] 로 에너지를 써 등급을 올린다. 외형 + 소폭 능력치 상승.
  grade: {
    max: 12,
    startCost: 40,
    costGrowth: 1.32, // 등급마다 비용 ×
    speedPerGrade: 0.02, // 등급당 이동속도 +2%
    grazePerGrade: 0.4, // 등급당 그레이즈 반경 +0.4
    energyPerGrade: 0.015, // 등급당 탄 경제 에너지 +1.5%
    // 외형 테마(보여준 아트의 색 단계). 실제 PNG 가 있으면 그 프레임으로 대체.
    themes: [
      { body: 0xd2d8e2, leg: 0xb0bac8, eye: 0x223044 }, // 1 은빛
      { body: 0xbcc4d0, leg: 0x9aa6b6, eye: 0x223044 }, // 2 은빛(진)
      { body: 0x5a93e4, leg: 0x3f70c4, eye: 0x0f2048 }, // 3 청색
      { body: 0x4aa2ff, leg: 0x3a7adc, eye: 0x0f2048 }, // 4 청색(밝)
      { body: 0x74b4ec, leg: 0x4f92d4, eye: 0x0f2048 }, // 5 강철청
      { body: 0x57ccff, leg: 0x3aa4e4, eye: 0x0f2048 }, // 6 시안청
      { body: 0xa06cff, leg: 0x7d4ddc, eye: 0x1a1030 }, // 7 보라
      { body: 0x7e4dd4, leg: 0x5a2faf, eye: 0x1a1030 }, // 8 보라(진)
      { body: 0xffd34d, leg: 0xe0a020, eye: 0x3a2400 }, // 9 황금
      { body: 0xffe686, leg: 0xf2bc34, eye: 0x3a2400 }, // 10 황금(밝)
      { body: 0xff9ad0, leg: 0x8affe0, eye: 0x202028, irid: true }, // 11 무지개
      { body: 0x4a3a6a, leg: 0x281f40, eye: 0xb060ff }, // 12 흑요석
    ],
  },

  // ---- 경로(웨이포인트) ------------------------------------------------------
  // arena 기준 0~1 비율 좌표. 코어는 마지막 점에 놓인다.
  path: [
    { x: 0.0, y: 0.18 }, // 좌측 진입구
    { x: 0.32, y: 0.18 },
    { x: 0.32, y: 0.8 },
    { x: 0.64, y: 0.8 },
    { x: 0.64, y: 0.32 },
    { x: 0.93, y: 0.32 }, // 코어
  ],
};
