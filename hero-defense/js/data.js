// ============================================================
// data.js — 영웅 디펜스 게임 데이터
// ============================================================

const ITEM_TIERS = {
  common:   { id:'common',   name:'일반', color:0xaaaaaa, labelColor:'#aaaaaa', runeSlots:0, mult:1.0,  price:50  },
  uncommon: { id:'uncommon', name:'고급', color:0x44cc44, labelColor:'#44cc44', runeSlots:0, mult:1.6,  price:150 },
  rare:     { id:'rare',     name:'희귀', color:0x4488ff, labelColor:'#4488ff', runeSlots:0, mult:2.5,  price:400 },
  legendary:{ id:'legendary',name:'전설', color:0xffaa00, labelColor:'#ffaa00', runeSlots:2, mult:4.0,  price:1200},
  immortal: { id:'immortal', name:'불멸', color:0xff44aa, labelColor:'#ff44aa', runeSlots:4, mult:7.0,  price:4000}
};
const TIER_ORDER = ['common','uncommon','rare','legendary','immortal'];

const CLASSES = {
  knight: {
    id:'knight', name:'기사', color:0x5599dd, textColor:'#5599dd',
    desc:'철옹성 방어로 전방을 사수하는 탱커. 높은 체력과 방어력.',
    role:'tank',
    base:{ hp:600, atk:50, def:65, spd:90, crit:5, critDmg:150, range:130, aspd:1200 },
    sprite:'knight',
    equipSlots:['weapon','shield','armor','gloves','boots'],
    skills:[
      { id:'shield_bash',   name:'방패 강타',    icon:'🛡', desc:'방패로 적을 강타해 스턴시킵니다.',         cd:5,  mpCost:0, maxLv:5 },
      { id:'taunt',         name:'도발',          icon:'📣', desc:'범위 내 모든 적을 자신에게 집중시킵니다.', cd:8,  mpCost:0, maxLv:5 },
      { id:'iron_will',     name:'강철 의지',     icon:'⚔', desc:'일시적으로 방어력을 대폭 증가시킵니다.',   cd:12, mpCost:0, maxLv:3 },
      { id:'holy_strike',   name:'성스러운 일격', icon:'✨', desc:'성스러운 힘이 깃든 강타로 HP를 흡혈.',     cd:10, mpCost:0, maxLv:5 },
      { id:'battle_cry',    name:'전투의 함성',   icon:'💪', desc:'아군 전체의 공격력을 일시 상승시킵니다.',  cd:20, mpCost:0, maxLv:3 },
      { id:'fortress',      name:'철옹성',        icon:'🏰', desc:'성채처럼 단단해져 피해를 크게 감소.',      cd:25, mpCost:0, maxLv:3 },
    ]
  },
  mage: {
    id:'mage', name:'마법사', color:0xff4444, textColor:'#ff4444',
    desc:'광역 마법으로 적 무리를 쓸어버리는 원소 마법사.',
    role:'aoe',
    base:{ hp:300, atk:100, def:18, spd:85, crit:10, critDmg:200, range:290, aspd:2200 },
    sprite:'mage',
    equipSlots:['staff','tome','robe','gloves','boots'],
    skills:[
      { id:'fireball',        name:'화염구',    icon:'🔥', desc:'폭발하는 화염구를 발사해 범위 피해.',   cd:4,  mpCost:0, maxLv:5 },
      { id:'ice_lance',       name:'얼음 창',   icon:'❄', desc:'얼음 창을 꿰뚫어 관통 피해 + 슬로우.', cd:6,  mpCost:0, maxLv:5 },
      { id:'chain_lightning', name:'연쇄 번개', icon:'⚡', desc:'번개가 적들 사이를 튀며 연쇄 피해.',    cd:8,  mpCost:0, maxLv:5 },
      { id:'meteor',          name:'메테오',    icon:'☄', desc:'하늘에서 거대한 운석을 소환합니다.',    cd:20, mpCost:0, maxLv:3 },
      { id:'blizzard',        name:'눈보라',    icon:'🌨', desc:'광역 얼음 폭풍으로 모든 적을 슬로우.',  cd:18, mpCost:0, maxLv:3 },
      { id:'arcane_surge',    name:'비전 파동', icon:'💜', desc:'비전 에너지가 모든 방향으로 폭발.',     cd:15, mpCost:0, maxLv:3 },
    ]
  },
  ranger: {
    id:'ranger', name:'레인저', color:0x44cc44, textColor:'#44cc44',
    desc:'빠른 연사와 높은 크리티컬로 적을 처리하는 원거리 궁수.',
    role:'ranged',
    base:{ hp:360, atk:72, def:28, spd:115, crit:18, critDmg:210, range:340, aspd:750 },
    sprite:'ranger',
    equipSlots:['bow','quiver','leather','gloves','boots'],
    skills:[
      { id:'multi_shot',      name:'다중 사격',   icon:'🏹', desc:'화살 여러 발을 동시에 발사합니다.',     cd:5,  mpCost:0, maxLv:5 },
      { id:'quick_shot',      name:'속사',         icon:'💨', desc:'공격 속도를 일시적으로 크게 높입니다.', cd:10, mpCost:0, maxLv:5 },
      { id:'rain_of_arrows',  name:'화살 비',      icon:'🌧', desc:'넓은 범위에 화살 비를 퍼붓습니다.',    cd:15, mpCost:0, maxLv:3 },
      { id:'eagle_eye',       name:'매의 눈',      icon:'🦅', desc:'크리티컬 확률과 사거리를 증가.',        cd:12, mpCost:0, maxLv:5 },
      { id:'shadow_step',     name:'그림자 도약',  icon:'👣', desc:'순간이동 후 치명타 확정 공격.',         cd:18, mpCost:0, maxLv:3 },
      { id:'explosive_arrow', name:'폭발 화살',    icon:'💥', desc:'착탄 시 폭발하는 화살을 발사합니다.',   cd:12, mpCost:0, maxLv:3 },
    ]
  },
  wizard: {
    id:'wizard', name:'위자드', color:0xaa44ff, textColor:'#aa44ff',
    desc:'단일 대상에 강력한 마법을 집중하는 비전 마법 전문가.',
    role:'burst',
    base:{ hp:280, atk:120, def:14, spd:80, crit:14, critDmg:220, range:260, aspd:2000 },
    sprite:'wizard',
    equipSlots:['wand','grimoire','robe','gloves','boots'],
    skills:[
      { id:'magic_missile', name:'마법 화살',   icon:'🔮', desc:'빠른 마법 화살을 연속으로 발사.',       cd:3,  mpCost:0, maxLv:5 },
      { id:'frost_nova',    name:'서리 폭발',   icon:'❄', desc:'주변 적을 얼려 이동 불가 상태로.',       cd:10, mpCost:0, maxLv:5 },
      { id:'arcane_blast',  name:'비전 폭발',   icon:'💜', desc:'강력한 비전 에너지를 단일 대상에.',      cd:8,  mpCost:0, maxLv:5 },
      { id:'mana_shield',   name:'마나 방벽',   icon:'🔵', desc:'마나로 피해를 흡수하는 방어막 생성.',    cd:15, mpCost:0, maxLv:3 },
      { id:'time_warp',     name:'시간 왜곡',   icon:'⏰', desc:'시간을 왜곡해 적을 극도로 슬로우.',     cd:20, mpCost:0, maxLv:3 },
      { id:'doom_bolt',     name:'파멸의 번개', icon:'⚡', desc:'파멸의 에너지를 담은 번개를 소환.',      cd:22, mpCost:0, maxLv:3 },
    ]
  },
  priest: {
    id:'priest', name:'사제', color:0xffcc00, textColor:'#ffcc00',
    desc:'아군을 치유하고 신성한 빛으로 지원하는 성직자.',
    role:'support',
    base:{ hp:340, atk:38, def:32, spd:90, crit:5, critDmg:140, range:210, aspd:2800 },
    sprite:'priest',
    equipSlots:['mace','holy_symbol','robe','gloves','boots'],
    skills:[
      { id:'heal',          name:'치유',       icon:'💚', desc:'대상 아군의 HP를 회복시킵니다.',         cd:6,  mpCost:0, maxLv:5 },
      { id:'holy_light',    name:'신성한 빛',  icon:'✨', desc:'범위 내 아군 전체를 치유합니다.',        cd:10, mpCost:0, maxLv:5 },
      { id:'bless',         name:'축복',       icon:'🌟', desc:'대상 아군의 공/방을 버프합니다.',         cd:12, mpCost:0, maxLv:5 },
      { id:'holy_nova',     name:'신성 폭발',  icon:'💥', desc:'신성한 빛이 폭발해 언데드에게 큰 피해.',  cd:15, mpCost:0, maxLv:3 },
      { id:'divine_shield', name:'신성 방벽',  icon:'🛡', desc:'아군 전체를 일시적으로 무적 상태로.',    cd:30, mpCost:0, maxLv:3 },
      { id:'resurrection',  name:'부활',       icon:'🌈', desc:'쓰러진 아군 영웅을 부활시킵니다.',      cd:60, mpCost:0, maxLv:3 },
    ]
  },
  hunter: {
    id:'hunter', name:'헌터', color:0xff8800, textColor:'#ff8800',
    desc:'다양한 함정과 독으로 적의 이동을 제어하는 사냥꾼.',
    role:'control',
    base:{ hp:380, atk:68, def:33, spd:105, crit:20, critDmg:190, range:270, aspd:1000 },
    sprite:'hunter',
    equipSlots:['crossbow','trap_kit','leather','gloves','boots'],
    skills:[
      { id:'bear_trap',      name:'곰 함정',     icon:'🪤', desc:'강력한 함정으로 적을 포박합니다.',      cd:8,  mpCost:0, maxLv:5 },
      { id:'snake_trap',     name:'독사 함정',   icon:'🐍', desc:'독을 방출하는 함정을 설치합니다.',      cd:6,  mpCost:0, maxLv:5 },
      { id:'aimed_shot',     name:'조준 사격',   icon:'🎯', desc:'치명적인 조준으로 큰 피해를 줍니다.',   cd:10, mpCost:0, maxLv:5 },
      { id:'volley',         name:'일제 사격',   icon:'🏹', desc:'범위 내 모든 적에게 화살을 퍼붓습니다.',cd:15, mpCost:0, maxLv:3 },
      { id:'camouflage',     name:'위장',         icon:'🌿', desc:'투명해져 크리티컬 확률을 폭발적으로 증가.', cd:20, mpCost:0, maxLv:3 },
      { id:'bestial_wrath',  name:'야수의 분노', icon:'🐺', desc:'맹수의 본능으로 공격력과 속도 대폭 증가.', cd:25, mpCost:0, maxLv:3 },
    ]
  },
  slayer: {
    id:'slayer', name:'슬레이어', color:0xff2244, textColor:'#ff2244',
    desc:'압도적인 공격력으로 적을 베어 쓰러뜨리는 검귀.',
    role:'dps',
    base:{ hp:450, atk:92, def:42, spd:98, crit:22, critDmg:260, range:105, aspd:850 },
    sprite:'slayer',
    equipSlots:['greatsword','belt','armor','gloves','boots'],
    skills:[
      { id:'whirlwind',       name:'회오리 베기',   icon:'🌀', desc:'주변 모든 적에게 회오리 피해.',        cd:6,  mpCost:0, maxLv:5 },
      { id:'execute',         name:'처형',           icon:'⚔', desc:'체력이 낮은 적에게 추가 피해를 줍니다.', cd:8, mpCost:0, maxLv:5 },
      { id:'berserker_rage',  name:'광전사의 분노', icon:'😤', desc:'분노해 공/속 대폭 증가, 방어력 감소.',  cd:15, mpCost:0, maxLv:5 },
      { id:'death_blow',      name:'치명적 일격',   icon:'💀', desc:'적에게 치명타 보장 강타를 퍼붓습니다.',  cd:10, mpCost:0, maxLv:5 },
      { id:'blood_frenzy',    name:'피의 광란',     icon:'🩸', desc:'적을 처치할 때마다 공격력 누적 증가.',   cd:0,  mpCost:0, maxLv:3 },
      { id:'soul_rend',       name:'영혼 분쇄',     icon:'💫', desc:'적의 영혼을 분쇄해 방어력을 무시.',     cd:20, mpCost:0, maxLv:3 },
    ]
  }
};

