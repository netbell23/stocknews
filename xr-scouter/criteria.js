// ============================================================
// 전투력 측정 기준 (Scouter Power Unit, SPU)
// ------------------------------------------------------------
// 최종 전투력 = 기본치(base) × 크기계수 × 오라변동 × 잠재력폭주
//  - 기본치: 대상 종류별 고유값 (아래 표. 기준: 일반 성인 = 5 SPU)
//  - 크기계수: 화면에서 차지하는 면적 비율 → 0.6 ~ 4.0배
//              (가까이 있거나 덩치가 클수록 위협도 상승)
//  - 오라변동: 0.85 ~ 1.25배 난수 (생체 오라는 항상 요동친다)
//  - 잠재력폭주: 사람 7% 확률 ×10~60, 동물 3% 확률 ×5~20
//              (숨겨진 잠재력 감지 시 측정치 폭등 → 9000 초과 가능)
// 등급: <10 일반인 / <50 격투가 / <200 전사 / <1000 엘리트
//       <9000 행성급 위협 / 9000 초과 = 측정 불가(스카우터 파손)
// ============================================================

// coco-ssd 클래스 → 한글명 / 분류 / 기본 전투력
const POWER_DB = {
  // ── 사람 ──────────────────────────────
  person:        { ko: '인간',       cat: 'human',  base: 5 },
  // ── 동물 ──────────────────────────────
  bird:          { ko: '새',         cat: 'animal', base: 6 },
  cat:           { ko: '고양이',     cat: 'animal', base: 12 },
  dog:           { ko: '개',         cat: 'animal', base: 25 },
  horse:         { ko: '말',         cat: 'animal', base: 180 },
  sheep:         { ko: '양',         cat: 'animal', base: 35 },
  cow:           { ko: '소',         cat: 'animal', base: 90 },
  elephant:      { ko: '코끼리',     cat: 'animal', base: 950 },
  bear:          { ko: '곰',         cat: 'animal', base: 1400 },
  zebra:         { ko: '얼룩말',     cat: 'animal', base: 160 },
  giraffe:       { ko: '기린',       cat: 'animal', base: 300 },
  // ── 사물 (일상) ───────────────────────
  bottle:        { ko: '병',         cat: 'object', base: 1 },
  cup:           { ko: '컵',         cat: 'object', base: 1 },
  fork:          { ko: '포크',       cat: 'object', base: 4 },
  knife:         { ko: '칼',         cat: 'object', base: 45 },
  spoon:         { ko: '숟가락',     cat: 'object', base: 2 },
  bowl:          { ko: '그릇',       cat: 'object', base: 1 },
  chair:         { ko: '의자',       cat: 'object', base: 3 },
  couch:         { ko: '소파',       cat: 'object', base: 4 },
  bed:           { ko: '침대',       cat: 'object', base: 2 },
  'potted plant':{ ko: '화분',       cat: 'object', base: 2 },
  'dining table':{ ko: '테이블',     cat: 'object', base: 3 },
  toilet:        { ko: '변기',       cat: 'object', base: 1 },
  tv:            { ko: 'TV',        cat: 'object', base: 5 },
  laptop:        { ko: '노트북',     cat: 'object', base: 8 },
  mouse:         { ko: '마우스',     cat: 'object', base: 1 },
  remote:        { ko: '리모컨',     cat: 'object', base: 1 },
  keyboard:      { ko: '키보드',     cat: 'object', base: 2 },
  'cell phone':  { ko: '스마트폰',   cat: 'object', base: 7 },
  microwave:     { ko: '전자레인지', cat: 'object', base: 20 },
  oven:          { ko: '오븐',       cat: 'object', base: 15 },
  toaster:       { ko: '토스터',     cat: 'object', base: 6 },
  refrigerator:  { ko: '냉장고',     cat: 'object', base: 12 },
  book:          { ko: '책',         cat: 'object', base: 3 },
  clock:         { ko: '시계',       cat: 'object', base: 1 },
  scissors:      { ko: '가위',       cat: 'object', base: 15 },
  'teddy bear':  { ko: '곰인형',     cat: 'object', base: 1 },
  vase:          { ko: '꽃병',       cat: 'object', base: 1 },
  umbrella:      { ko: '우산',       cat: 'object', base: 5 },
  backpack:      { ko: '배낭',       cat: 'object', base: 3 },
  'sports ball': { ko: '공',         cat: 'object', base: 4 },
  'baseball bat':{ ko: '야구배트',   cat: 'object', base: 30 },
  skateboard:    { ko: '스케이트보드', cat: 'object', base: 10 },
  banana:        { ko: '바나나',     cat: 'object', base: 1 },
  apple:         { ko: '사과',       cat: 'object', base: 1 },
  pizza:         { ko: '피자',       cat: 'object', base: 2 },
  donut:         { ko: '도넛',       cat: 'object', base: 1 },
  cake:          { ko: '케이크',     cat: 'object', base: 2 },
  // ── 사물 (탈것 = 고위협) ───────────────
  bicycle:       { ko: '자전거',     cat: 'object', base: 40 },
  motorcycle:    { ko: '오토바이',   cat: 'object', base: 250 },
  car:           { ko: '자동차',     cat: 'object', base: 450 },
  bus:           { ko: '버스',       cat: 'object', base: 900 },
  truck:         { ko: '트럭',       cat: 'object', base: 850 },
  train:         { ko: '기차',       cat: 'object', base: 2600 },
  boat:          { ko: '배',         cat: 'object', base: 500 },
  airplane:      { ko: '비행기',     cat: 'object', base: 3500 },
  'fire hydrant':{ ko: '소화전',     cat: 'object', base: 8 },
  'stop sign':   { ko: '정지표지판', cat: 'object', base: 2 },
  'traffic light':{ ko: '신호등',    cat: 'object', base: 2 },
};

