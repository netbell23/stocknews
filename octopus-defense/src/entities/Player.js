import { CONFIG } from '../config.js';
import { makeTentacles, aggregateLoadout, catColor } from '../systems/items.js';
import { gradOrb, drawCuteEye, lighten, darken } from '../systems/gfx.js';

// HSV(0~360,0~1,0~1) → 0xRRGGBB (무지개 등급용)
function hsv(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return ((Math.round((r + m) * 255) << 16) | (Math.round((g + m) * 255) << 8) | Math.round((b + m) * 255)) >>> 0;
}

// =============================================================================
// Player — 문어 기체.
// 8방향 이동 + 8개 다리(강화 라인)의 빨판 로드아웃을 보유.
// 핵심 설계: 화면의 몸·다리는 크지만 "실제 판정은 머리 중심의 작은 점뿐" 임을
//           항상 밝은 표식(흰 점 + 붉은 링)으로 보여준다. (설계 원칙 6 — 가독성)
// =============================================================================
export default class Player {
  constructor(x, y) {
    const p = CONFIG.player;
    this.x = x;
    this.y = y;
    this.speed = p.speed; // 기본 이동속도 (패시브로 배수 적용)
    this.lives = p.startLives;
    this.invulnMs = 0; // 피탄 후 무적 잔여(M2)
    this.simTime = 0; // 다리 흔들림용 누적 시간
    this.vx = 0; // 부드럽게 추적한 속도(촉수 관성 트레일용)
    this.vy = 0;

    // 문어 등급(1~12) — 빌드에서 업그레이드. 외형 + 소폭 능력치.
    this.grade = 1;

    // M5: 문어 빨판 로드아웃
    this.tentacles = makeTentacles();
    this.loadout = aggregateLoadout(this.tentacles);
  }

  // 빌드 페이즈에 장착/해금이 바뀌면 호출 → 통합 효과 재계산
  recomputeLoadout() {
    this.loadout = aggregateLoadout(this.tentacles);
  }

  // 현재 장착된 아이템 총 개수
  countAttached() {
    let n = 0;
    for (const t of this.tentacles) for (let i = 0; i < t.slots; i++) if (t.suckers[i]) n++;
    return n;
  }

  // 특정 카테고리 1개 소모(빨판에서 제거). 성공 시 true.
  consumeOne(cat) {
    for (const t of this.tentacles) {
      for (let i = t.slots - 1; i >= 0; i--) {
        if (t.suckers[i] === cat) { t.suckers[i] = null; this.recomputeLoadout(); return true; }
      }
    }
    return false;
  }

  // 아이템 픽업 시 빨판에 자동 부착(+필요하면 칸 자동 해금).
  // 같은 종류를 한 다리에 모으도록 우선 배치 → 자연스러운 진화 유도.
  // 반환: { placed, leg, slot, evolved } | { placed:false }(전부 가득)
  attachItem(cat) {
    const max = CONFIG.loadout.slotsMax;
    const ts = this.tentacles;
    const emptyUnlocked = (t) => {
      for (let i = 0; i < t.slots; i++) if (!t.suckers[i]) return i;
      return -1;
    };
    const hasCat = (t) => {
      for (let i = 0; i < t.slots; i++) if (t.suckers[i] === cat) return true;
      return false;
    };
    const place = (t, slot, unlock) => {
      if (unlock) t.slots += 1;
      t.suckers[slot] = cat;
      this.recomputeLoadout();
      const leg = ts.indexOf(t);
      return { placed: true, leg, slot, evolved: this.loadout.legs[leg]?.evolved || null };
    };
    // 1) 같은 종류 보유 다리의 빈 칸
    for (const t of ts) if (hasCat(t)) { const e = emptyUnlocked(t); if (e >= 0) return place(t, e, false); }
    // 2) 같은 종류 보유 다리에 칸 해금 후 배치(진화 유도)
    for (const t of ts) if (hasCat(t) && t.slots < max) return place(t, t.slots, true);
    // 3) 아무 다리의 빈 칸
    for (const t of ts) { const e = emptyUnlocked(t); if (e >= 0) return place(t, e, false); }
    // 4) 아무 다리 칸 해금 후 배치
    for (const t of ts) if (t.slots < max) return place(t, t.slots, true);
    // 5) 전부 가득
    return { placed: false };
  }

  get gradeSpeedBonus() {
    return 1 + CONFIG.grade.speedPerGrade * (this.grade - 1);
  }
  get gradeEnergyMul() {
    return 1 + CONFIG.grade.energyPerGrade * (this.grade - 1);
  }
  get effSpeed() {
    return this.speed * (this.loadout?.speedMul ?? 1) * this.gradeSpeedBonus;
  }
  get effGrazeRadius() {
    return CONFIG.player.grazeRadius + (this.loadout?.grazeAdd ?? 0) + CONFIG.grade.grazePerGrade * (this.grade - 1);
  }