const CLASS_IDS = Object.keys(CLASSES);

// ─── 아이템 슬롯 정의 ──────────────────────────────────────────
const EQUIP_SLOTS = ['weapon','offhand','armor','gloves','boots'];
const ACCESSORY_SLOTS = ['necklace','earring','ring','bracelet'];
const ALL_SLOTS = [...EQUIP_SLOTS, ...ACCESSORY_SLOTS];

const SLOT_META = {
  weapon:      { name:'무기',       icon:'⚔',  baseStats:{ atk:30 } },
  offhand:     { name:'보조/방패',  icon:'🛡',  baseStats:{ def:22, hp:60 } },
  armor:       { name:'갑옷',       icon:'🧥',  baseStats:{ def:35, hp:100 } },
  gloves:      { name:'장갑',       icon:'🧤',  baseStats:{ atk:12, crit:5 } },
  boots:       { name:'신발',       icon:'👢',  baseStats:{ spd:10, def:8 } },
  necklace:    { name:'목걸이',     icon:'📿',  baseStats:{ hp:80, atk:8 } },
  earring:     { name:'귀걸이',     icon:'💎',  baseStats:{ crit:6, critDmg:20 } },
  ring:        { name:'반지',       icon:'💍',  baseStats:{ atk:15, def:10 } },
  bracelet:    { name:'팔찌',       icon:'🔮',  baseStats:{ hp:60, spd:5 } },
};

