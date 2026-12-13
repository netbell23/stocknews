// ===== 우마왕 디펜스: 황금 탄막 — 튜닝값 전부 여기 =====
window.CFG = {
  // 맵 (왼쪽 기준 좌표, 오른쪽은 x 미러)
  ground: { w: 72, h: 44 },
  path: [ [-33,-8], [-7,-8], [-7,8], [-26.5,8], [-26.5,0], [-2.2,0] ], // 좌측 크립 경로
  // 길=골짜기(valley), 그 외 플레이영역=언덕(plateau)
  terrain: { plateau: 1.6, valley: -0.7, roadHalf: 1.5, blend: 2.0, edgeRise: 0.45 },
  heroBounds: { xMin: -32, xMax: -2.5, zMin: -10.5, zMax: 10.5 }, // 좌측 히어로 이동범위
  buildZone: { xMin: -32, xMax: -2.5, zMin: -10.5, zMax: 10.5 }, // 유닛 자유 배치 영역(좌측 기준)

  // 히어로
  hero: {
    speed: 14,          // 커서 추적 속도(lerp 기반 최대속도)
    bodyR: 1.0,
    energyMax: 100,     // 에너지바
    hitDmg: 12,         // 동전 피탄시 에너지 감소
    regen: 1.5,         // 초당 에너지 회복
    koSec: 5,           // 에너지 0 → 기절 시간
    axeReach: 2.05,     // 도끼 타격 거리(전방)
    axeR: 1.55,         // 도끼 그레이즈 반경
    grazeR: 2.2,        // (도끼 끝 기준) 스침 인정 반경 — 탄을 없애지 않음
    grazePoint: 2,      // 그레이즈 1회당 포인트
    grazeEnergy: 1.4,   // 그레이즈 1회당 에너지 충전
    swingSpeed: 9.0,    // 상하 내려치기 위상 속도(rad/s)
    chopUp: -1.55,      // 도끼 들어올린 각(rad, arm.rotation.x)
    chopDown: 0.6,      // 내려친 각(rad)
    staggerSec: 0.3,    // 피탄 경직
  },

  // 빨간 탄막(몹·보스가 분사) — 히어로는 없애지 않고 스치며 에너지를 모은다
  coin: {
    r: 0.5, max: 700,
    lifeSec: 9,
    colDanger: 0xff3020, // 위험 탄(빨강)
    colGrazed: 0xff8c20, // 스친 탄(주황 — 여전히 위험)
    emissive: 0x3a0a06,
  },

  // 몹이 발사하는 탄막
  creepFire: {
    normal: { every: 2.2, n: 1, spread: 0,    speed: 4.6 },
    fast:   { every: 1.8, n: 1, spread: 0,    speed: 5.4 },
    tank:   { every: 2.6, n: 3, spread: 0.28, speed: 4.2 },
    boss:   { every: 1.1, n: 8, spread: 6.28, speed: 4.0 }, // 전방위 링
    startDelay: 0.6,
  },
  barrage: {
    durBase: 17,         // 적 히어로 탄막 지속(초)
    fireIntBase: 0.5,    // 발사 간격(난이도/웨이브로 감소)
    speedBase: 6.2,
  },

  // 티어 소환: 포인트를 모아 원하는 등급을 직접 소환(등급 내 유닛 종류는 랜덤)
  summon: {
    startPoints: 30,
    costs: [12, 38, 95, 250],   // 일반/희귀/영웅/전설 비용
    inflation: 0.04,            // 소환할수록 비용 소폭 상승(누적 소환수 기준)
    maxUnits: 40,               // 진영당 최대 유닛 수
  },
  killPoint: 0,          // 포인트는 오직 도끼 그레이즈로만 (처치는 방어용)

  // 유닛 (base 스탯, 등급 배율 적용)
  rarityMul:  { dmg: [1, 2.4, 6.0, 16], range: [1, 1.12, 1.25, 1.42], aoe: [1, 1.3, 1.65, 2.1] },
  rarityName: ['일반','희귀','영웅','전설'],
  rarityColor: [0xbfc7cf, 0x3da9ff, 0xb05cff, 0xffb020],
  units: {
    warrior: { name:'전사',   dmg: 9,  rate: 0.85, range: 3.4, aoe: 0,   color: 0xc0392b },
    archer:  { name:'궁수',   dmg: 7,  rate: 0.55, range: 9.5, aoe: 0,   color: 0x27ae60 },
    mage:    { name:'마법사', dmg: 14, rate: 1.6,  range: 7.5, aoe: 1.9, color: 0x2980d9 },
    warlock: { name:'흑마법사',dmg: 10, rate: 1.8,  range: 8.0, aoe: 1.6, color: 0x8e44ad, dot: 4 },
    slime:   { name:'슬라임', dmg: 6,  rate: 1.2,  range: 5.0, aoe: 1.5, color: 0x1abc9c, slow: 0.4 },
  },

  // 무적 모드
  invincible: { needLegendary: 3, axeDmg: 220, axeTick: 0.12 },

  // 웨이브 / 레벨디자인 (30웨이브 ≈ 35~50분)
  waves: {
    count: 30,
    buildSec: 12,        // 웨이브 사이 준비시간
    maxSec: 80,          // 웨이브 강제 진행 시간
    creepBase: 10, creepInc: 2,        // 마리수 = base + inc*(w-1) (진영당)
    hpBase: 34, hpGrow: 1.21,          // HP = base * grow^(w-1)
    speed: 1.75,
    spawnInt: 1.4,       // 스폰 간격(초) — 웨이브 갈수록 약간 감소
    bossEvery: 10,       // 10/20/30 보스
    tankEvery: 5,        // 5의 배수 웨이브에 탱커 섞임
  },
  castleHP: { easy: 30, normal: 20, hard: 12 },
  diff: {
    easy:   { hp: 0.7,  coinInt: 1.25, coinSpd: 0.85, label: 'Easy'   },
    normal: { hp: 1.0,  coinInt: 1.0,  coinSpd: 1.0,  label: 'Normal' },
    hard:   { hp: 1.45, coinInt: 0.72, coinSpd: 1.18, label: 'Hard'   },
  },

  // 눈 덮인 노르드 마을 팔레트 (과노출 방지 위해 눈을 청회색으로)
  colors: {
    grassA: 0xbcc8d8, grassB: 0xa2b2c6, // 눈(언덕) — 흰색 아님, 음영 보이게
    road: 0x9a8f78, roadEdge: 0x82785f, // 다져진 눈/흙길(골짜기)
    snowGrass: 0x6f8a5a,                // 드러난 마른 풀
    sky: 0x84b2e0,                      // 맑은 겨울 하늘
  },
};
