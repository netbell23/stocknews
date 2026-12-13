import { CONFIG } from '../config.js';

// =============================================================================
// items.js — 빨판 아이템 카탈로그 + 리졸버(시스템의 심장).
//
// 데이터 구조:
//   octopus.tentacles[8] = { slots:number, suckers:[category|null, ...] }
//   item = category 문자열 (M5 는 tier 1 단일) — 'suction'|'ink'|'deflect'|'fang'|패시브
//
// 핵심 규칙(설계):
//   - 모든 아이템은 잡몹(일반 크리프) HP 를 깎지 않는다. (fang 만 보스/엘리트 전용)
//   - 한 다리에 같은 종류 3개 → 진화(세트 보너스).
//   - 여러 종류 섞으면 약하지만 다재다능.
// =============================================================================

export const CAT_LABEL = {
  suction: '흡입', deflect: '반사', ink: '먹물', fang: '송곳니',
  speed: '속도', graze: '그레이즈', power: '배수',
};
export const CAT_LETTER = {
  suction: 'S', deflect: 'D', ink: 'I', fang: 'F', speed: '»', graze: 'G', power: 'P',
};
export const CAT_ORDER = ['suction', 'deflect', 'ink', 'fang', 'speed', 'graze', 'power'];

export function catColor(cat) {
  return CONFIG.loadout.categories[cat]?.color ?? 0xffffff;
}

// 새 문어 다리 8개 생성 (시작 빨판 수만큼 슬롯 해금)
export function makeTentacles() {
  const { count, } = CONFIG.tentacles;
  const slots0 = CONFIG.loadout.slotsStart;
  const max = CONFIG.loadout.slotsMax;
  const arr = [];
  for (let i = 0; i < count; i++) {
    arr.push({ slots: slots0, suckers: new Array(max).fill(null) });
  }
  return arr;
}

// --- 리졸버: 한 다리의 빨판 구성 → 그 다리의 해석(이미터 사양) ---
export function resolveTentacleEmitter(tentacle) {
  const filled = [];
  for (let i = 0; i < tentacle.slots; i++) if (tentacle.suckers[i]) filled.push(tentacle.suckers[i]);
  const counts = {};
  for (const c of filled) counts[c] = (counts[c] || 0) + 1;
  const cats = Object.keys(counts);
  const mono = cats.length === 1 ? cats[0] : null;
  const evolved = mono && counts[mono] >= 3 ? mono : null; // 같은 종류 3 → 진화
  return { counts, cats, mono, evolved, n: filled.length };
}

// --- 8개 다리 → 통합 로드아웃 효과 ---
export function aggregateLoadout(tentacles) {
  const L = CONFIG.loadout.categories;
  const total = {};
  const evo = {};
  const legs = [];
  for (const t of tentacles) {
    const r = resolveTentacleEmitter(t);
    legs.push(r);
    for (const c in r.counts) total[c] = (total[c] || 0) + r.counts[c];
    if (r.evolved) evo[r.evolved] = true;
  }
  const stk = (c) => total[c] || 0;
  const out = { legs, total, evo };

  // 흡입: 자동 패시브 흡수(Shift 의 약한 상시판). 진화 → 소용돌이(광역).
  if (stk('suction') > 0) {
    const s = L.suction;
    out.suction = evo.suction
      ? { radius: s.evoRadius, pull: s.evoPull, evolved: true }
      : { radius: s.baseRadius + s.perStack * (stk('suction') - 1), pull: s.pull, evolved: false };
  }

  // 반사: 회전하는 디스트로이어 포인트 — 날아오는 적 탄을 소거(크리프엔 무해).
  if (stk('deflect') > 0) {
    const d = L.deflect;
    let points = 0;
    for (const lr of legs) {
      const c = lr.counts.deflect || 0;
      if (c > 0) points += lr.evolved === 'deflect' ? d.evoPoints : d.basePoints + d.perStack * (c - 1);
    }
    out.deflect = { points, radius: d.radius, rotSpeed: d.rotSpeed, destroyR: d.destroyR, evolved: !!evo.deflect };
  }

  // 먹물: SPACE 액티브 광역 폭탄 — "화면의 탄 전부" 제거.
  //   기본(1~2개): 쓰면 소모(빨판에서 사라짐) → 다시 주워 장착해야 함.
  //   진화(한 다리 3개): 소모되지 않는 상시 폭탄(쿨다운만).
  if (stk('ink') > 0) {
    out.ink = {
      enabled: true,
      fullScreen: true,
      cooldownMs: evo.ink ? L.ink.cooldownMs : 300,
      evolved: !!evo.ink,
      consumable: !evo.ink, // 진화 전엔 1회용
    };
  }

  // 송곳니: 보스/엘리트 같은 큰 단일 표적 전용 공격. 진화 → 데미지 ×N.
  if (stk('fang') > 0) {
    const f = L.fang;
    let dmg = 0;
    for (const lr of legs) {
      const c = lr.counts.fang || 0;
      if (c > 0) {
        let base = f.baseDmg + f.perStack * (c - 1);
        if (lr.evolved === 'fang') base *= f.evoDmgMul;
        dmg += base;
      }
    }
    out.fang = { dmg, range: f.range, fireMs: f.fireMs, evolved: !!evo.fang };
  }

  // 패시브
  out.speedMul = 1 + L.speed.perStack * stk('speed');
  out.grazeAdd = L.graze.perStack * stk('graze');
  out.energyMul = 1 + L.power.perStack * stk('power');
  return out;
}