// Alias weapon/offhand per class
const CLASS_WEAPON_SLOT = {
  knight: { weapon:'weapon', offhand:'shield' },
  mage:   { weapon:'staff',  offhand:'tome' },
  ranger: { weapon:'bow',    offhand:'quiver' },
  wizard: { weapon:'wand',   offhand:'grimoire' },
  priest: { weapon:'mace',   offhand:'holy_symbol' },
  hunter: { weapon:'crossbow', offhand:'trap_kit' },
  slayer: { weapon:'greatsword', offhand:'belt' },
};

// ─── 룬 데이터 ─────────────────────────────────────────────────
const RUNE_DEFS = {
  r_flame:   { id:'r_flame',   name:'화염 룬',   type:'atk',     color:0xff4400, stat:'atk',     val:12, icon:'🔥' },
  r_storm:   { id:'r_storm',   name:'폭풍 룬',   type:'atk',     color:0xffaa00, stat:'aspd',    val:8,  icon:'⚡' },
  r_blood:   { id:'r_blood',   name:'혈사 룬',   type:'atk',     color:0xff0000, stat:'crit',    val:6,  icon:'🩸' },
  r_doom:    { id:'r_doom',    name:'파멸 룬',   type:'atk',     color:0xdd2200, stat:'critDmg', val:25, icon:'💀' },
  r_earth:   { id:'r_earth',   name:'대지 룬',   type:'def',     color:0x886600, stat:'def',     val:18, icon:'🌍' },
  r_life:    { id:'r_life',    name:'생명 룬',   type:'def',     color:0x00cc44, stat:'hp',      val:120,icon:'💚' },
  r_iron:    { id:'r_iron',    name:'철벽 룬',   type:'def',     color:0x777799, stat:'def',     val:28, icon:'🛡' },
  r_arcane:  { id:'r_arcane',  name:'비전 룬',   type:'mag',     color:0x8844ff, stat:'atk',     val:18, icon:'🔮' },
  r_frost:   { id:'r_frost',   name:'얼음 룬',   type:'mag',     color:0x44aaff, stat:'spd',     val:8,  icon:'❄' },
  r_thunder: { id:'r_thunder', name:'번개 룬',   type:'mag',     color:0xffff44, stat:'aspd',    val:12, icon:'⛈' },
  r_harmony: { id:'r_harmony', name:'공명 룬',   type:'special', color:0xffffff, stat:'all',     val:6,  icon:'✨' },
  r_divine:  { id:'r_divine',  name:'신성 룬',   type:'special', color:0xffdd88, stat:'critDmg', val:35, icon:'🌟' },
  r_void:    { id:'r_void',    name:'심연 룬',   type:'special', color:0x440088, stat:'range',   val:40, icon:'🌑' },
};