// 카메라 없는 환경(글라스)용 시뮬레이션 스캔 후보 (가중치 = 등장 확률)
const SIM_TARGETS = [
  { cls: 'person', w: 30 }, { cls: 'cat', w: 12 }, { cls: 'dog', w: 12 },
  { cls: 'bird', w: 6 },   { cls: 'chair', w: 8 }, { cls: 'cup', w: 8 },
  { cls: 'laptop', w: 6 }, { cls: 'cell phone', w: 6 }, { cls: 'car', w: 5 },
  { cls: 'knife', w: 3 },  { cls: 'horse', w: 2 }, { cls: 'bear', w: 1 },
  { cls: 'elephant', w: 1 },
];

const CAT_INFO = {
  human:  { ko: '사람', color: '#00ff66' },
  animal: { ko: '동물', color: '#ffaa00' },
  object: { ko: '사물', color: '#00ccff' },
};

const GRADES = [
  { max: 10,       label: 'E급 · 일반인' },
  { max: 50,       label: 'D급 · 격투가' },
  { max: 200,      label: 'C급 · 전사' },
  { max: 1000,     label: 'B급 · 엘리트 전사' },
  { max: 9000,     label: 'A급 · 행성급 위협' },
  { max: Infinity, label: '측정 불가!!' },
];

function gradeOf(power) {
  return GRADES.find(g => power <= g.max).label;
}

// 전투력 계산 (기준 공식 구현)
// areaRatio: 대상 바운딩박스가 화면에서 차지하는 면적 비율 (0~1)
function computePower(cls, areaRatio) {
  const info = POWER_DB[cls] || { ko: cls, cat: 'object', base: 2 };
  const size = Math.min(4.0, Math.max(0.6, 0.6 + areaRatio * 5));
  const aura = 0.85 + Math.random() * 0.4;
  let burst = 1;
  if (info.cat === 'human'  && Math.random() < 0.07) burst = 10 + Math.random() * 50;
  if (info.cat === 'animal' && Math.random() < 0.03) burst = 5 + Math.random() * 15;
  const power = Math.max(1, Math.round(info.base * size * aura * burst));
  return { power, burst: burst > 1, info };
}

function pickSimTarget() {
  const total = SIM_TARGETS.reduce((s, t) => s + t.w, 0);
  let r = Math.random() * total;
  for (const t of SIM_TARGETS) { r -= t.w; if (r <= 0) return t.cls; }
  return 'person';
}
