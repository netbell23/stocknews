import { CONFIG } from '../config.js';
import { gradOrb } from '../systems/gfx.js';

// =============================================================================
// Core — 방어 대상. 크리프가 도달하면 HP가 깎이고, 0이면 패배.
// =============================================================================
export default class Core {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.maxHp = CONFIG.core.hp;
    this.hp = this.maxHp;
    this.radius = CONFIG.core.radius;
    this.pulse = 0;
    this.hitFlash = 0; // 피격 시 잠깐 번쩍
  }

  step(dt) {
    this.pulse += dt;
    if (this.hitFlash > 0) this.hitFlash -= dt;
  }

  takeDamage(n) {
    this.hp = Math.max(0, this.hp - n);
    this.hitFlash = 0.25;
  }

  get destroyed() {
    return this.hp <= 0;
  }

  draw(g) {
    const breathe = Math.sin(this.pulse * 3) * 3;
    const ratio = this.hp / this.maxHp;
    const R = this.radius;

    // 바닥 그림자
    g.fillStyle(0x010a12, 0.22); g.fillEllipse(this.x, this.y + R * 0.95, R * 2, R * 0.7);
    // 글로우 헤일로
    g.fillStyle(0x33d6ff, 0.12 + 0.1 * ratio); g.fillCircle(this.x, this.y, R + 16 + breathe);
    // 바깥 보호막 링
    g.lineStyle(2, 0x5fd0ff, 0.4); g.strokeCircle(this.x, this.y, R + 12 + breathe);

    // 금속 셸 (그라데이션 구체)
    gradOrb(g, this.x, this.y, R, R, this.hitFlash > 0 ? 0xffd0da : 0x2a5e80, 0x06182a, 1, { steps: 10 });
    // 빛나는 에너지 코어
    const cr = R * 0.55 + breathe * 0.5;
    gradOrb(g, this.x, this.y, cr, cr, 0xeafaff, 0x1c8fd0, 0.3 + 0.7 * ratio, { steps: 8, lx: -0.15, ly: -0.2 });
    g.fillStyle(0xffffff, 0.85 * ratio + 0.1); g.fillCircle(this.x - cr * 0.2, this.y - cr * 0.25, R * 0.16);
  }
}