// 룬 테크트리 노드 (x,y는 UI 배치용)
const RUNE_TREE = [
  { id:'r_flame',   x:1, y:0, req:[] },
  { id:'r_earth',   x:1, y:4, req:[] },
  { id:'r_arcane',  x:1, y:8, req:[] },
  { id:'r_storm',   x:3, y:0, req:['r_flame'] },
  { id:'r_blood',   x:3, y:1, req:['r_flame'] },
  { id:'r_life',    x:3, y:3, req:['r_earth'] },
  { id:'r_iron',    x:3, y:5, req:['r_earth'] },
  { id:'r_frost',   x:3, y:7, req:['r_arcane'] },
  { id:'r_thunder', x:3, y:9, req:['r_arcane'] },
  { id:'r_doom',    x:5, y:0, req:['r_storm','r_blood'] },
  { id:'r_harmony', x:5, y:3, req:['r_life','r_frost'] },
  { id:'r_divine',  x:5, y:6, req:['r_iron','r_thunder'] },
  { id:'r_void',    x:5, y:9, req:['r_thunder','r_iron'] },
];

// ─── 보석/악세사리 베이스 데이터 ──────────────────────────────
const ACCESSORY_BASES = {
  necklace: [
    { name:'생명의 목걸이',  stat:'hp',      baseVal:80  },
    { name:'공격의 목걸이',  stat:'atk',     baseVal:12  },
    { name:'달빛 목걸이',    stat:'aspd',    baseVal:10  },
    { name:'용의 심장 목걸이', stat:'all',   baseVal:5   },
  ],
  earring: [
    { name:'크리티컬 귀걸이', stat:'crit',   baseVal:7   },
    { name:'치명타 귀걸이',   stat:'critDmg',baseVal:25  },
    { name:'다이아몬드 귀걸이',stat:'crit',  baseVal:10  },
    { name:'별빛 귀걸이',     stat:'atk',    baseVal:15  },
  ],
  ring: [
    { name:'전사의 반지',    stat:'atk',     baseVal:15  },
    { name:'수호의 반지',    stat:'def',     baseVal:18  },
    { name:'루비 반지',      stat:'atk',     baseVal:20  },
    { name:'사파이어 반지',  stat:'def',     baseVal:22  },
  ],
  bracelet: [
    { name:'신속의 팔찌',    stat:'spd',     baseVal:10  },
    { name:'생명의 팔찌',    stat:'hp',      baseVal:90  },
    { name:'공허 수정 팔찌', stat:'range',   baseVal:40  },
    { name:'흑요석 팔찌',    stat:'critDmg', baseVal:30  },
  ],
};