  // 현재 등급의 외형 색(무지개 등급은 시간에 따라 색상 회전)
  gradeColors() {
    const theme = CONFIG.grade.themes[Math.min(this.grade, CONFIG.grade.themes.length) - 1];
    if (theme.irid) {
      const h = (this.simTime * 60) % 360;
      return { body: hsv(h, 0.55, 1), leg: hsv((h + 60) % 360, 0.6, 0.95), eye: theme.eye };
    }
    return theme;
  }

  // 고정 timestep 한 스텝. dt = 초 단위 고정값.
  step(dt, input, bounds) {
    this.simTime += dt;

    let dx = 0;
    let dy = 0;
    if (input.left) dx -= 1;
    if (input.right) dx += 1;
    if (input.up) dy -= 1;
    if (input.down) dy += 1;

    let tvx = 0;
    let tvy = 0;
    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy); // 대각선도 동일 속도
      dx /= len;
      dy /= len;
      let spd = this.effSpeed; // 패시브 속도 배수 포함
      if (input.absorb) spd *= CONFIG.player.absorbSlowMul; // 흡수 중 감속
      this.x += dx * spd * dt;
      this.y += dy * spd * dt;
      tvx = dx * spd;
      tvy = dy * spd;
    }
    // 속도를 부드럽게 추적 → 촉수가 이동 반대로 흐느적 끌림
    const k = Math.min(1, dt * 7);
    this.vx += (tvx - this.vx) * k;
    this.vy += (tvy - this.vy) * k;

    // 아레나 경계 안으로 클램프 (몸 반경 기준)
    const r = CONFIG.player.bodyRadius;
    this.x = Math.max(bounds.x + r, Math.min(bounds.x + bounds.w - r, this.x));
    this.y = Math.max(bounds.y + r, Math.min(bounds.y + bounds.h - r, this.y));

    if (this.invulnMs > 0) this.invulnMs -= dt * 1000;
  }

  get invulnerable() {
    return this.invulnMs > 0;
  }

  // 피탄 처리. 무적 중이면 무시(false). 라이프 소모 후 사망이면 true.
  hit() {
    if (this.invulnMs > 0) return { absorbed: false, dead: false };
    this.lives -= 1;
    this.invulnMs = CONFIG.player.invulnMs;
    return { absorbed: true, dead: this.lives <= 0 };
  }

  // 다리 하나의 휘는 경로점들을 계산(흐느적 파동 + 이동 관성 트레일).
  tentaclePoints(p, t, i) {
    const segs = 9;
    const total = p.bodyRadius + p.legLength;
    const segLen = total / segs;
    const baseAng = (i / p.legCount) * Math.PI * 2 + Math.PI / p.legCount;
    // 이동 반대 방향으로 끌리는 트레일(흐느적)
    const trailX = -this.vx;
    const trailY = -this.vy;

    let x = this.x + Math.cos(baseAng) * p.bodyRadius * 0.8;
    let y = this.y + Math.sin(baseAng) * p.bodyRadius * 0.8;
    const pts = [{ x, y }];
    for (let s = 1; s <= segs; s++) {
      const f = s / segs;
      // 진행하는 사인 파동을 각도에 더해 S자로 흐느적
      const wob = Math.sin(t * 3.0 - s * 0.85 + i * 0.9) * 0.30 * (0.4 + f);
      const a = baseAng + wob;
      x += Math.cos(a) * segLen;
      y += Math.sin(a) * segLen + f * 0.5; // 살짝 아래로 처짐
      // 끝일수록 이동 반대로 더 끌림
      const kk = f * f * 0.05;
      x += trailX * kk;
      y += trailY * kk;
      pts.push({ x, y });
    }
    return pts;
  }

  // 부드러운 테이퍼 튜브 + 음영으로 입체감 있게 촉수를 그린다.
  drawTentacle(g, p, t, i, theme, alpha, lr, tent) {
    const pts = this.tentaclePoints(p, t, i);
    const n = pts.length;
    const evolved = lr && lr.evolved;
    const col = evolved ? catColor(lr.evolved) : theme.leg;
    const wAt = (s) => Math.max(2.2, 9 * (1 - s / n)); // 끝으로 갈수록 가늘게

    // 1) 어두운 외곽(입체 림)
    for (let s = 0; s < n - 1; s++) {
      g.lineStyle(wAt(s) + 2, darken(col, 0.4), 0.9 * alpha);
      g.lineBetween(pts[s].x, pts[s].y, pts[s + 1].x, pts[s + 1].y);
    }
    // 2) 본체 + 관절을 둥글게(원으로 메워 매끈한 튜브)
    for (let s = 0; s < n; s++) {
      const w = wAt(s);
      g.fillStyle(col, 0.95 * alpha);
      g.fillCircle(pts[s].x, pts[s].y, w / 2);
      if (s < n - 1) { g.lineStyle(w, col, 0.95 * alpha); g.lineBetween(pts[s].x, pts[s].y, pts[s + 1].x, pts[s + 1].y); }
    }
    // 3) 윗면 하이라이트(튜브 광택)
    g.lineStyle(2.2, lighten(col, 0.55), 0.5 * alpha);
    for (let s = 0; s < Math.min(5, n - 1); s++) g.lineBetween(pts[s].x, pts[s].y - 1.5, pts[s + 1].x, pts[s + 1].y - 1.5);

    // 빨판(아이템 슬롯)
    if (tent) {
      for (let sIdx = 0; sIdx < tent.slots; sIdx++) {
        const pt = pts[Math.min(n - 1, 3 + sIdx * 2)];
        const cat = tent.suckers[sIdx];
        if (cat) {
          g.fillStyle(catColor(cat), alpha);
          g.fillCircle(pt.x, pt.y, 4);
          g.lineStyle(1, lighten(catColor(cat), 0.5), 0.7 * alpha);
          g.strokeCircle(pt.x, pt.y, 4);
        } else {
          g.fillStyle(darken(col, 0.25), 0.7 * alpha);
          g.fillCircle(pt.x, pt.y, 2.4);
        }
      }
    }
    // 진화 라인 끝 글로우
    if (evolved) {
      const tip = pts[n - 1];
      g.fillStyle(col, 0.5 * alpha);
      g.fillCircle(tip.x, tip.y, 8);
    }
  }

  draw(g) {
    const p = CONFIG.player;
    const t = this.simTime;
    const invuln = this.invulnMs > 0;
    const bodyAlpha = invuln ? 0.45 + 0.2 * Math.sin(t * 30) : 1; // 무적 깜빡임
    const theme = this.gradeColors();
    const R = p.bodyRadius;
    const legResolve = this.loadout?.legs ?? [];
    const behind = (i) => Math.sin((i / p.legCount) * Math.PI * 2 + Math.PI / p.legCount) < -0.05;

    // 바닥 그림자(입체 접지감)
    g.fillStyle(0x010a12, 0.22 * bodyAlpha);
    g.fillEllipse(this.x, this.y + R * 1.05, R * 2.1, R * 0.85);

    // 뒤쪽 촉수 (몸통 뒤 → 깊이감)
    for (let i = 0; i < p.legCount; i++) if (behind(i)) this.drawTentacle(g, p, t, i, theme, bodyAlpha, legResolve[i], this.tentacles?.[i]);

    // --- 몸통: 젤리 스쿼시 + 픽사풍 그라데이션 구체 ---
    const sq = Math.sin(t * 3) * 0.05;
    const rx = R * (1 - sq) * 1.05;
    const ry = R * (1 + sq) * 1.08;
    gradOrb(g, this.x, this.y, rx, ry, lighten(theme.body, 0.62), darken(theme.body, 0.55), bodyAlpha);
    // 상단 글로시 스페큘러
    g.fillStyle(lighten(theme.body, 0.92), 0.85 * bodyAlpha);
    g.fillEllipse(this.x - rx * 0.34, this.y - ry * 0.42, rx * 0.5, ry * 0.36);
    g.fillStyle(0xffffff, 0.55 * bodyAlpha);
    g.fillCircle(this.x - rx * 0.4, this.y - ry * 0.46, R * 0.12);
    // 하단 림 라이트(가장자리 반사광)
    g.lineStyle(2.5, lighten(theme.body, 0.5), 0.4 * bodyAlpha);
    g.beginPath(); g.arc(this.x, this.y, rx * 0.99, Math.PI * 0.08, Math.PI * 0.62); g.strokePath();

    // 큰 디즈니 눈 (이동 방향을 살짝 바라봄)
    const irisColor = theme.irid ? 0x39e0ff : 0x2aa0d8;
    const lookX = Math.max(-2.2, Math.min(2.2, this.vx * 0.012));
    const lookY = Math.max(-2, Math.min(2, this.vy * 0.012)) + Math.sin(t * 2.2) * 0.6;
    const eyeSize = R * 0.46;
    const eyeDX = R * 0.46;
    const eyeY = this.y - R * 0.04;
    drawCuteEye(g, this.x - eyeDX, eyeY, eyeSize, irisColor, lookX, lookY, bodyAlpha);
    drawCuteEye(g, this.x + eyeDX, eyeY, eyeSize, irisColor, lookX, lookY, bodyAlpha);
    // 작은 미소
    g.lineStyle(2, darken(theme.body, 0.55), 0.6 * bodyAlpha);
    g.beginPath(); g.arc(this.x, this.y + R * 0.42, R * 0.3, Math.PI * 0.15, Math.PI * 0.85); g.strokePath();

    // 앞쪽 촉수 (몸통 앞)
    for (let i = 0; i < p.legCount; i++) if (!behind(i)) this.drawTentacle(g, p, t, i, theme, bodyAlpha, legResolve[i], this.tentacles?.[i]);

    // --- 그레이즈 링 ---
    g.lineStyle(1.5, 0x5fd0ff, 0.45);
    g.strokeCircle(this.x, this.y, this.effGrazeRadius);

    // --- 히트박스 표식: 작은 점 + 붉은 링 (항상 밝게) ---
    g.fillStyle(0xffffff, 1);
    g.fillCircle(this.x, this.y, p.hitboxRadius);
    g.lineStyle(1.5, 0xff3b5c, 0.95);
    g.strokeCircle(this.x, this.y, p.hitboxRadius + 1.5);
  }
}
