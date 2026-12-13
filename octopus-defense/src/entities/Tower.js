import { CONFIG } from '../config.js';
import { gradOrb, lighten, darken } from '../systems/gfx.js';

// =============================================================================
// Tower — 경로 옆에 배치, 사거리 내 크리프를 자동 조준·발사. (잡몹 킬 전담)
// 3종:
//   ice(아이스)     : 단일 표적 약한 데미지 + 강한 둔화(느리게)
//   cannon(탄)      : 단일 표적 주력 데미지
//   electric(전기)  : 느린 연사·적은 데미지지만 사거리 안 "전부"에 지지직 광역 타격
// =============================================================================
const COLORS = { ice: 0x6fd0ff, cannon: 0xffcf4d, electric: 0xc77bff };

export default class Tower {
  constructor(type, x, y) {
    const def = CONFIG.towers[type];
    this.type = type;
    this.x = x;
    this.y = y;
    this.range = def.range;
    this.dmg = def.dmg;
    this.fireMs = def.fireMs;
    this.slowMul = def.slowMul;
    this.slowMs = def.slowMs;
    this.areaZap = !!def.areaZap; // electric

    this.cooldown = 0;
    this.beamMs = 0;
    this.beamTo = null;
    this.zaps = []; // electric 의 다중 표적 위치
    this.angle = -Math.PI / 2;
    this.color = def.color ?? COLORS[type] ?? 0xffffff;
  }

  step(dt, creeps) {
    if (this.cooldown > 0) this.cooldown -= dt * 1000;
    if (this.beamMs > 0) this.beamMs -= dt * 1000;

    const R2 = this.range * this.range;

    if (this.areaZap) {
      // 전기: 사거리 안 모든 크리프를 동시에 타격
      const inRange = [];
      let nearest = null, nd2 = R2;
      for (const c of creeps) {
        if (!c.alive) continue;
        const d2 = (c.x - this.x) ** 2 + (c.y - this.y) ** 2;
        if (d2 <= R2) inRange.push(c);
        if (d2 <= nd2) { nd2 = d2; nearest = c; }
      }
      if (nearest) this.angle = Math.atan2(nearest.y - this.y, nearest.x - this.x);
      if (inRange.length && this.cooldown <= 0) {
        this.cooldown = this.fireMs;
        this.zaps = inRange.map((c) => ({ x: c.x, y: c.y }));
        for (const c of inRange) c.takeDamage(this.dmg);
        this.beamMs = 120;
      }
      return;
    }

    // ice / cannon: 가장 가까운 단일 표적
    let best = null;
    let bestD2 = R2;
    for (const c of creeps) {
      if (!c.alive) continue;
      const d2 = (c.x - this.x) ** 2 + (c.y - this.y) ** 2;
      if (d2 <= bestD2) { bestD2 = d2; best = c; }
    }
    if (best) this.angle = Math.atan2(best.y - this.y, best.x - this.x);
    if (best && this.cooldown <= 0) {
      this.cooldown = this.fireMs;
      best.takeDamage(this.dmg);
      if (this.slowMs) best.applySlow(this.slowMul, this.slowMs);
      this.beamMs = 70;
      this.beamTo = { x: best.x, y: best.y };
    }
  }

  // 지지직 번개(여러 꺾인 선분)
  drawZap(g, x1, y1, x2, y2, alpha) {
    const segs = 4;
    g.lineStyle(2, this.color, alpha);
    g.beginPath();
    g.moveTo(x1, y1);
    for (let s = 1; s < segs; s++) {
      const t = s / segs;
      const mx = x1 + (x2 - x1) * t + (Math.random() - 0.5) * 10;
      const my = y1 + (y2 - y1) * t + (Math.random() - 0.5) * 10;
      g.lineTo(mx, my);
    }
    g.lineTo(x2, y2);
    g.strokePath();
  }

  draw(g, showRange = false) {
    const r = CONFIG.build.towerRadius;
    if (showRange) {
      g.lineStyle(1, this.color, 0.16);
      g.strokeCircle(this.x, this.y, this.range);
    }
    // 발사 연출
    if (this.beamMs > 0) {
      const al = Math.min(1, this.beamMs / 70) * 0.85;
      if (this.areaZap) {
        for (const z of this.zaps) this.drawZap(g, this.x, this.y, z.x, z.y, al);
      } else if (this.beamTo) {
        g.lineStyle(this.type === 'cannon' ? 4 : 2, this.color, al);
        g.beginPath();
        g.moveTo(this.x, this.y);
        g.lineTo(this.beamTo.x, this.beamTo.y);
        g.strokePath();
      }
    }
    // 받침 (그라데이션 돔 + 바닥 그림자)
    g.fillStyle(0x010a12, 0.25); g.fillEllipse(this.x, this.y + r * 0.7, r * 2, r * 0.7);
    gradOrb(g, this.x, this.y, r, r, lighten(this.color, 0.55), darken(this.color, 0.55), 1, { steps: 9 });
    g.fillStyle(0xffffff, 0.5); g.fillCircle(this.x - r * 0.35, this.y - r * 0.4, r * 0.2);
    // 전기는 작은 코일 표식, 그 외는 포신
    if (this.areaZap) {
      g.lineStyle(2, 0xffffff, 0.9);
      g.strokeCircle(this.x, this.y, r - 7);
    } else {
      g.lineStyle(5, this.color, 1);
      g.beginPath();
      g.moveTo(this.x, this.y);
      g.lineTo(this.x + Math.cos(this.angle) * (r + 2), this.y + Math.sin(this.angle) * (r + 2));
      g.strokePath();
    }
  }
}