// ─── 적 데이터 ─────────────────────────────────────────────────
const ENEMY_DEFS = {
  // Act 1
  goblin:       { name:'고블린',      color:0x44aa44, size:18, hp:80,   atk:10, def:3,  spd:100, exp:5,   gold:3,   act:1 },
  goblin_archer:{ name:'고블린 궁수', color:0x228833, size:18, hp:65,   atk:14, def:2,  spd:90,  exp:7,   gold:5,   act:1 },
  slime:        { name:'슬라임',      color:0x66eeaa, size:22, hp:130,  atk:8,  def:8,  spd:55,  exp:6,   gold:4,   act:1 },
  orc:          { name:'오크 전사',   color:0x557733, size:28, hp:220,  atk:24, def:14, spd:75,  exp:15,  gold:10,  act:1 },
  goblin_king:  { name:'고블린 왕',   color:0x009900, size:44, hp:2000, atk:60, def:30, spd:65,  exp:100, gold:80,  act:1, isBoss:true },
  // Act 2
  skeleton:     { name:'해골 병사',   color:0xeeeebb, size:20, hp:160,  atk:28, def:10, spd:85,  exp:12,  gold:8,   act:2 },
  zombie:       { name:'좀비',        color:0x778844, size:26, hp:280,  atk:18, def:22, spd:45,  exp:14,  gold:9,   act:2 },
  dark_knight:  { name:'암흑 기사',   color:0x224488, size:30, hp:450,  atk:55, def:42, spd:72,  exp:30,  gold:22,  act:2 },
  lich:         { name:'리치',        color:0x8844aa, size:48, hp:5000, atk:100,def:60, spd:60,  exp:200, gold:160, act:2, isBoss:true },
  // Act 3
  imp:          { name:'임프',        color:0xcc2200, size:18, hp:220,  atk:50, def:18, spd:130, exp:20,  gold:14,  act:3 },
  fire_elem:    { name:'불의 정령',   color:0xff6600, size:26, hp:380,  atk:78, def:28, spd:90,  exp:35,  gold:25,  act:3 },
  demon:        { name:'악마',        color:0xaa0000, size:32, hp:650,  atk:92, def:50, spd:85,  exp:50,  gold:36,  act:3 },
  arch_demon:   { name:'대악마',      color:0xff0044, size:54, hp:10000,atk:180,def:100,spd:75,  exp:400, gold:300, act:3, isBoss:true },
  // Act 4
  golem:        { name:'석제 골렘',   color:0x886644, size:36, hp:900,  atk:100,def:85, spd:45,  exp:60,  gold:48,  act:4 },
  shadow_beast: { name:'그림자 짐승', color:0x220033, size:28, hp:550,  atk:130,def:60, spd:125, exp:65,  gold:50,  act:4 },
  void_walker:  { name:'공허 보행자', color:0x440088, size:30, hp:720,  atk:120,def:72, spd:100, exp:70,  gold:55,  act:4 },
  ancient_titan:{ name:'고대 티탄',   color:0x664422, size:60, hp:20000,atk:300,def:200,spd:55,  exp:800, gold:600, act:4, isBoss:true },
  // Act 5
  fallen_angel: { name:'타락 천사',   color:0xccaaff, size:32, hp:1100, atk:200,def:100,spd:115, exp:100, gold:80,  act:5 },
  void_dragon:  { name:'공허 용',     color:0x330066, size:42, hp:1800, atk:250,def:125,spd:95,  exp:130, gold:100, act:5 },
  death_god:    { name:'죽음의 신',   color:0x110022, size:66, hp:50000,atk:500,def:350,spd:65,  exp:2000,gold:1500,act:5, isBoss:true },
};

