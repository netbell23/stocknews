import { CONFIG } from '../config.js';
import { firePattern } from '../systems/patterns.js';
import { gradOrb, drawCuteEye, lighten, darken } from '../systems/gfx.js';

// =============================================================================
// Creep — 경로를 따라 코어로 전진하는 적.
// M1: 이동 + 코어 도달 시 코어 HP 깎기. (탄 발사/타워 피격은 이후 마일스톤)
// HP·속도·반경은 데이터(config)로 가진다.
// =============================================================================
export default class Creep {
  constructor(path, opts = {}) {
    const c = CONFIG.creep;
    this.path = path;
    this.x = path[0].x;
    this.y = path[0].y;
    this.seg = 0; // 현재 향하는 다음 웨이포인트 인덱스의 직전 세그먼트

    this.speed = opts.speed ?? c.speed;
    this.radius = opts.radius ?? c.radius;
    this.maxHp = opts.hp ?? c.hp;
    this.hp = this.maxHp;
    this.coreDamage = opts.coreDamage ?? c.coreDamage; // 코어 도달 시 피해(보스는 큼)

    this.alive = true;
    this.reachedCore = false; // 이번 스텝에 코어 도달했는지 (1프레임 신호)
    this.killed = false; // 처치됨 (에너지 보상 신호)
    this.isBoss = opts.boss ?? false; // 보스 = fang 의 표적 (M6)
    this.isElite = opts.elite ?? false; // 엘리트 = fang 의 표적
    this.bigTarget = this.isBoss || this.isElite; // fang 은 이것만 공격, 잡몹은 무효

    // 둔화(slow 타워, M4) — slowFactor 가 1 미만이면 감속
    this.slowFactor = 1;
    this.slowTimer = 0;

    // 탄막 발사 타이머. fireOffset 으로 크리프마다 위상을 어긋나게 한다(결정론적).
    this.fireSpec = opts.fire ?? c.fire;
    this.fireTimer = opts.fireOffset ?? 0;
    this.firePhase = opts.fireOffset ? opts.fireOffset * 0.001 : 0; // spiral/ring 회전 위상
  }

  takeDamage(n) {
    if (!this.alive) return;
    this.hp -= n;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.killed = true;
    }
  }

  applySlow(mul, ms) {
    // 더 강한 둔화로만 갱신, 시간은 연장
    this.slowFactor = Math.min(this.slowFactor, mul);
    this.slowTimer = Math.max(this.slowTimer, ms);
  }

  // ctx: { pool, target } — pool 에 탄을 쏘고 target(플레이어)을 조준한다.
  step(dt, ctx = {}) {
    if (!this.alive) return;

    // 마지막 웨이포인트(=코어)에 도달
    if (this.seg >= this.path.length - 1) {
      this.reachedCore = true;
      this.alive = false;
      return;
    }

    // 둔화 갱신
    if (this.slowTimer > 0) {
      this.slowTimer -= dt * 1000;
      if (this.slowTimer <= 0) this.slowFactor = 1;
    }

    const target = this.path[this.seg + 1];
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const dist = Math.hypot(dx, dy);
    const move = this.speed * this.slowFactor * dt;

    if (dist <= move || dist === 0) {
      this.x = target.x;
      this.y = target.y;
      this.seg++;
    } else {
      this.x += (dx / dist) * move;
      this.y += (dy / dist) * move;
    }

    // 전진하며 탄막 발사 (fireRate = 난이도 램프 배수: 클수록 자주 쏨)
    if (ctx.pool && this.fireSpec) {
      this.fireTimer += dt * 1000 * (ctx.fireRate ?? 1);
      if (this.fireTimer >= this.fireSpec.intervalMs) {
        this.fireTimer -= this.fireSpec.intervalMs;
        firePattern(ctx.pool, this.fireSpec, this.x, this.y, {
          target: ctx.target,
          phase: this.firePhase,
        });
        // spiral/ring 의 회전: 발사마다 위상 전진
        this.firePhase += this.fireSpec.phaseStep ?? 0;
      }
    }
  }

  draw(g, t = 0) {
    if (!this.alive) return;
    const ratio = Math.max(0, this.hp / this.maxHp);
    const R = this.radius;
    // 바닥 그림자
    g.fillStyle(0x010a12, 0.2);
    g.fillEllipse(this.x, this.y + R * 0.95, R * 1.9, R * 0.7);

    if (this.isBoss) {
      // 보스: 위협적인 큰 표적 (붉은 픽사풍 구체 + 사나운 큰 눈)
      const halo = R + 6 + Math.sin(t * 4) * 3;
      g.lineStyle(2, 0xff4d6d, 0.5);
      g.strokeCircle(this.x, this.y, halo + 8);
      gradOrb(g, this.x, this.y, R, R, lighten(0xd8324f, 0.5), darken(0x7a0e22, 0.2), 1, { steps: 12 });
      g.fillStyle(0xffffff, 0.5); g.fillCircle(this.x - R * 0.38, this.y - R * 0.44, R * 0.16);
      // 사나운 눈 (살짝 찡그림)
      drawCuteEye(g, this.x - R * 0.42, this.y - R * 0.1, R * 0.34, 0xffcf4d, 0, 0, 1);
      drawCuteEye(g, this.x + R * 0.42, this.y - R * 0.1, R * 0.34, 0xffcf4d, 0, 0, 1);
      g.lineStyle(3, 0x3a0e1a, 0.85);
      g.lineBetween(this.x - R * 0.7, this.y - R * 0.55, this.x - R * 0.18, this.y - R * 0.36);
      g.lineBetween(this.x + R * 0.7, this.y - R * 0.55, this.x + R * 0.18, this.y - R * 0.36);
      // 큰 HP 바
      const w = R * 2.4;
      g.fillStyle(0x141a26, 1); g.fillRect(this.x - w / 2, this.y - R - 14, w, 6);
      g.fillStyle(0xff5c7a, 1); g.fillRect(this.x - w / 2, this.y - R - 14, w * ratio, 6);
      return;
    }

    // 잡몹: 따뜻한 주황 픽사풍 구체 + 동그란 눈 (귀엽지만 적)
    gradOrb(g, this.x, this.y, R, R, lighten(0xff9a5c, 0.5), darken(0xc24a20, 0.1), 1, { steps: 8 });
    g.fillStyle(0xffffff, 0.5); g.fillCircle(this.x - R * 0.34, this.y - R * 0.4, R * 0.18);
    drawCuteEye(g, this.x - R * 0.3, this.y - R * 0.06, R * 0.32, 0x223044, 0, 0, 1);
    drawCuteEye(g, this.x + R * 0.3, this.y - R * 0.06, R * 0.32, 0x223044, 0, 0, 1);

    // HP 바
    const w = R * 2;
    g.fillStyle(0x141a26, 1); g.fillRect(this.x - w / 2, this.y - R - 9, w, 4);
    g.fillStyle(0x5cff8a, 1); g.fillRect(this.x - w / 2, this.y - R - 9, w * ratio, 4);
  }
}
