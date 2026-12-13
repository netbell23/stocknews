import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import Player from '../entities/Player.js';
import Creep from '../entities/Creep.js';
import Core from '../entities/Core.js';
import Tower from '../entities/Tower.js';
import BulletPool from '../systems/BulletPool.js';
import { CAT_ORDER, CAT_LABEL, CAT_LETTER, catColor } from '../systems/items.js';
import { gradOrb, lighten, darken } from '../systems/gfx.js';

// 색 보정: amt>0 밝게, amt<0 어둡게
function shade(hex, amt) {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  if (amt >= 0) return ((Math.round(r + (255 - r) * amt) << 16) | (Math.round(g + (255 - g) * amt) << 8) | Math.round(b + (255 - b) * amt)) >>> 0;
  const m = 1 + amt;
  return ((Math.round(r * m) << 16) | (Math.round(g * m) << 8) | Math.round(b * m)) >>> 0;
}

// =============================================================================
// GameScene — 게임의 심장. 고정 timestep 시뮬레이션 루프 + 렌더.
//
// 루프 구조 (결정론적 탄막을 위한 핵심):
//   update(time, delta)  ← Phaser가 매 프레임(가변 dt) 호출
//     accumulator += delta
//     while (accumulator >= fixedStepMs) { fixedStep(고정 dt); accumulator -= ... }
//     render()
//   => 시뮬레이션은 항상 1/60s 단위로만 전진. 프레임레이트가 흔들려도 결과 동일.
// =============================================================================
export default class GameScene extends Phaser.Scene {
  constructor() {
    super('Game');
  }

