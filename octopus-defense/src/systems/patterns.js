import { CONFIG } from '../config.js';

const DEG = Math.PI / 180;

// =============================================================================
// patterns.js — 파라미터화된 적 탄 이미터.
// 모든 패턴은 발사 수·간격·속도·각도만 바꿔 재사용한다.
// 사용: firePattern(pool, spec, ox, oy, ctx)
//   spec.type: 'aimed' | 'ring' | 'fan' | 'spiral'  (M2 는 aimed 만 사용)
//   ctx: { target?:{x,y}, phase? }  — 조준/위상 정보
//
// M4 에서 ring/fan/spiral 을 활성화한다(자리만 잡아둠).
// =============================================================================
export function firePattern(pool, spec, ox, oy, ctx = {}) {
  switch (spec.type) {
    case 'aimed':
      return fireAimed(pool, spec, ox, oy, ctx);
    case 'ring':
      return fireRing(pool, spec, ox, oy, ctx);
    case 'fan':
      return fireFan(pool, spec, ox, oy, ctx);
    case 'spiral':
      return fireSpiral(pool, spec, ox, oy, ctx);
    default:
      return 0;
  }
}

function emit(pool, ox, oy, angle, speed, kind) {
  return pool.spawn(ox, oy, Math.cos(angle) * speed, Math.sin(angle) * speed, CONFIG.bullet.radius, kind);
}

// 조준탄: 타깃 방향으로 count 발(옵션 spread 부채꼴).
function fireAimed(pool, spec, ox, oy, ctx) {
  const t = ctx.target;
  const base = t ? Math.atan2(t.y - oy, t.x - ox) : -Math.PI / 2;
  const count = spec.count ?? 1;
  const spread = (spec.spreadDeg ?? 0) * DEG;
  const start = base - spread / 2;
  const stepA = count > 1 ? spread / (count - 1) : 0;
  let n = 0;
  for (let i = 0; i < count; i++) {
    if (emit(pool, ox, oy, start + stepA * i, spec.speed, spec.kind ?? 0) >= 0) n++;
  }
  return n;
}

// n-way 방사 (M4)
function fireRing(pool, spec, ox, oy, ctx) {
  const count = spec.count ?? 12;
  const off = (spec.offsetDeg ?? 0) * DEG + (ctx.phase ?? 0);
  let n = 0;
  for (let i = 0; i < count; i++) {
    if (emit(pool, ox, oy, off + (i / count) * Math.PI * 2, spec.speed, spec.kind ?? 0) >= 0) n++;
  }
  return n;
}

// 부채꼴 스프레드 (M4)
function fireFan(pool, spec, ox, oy, ctx) {
  const t = ctx.target;
  const base = t ? Math.atan2(t.y - oy, t.x - ox) : -Math.PI / 2;
  const count = spec.count ?? 5;
  const spread = (spec.spreadDeg ?? 40) * DEG;
  const start = base - spread / 2;
  const stepA = count > 1 ? spread / (count - 1) : 0;
  let n = 0;
  for (let i = 0; i < count; i++) {
    if (emit(pool, ox, oy, start + stepA * i, spec.speed, spec.kind ?? 0) >= 0) n++;
  }
  return n;
}

// 회전 나선 (M4) — ctx.phase 가 매 발사마다 증가
function fireSpiral(pool, spec, ox, oy, ctx) {
  const arms = spec.arms ?? 1;
  const phase = ctx.phase ?? 0;
  let n = 0;
  for (let a = 0; a < arms; a++) {
    if (emit(pool, ox, oy, phase + (a / arms) * Math.PI * 2, spec.speed, spec.kind ?? 0) >= 0) n++;
  }
  return n;
}