// ─── 챕터 구조 생성 ────────────────────────────────────────────
function buildChapters() {
  const actPools = {
    1: ['goblin','goblin_archer','slime','orc'],
    2: ['skeleton','zombie','dark_knight'],
    3: ['imp','fire_elem','demon'],
    4: ['golem','shadow_beast','void_walker'],
    5: ['fallen_angel','void_dragon'],
  };
  const actBoss = { 1:'goblin_king', 2:'lich', 3:'arch_demon', 4:'ancient_titan', 5:'death_god' };

  const chapters = [];
  for (let act = 1; act <= 5; act++) {
    for (let chap = 1; chap <= 10; chap++) {
      const gIdx = (act - 1) * 10 + chap;
      const diff = 1 + (gIdx - 1) * 0.28;
      const isBoss = (chap === 10);
      const isMini = (chap === 5);
      const pool = actPools[act];
      const waveCount = isBoss ? 5 : 3 + Math.floor(chap / 4);
      const waves = [];

      for (let w = 0; w < waveCount; w++) {
        const wave = [];
        if (isBoss && w === waveCount - 1) {
          wave.push({ type: actBoss[act], count:1, diff });
        } else {
          const types = pool.slice(0, Math.min(w + 1, pool.length));
          const total = 5 + chap * 2 + w * 2;
          types.forEach(t => wave.push({ type:t, count: Math.ceil(total / types.length), diff }));
          if (isMini && w === waveCount - 1) {
            wave.push({ type: actBoss[act], count:1, diff: diff * 0.5 });
          }
        }
        waves.push(wave);
      }
      chapters.push({ act, chap, gIdx, label:`${act}막 ${chap}장`, isBoss, isMini, diff, waves });
    }
  }
  return chapters;
}
const CHAPTERS = buildChapters();