  create() {
    this.bounds = CONFIG.arena;
    this.buildPath();

    // 엔티티
    this.player = new Player(this.bounds.x + 130, this.bounds.y + this.bounds.h * 0.55);
    const last = this.path[this.path.length - 1];
    this.core = new Core(last.x, last.y);
    this.creeps = [];
    this.towers = [];
    this.bullets = new BulletPool();

    this.spawnTimer = 0;
    this.spawnCount = 0;
    this.toSpawn = 0; // 이번 웨이브에 남은 스폰 수
    this.accumulator = 0;
    this.gameOver = false;
    this.elapsed = 0;
    this.combatElapsed = 0; // 전투(웨이브) 누적 시간 → 난이도 램프
    this.energy = CONFIG.energy.start;

    // 페이즈: 'build'(웨이브 사이, 타워 배치) | 'wave'(전투)
    this.phase = 'build';
    this.wave = 0;
    this.selectedTower = 'cannon'; // 기본 = 탄(주력 데미지)
    this.ghost = null; // 배치 미리보기 좌표 {x,y}

    // 빨판 로드아웃: 아이템은 적 탄막 사이에서 주워 자동 부착(빌드 패널 없음)
    this.loadoutMode = false; // (미사용 — 호환용)
    this.itemSpawnTimer = 0;
    this.itemDropCount = 0;
    this.pickupMsg = null; // 방금 획득한 아이템 안내 {cat, ttl}
    this.deflectAngle = 0; // 반사 포인트 회전 위상
    this.inkCooldown = 0;
    this.fangCooldown = 0;
    this.inkRequested = false;
    this.inkFlash = 0; // 먹물 폭발 연출
    this.inkFlashR = 0;
    this.fangBeamMs = 0;
    this.fangBeamTo = null;
    this.captureFx = 0; // 탄 흡수 순간 피드백
    this.energyPulse = 0; // 에너지 획득 시 HUD 반짝임
    this.grazeSparks = []; // 그레이즈 임팩트 스파크 {x,y,ttl,max}

    // --- 그래픽 레이어 (깊이 순서: 아레나 < 탄 < 엔티티 < HUD) ---
    this.gfxStatic = this.add.graphics().setDepth(0); // 아레나/경로 (한 번만 그림)
    this.drawStatic();
    this.gfxOcean = this.add.graphics().setDepth(0.5); // 애니메이션 바다(빛줄기·기포·생물)
    this.initBubbles();
    this.initCritters();

    // 탄 렌더: 두 개의 Blitter (각각 1드로우콜) — 위험(빨강)/흡수가능(청록) 구분으로 가독성↑
    this.makeBulletTexture('bullet_danger', 0xff4d5e);
    this.makeBulletTexture('bullet_absorb', 0x46e6ff);
    this.bulletBlitter = this.add.blitter(0, 0, 'bullet_danger').setDepth(1);
    this.absorbBlitter = this.add.blitter(0, 0, 'bullet_absorb').setDepth(1);
    this.createBulletBobs();

    this.gfx = this.add.graphics().setDepth(2); // 동적 엔티티 (매 프레임 clear & redraw)

    // --- 입력 ---
    this.keys = this.input.keyboard.addKeys({
      up: 'W', down: 'S', left: 'A', right: 'D',
      up2: 'UP', down2: 'DOWN', left2: 'LEFT', right2: 'RIGHT',
      absorb: 'SHIFT', restart: 'R', start: 'SPACE',
      t1: 'ONE', t2: 'TWO', t3: 'THREE', loadout: 'E', upgrade: 'U',
    });
    this.absorbActive = false;
    // 화살표/스페이스가 페이지 스크롤 안 하도록 캡처
    this.input.keyboard.addCapture(['UP', 'DOWN', 'LEFT', 'RIGHT', 'SHIFT', 'SPACE']);

    // 마우스: 타워 배치 — 빌드·전투 어디서나 (피하면서 모은 에너지로 실시간 건설)
    this.input.on('pointermove', (p) => { this.ghost = { x: p.worldX, y: p.worldY }; });
    this.input.on('pointerdown', (p) => {
      if (this.gameOver) return;
      this.tryPlaceTower(p.worldX, p.worldY);
    });

    // --- HUD ---
    this.hud = this.add.text(this.bounds.x, 14, '', {
      fontFamily: 'monospace', fontSize: '16px', color: '#cfe8ff',
    }).setDepth(5);
    this.add.text(this.bounds.x + this.bounds.w, 14, 'M6 — 보스 + 손맛', {
      fontFamily: 'monospace', fontSize: '14px', color: '#5b6b82',
    }).setOrigin(1, 0).setDepth(5);
    this.help = this.add.text(
      this.bounds.x, 32, '',
      { fontFamily: 'monospace', fontSize: '12px', color: '#54637a' }
    ).setDepth(5);

    // 페이즈 배너 (빌드 페이즈 중앙 안내)
    this.banner = this.add.text(CONFIG.width / 2, this.bounds.y + 70, '', {
      fontFamily: 'monospace', fontSize: '22px', color: '#7fe0ff', align: 'center', lineSpacing: 6,
    }).setOrigin(0.5).setDepth(5);

    // 아이템 획득 안내 라벨 (문어 위에 잠깐)
    this.pickupLabel = this.add.text(0, 0, '', {
      fontFamily: 'monospace', fontSize: '14px', color: '#eafff5', fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(8).setVisible(false);

    // 그레이즈/흡수 "+E" 떠오르는 숫자 팝업 풀 (재사용)
    this.popups = [];
    for (let i = 0; i < 14; i++) {
      const tx = this.add.text(0, 0, '', { fontFamily: 'monospace', fontSize: '16px', color: '#9ff0ff', fontStyle: 'bold', stroke: '#04323a', strokeThickness: 3 })
        .setOrigin(0.5).setDepth(7).setVisible(false);
      this.popups.push({ tx, ttl: 0, x: 0, y: 0 });
    }

    // --- 타워 건설 독 (하단): 에너지 → 타워 연결을 명확히 ---
    this.gfxDock = this.add.graphics().setDepth(4);
    const mkT = (size, color, bold) => this.add.text(0, 0, '', { fontFamily: 'monospace', fontSize: size, color, fontStyle: bold ? 'bold' : 'normal' }).setDepth(6);
    this.dockUI = {
      energyVal: mkT('17px', '#aef6ff', true),
      energySub: mkT('11px', '#6b86a0', false),
      cards: CONFIG.towerOrder.map(() => ({
        name: mkT('13px', '#dfeeff', true).setOrigin(0.5, 0),
        cost: mkT('14px', '#86ffd0', true).setOrigin(0.5, 0),
        note: mkT('10px', '#86ffd0', false).setOrigin(0.5, 0),
      })),
    };
    this.dockUI.energySub.setText('탄을 모아 충전 → 타워 건설');

    // --- 패배/승리 오버레이 ---
    this.overlay = this.add
      .text(CONFIG.width / 2, CONFIG.height / 2, '', {
        fontFamily: 'monospace', fontSize: '46px', color: '#ff3b5c',
        align: 'center', lineSpacing: 10,
      })
      .setOrigin(0.5)
      .setDepth(10);
  }

  // 0~1 비율 경로를 아레나 절대좌표로 변환.
  // 맵 에디터에서 저장한 커스텀 맵(localStorage)이 있으면 그것을 우선 사용.
  buildPath() {
    const a = this.bounds;
    let pts = CONFIG.path;
    try {
      const raw = localStorage.getItem('octo_active_map');
      if (raw) {
        const m = JSON.parse(raw);
        if (Array.isArray(m) && m.length >= 2) pts = m;
      }
    } catch (e) { /* 잘못된 저장값은 무시하고 기본 맵 사용 */ }
    this.activeMapName = (() => { try { return localStorage.getItem('octo_active_map_name') || '기본'; } catch (e) { return '기본'; } })();
    this.path = pts.map((p) => ({ x: a.x + p.x * a.w, y: a.y + p.y * a.h }));
  }

  spawnCreep() {
    const cw = this.currentWave;
    let opts;
    if (cw?.boss && this.spawnedThisWave === 0) {
      // 보스 웨이브 첫 스폰 = 보스 (이후엔 호위 잡몹)
      opts = { ...cw.boss, boss: true };
    } else {
      const cr = cw?.creep ?? CONFIG.creep;
      opts = { hp: cr.hp, speed: cr.speed, radius: cr.radius, fire: cr.fire };
    }
    const interval = opts.fire.intervalMs;
    opts.fireOffset = (this.spawnCount * 0.37 * interval) % interval;
    this.creeps.push(new Creep(this.path, opts));
    this.spawnCount++;
    this.spawnedThisWave++;
  }

  // ---- Phaser 진입점: 가변 dt 를 받아 고정 스텝으로 쪼갠다 ----
  update(time, delta) {
    if (this.gameOver) {
      if (Phaser.Input.Keyboard.JustDown(this.keys.restart)) this.scene.restart();
      return;
    }

    // 타워 선택(1/2/3) · 등급업(U)은 빌드·전투 어디서나 가능 → 웨이브 중에도 건설
    if (Phaser.Input.Keyboard.JustDown(this.keys.t1)) this.selectedTower = CONFIG.towerOrder[0];
    if (Phaser.Input.Keyboard.JustDown(this.keys.t2)) this.selectedTower = CONFIG.towerOrder[1];
    if (Phaser.Input.Keyboard.JustDown(this.keys.t3)) this.selectedTower = CONFIG.towerOrder[2];
    if (Phaser.Input.Keyboard.JustDown(this.keys.upgrade)) this.upgradeGrade();
    if (this.phase === 'build') {
      if (Phaser.Input.Keyboard.JustDown(this.keys.start)) this.startWave(); // SPACE=웨이브 시작
    } else {
      if (Phaser.Input.Keyboard.JustDown(this.keys.start)) this.inkRequested = true; // SPACE=먹물
    }

    this.accumulator += Math.min(delta, CONFIG.maxAccumulatorMs);
    const stepMs = CONFIG.fixedStepMs;
    const dt = stepMs / 1000; // 고정 dt (초)
    while (this.accumulator >= stepMs) {
      this.fixedStep(dt);
      this.accumulator -= stepMs;
    }

    this.render();
  }

  // 전투 누적 시간에 따른 탄 발사 빈도 배수 (초반 적게 → 후반 많게)
  rampFactor() {
    const r = CONFIG.ramp;
    const tt = Math.min(1, this.combatElapsed / r.rampSeconds);
    return r.startMul + (r.endMul - r.startMul) * tt;
  }

  startWave() {
    if (this.wave >= CONFIG.waveList.length) return; // 모든 웨이브 완료
    this.wave += 1;
    this.currentWave = CONFIG.waveList[this.wave - 1];
    this.phase = 'wave';
    this.toSpawn = this.currentWave.count;
    this.spawnedThisWave = 0;
    this.spawnTimer = this.currentWave.spawnMs; // 첫 마리 즉시
    this.itemSpawnTimer = 0;
  }

  endWave() {
    this.phase = 'build';
    // 빌드 페이즈는 차분하게: 남은 탄 정리
    const b = this.bullets;
    for (let i = 0; i < b.cap; i++) if (b.active[i]) b.free(i);
    // 마지막 웨이브까지 클리어 → 승리
    if (this.wave >= CONFIG.waveList.length) {
      this.endGame('승리 — ALL WAVES CLEARED', true);
    }
  }

  // 아이템 탄 1개를 임의 크리프 위치에서 플레이어 쪽으로 발사 (탄막 사이에 섞임)
  spawnItemBullet() {
    if (this.creeps.length === 0) return;
    const pool = CONFIG.itemDrop.pool;
    const cat = pool[this.itemDropCount % pool.length]; // 순환 → 모든 종류 고루 등장
    const ci = CAT_ORDER.indexOf(cat);
    const src = this.creeps[this.itemDropCount % this.creeps.length];
    this.itemDropCount++;
    const ang = Math.atan2(this.player.y - src.y, this.player.x - src.x);
    const sp = CONFIG.itemDrop.speed;
    this.bullets.spawnItem(src.x, src.y, Math.cos(ang) * sp, Math.sin(ang) * sp, ci);
  }

  // 아이템 탄 처리: 흡수/흡입 필드면 끌어당기고, 픽업 반경 안에 들면 자동 부착
  updateItems(dt) {
    const b = this.bullets;
    const px = this.player.x;
    const py = this.player.y;
    const pr = CONFIG.itemDrop.pickupRadius;
    const pr2 = pr * pr;
    let fieldR = 0;
    if (this.absorbActive) fieldR = CONFIG.player.absorbRadius;
    const su = this.player.loadout?.suction;
    if (su && su.radius > fieldR) fieldR = su.radius;
    const fieldR2 = fieldR * fieldR;
    const pull = CONFIG.player.absorbPullSpeed * 0.7 * dt;

    if (this.pickupMsg) { this.pickupMsg.ttl -= dt; if (this.pickupMsg.ttl <= 0) this.pickupMsg = null; }

    for (let i = 0; i < b.cap; i++) {
      if (!b.active[i] || b.kind[i] !== 2) continue;
      const dx = px - b.x[i];
      const dy = py - b.y[i];
      const d2 = dx * dx + dy * dy;
      if (d2 <= pr2) {
        const cat = CAT_ORDER[b.itemCat[i]];
        b.free(i);
        this.captureFx = 1;
        // 동시 장착 상한 초과 시 장착 불가
        if (this.player.countAttached() >= this.attachCap()) {
          this.pickupMsg = { cat, full: true, ttl: 1.4 };
        } else {
          const res = this.player.attachItem(cat);
          if (res.placed) this.pickupMsg = { cat, evolved: res.evolved, ttl: 1.4 };
        }
        continue;
      }
      // 필드 안이면 살짝 끌어당겨 잡기 쉽게
      if (fieldR2 > 0 && d2 <= fieldR2) {
        const d = Math.sqrt(d2) || 1;
        const step = Math.min(pull, d);
        b.x[i] += (dx / d) * step;
        b.y[i] += (dy / d) * step;
      }
    }
  }

  gainEnergy(base) {
    const amt = Math.round(base * (this.player.loadout?.energyMul ?? 1) * this.player.gradeEnergyMul);
    this.energy += amt;
    this.energyPulse = 1; // HUD 에너지 반짝임
    return amt;
  }

  // 동시 장착 상한: 웨이브1=5, 웨이브마다 +2
  attachCap() {
    const w = Math.max(1, this.wave);
    return CONFIG.loadout.attachCapBase + (w - 1) * CONFIG.loadout.attachCapPerWave;
  }

  // 임팩트 스파크 추가 (graze/kill/ink 공용)
  addSpark(x, y, color, scale, ttl) {
    if (this.grazeSparks.length < 80) this.grazeSparks.push({ x, y, ttl, max: ttl, color, scale });
  }

  // 그레이즈 임팩트: 스파크 + 떠오르는 "+E" 팝업
  addGrazeFx(x, y, amt) {
    this.addSpark(x, y, 0x9ff0ff, 1.0, 0.5);
    for (const p of this.popups) {
      if (p.ttl <= 0) { p.ttl = 0.8; p.x = x; p.y = y; p.tx.setText('+' + amt); break; }
    }
  }

  // 크리프 처치 버스트
  addKillFx(x, y) {
    this.addSpark(x, y, 0xffb060, 1.8, 0.55);
    this.addSpark(x, y, 0xffe6a0, 1.0, 0.4);
  }

  // 연출 타이머 갱신(고정 스텝)
  updateFx(dt) {
    if (this.energyPulse > 0) this.energyPulse -= dt * 2.5;
    const sp = this.grazeSparks;
    for (let i = sp.length - 1; i >= 0; i--) { sp[i].ttl -= dt; if (sp[i].ttl <= 0) sp.splice(i, 1); }
    for (const p of this.popups) { if (p.ttl > 0) { p.ttl -= dt; p.y -= 28 * dt; } }
  }

  // 현재 등급에서 다음 등급으로 올리는 비용
  gradeCost() {
    return Math.floor(CONFIG.grade.startCost * Math.pow(CONFIG.grade.costGrowth, this.player.grade - 1));
  }

  // 빌드 페이즈 [U] — 에너지로 문어 등급 업그레이드 (외형 + 능력치)
  upgradeGrade() {
    if (this.player.grade >= CONFIG.grade.max) return false;
    const cost = this.gradeCost();
    if (this.energy < cost) return false;
    this.energy -= cost;
    this.player.grade += 1;
    return true;
  }

  // ---- 결정론적 고정 스텝 1회 ----
  fixedStep(dt) {
    this.elapsed += dt;
    if (this.phase === 'wave') this.combatElapsed += dt; // 램프용 전투 누적 시간
    if (this.captureFx > 0) this.captureFx -= dt * 3;
    this.updateFx(dt);
    this.updateCritters(dt);
    const input = this.readInput();

    this.absorbActive = input.absorb;
    this.player.step(dt, input, this.bounds);
    this.core.step(dt);

    // 크리프 스폰 (웨이브 페이즈에서만, 정해진 수만큼)
    if (this.phase === 'wave' && this.toSpawn > 0) {
      const spawnMs = this.currentWave?.spawnMs ?? CONFIG.waves.spawnIntervalMs;
      this.spawnTimer += dt * 1000;
      if (this.spawnTimer >= spawnMs) {
        this.spawnTimer -= spawnMs;
        this.spawnCreep();
        this.toSpawn -= 1;
      }
    }

    // 아이템 탄 생성 (웨이브 중, 일정 간격) — 적 탄막 사이에 섞여 날아온다
    if (this.phase === 'wave' && this.creeps.length > 0) {
      this.itemSpawnTimer += dt * 1000;
      if (this.itemSpawnTimer >= CONFIG.itemDrop.intervalMs) {
        this.itemSpawnTimer -= CONFIG.itemDrop.intervalMs;
        this.spawnItemBullet();
      }
    }

    // 크리프 전진 + 탄막 발사 + 코어 도달 처리 (fireRate = 난이도 램프)
    const ctx = { pool: this.bullets, target: this.player, fireRate: this.rampFactor() };
    for (const c of this.creeps) {
      c.step(dt, ctx);
      if (c.reachedCore) {
        this.core.takeDamage(c.coreDamage);
        c.reachedCore = false;
      }
    }

    // 타워 자동 조준·발사 (잡몹 킬 전담)
    for (const t of this.towers) t.step(dt, this.creeps);

    // 송곳니(fang): 보스/엘리트만 공격 (잡몹 무효) — 킬 정산 전에 적용
    this.applyFang(dt);

    // 처치 보상 (타워/송곳니가 죽인 크리프) — 제거 전에 정산
    for (const c of this.creeps) {
      if (c.killed) {
        this.energy += CONFIG.energy.perCreepKill;
        this.addKillFx(c.x, c.y); // 처치 버스트
        c.killed = false;
      }
    }
    this.creeps = this.creeps.filter((c) => c.alive);

    // 탄 전진 + 회수
    this.bullets.update(dt, this.bounds);
    // 아이템 탄: 끌어당김 + 픽업(자동 부착)
    this.updateItems(dt);
    // 빨판 자동 효과: 흡입(패시브 흡수) · 반사(적 탄 소거) · 먹물(액티브)
    this.applyBulletLoadout(dt);
    // Shift 흡수: 필드 안 탄을 끌어와 에너지로 (충돌 전에 처리 → 끌리는 탄은 안전)
    if (input.absorb) this.applyAbsorption(dt);
    // 남은 탄과 플레이어 히트박스 충돌/그레이즈
    this.handleBulletCollisions();

    // 웨이브 종료: 다 스폰했고 남은 크리프 없음 → 빌드 페이즈로
    if (this.phase === 'wave' && this.toSpawn === 0 && this.creeps.length === 0) {
      this.endWave();
    }

    // 패배 판정 (코어 파괴 또는 라이프 소진)
    if (this.core.destroyed) this.endGame('패배 — CORE DESTROYED');
    else if (this.player.lives <= 0) this.endGame('패배 — 문어 격추');
  }

  // ---- 타워 배치 ----
  tryPlaceTower(x, y) {
    const cost = CONFIG.towers[this.selectedTower].cost;
    if (this.energy < cost) return false;
    if (!this.isValidPlacement(x, y)) return false;
    this.towers.push(new Tower(this.selectedTower, x, y));
    this.energy -= cost;
    return true;
  }

  isValidPlacement(x, y) {
    const r = CONFIG.build.towerRadius;
    const a = this.bounds;
    // 아레나 안
    if (x < a.x + r || x > a.x + a.w - r || y < a.y + r || y > a.y + a.h - r) return false;
    // 경로(도로) 위 금지
    const clear = CONFIG.build.pathClearance + r;
    for (let i = 0; i < this.path.length - 1; i++) {
      if (this.distToSegment(x, y, this.path[i], this.path[i + 1]) < clear) return false;
    }
    // 다른 타워와 겹침 금지
    for (const t of this.towers) {
      if (Math.hypot(t.x - x, t.y - y) < r * 2 + 2) return false;
    }
    return true;
  }

  distToSegment(px, py, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((px - a.x) * dx + (py - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = a.x + t * dx;
    const cy = a.y + t * dy;
    return Math.hypot(px - cx, py - cy);
  }

  endGame(msg, win = false) {
    if (this.gameOver) return;
    this.gameOver = true;
    this.overlay.setColor(win ? '#7fffd0' : '#ff3b5c');
    this.overlay.setText(`${msg}\n\nR = 재시작`);
  }

  // Shift 흡수 필드: 반경 안 탄을 플레이어로 끌어당기고, 닿으면 에너지로 전환.
  // 리스크: 발동 중 이동 속도 절반(Player.step) → 탄밭 한복판에서 흡수해야 큰 수입.
  applyAbsorption(dt) {
    const b = this.bullets;
    const px = this.player.x;
    const py = this.player.y;
    const R = CONFIG.player.absorbRadius;
    const R2 = R * R;
    const captureR = CONFIG.player.hitboxRadius + 12; // 히트 판정(작은 점)보다 크게 → 먼저 흡수
    const cap2 = captureR * captureR;
    const pull = CONFIG.player.absorbPullSpeed * dt;

    for (let i = 0; i < b.cap; i++) {
      if (!b.active[i] || b.kind[i] === 2) continue; // 아이템 탄은 updateItems 가 처리
      const dx = px - b.x[i];
      const dy = py - b.y[i];
      const d2 = dx * dx + dy * dy;
      if (d2 > R2) continue; // 필드 밖
      if (d2 <= cap2) {
        b.free(i);
        this.gainEnergy(CONFIG.energy.perAbsorbBullet);
        this.captureFx = 1;
        continue;
      }
      const d = Math.sqrt(d2);
      const step = Math.min(pull, d);
      b.x[i] += (dx / d) * step;
      b.y[i] += (dy / d) * step;
    }
  }

  // ---- 송곳니(fang): 보스/엘리트(큰 단일 표적)에게만 데미지. 잡몹엔 무효. ----
  applyFang(dt) {
    if (this.fangBeamMs > 0) this.fangBeamMs -= dt * 1000;
    if (this.fangCooldown > 0) this.fangCooldown -= dt * 1000;
    const f = this.player.loadout?.fang;
    if (!f || this.fangCooldown > 0) return;

    let best = null;
    let bd2 = f.range * f.range;
    for (const c of this.creeps) {
      if (!c.alive || !c.bigTarget) continue; // ← 잡몹 제외(설계 원칙 2)
      const dx = c.x - this.player.x;
      const dy = c.y - this.player.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bd2) { bd2 = d2; best = c; }
    }
    if (best) {
      best.takeDamage(f.dmg);
      this.fangCooldown = f.fireMs;
      this.fangBeamTo = { x: best.x, y: best.y };
      this.fangBeamMs = 90;
    }
  }

  // ---- 빨판 자동 효과: 흡입(패시브 흡수) · 반사(소거) · 먹물(액티브) ----
  // 모두 잡몹 HP 를 깎지 않는다. 탄 레이어만 제어.
  applyBulletLoadout(dt) {
    const b = this.bullets;
    const px = this.player.x;
    const py = this.player.y;
    const lo = this.player.loadout;

    // 1) 흡입: 반경 안 탄을 끌어와 에너지로 (Shift 흡수의 약한 상시판)
    const su = lo?.suction;
    if (su) {
      const R2 = su.radius * su.radius;
      const captureR = CONFIG.player.hitboxRadius + 12;
      const cap2 = captureR * captureR;
      const pull = su.pull * dt;
      for (let i = 0; i < b.cap; i++) {
        if (!b.active[i] || b.kind[i] === 2) continue;
        const dx = px - b.x[i];
        const dy = py - b.y[i];
        const d2 = dx * dx + dy * dy;
        if (d2 > R2) continue;
        if (d2 <= cap2) { b.free(i); this.gainEnergy(CONFIG.energy.perAbsorbBullet); this.captureFx = 1; continue; }
        const d = Math.sqrt(d2);
        const step = Math.min(pull, d);
        b.x[i] += (dx / d) * step;
        b.y[i] += (dy / d) * step;
      }
    }

    // 2) 반사: 회전하는 디스트로이어 포인트로 날아오는 적 탄을 소거
    const df = lo?.deflect;
    if (df && df.points > 0) {
      this.deflectAngle += df.rotSpeed * dt;
      const P = df.points;
      const sx = this._sx || (this._sx = []);
      const sy = this._sy || (this._sy = []);
      for (let k = 0; k < P; k++) {
        const a = this.deflectAngle + (k / P) * Math.PI * 2;
        sx[k] = px + Math.cos(a) * df.radius;
        sy[k] = py + Math.sin(a) * df.radius;
      }
      const dr2 = df.destroyR * df.destroyR;
      for (let i = 0; i < b.cap; i++) {
        if (!b.active[i] || b.kind[i] === 2) continue; // 아이템 탄은 막지 않음
        const bx = b.x[i];
        const by = b.y[i];
        for (let k = 0; k < P; k++) {
          const ddx = bx - sx[k];
          const ddy = by - sy[k];
          if (ddx * ddx + ddy * ddy <= dr2) { b.free(i); break; }
        }
      }
    }

    // 3) 먹물(액티브, SPACE): "화면의 적 탄 전부" 제거 = 광역 폭탄.
    //    기본은 1회용(쓰면 빨판에서 소모) · 진화 시 소모되지 않음(쿨다운만).
    if (this.inkCooldown > 0) this.inkCooldown -= dt * 1000;
    if (this.inkFlash > 0) this.inkFlash -= dt;
    if (this.inkRequested) {
      this.inkRequested = false;
      const ink = lo?.ink;
      if (ink && ink.enabled && this.inkCooldown <= 0) {
        let cleared = 0;
        for (let i = 0; i < b.cap; i++) {
          if (!b.active[i] || b.kind[i] === 2) continue; // 아이템 탄은 보존
          b.free(i); cleared++;
        }
        this.inkCooldown = ink.cooldownMs;
        this.inkFlash = 0.4;
        this.inkFlashR = Math.max(CONFIG.width, CONFIG.height); // 전체 화면 연출
        this.cameras.main.flash(160, 30, 70, 60); // 화면 번쩍
        this.cameras.main.shake(120, 0.005);
        if (ink.consumable) {
          this.player.consumeOne('ink'); // 1회용: 빨판에서 제거 → 다시 주워야 함
          this.pickupMsg = { cat: 'ink', used: true, ttl: 1.4 };
        }
      }
    }
  }

  // 모든 활성 탄 vs 플레이어 히트박스 1개 (사양: 공간분할 불필요)
  handleBulletCollisions() {
    const b = this.bullets;
    const px = this.player.x;
    const py = this.player.y;
    const hitR = CONFIG.player.hitboxRadius;
    const grazeR = this.player.effGrazeRadius; // 패시브로 확장된 그레이즈 반경

    for (let i = 0; i < b.cap; i++) {
      if (!b.active[i] || b.kind[i] === 2) continue; // 아이템 탄은 피해/그레이즈 없음
      const dx = b.x[i] - px;
      const dy = b.y[i] - py;
      const d2 = dx * dx + dy * dy;
      const br = b.radius[i];

      // 피탄
      const hitRange = hitR + br;
      if (d2 <= hitRange * hitRange) {
        const res = this.player.hit();
        if (res.absorbed) {
          this.cameras.main.flash(120, 90, 20, 30); // 가벼운 붉은 플래시
          this.cameras.main.shake(90, 0.004);
        }
        b.free(i); // 맞은 탄은 소멸 (무적 중이어도 통과 탄 정리)
        continue;
      }

      // 그레이즈: 링 안에 들어왔다가 히트박스에 안 닿고 빠져나가면 1회 점수
      const grazeRange = grazeR + br;
      const inGraze = d2 <= grazeRange * grazeRange;
      let st = b.grazeState[i];
      const wasIn = st & 1;
      const counted = st & 2;
      if (inGraze) st |= 1;
      else st &= ~1;
      if (wasIn && !inGraze && !counted) {
        const amt = this.gainEnergy(CONFIG.energy.perGraze);
        this.addGrazeFx(b.x[i], b.y[i], amt); // 스치는 임팩트 연출
        st |= 2;
      }
      b.grazeState[i] = st;
    }
  }

  readInput() {
    const k = this.keys;
    return {
      left: k.left.isDown || k.left2.isDown,
      right: k.right.isDown || k.right2.isDown,
      up: k.up.isDown || k.up2.isDown,
      down: k.down.isDown || k.down2.isDown,
      absorb: k.absorb.isDown,
    };
  }

  // 아레나 + 경로(바다속): 변하지 않으므로 한 번만 그린다
  drawStatic() {
    const g = this.gfxStatic;
    const a = this.bounds;
    g.clear();

    // 심해 세로 그라데이션 (위 청록 → 아래 남색)
    g.fillGradientStyle(0x0d4a5a, 0x0d4a5a, 0x03101f, 0x041426, 1);
    g.fillRect(a.x, a.y, a.w, a.h);

    // 바닥 모래
    const floorY = a.y + a.h - 38;
    g.fillStyle(0x07212c, 1);
    g.fillRect(a.x, floorY, a.w, 38);
    g.fillStyle(0x0a2c39, 1);
    g.fillRect(a.x, floorY, a.w, 6);
    // 산호/바위 실루엣
    const reefs = [[0.08, 40], [0.2, 26], [0.45, 50], [0.6, 30], [0.78, 44], [0.92, 28]];
    for (const [fx, h] of reefs) {
      const cx = a.x + fx * a.w;
      g.fillStyle(0x0b2e3b, 1);
      g.fillCircle(cx - 16, floorY + 4, h * 0.7);
      g.fillCircle(cx + 15, floorY + 6, h * 0.6);
      g.fillCircle(cx, floorY - 6, h);
    }
    // 해초 (바닥에서 흔들리듯 — 정적으로 곡선 몇 가닥)
    for (const [fx] of reefs) {
      const bx = a.x + fx * a.w;
      g.lineStyle(3, 0x12614f, 0.6);
      g.beginPath();
      g.moveTo(bx, floorY);
      g.lineTo(bx - 8, floorY - 26);
      g.lineTo(bx + 4, floorY - 50);
      g.strokePath();
    }

    // 테두리
    g.lineStyle(2, 0x1f6678, 1);
    g.strokeRect(a.x, a.y, a.w, a.h);

    // 경로 = 해류 트렌치 (어두운 바닥 + 청록 빛 오버레이)
    g.lineStyle(30, 0x0a2a38, 1);
    g.beginPath();
    g.moveTo(this.path[0].x, this.path[0].y);
    for (let i = 1; i < this.path.length; i++) g.lineTo(this.path[i].x, this.path[i].y);
    g.strokePath();
    g.lineStyle(24, 0x2a90b0, 0.16);
    g.beginPath();
    g.moveTo(this.path[0].x, this.path[0].y);
    for (let i = 1; i < this.path.length; i++) g.lineTo(this.path[i].x, this.path[i].y);
    g.strokePath();
    // 웨이포인트 표식
    for (const p of this.path) {
      g.fillStyle(0x3fb8d6, 0.5);
      g.fillCircle(p.x, p.y, 4);
    }

    // 진입구 표식
    const s = this.path[0];
    g.fillStyle(0xff8a5c, 0.85);
    g.fillTriangle(s.x - 14, s.y - 9, s.x - 14, s.y + 9, s.x - 2, s.y);
  }

  // 떠오르는 기포 초기화
  initBubbles() {
    const a = this.bounds;
    this.bubbles = [];
    for (let i = 0; i < 54; i++) {
      this.bubbles.push({
        x: a.x + Math.random() * a.w,
        y0: Math.random() * a.h,
        r: 1 + Math.random() * 3,
        spd: 12 + Math.random() * 26,
        drift: Math.random() * Math.PI * 2,
      });
    }
  }

  // 배경 해양생물(물고기·해파리) 초기화
  initCritters() {
    const a = this.bounds;
    const palette = [0x4fd0c0, 0x5fb0e0, 0x7fd6a0, 0xa890e0, 0x6fe0d0, 0x8fd0f0];
    const rnd = (lo, hi) => lo + Math.random() * (hi - lo);
    this.critters = [];
    for (let i = 0; i < 10; i++) {
      const type = i < 8 ? 'fish' : 'jelly';
      const dir = Math.random() < 0.5 ? -1 : 1;
      this.critters.push({
        type,
        x: a.x + Math.random() * a.w,
        y: a.y + rnd(0.1, 0.9) * a.h,
        vx: type === 'fish' ? dir * rnd(20, 46) : rnd(-6, 6),
        vy: type === 'fish' ? rnd(-4, 4) : rnd(-12, -4),
        size: type === 'fish' ? rnd(7, 14) : rnd(14, 22),
        phase: Math.random() * 6.28,
        color: palette[i % palette.length],
      });
    }
  }

  updateCritters(dt) {
    const a = this.bounds, m = 44;
    for (const cr of this.critters) {
      cr.x += cr.vx * dt;
      cr.y += cr.vy * dt + Math.sin(this.elapsed * 1.4 + cr.phase) * (cr.type === 'fish' ? 6 : 9) * dt;
      if (cr.x < a.x - m) { cr.x = a.x + a.w + m; cr.y = a.y + (0.1 + Math.random() * 0.8) * a.h; }
      else if (cr.x > a.x + a.w + m) { cr.x = a.x - m; cr.y = a.y + (0.1 + Math.random() * 0.8) * a.h; }
      if (cr.y < a.y - m) cr.y = a.y + a.h + m;
      else if (cr.y > a.y + a.h + m) cr.y = a.y - m;
    }
  }

  drawCritters(g) {
    const e = this.elapsed;
    for (const cr of this.critters) {
      const { x, y, size, color } = cr;
      if (cr.type === 'fish') {
        const dir = Math.sign(cr.vx) || 1;
        const wig = Math.sin(e * 6 + cr.phase) * 0.5;
        g.fillStyle(color, 0.38);
        g.fillEllipse(x, y, size * 2, size * 1.1); // 몸
        const tx = x - dir * size;
        g.fillTriangle(tx, y, tx - dir * size * 0.9, y - size * 0.6 + wig * size, tx - dir * size * 0.9, y + size * 0.6 + wig * size); // 꼬리
        g.fillStyle(0xffffff, 0.5);
        g.fillCircle(x + dir * size * 0.5, y - size * 0.15, size * 0.12); // 눈
      } else {
        const pulse = Math.sin(e * 2 + cr.phase) * 0.12;
        g.fillStyle(color, 0.28);
        g.fillEllipse(x, y, size * 2 * (1 - pulse), size * 1.5 * (1 + pulse)); // 갓
        g.fillStyle(shade(color, 0.3), 0.22);
        g.fillEllipse(x, y - size * 0.2, size * 1.2, size * 0.8);
        g.lineStyle(2, color, 0.3);
        for (let k = -2; k <= 2; k++) {
          const bx = x + k * size * 0.3;
          g.beginPath();
          g.moveTo(bx, y + size * 0.6);
          g.lineTo(bx + Math.sin(e * 3 + k) * 4, y + size * 1.3);
          g.lineTo(bx + Math.sin(e * 3 + k + 1) * 5, y + size * 2.0);
          g.strokePath();
        }
      }
    }
  }

  // 애니메이션 바다 레이어: 빛줄기 + 기포 + 해양생물 (가독성 위해 은은하게)
  drawOcean() {
    const g = this.gfxOcean;
    const a = this.bounds;
    g.clear();
    const e = this.elapsed;

    // 위에서 비치는 빛줄기
    const rays = 4;
    for (let i = 0; i < rays; i++) {
      const baseX = a.x + ((i + 0.5) / rays) * a.w;
      const sway = Math.sin(e * 0.3 + i * 1.4) * 26;
      const tw = 22, bw = 70, skew = 60;
      const al = Math.max(0, 0.05 + 0.03 * Math.sin(e * 0.6 + i * 1.3));
      g.fillStyle(0x6fd6e6, al);
      g.fillPoints(
        [
          { x: baseX - tw + sway, y: a.y },
          { x: baseX + tw + sway, y: a.y },
          { x: baseX + bw + sway + skew, y: a.y + a.h },
          { x: baseX - bw + sway + skew, y: a.y + a.h },
        ],
        true
      );
    }

    // 배경 해양생물
    this.drawCritters(g);

    // 떠오르는 기포
    for (const bub of this.bubbles) {
      let rel = (bub.y0 - e * bub.spd) % a.h;
      if (rel < 0) rel += a.h;
      const yy = a.y + rel;
      const x = bub.x + Math.sin(e * 0.8 + bub.drift) * 6;
      g.fillStyle(0xbdeef5, 0.22);
      g.fillCircle(x, yy, bub.r);
      g.lineStyle(1, 0xdaf6fb, 0.18);
      g.strokeCircle(x, yy, bub.r);
    }
  }

  // 작은 원형 탄 텍스처 생성(글로우 + 코어 + 하이라이트). 한 번만.
  makeBulletTexture(key, color) {
    if (this.textures.exists(key)) return;
    const r = CONFIG.bullet.radius;
    const pad = 4;
    const size = (r + pad) * 2;
    const c = r + pad;
    const g = this.make.graphics({ x: 0, y: 0, add: false });
    g.fillStyle(color, 0.22); g.fillCircle(c, c, r + pad); // 글로우
    g.fillStyle(color, 1); g.fillCircle(c, c, r); // 본체 (위험 = 따뜻한 색)
    g.fillStyle(0xffe3e3, 0.95); g.fillCircle(c - 1.2, c - 1.2, r * 0.45); // 하이라이트
    g.generateTexture(key, size, size);
    g.destroy();
    this.bulletHalf = size / 2;
  }

  // 풀 슬롯과 1:1 정렬되는 bob 들을 미리 만들어 둔다(위험/흡수가능 두 벌, 모두 숨김).
  createBulletBobs() {
    this.bobs = new Array(this.bullets.cap);
    this.bobsAbsorb = new Array(this.bullets.cap);
    for (let i = 0; i < this.bullets.cap; i++) {
      const d = this.bulletBlitter.create(0, 0); d.visible = false; this.bobs[i] = d;
      const a = this.absorbBlitter.create(0, 0); a.visible = false; this.bobsAbsorb[i] = a;
    }
  }

  // 활성 탄 → bob 위치/표시 동기화. 흡수 필드(Shift/흡입) 안의 탄은 청록으로 렌더.
  syncBullets() {
    const b = this.bullets;
    const half = this.bulletHalf;
    const px = this.player.x;
    const py = this.player.y;
    // 현재 활성 흡수 반경(둘 중 큰 쪽). 0 이면 흡수 표시 없음.
    let fieldR = 0;
    if (this.absorbActive) fieldR = CONFIG.player.absorbRadius;
    const su = this.player.loadout?.suction;
    if (su && su.radius > fieldR) fieldR = su.radius;
    const fieldR2 = fieldR * fieldR;

    for (let i = 0; i < b.cap; i++) {
      const dbob = this.bobs[i];
      const abob = this.bobsAbsorb[i];
      if (b.active[i] && b.kind[i] !== 2) { // 아이템 탄은 별도 렌더(drawItemBullets)
        const bx = b.x[i] - half;
        const by = b.y[i] - half;
        const dx = b.x[i] - px;
        const dy = b.y[i] - py;
        const absorbable = fieldR2 > 0 && dx * dx + dy * dy <= fieldR2;
        if (absorbable) {
          abob.x = bx; abob.y = by; if (!abob.visible) abob.visible = true;
          if (dbob.visible) dbob.visible = false;
        } else {
          dbob.x = bx; dbob.y = by; if (!dbob.visible) dbob.visible = true;
          if (abob.visible) abob.visible = false;
        }
      } else {
        if (dbob.visible) dbob.visible = false;
        if (abob.visible) abob.visible = false;
      }
    }
  }

  render() {
    this.drawOcean(); // 애니메이션 바다 배경

    const g = this.gfx;
    g.clear();

    const build = this.phase === 'build';
    // 타워 (빌드 페이즈엔 사거리 링 표시)
    for (const t of this.towers) t.draw(g, build);

    for (const c of this.creeps) c.draw(g, this.elapsed);
    this.core.draw(g);

    // Shift 흡수 필드 링 (플레이어 아래에 깔아 가독성 확보)
    if (this.absorbActive && !build) {
      const pulse = 0.5 + 0.3 * Math.sin(this.elapsed * 14);
      g.fillStyle(0x35e0ff, 0.1);
      g.fillCircle(this.player.x, this.player.y, CONFIG.player.absorbRadius);
      g.lineStyle(2, 0x6af0ff, pulse);
      g.strokeCircle(this.player.x, this.player.y, CONFIG.player.absorbRadius);
    }

    this.drawLoadoutFX(g, build); // 흡입/반사/송곳니/먹물 연출
    this.player.draw(g);

    // 보스 체력 바 (상단 — fang 으로 깎는 큰 단일 표적)
    const boss = this.creeps.find((c) => c.isBoss && c.alive);
    if (boss) {
      const bw = this.bounds.w * 0.5;
      const bx = CONFIG.width / 2 - bw / 2;
      const by = this.bounds.y + 16;
      g.fillStyle(0x141a26, 0.9); g.fillRect(bx - 2, by - 2, bw + 4, 14);
      g.fillStyle(0xff5c7a, 1); g.fillRect(bx, by, bw * Math.max(0, boss.hp / boss.maxHp), 10);
      g.lineStyle(1, 0xff96ad, 0.8); g.strokeRect(bx, by, bw, 10);
    }

    this.drawItemBullets(g); // 아이템 픽업 탄 (탄막 사이에 섞임)

    // 임팩트 스파크 (그레이즈/처치) — 강조
    for (const s of this.grazeSparks) {
      const sc = s.scale ?? 1;
      const col = s.color ?? 0x9ff0ff;
      const k = 1 - s.ttl / s.max;
      const r = (5 + k * 18) * sc;
      const al = s.ttl / s.max;
      // 시작 순간 밝은 팝
      if (k < 0.35) { g.fillStyle(0xffffff, (1 - k / 0.35) * 0.6 * al + 0.1); g.fillCircle(s.x, s.y, 5 * sc); }
      g.lineStyle(2.5 * sc, col, al);
      g.strokeCircle(s.x, s.y, r);
      // 방사 스파클(6갈래)
      g.lineStyle(2 * sc, 0xffffff, al * 0.9);
      for (let a = 0; a < 6; a++) {
        const ang = a * (Math.PI / 3) + k * 1.2;
        g.lineBetween(s.x + Math.cos(ang) * r * 0.5, s.y + Math.sin(ang) * r * 0.5, s.x + Math.cos(ang) * (r + 5 * sc), s.y + Math.sin(ang) * (r + 5 * sc));
      }
    }
    // 에너지 획득 시 그레이즈 링 반짝임
    if (this.energyPulse > 0 && !build) {
      g.lineStyle(2.5, 0x9ff0ff, this.energyPulse * 0.7);
      g.strokeCircle(this.player.x, this.player.y, this.player.effGrazeRadius + 2);
    }

    this.syncBullets();

    // 배치 미리보기 (고스트) — 빌드·전투 모두
    if (this.ghost) this.drawGhost(g, this.ghost.x, this.ghost.y);

    // 하단 타워 건설 독 (에너지 → 타워)
    this.drawTowerDock();

    // 페이즈 배너
    if (build) {
      const next = CONFIG.waveList[this.wave];
      const nextInfo = next ? `웨이브 ${this.wave + 1} — ${next.name}` : '모든 웨이브 완료!';
      const gmax = this.player.grade >= CONFIG.grade.max;
      const up = gmax ? '문어 MAX 등급' : `[U] 등급업 G${this.player.grade}→${this.player.grade + 1} (${this.gradeCost()}E)`;
      this.banner.setText(`▣ 빌드 페이즈 · ${up}\n[ SPACE ] ${nextInfo} 시작`);
    } else {
      this.banner.setText('');
    }

    this.help.setText(
      build
        ? '빌드: 아래 카드에서 타워 선택(1/2/3) → 경로 옆 클릭 배치 · U=등급업 · SPACE=웨이브 시작'
        : '이동 WASD · 탄 스치면 +에너지 · SHIFT 흡수 · 1/2/3+클릭으로 타워 건설 · SPACE 먹물'
    );

    const selLabel = CONFIG.towers[this.selectedTower].label;
    const wname = this.phase === 'wave' && this.currentWave ? ` ${this.currentWave.name}` : '';
    this.hud.setText(
      `WAVE ${this.wave}/${CONFIG.waveList.length} [${build ? 'BUILD·' + selLabel : 'COMBAT' + wname}]` +
        `   ·   G${this.player.grade}   ·   ENERGY ${this.energy}   ·   CORE ${this.core.hp}/${this.core.maxHp}   ·   LIVES ${this.player.lives}` +
        `   ·   ITEMS ${this.player.countAttached()}/${this.attachCap()}   ·   TOWERS ${this.towers.length}   ·   CREEPS ${this.creeps.length}` +
        (build ? '' : `   ·   x${this.rampFactor().toFixed(2)}`)
    );

    // 에너지 획득 HUD 반짝임 + "+E" 팝업 위치/표시
    this.hud.setColor(this.energyPulse > 0.05 ? '#aef6ff' : '#cfe8ff');
    for (const p of this.popups) {
      if (p.ttl > 0) p.tx.setVisible(true).setPosition(p.x, p.y).setAlpha(Math.min(1, p.ttl / 0.7));
      else if (p.tx.visible) p.tx.setVisible(false);
    }

    // 아이템 획득/사용 안내 라벨
    if (this.pickupMsg) {
      const m = this.pickupMsg;
      let label, color;
      if (m.full) { label = `장착 가득 (최대 ${this.attachCap()})`; color = '#ff9aa8'; }
      else if (m.used) { label = '먹물 사용! (다시 주우면 재장착)'; color = '#86ffd0'; }
      else if (m.evolved) { label = '★ 진화! ' + CAT_LABEL[m.cat]; color = '#ffe6a0'; }
      else { label = '획득 ▸ ' + CAT_LABEL[m.cat]; color = '#eafff5'; }
      this.pickupLabel.setText(label)
        .setPosition(this.player.x, this.player.y - 42)
        .setColor(color)
        .setAlpha(Math.min(1, m.ttl / 1.4))
        .setVisible(true);
    } else if (this.pickupLabel.visible) {
      this.pickupLabel.setVisible(false);
    }
  }

  // 빨판 효과 연출(전투 중). 가독성을 위해 은은하게.
  drawLoadoutFX(g, build) {
    const lo = this.player.loadout;
    const px = this.player.x;
    const py = this.player.y;

    // 진화 라인 보유 시 몸통 오라 (항상 — 빌드에서도 확인 가능)
    if (lo?.evo && Object.keys(lo.evo).length > 0) {
      const aura = 0.3 + 0.15 * Math.sin(this.elapsed * 5);
      g.lineStyle(2, 0xffe6a0, aura);
      g.strokeCircle(px, py, CONFIG.player.bodyRadius + 8 + Math.sin(this.elapsed * 5) * 2);
    }
    if (build) return;

    // 탄 흡수 순간 피드백 (청록 링 번쩍)
    if (this.captureFx > 0) {
      const cf = this.captureFx;
      const rr = CONFIG.player.grazeRadius + (1 - cf) * 30;
      g.fillStyle(0x7af0ff, cf * 0.18); g.fillCircle(px, py, rr);
      g.lineStyle(4, 0x9ff8ff, cf); g.strokeCircle(px, py, rr);
      g.lineStyle(2, 0xffffff, cf * 0.8); g.strokeCircle(px, py, rr * 0.7);
    }

    // 흡입 필드
    if (lo?.suction) {
      g.lineStyle(1.5, 0x35e0ff, lo.suction.evolved ? 0.5 : 0.28);
      g.strokeCircle(px, py, lo.suction.radius);
    }
    // 먹물 폭발 플래시 — 강조(잉크 번짐 + 확장 링)
    if (this.inkFlash > 0) {
      const a = Math.min(1, this.inkFlash / 0.4);
      const rr = this.inkFlashR * (1.15 - a * 0.15);
      g.fillStyle(0x1a2a26, 0.35 * a); g.fillCircle(px, py, rr); // 잉크 번짐
      g.lineStyle(6, 0x86ffd0, a); g.strokeCircle(px, py, rr);
      g.lineStyle(3, 0xffffff, a * 0.9); g.strokeCircle(px, py, rr * 0.82);
    }
    // 반사: 회전 디스트로이어 포인트
    if (lo?.deflect && lo.deflect.points > 0) {
      const P = lo.deflect.points;
      for (let k = 0; k < P; k++) {
        const ang = this.deflectAngle + (k / P) * Math.PI * 2;
        const sx = px + Math.cos(ang) * lo.deflect.radius;
        const sy = py + Math.sin(ang) * lo.deflect.radius;
        g.fillStyle(0x9d7bff, 0.95);
        g.fillCircle(sx, sy, 4);
      }
    }
    // 송곳니 빔
    if (this.fangBeamMs > 0 && this.fangBeamTo) {
      g.lineStyle(3, 0xff5c7a, Math.min(1, this.fangBeamMs / 90));
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(this.fangBeamTo.x, this.fangBeamTo.y);
      g.strokePath();
    }
  }

  // 아이템 픽업 탄: "빨판" 모양 + 종류별 아이콘 (흡입/반사/먹물/송곳니)
  drawItemBullets(g) {
    const b = this.bullets;
    const e = this.elapsed;
    for (let i = 0; i < b.cap; i++) {
      if (!b.active[i] || b.kind[i] !== 2) continue;
      const cat = CAT_ORDER[b.itemCat[i]];
      const c = catColor(cat);
      const x = b.x[i];
      const y = b.y[i];
      const pulse = Math.sin(e * 5 + i) * 1.2;
      const r = CONFIG.itemDrop.radius + 2 + pulse;
      // 글로우
      g.fillStyle(c, 0.2); g.fillCircle(x, y, r + 9);
      // 빨판: 바깥 디스크 → 어두운 컵 → 종류 아이콘 → 림 하이라이트
      g.fillStyle(c, 1); g.fillCircle(x, y, r + 2);
      g.fillStyle(shade(c, -0.55), 1); g.fillCircle(x, y, r - 1);
      this.drawItemGlyph(g, cat, x, y, r - 2, e + i);
      g.lineStyle(2, shade(c, 0.45), 0.85); g.strokeCircle(x, y, r + 2);
    }
  }

  // 종류별 아이콘(흰색). 빨판 컵 안에 그린다.
  drawItemGlyph(g, cat, x, y, rr, e) {
    const W = 0xffffff;
    if (cat === 'suction') {
      // 흡입: 안으로 빨려드는 4개 화살표 + 중앙 점
      g.lineStyle(2, W, 0.95);
      for (let k = 0; k < 4; k++) {
        const a = k * (Math.PI / 2) + e * 1.5;
        const ox = Math.cos(a), oy = Math.sin(a);
        const x1 = x + ox * rr * 0.9, y1 = y + oy * rr * 0.9;
        const x2 = x + ox * rr * 0.35, y2 = y + oy * rr * 0.35;
        g.lineBetween(x1, y1, x2, y2);
        // 화살촉(중심 방향)
        const px = -oy, py = ox;
        g.lineBetween(x2, y2, x2 + (ox + px) * 3, y2 + (oy + py) * 3);
        g.lineBetween(x2, y2, x2 + (ox - px) * 3, y2 + (oy - py) * 3);
      }
      g.fillStyle(W, 1); g.fillCircle(x, y, 1.8);
    } else if (cat === 'deflect') {
      // 반사/방어: 위를 막는 방패 호 + 작은 V
      g.lineStyle(2.4, W, 0.95);
      g.beginPath(); g.arc(x, y, rr * 0.7, Math.PI * 1.15, Math.PI * 1.85); g.strokePath();
      g.lineBetween(x - rr * 0.35, y + rr * 0.15, x, y + rr * 0.5);
      g.lineBetween(x + rr * 0.35, y + rr * 0.15, x, y + rr * 0.5);
    } else if (cat === 'ink') {
      // 먹물: 둥근 잉크 방울 + 튀는 점
      g.fillStyle(W, 0.95);
      g.fillCircle(x, y + 1, rr * 0.5);
      g.fillCircle(x - rr * 0.4, y - rr * 0.2, rr * 0.22);
      g.fillCircle(x + rr * 0.42, y + rr * 0.1, rr * 0.18);
      g.fillCircle(x + rr * 0.1, y - rr * 0.5, rr * 0.16);
    } else if (cat === 'fang') {
      // 송곳니: 아래로 향한 이빨 두 개
      g.fillStyle(W, 0.95);
      g.fillTriangle(x - rr * 0.5, y - rr * 0.5, x - rr * 0.1, y - rr * 0.5, x - rr * 0.3, y + rr * 0.6);
      g.fillTriangle(x + rr * 0.1, y - rr * 0.5, x + rr * 0.5, y - rr * 0.5, x + rr * 0.3, y + rr * 0.6);
    } else {
      // 패시브 등: 가운데 점 + 링
      g.lineStyle(2, W, 0.9); g.strokeCircle(x, y, rr * 0.5);
      g.fillStyle(W, 1); g.fillCircle(x, y, 1.6);
    }
  }

  // 하단 타워 건설 독: 에너지 바(타워 비용 눈금) + 타워 3종 카드(살 수 있으면 빛남)
  drawTowerDock() {
    const g = this.gfxDock;
    g.clear();
    const a = this.bounds;
    const y0 = a.y + a.h + 8;
    const H = CONFIG.height - y0 - 6;
    // 패널
    g.fillStyle(0x07121e, 0.9); g.fillRoundedRect(a.x, y0, a.w, H, 8);
    g.lineStyle(1, 0x1f3850, 1); g.strokeRoundedRect(a.x, y0, a.w, H, 8);

    // --- 에너지 패널 (왼쪽) ---
    const ex = a.x + 14;
    this.dockUI.energyVal.setText(`ENERGY ${this.energy}`).setPosition(ex, y0 + 7)
      .setColor(this.energyPulse > 0.05 ? '#e6ffff' : '#aef6ff');
    this.dockUI.energySub.setPosition(ex, y0 + H - 15);
    const barX = ex, barY = y0 + 28, barW = 250, barH = 13;
    g.fillStyle(0x0e2030, 1); g.fillRoundedRect(barX, barY, barW, barH, 4);
    const barMax = Math.max(...CONFIG.towerOrder.map((t) => CONFIG.towers[t].cost)) + 12;
    const fill = Math.max(0, Math.min(1, this.energy / barMax));
    g.fillStyle(0x35d6ff, 0.95); g.fillRoundedRect(barX, barY, barW * fill, barH, 4);
    g.lineStyle(1, 0x2a5e80, 1); g.strokeRoundedRect(barX, barY, barW, barH, 4);
    // 타워 비용 눈금 (도달하면 타워색으로 점등)
    for (const t of CONFIG.towerOrder) {
      const def = CONFIG.towers[t];
      const tx = barX + barW * Math.min(1, def.cost / barMax);
      const reached = this.energy >= def.cost;
      g.lineStyle(2, reached ? def.color : 0x46607c, 1);
      g.lineBetween(tx, barY - 3, tx, barY + barH + 3);
    }

    // --- 타워 카드 (오른쪽) ---
    const cx0 = a.x + 286;
    const cw = (a.w - 286 - 14) / CONFIG.towerOrder.length - 10;
    CONFIG.towerOrder.forEach((t, i) => {
      const def = CONFIG.towers[t];
      const can = this.energy >= def.cost;
      const sel = this.selectedTower === t;
      const cx = cx0 + i * (cw + 10);
      const cy = y0 + 6;
      const ch = H - 12;
      // 카드 배경/테두리
      g.fillStyle(can ? darken(def.color, 0.52) : 0x101620, can ? 0.95 : 0.8);
      g.fillRoundedRect(cx, cy, cw, ch, 7);
      if (sel && can) { g.fillStyle(def.color, 0.12 + 0.06 * Math.sin(this.elapsed * 6)); g.fillRoundedRect(cx, cy, cw, ch, 7); }
      g.lineStyle(sel ? 3 : 1.5, sel ? 0xffffff : can ? def.color : 0x33445a, 1);
      g.strokeRoundedRect(cx, cy, cw, ch, 7);
      // 아이콘 돔
      const ix = cx + 20, iy = cy + ch / 2;
      gradOrb(g, ix, iy, 13, 13, can ? lighten(def.color, 0.5) : 0x39455a, can ? darken(def.color, 0.4) : 0x1a2330, 1, { steps: 7 });
      g.fillStyle(0xffffff, can ? 0.55 : 0.2); g.fillCircle(ix - 4, iy - 4, 3.5);
      // 텍스트
      const tcx = cx + 38 + (cw - 46) / 2;
      const card = this.dockUI.cards[i];
      card.name.setText(`[${i + 1}] ${def.label}`).setPosition(tcx, cy + 7).setColor(can ? '#eaf4ff' : '#6b7d92');
      card.cost.setText(`${def.cost} E`).setPosition(tcx, cy + 25).setColor(can ? '#86ffd0' : '#ff8a9a');
      card.note.setText(can ? '건설 가능' : '에너지 부족').setPosition(tcx, cy + ch - 14).setColor(can ? '#86ffd0' : '#5a6b82');
    });
  }

  // 배치 미리보기: 유효하면 타워색, 불가면 빨강. 사거리/충돌영역 표시.
  drawGhost(g, x, y) {
    const r = CONFIG.build.towerRadius;
    const def = CONFIG.towers[this.selectedTower];
    const ok = this.energy >= def.cost && this.isValidPlacement(x, y);
    const col = ok ? def.color : 0xff4d6d;
    g.lineStyle(1, col, 0.3);
    g.strokeCircle(x, y, def.range);
    g.fillStyle(col, 0.25);
    g.fillCircle(x, y, r);
    g.lineStyle(2, col, 0.9);
    g.strokeCircle(x, y, r);
  }
}