// ─── 아이템 생성 헬퍼 ─────────────────────────────────────────
let _itemIdCounter = 1;
function makeItem(slot, tierId) {
  const tierData = ITEM_TIERS[tierId];
  const base = SLOT_META[slot] ? SLOT_META[slot].baseStats : { atk:20 };
  const stats = {};
  Object.keys(base).forEach(k => { stats[k] = Math.round(base[k] * tierData.mult); });
  return {
    uid: _itemIdCounter++,
    slot, tier:tierId,
    name: `${tierData.name} ${SLOT_META[slot]?.name || slot}`,
    stats,
    runeSlots: tierData.runeSlots,
    runes: Array(tierData.runeSlots).fill(null),
  };
}

function makeAccessory(slotId, tierId) {
  const tierData = ITEM_TIERS[tierId];
  const bases = ACCESSORY_BASES[slotId];
  const base = bases[Math.floor(Math.random() * bases.length)];
  const val = Math.round(base.baseVal * tierData.mult);
  return {
    uid: _itemIdCounter++,
    slot: slotId, tier: tierId,
    name: `${tierData.name} ${base.name}`,
    stats: { [base.stat]: val },
    runeSlots: tierData.runeSlots,
    runes: Array(tierData.runeSlots).fill(null),
    special: base.stat === 'all',
  };
}

function randomTierForAct(act) {
  const weights = {
    1: ['common','common','common','uncommon'],
    2: ['common','uncommon','uncommon','rare'],
    3: ['uncommon','rare','rare','legendary'],
    4: ['rare','rare','legendary','legendary'],
    5: ['legendary','legendary','immortal','immortal'],
  };
  const pool = weights[act] || weights[1];
  return pool[Math.floor(Math.random() * pool.length)];
}

function randomDropForAct(act) {
  if (Math.random() < 0.3) {
    const accSlots = ACCESSORY_SLOTS;
    return makeAccessory(accSlots[Math.floor(Math.random() * accSlots.length)], randomTierForAct(act));
  }
  const equipSlots = EQUIP_SLOTS;
  return makeItem(equipSlots[Math.floor(Math.random() * equipSlots.length)], randomTierForAct(act));
}

// ─── 초기 플레이어 상태 ────────────────────────────────────────
function createHeroState(classId) {
  const cls = CLASSES[classId];
  return {
    classId,
    level: 1,
    exp: 0,
    expNext: 100,
    skillPts: 0,
    skills: {},           // skillId -> level (0 = not learned)
    equipment: {},        // slot -> item | null
    accessories: {},      // slot -> item | null
    inventory: [],
    stats: { ...cls.base },
    buffs: [],
    alive: true,
    hp: cls.base.hp,
    maxHp: cls.base.hp,
  };
}

function calcStats(hero) {
  const cls = CLASSES[hero.classId];
  const s = { ...cls.base };
  const allItems = [...Object.values(hero.equipment || {}), ...Object.values(hero.accessories || {})].filter(Boolean);
  allItems.forEach(item => {
    Object.entries(item.stats).forEach(([k,v]) => { s[k] = (s[k]||0) + v; });
    (item.runes || []).filter(Boolean).forEach(runeId => {
      const r = RUNE_DEFS[runeId];
      if (!r) return;
      if (r.stat === 'all') {
        ['atk','def','hp','spd'].forEach(k => { s[k] = (s[k]||0) + r.val; });
      } else {
        s[r.stat] = (s[r.stat]||0) + r.val;
      }
    });
  });
  // Skill bonuses (simplified)
  (cls.skills||[]).forEach(sk => {
    const lv = (hero.skills[sk.id]||0);
    if (lv > 0) {
      if (sk.id === 'iron_will')    s.def  = Math.round(s.def  * (1 + lv * 0.12));
      if (sk.id === 'battle_cry')   s.atk  = Math.round(s.atk  * (1 + lv * 0.06));
      if (sk.id === 'eagle_eye')    s.crit += lv * 3;
      if (sk.id === 'quick_shot')   s.aspd  = Math.round(s.aspd * (1 - lv * 0.04));
      if (sk.id === 'berserker_rage') s.atk = Math.round(s.atk * (1 + lv * 0.08));
      if (sk.id === 'blood_frenzy') s.atk  = Math.round(s.atk  * (1 + lv * 0.05));
    }
  });
  s.maxHp = s.hp;
  return s;
}
