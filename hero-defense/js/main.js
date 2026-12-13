// ============================================================
// main.js — 영웅 디펜스 엔진
// ============================================================
'use strict';

const W = 1280, H = 720;
const LANE_Y = [195, 360, 525];
const LANE_H = 140;
const HERO_SLOTS_X = [210, 330];  // back, front
const BASE_X = 115;
const SPAWN_X = 1360;

// ── Global Game State ──────────────────────────────────────
const GS = {
  chapter: 0,
  baseHp: 1000, baseHpMax: 1000,
  gold: 300, runeFrags: 0,
  heroStates: [],          // [{classId, heroState}]
  selectedClass: null,
  unlockedRunes: [],
  placedHeroes: [],        // [{stateIdx, lane, slot}] slot=0(back)|1(front)
  inventory: [],
  shopItems: [],
  chapterCleared: false,
};

// ── Sprite / Texture Generation ───────────────────────────
function px(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }

function genHero(ctx, cls) {
  ctx.clearRect(0, 0, 48, 64);
  const c = { knight:'#4488cc', mage:'#cc3333', ranger:'#33aa44',
              wizard:'#9933cc', priest:'#ccaa00', hunter:'#cc6600', slayer:'#cc2233' };
  const col = c[cls] || '#888888';
  switch(cls) {
    case 'knight':
      px(ctx,10,4,28,14,'#3366aa'); px(ctx,14,8,20,6,'#aaccff');  // helmet+visor
      px(ctx,8,18,32,26,col);       px(ctx,2,18,8,20,col);         // torso+L arm
      px(ctx,38,18,8,20,col);       px(ctx,8,44,13,18,'#225588'); // R arm + L leg
      px(ctx,27,44,13,18,'#225588');                                 // R leg
      px(ctx,47,6,4,34,'#cccccc'); px(ctx,42,18,14,4,'#aa8800');  // sword+guard
      px(ctx,-2,12,10,18,'#2255aa'); px(ctx,-1,15,8,3,'#ffdd00'); // shield
      break;
    case 'mage':
      px(ctx,12,0,24,16,'#882200');  px(ctx,20,0,8,20,'#882200');  // hat
      px(ctx,8,16,32,28,col);        px(ctx,2,16,7,20,col);          // robe+L arm
      px(ctx,39,16,7,20,col);        px(ctx,10,44,12,18,'#992200'); // R arm+L leg
      px(ctx,26,44,12,18,'#992200');                                    // R leg
      px(ctx,46,8,4,40,'#553388');  px(ctx,44,4,8,5,'#ffaaff');     // staff
      break;
    case 'ranger':
      px(ctx,12,4,24,14,'#225533');  px(ctx,14,8,20,7,'#88cc88');   // hood
      px(ctx,8,18,32,26,col);        px(ctx,2,18,7,18,col);           // body+L arm
      px(ctx,39,18,7,18,col);        px(ctx,9,44,13,18,'#224422');   // R arm+L leg
      px(ctx,26,44,13,18,'#224422');                                     // R leg
      // bow
      ctx.strokeStyle='#aa7700'; ctx.lineWidth=3;
      ctx.beginPath(); ctx.arc(50,32,22,Math.PI*0.3,Math.PI*1.7); ctx.stroke();
      ctx.strokeStyle='#eeeeaa'; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(50,15); ctx.lineTo(50,49); ctx.stroke();
      break;
    case 'wizard':
      px(ctx,10,0,28,10,'#551188');  px(ctx,14,4,20,16,'#551188');  // tall hat
      px(ctx,8,16,32,26,col);        px(ctx,2,16,7,20,col);           // robe
      px(ctx,39,16,7,20,col);        px(ctx,10,42,12,20,'#662299');  // legs
      px(ctx,26,42,12,20,'#662299');
      px(ctx,46,12,3,32,'#ccccff'); px(ctx,44,10,7,5,'#ff88ff');     // wand
      break;
    case 'priest':
      px(ctx,12,4,24,14,'#997700');  px(ctx,16,8,16,7,'#ffeeaa');   // hood
      px(ctx,8,18,32,26,col);        px(ctx,2,18,7,22,col);           // robe
      px(ctx,39,18,7,22,col);        px(ctx,10,44,12,18,'#886600');  // legs
      px(ctx,26,44,12,18,'#886600');
      px(ctx,20,20,8,24,'#ffffff'); px(ctx,13,28,22,6,'#ffffff');    // cross
      break;
    case 'hunter':
      px(ctx,12,4,24,14,'#884400');  px(ctx,14,8,20,7,'#cc8833');   // cap
      px(ctx,8,18,32,26,col);        px(ctx,2,18,7,18,col);           // body
      px(ctx,39,18,7,18,col);        px(ctx,9,44,13,18,'#663300');   // legs
      px(ctx,26,44,13,18,'#663300');
      px(ctx,40,20,14,10,'#885500'); px(ctx,40,22,18,4,'#553300');   // crossbow
      px(ctx,54,18,3,16,'#553300');
      break;
    case 'slayer':
      px(ctx,10,4,28,14,'#660011');  px(ctx,14,8,20,6,'#ff4444');   // helmet
      px(ctx,6,18,36,28,col);        px(ctx,0,18,8,22,col);           // heavy armor
      px(ctx,40,18,8,22,col);        px(ctx,7,46,14,16,'#440011');   // legs
      px(ctx,27,46,14,16,'#440011');
      px(ctx,46,2,6,50,'#aaaaaa');  px(ctx,43,14,12,5,'#887700');   // greatsword
      break;
  }
}

function genEnemy(ctx, id) {
  ctx.clearRect(0, 0, 48, 48);
  const d = ENEMY_DEFS[id];
  if (!d) return;
  const col = '#' + d.color.toString(16).padStart(6,'0');
  const s = Math.min(d.size, 22);
  const cx = 24, cy = 24;
  // Generic enemy shape: blob body
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.ellipse(cx, cy+2, s, s+4, 0, 0, Math.PI*2);
  ctx.fill();
  // Head
  ctx.fillStyle = lightenHex(col, 30);
  ctx.beginPath();
  ctx.arc(cx, cy-s+4, s*0.65, 0, Math.PI*2);
  ctx.fill();
  // Eyes
  ctx.fillStyle = '#ff2200';
  ctx.fillRect(cx-6, cy-s+2, 4, 3);
  ctx.fillRect(cx+2, cy-s+2, 4, 3);
  // Boss crown
  if (d.isBoss) {
    ctx.fillStyle = '#ffdd00';
    ctx.fillRect(cx-10, cy-s-6, 20, 6);
    ctx.fillRect(cx-10, cy-s-10, 4, 6);
    ctx.fillRect(cx-2, cy-s-12, 4, 8);
    ctx.fillRect(cx+6, cy-s-10, 4, 6);
  }
}

function lightenHex(hex, amt) {
  let r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
  r = Math.min(255, r+amt); g = Math.min(255, g+amt); b = Math.min(255, b+amt);
  return '#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
}

function genAllTextures(scene) {
  CLASS_IDS.forEach(cls => {
    if (scene.textures.exists('hero_'+cls)) return;
    const canvas = document.createElement('canvas');
    canvas.width = 48; canvas.height = 64;
    genHero(canvas.getContext('2d'), cls);
    scene.textures.addCanvas('hero_'+cls, canvas);
  });
  Object.keys(ENEMY_DEFS).forEach(id => {
    if (scene.textures.exists('enemy_'+id)) return;
    const canvas = document.createElement('canvas');
    canvas.width = 48; canvas.height = 48;
    genEnemy(canvas.getContext('2d'), id);
    scene.textures.addCanvas('enemy_'+id, canvas);
  });
  // Pixel font textures for damage numbers are Phaser built-in text
}

// ── BootScene ──────────────────────────────────────────────
class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }
  create() {
    genAllTextures(this);
    this.scene.start('Menu');
  }
}

// ── MenuScene ─────────────────────────────────────────────
class MenuScene extends Phaser.Scene {
  constructor() { super('Menu'); }
  create() {
    // Background
    this.add.rectangle(W/2, H/2, W, H, 0x0a0612);
    // Stars
    for (let i = 0; i < 120; i++) {
      const sx = Phaser.Math.Between(0, W);
      const sy = Phaser.Math.Between(0, H);
      const br = Math.random() * 0.8 + 0.2;
      this.add.rectangle(sx, sy, 2, 2, 0xffffff).setAlpha(br);
    }
    // Title
    const title = this.add.text(W/2, 200, '영 웅  디 펜 스', {
      fontSize:'72px', fontFamily:'Courier New', fill:'#ffdd00',
      stroke:'#aa6600', strokeThickness:8
    }).setOrigin(0.5);
    this.tweens.add({ targets: title, y: 195, yoyo: true, duration: 1800, repeat: -1, ease:'Sine.easeInOut' });

    this.add.text(W/2, 295, 'HERO DEFENSE', {
      fontSize:'28px', fontFamily:'Courier New', fill:'#cc9900', alpha:0.8
    }).setOrigin(0.5);

    // Class preview strip
    CLASS_IDS.forEach((cls, i) => {
      const x = W/2 + (i - 3) * 88 + 44;
      const img = this.add.image(x, 420, 'hero_'+cls).setScale(2).setAlpha(0.7);
      this.tweens.add({ targets: img, y: 415, yoyo: true, duration: 1200 + i*150, repeat: -1, ease:'Sine.easeInOut' });
      this.add.text(x, 465, CLASSES[cls].name, { fontSize:'14px', fontFamily:'Courier New', fill: CLASSES[cls].textColor }).setOrigin(0.5);
    });

    // Buttons
    this.makeBtn(W/2, 560, '게 임  시 작', 0x2244aa, () => this.scene.start('HeroSelect'));
    this.makeBtn(W/2, 630, '게 임  종 료', 0x442222, () => window.close());

    this.add.text(W/2, 700, 'v1.0  |  5막 50챕터  |  7직업  |  전설·불멸 아이템  |  룬 테크트리', {
      fontSize:'11px', fontFamily:'Courier New', fill:'#555577'
    }).setOrigin(0.5);
  }
  makeBtn(x, y, label, col, cb) {
    const bg = this.add.rectangle(x, y, 300, 52, col, 0.9).setInteractive({ useHandCursor:true });
    this.add.text(x, y, label, { fontSize:'22px', fontFamily:'Courier New', fill:'#ffffff' }).setOrigin(0.5);
    this.add.rectangle(x, y, 302, 54, 0xffffff, 0).setStrokeStyle(2, 0xffffff, 0.4);
    bg.on('pointerover', () => bg.setFillStyle(Phaser.Display.Color.ValueToColor(col).lighten(20).color));
    bg.on('pointerout',  () => bg.setFillStyle(col));
    bg.on('pointerdown', cb);
  }
}

// ── HeroSelectScene ───────────────────────────────────────
class HeroSelectScene extends Phaser.Scene {
  constructor() { super('HeroSelect'); }
  create() {
    this.selected = null;
    this.add.rectangle(W/2, H/2, W, H, 0x0a0612);
    this.add.text(W/2, 40, '영웅을 선택하세요', { fontSize:'36px', fontFamily:'Courier New', fill:'#ffdd00', stroke:'#996600', strokeThickness:4 }).setOrigin(0.5);

    this.cards = [];
    CLASS_IDS.forEach((cls, i) => {
      const col = 2, row = Math.floor(i / col);
      const perRow = 4;
      const startX = W/2 - (Math.min(perRow, CLASS_IDS.length) - 1) * 168 / 2;
      const x = W/2 + ((i % 4) - 1.5) * 168;
      const y = 180 + Math.floor(i / 4) * 220;
      const card = this.makeClassCard(x, y, cls);
      this.cards.push(card);
    });

    this.infoBox = this.add.text(W/2, 640, '직업을 선택하면 상세 정보가 표시됩니다.', {
      fontSize:'16px', fontFamily:'Courier New', fill:'#aaaacc', align:'center', wordWrap:{width:900}
    }).setOrigin(0.5);

    this.startBtn = this.add.text(W/2, 690, '[ 선택하고 시작 ]', {
      fontSize:'22px', fontFamily:'Courier New', fill:'#444444'
    }).setOrigin(0.5).setInteractive({ useHandCursor:true });
    this.startBtn.on('pointerdown', () => {
      if (!this.selected) return;
      GS.heroStates = [createHeroState(this.selected)];
      GS.placedHeroes = [{ stateIdx:0, lane:1, slot:1 }];
      GS.chapter = 0;
      GS.baseHp = 1000; GS.baseHpMax = 1000;
      GS.gold = 300; GS.runeFrags = 0;
      GS.unlockedRunes = [];
      GS.inventory = [];
      // Starter items
      GS.heroStates[0].equipment = {
        weapon: makeItem('weapon','common'),
        armor: makeItem('armor','common'),
      };
      this.scene.start('Game');
    });
  }

  makeClassCard(x, y, cls) {
    const clsData = CLASSES[cls];
    const isSelected = () => this.selected === cls;
    const bg = this.add.rectangle(x, y, 150, 190, 0x111133, 0.95)
      .setStrokeStyle(2, 0x333366).setInteractive({ useHandCursor:true });
    const img = this.add.image(x, y-42, 'hero_'+cls).setScale(2.2);
    const nameT = this.add.text(x, y+28, clsData.name, { fontSize:'18px', fontFamily:'Courier New', fill: clsData.textColor, stroke:'#000000', strokeThickness:3 }).setOrigin(0.5);
    const roleT = this.add.text(x, y+52, `[${clsData.role.toUpperCase()}]`, { fontSize:'11px', fontFamily:'Courier New', fill:'#888899' }).setOrigin(0.5);
    const hpT   = this.add.text(x, y+70, `HP ${clsData.base.hp}  ATK ${clsData.base.atk}`, { fontSize:'10px', fontFamily:'Courier New', fill:'#aaaaaa' }).setOrigin(0.5);

    bg.on('pointerdown', () => {
      this.selected = cls;
      this.updateSelection();
      this.infoBox.setText(`${clsData.name}  — ${clsData.desc}`);
      this.startBtn.setStyle({ fill:'#ffdd00' });
    });
    bg.on('pointerover', () => { if (this.selected !== cls) bg.setFillStyle(0x222244); });
    bg.on('pointerout',  () => { if (this.selected !== cls) bg.setFillStyle(0x111133); });
    return { bg, img, nameT, roleT, hpT, cls };
  }

  updateSelection() {
    this.cards.forEach(c => {
      if (c.cls === this.selected) {
        c.bg.setFillStyle(0x223366).setStrokeStyle(3, 0xffdd00);
      } else {
        c.bg.setFillStyle(0x111133).setStrokeStyle(2, 0x333366);
      }
    });
  }
}

// ── GameScene ─────────────────────────────────────────────
class GameScene extends Phaser.Scene {
  constructor() { super('Game'); }

  create() {
    this.chapter = CHAPTERS[GS.chapter];
    this.waveIdx = 0;
    this.waveEnemies = [];
    this.allEnemies  = [];
    this.projectiles = [];
    this.heroEntities = [];
    this.waveTimer = null;
    this.betweenWave = false;
    this.chapterDone = false;
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.killCount = 0;

    this.drawBG();
    this.spawnHeroes();
    this.buildHUD();
    this.buildSkillBar();

    // Start first wave after 2s
    this.time.delayedCall(2000, () => this.startWave(0));

    // Floating text pool
    this.floatingTexts = [];
  }

  // ─ Background ──────────────────────────────────────────
  drawBG() {
    const bg = this.add.graphics();
    bg.fillStyle(0x0a0614); bg.fillRect(0,0,W,H);

    // Castle/base wall
    bg.fillStyle(0x1a1a2e); bg.fillRect(0,60,130,H-60);
    bg.fillStyle(0x222255); bg.fillRect(0,60,6,H-60);
    bg.fillStyle(0x252550);
    for(let i=0;i<10;i++) bg.fillRect(12, 70+i*58, 110, 52);

    // Castle battlements
    bg.fillStyle(0x2a2a55);
    for(let i=0;i<8;i++) bg.fillRect(10+i*14,58,10,12);

    // Lane paths
    LANE_Y.forEach((ly, li) => {
      // Ground strip
      bg.fillStyle(0x1a1e14); bg.fillRect(130, ly-LANE_H/2, W-130, LANE_H);
      // Path detail
      bg.fillStyle(0x1e2218); bg.fillRect(130, ly-4, W-130, 8);
      // Lane dividers
      if (li < LANE_Y.length-1) {
        bg.fillStyle(0x111118); bg.fillRect(130, ly+LANE_H/2, W-130, 12);
      }
      // Distance markers
      for(let m=0;m<8;m++) {
        bg.fillStyle(0x333344, 0.5); bg.fillRect(250+m*140, ly-2, 4, 4);
      }
      // Lane label
      this.add.text(W-30, ly, `${li+1}`, { fontSize:'20px', fontFamily:'Courier New', fill:'#333344' }).setOrigin(0.5);
    });

    // Hero zone highlight
    bg.fillStyle(0x1a2a1a, 0.4); bg.fillRect(130, 60, 240, H-60);
    bg.lineStyle(1, 0x336633, 0.5); bg.strokeRect(130, 60, 240, H-60);
    this.add.text(250, 72, '방어선', { fontSize:'12px', fontFamily:'Courier New', fill:'#336633' }).setOrigin(0.5);

    // Slot indicators
    LANE_Y.forEach(ly => {
      HERO_SLOTS_X.forEach(sx => {
        bg.fillStyle(0x222233, 0.6); bg.fillRect(sx-26, ly-30, 52, 60);
        bg.lineStyle(1, 0x444466, 0.8); bg.strokeRect(sx-26, ly-30, 52, 60);
      });
    });
  }

  // ─ Heroes ──────────────────────────────────────────────
  spawnHeroes() {
    GS.placedHeroes.forEach(ph => {
      const state = GS.heroStates[ph.stateIdx];
      if (!state) return;
      const x = HERO_SLOTS_X[ph.slot];
      const y = LANE_Y[ph.lane];
      const he = new HeroEntity(this, state, x, y);
      this.heroEntities.push(he);
    });
  }

  // ─ HUD ─────────────────────────────────────────────────
  buildHUD() {
    // Top bar bg
    const hud = this.add.graphics();
    hud.fillStyle(0x080410, 0.95); hud.fillRect(0, 0, W, 62);
    hud.lineStyle(2, 0x333366); hud.strokeRect(0,0,W,62);

    // Act/Chapter
    const ch = this.chapter;
    this.chapText = this.add.text(14, 8, `${ch.label}`, { fontSize:'18px', fontFamily:'Courier New', fill:'#ffdd00', stroke:'#000000', strokeThickness:3 });

    // Wave counter
    this.waveText = this.add.text(14, 32, `웨이브 0 / ${ch.waves.length}`, { fontSize:'13px', fontFamily:'Courier New', fill:'#aaaacc' });

    // Gold
    this.add.text(300, 10, '💰', { fontSize:'22px' });
    this.goldText = this.add.text(330, 12, '0', { fontSize:'20px', fontFamily:'Courier New', fill:'#ffcc00', stroke:'#000000', strokeThickness:2 });

    // Rune frags
    this.add.text(440, 10, '🔮', { fontSize:'22px' });
    this.runeText = this.add.text(470, 12, '0', { fontSize:'20px', fontFamily:'Courier New', fill:'#aa88ff', stroke:'#000000', strokeThickness:2 });

    // Base HP
    this.add.text(580, 10, '🏰', { fontSize:'22px' });
    this.baseHpText = this.add.text(610, 12, `${GS.baseHp}`, { fontSize:'18px', fontFamily:'Courier New', fill:'#ff6666', stroke:'#000000', strokeThickness:2 });
    this.baseHpBar = this.add.graphics();
    this.drawBaseHpBar();

    // Buttons (top right)
    this.makeHudBtn(W-240, 31, '인벤토리', () => this.openOverlay('Inventory'));
    this.makeHudBtn(W-150, 31, '스킬', () => this.openOverlay('Skill'));
    this.makeHudBtn(W-75,  31, '룬', () => this.openOverlay('Rune'));

    // Kill counter
    this.killText = this.add.text(W/2+80, 12, '처치: 0', { fontSize:'14px', fontFamily:'Courier New', fill:'#cc8888' });
  }

  makeHudBtn(x, y, label, cb) {
    const bg = this.add.rectangle(x, y, 80, 24, 0x222244, 0.95).setInteractive({ useHandCursor:true }).setStrokeStyle(1, 0x5555aa);
    this.add.text(x, y, label, { fontSize:'12px', fontFamily:'Courier New', fill:'#aaaaff' }).setOrigin(0.5);
    bg.on('pointerdown', cb);
    bg.on('pointerover', () => bg.setFillStyle(0x334488));
    bg.on('pointerout',  () => bg.setFillStyle(0x222244));
  }

  drawBaseHpBar() {
    this.baseHpBar.clear();
    const pct = GS.baseHp / GS.baseHpMax;
    const col = pct > 0.5 ? 0x44cc44 : pct > 0.25 ? 0xffaa00 : 0xff2200;
    this.baseHpBar.fillStyle(0x222222); this.baseHpBar.fillRect(580, 32, 160, 12);
    this.baseHpBar.fillStyle(col); this.baseHpBar.fillRect(582, 34, Math.max(0, (156 * pct)|0), 8);
    this.baseHpBar.lineStyle(1, 0x666688); this.baseHpBar.strokeRect(580, 32, 160, 12);
    this.baseHpText.setText(`${GS.baseHp}`);
  }

  buildSkillBar() {
    // Bottom skill bar showing hero portraits + ult button
    const barBg = this.add.graphics();
    barBg.fillStyle(0x080410, 0.95); barBg.fillRect(0, H-72, W, 72);
    barBg.lineStyle(2, 0x333366); barBg.strokeRect(0, H-72, W, 72);

    this.heroPortraits = [];
    GS.heroStates.forEach((state, i) => {
      const x = 90 + i * 180;
      const cls = CLASSES[state.classId];
      const portraitBg = this.add.rectangle(x, H-36, 160, 60, 0x111133, 0.9).setStrokeStyle(2, 0x334466).setInteractive({ useHandCursor:true });
      const img = this.add.image(x-55, H-36, 'hero_'+state.classId).setScale(1.2);
      const nameT = this.add.text(x-25, H-56, cls.name, { fontSize:'13px', fontFamily:'Courier New', fill: cls.textColor });
      const hpBar = this.add.graphics();
      const hpText = this.add.text(x-25, H-30, '', { fontSize:'10px', fontFamily:'Courier New', fill:'#88ff88' });
      const ultBtn = this.add.text(x+50, H-36, '필살기', { fontSize:'11px', fontFamily:'Courier New', fill:'#ffdd00', backgroundColor:'#442200', padding:{x:5,y:2} }).setOrigin(0.5).setInteractive({ useHandCursor:true });

      portraitBg.on('pointerover', () => portraitBg.setFillStyle(0x222255));
      portraitBg.on('pointerout',  () => portraitBg.setFillStyle(0x111133));
      ultBtn.on('pointerdown', () => this.triggerUlt(i));
      this.heroPortraits.push({ state, hpBar, hpText, ultBtn, cdTimer:0 });
    });
  }

  updateHeroPortraits(delta) {
    this.heroPortraits.forEach((p, i) => {
      const he = this.heroEntities[i];
      if (!he) return;
      p.hpBar.clear();
      const pct = he.hp / he.maxHp;
      const x = 90 + i * 180 - 25;
      const y = H - 22;
      p.hpBar.fillStyle(0x222222); p.hpBar.fillRect(x, y, 110, 8);
      p.hpBar.fillStyle(pct > 0.5 ? 0x44cc44 : pct > 0.25 ? 0xffaa00 : 0xff2222);
      p.hpBar.fillRect(x+1, y+1, Math.max(0, ((108*pct)|0)), 6);
      p.hpText.setText(`${he.hp|0}/${he.maxHp}`);
      if (p.cdTimer > 0) {
        p.cdTimer -= delta;
        p.ultBtn.setStyle({ fill:'#666644' });
        p.ultBtn.setText(`${Math.ceil(p.cdTimer/1000)}s`);
      } else {
        p.ultBtn.setStyle({ fill:'#ffdd00' }).setText('필살기');
      }
    });
  }

  triggerUlt(heroIdx) {
    const p = this.heroPortraits[heroIdx];
    if (p.cdTimer > 0) return;
    const he = this.heroEntities[heroIdx];
    if (!he || !he.alive) return;
    const state = GS.heroStates[heroIdx];
    const cls = CLASSES[state.classId];
    const ultSkill = cls.skills[cls.skills.length - 1];
    he.fireUlt(this, ultSkill.id);
    p.cdTimer = (ultSkill.cd || 30) * 1000;
    this.floatText(he.x, he.y - 30, cls.name+' 필살기!', '#ffdd00', 24);
  }

  // ─ Wave System ─────────────────────────────────────────
  startWave(wIdx) {
    if (wIdx >= this.chapter.waves.length) {
      this.chapterComplete();
      return;
    }
    this.waveIdx = wIdx;
    this.betweenWave = false;
    this.waveText.setText(`웨이브 ${wIdx+1} / ${this.chapter.waves.length}`);

    const waveData = this.chapter.waves[wIdx];
    // Build spawn queue
    this.spawnQueue = [];
    waveData.forEach(group => {
      for (let i = 0; i < group.count; i++) {
        const lane = i % LANE_Y.length;
        this.spawnQueue.push({ type: group.type, diff: group.diff, lane, delay: i * 500 + Math.random() * 200 });
      }
    });
    this.spawnQueue.sort((a,b) => a.delay - b.delay);
    this.spawnTimer = 0;
    this.floatText(W/2, 120, `웨이브 ${wIdx+1} 시작!`, '#ff8800', 28);
  }

  processSpawnQueue(delta) {
    this.spawnTimer += delta;
    while (this.spawnQueue.length > 0 && this.spawnTimer >= this.spawnQueue[0].delay) {
      const sp = this.spawnQueue.shift();
      this.spawnEnemy(sp.type, sp.lane, sp.diff);
    }
  }

  spawnEnemy(typeId, lane, diff) {
    const def = ENEMY_DEFS[typeId];
    if (!def) return;
    const y = LANE_Y[lane] + Phaser.Math.Between(-25, 25);
    const ee = new EnemyEntity(this, typeId, SPAWN_X, y, lane, diff);
    this.allEnemies.push(ee);
  }

  checkWaveComplete() {
    if (this.betweenWave || this.chapterDone) return;
    if (this.spawnQueue.length > 0) return;
    const alive = this.allEnemies.filter(e => e.alive);
    if (alive.length === 0) {
      this.betweenWave = true;
      const nextWave = this.waveIdx + 1;
      if (nextWave >= this.chapter.waves.length) {
        this.time.delayedCall(1500, () => this.chapterComplete());
      } else {
        this.floatText(W/2, 140, '웨이브 클리어!', '#44ff88', 26);
        this.time.delayedCall(2500, () => this.startWave(nextWave));
      }
    }
  }

  chapterComplete() {
    if (this.chapterDone) return;
    this.chapterDone = true;
    GS.chapterCleared = true;
    // Heal heroes partially
    this.heroEntities.forEach(he => { he.hp = Math.min(he.maxHp, he.hp + he.maxHp * 0.3); });
    this.scene.start('Interlude');
  }

  damageBase(dmg) {
    GS.baseHp = Math.max(0, GS.baseHp - dmg);
    this.drawBaseHpBar();
    this.cameras.main.shake(200, 0.01);
    this.floatText(120, 300, `-${dmg}`, '#ff2222', 22);
    if (GS.baseHp <= 0) {
      this.time.delayedCall(800, () => this.scene.start('GameOver'));
    }
  }

  // ─ Update ──────────────────────────────────────────────
  update(time, delta) {
    if (this.chapterDone) return;
    this.processSpawnQueue(delta);
    this.heroEntities.forEach(he => he.update(delta, this.allEnemies, this));
    this.allEnemies.forEach(ee => { if (ee.alive) ee.update(delta, this.heroEntities, this); });
    this.allEnemies = this.allEnemies.filter(e => e.alive);
    this.projectiles.forEach(p => p.update(delta));
    this.projectiles = this.projectiles.filter(p => p.alive);
    this.updateHeroPortraits(delta);
    this.updateFloatingTexts(delta);
    this.updateGoldDisplay();
    this.checkWaveComplete();
  }

  updateGoldDisplay() {
    this.goldText.setText(`${GS.gold}`);
    this.runeText.setText(`${GS.runeFrags}`);
    this.killText.setText(`처치: ${this.killCount}`);
  }

  // ─ Visual effects ──────────────────────────────────────
  floatText(x, y, txt, color='#ffffff', size=18) {
    const t = this.add.text(x, y, txt, { fontSize:`${size}px`, fontFamily:'Courier New', fill:color, stroke:'#000000', strokeThickness:3 }).setOrigin(0.5).setDepth(100);
    this.tweens.add({ targets:t, y:y-45, alpha:0, duration:1200, ease:'Cubic.easeOut', onComplete:()=>t.destroy() });
  }
  updateFloatingTexts() {} // handled by tweens

  spawnProjectile(fromX, fromY, toX, toY, color, dmg, target) {
    const proj = new Projectile(this, fromX, fromY, toX, toY, color, dmg, target);
    this.projectiles.push(proj);
  }

  openOverlay(key) {
    this.scene.pause();
    this.scene.launch(key, { fromGame: true });
  }
}

// ── HeroEntity ────────────────────────────────────────────
class HeroEntity {
  constructor(scene, heroState, x, y) {
    this.scene = scene;
    this.heroState = heroState;
    this.x = x; this.y = y;
    this.stats = calcStats(heroState);
    this.maxHp = this.stats.maxHp || this.stats.hp;
    this.hp = heroState.hp || this.maxHp;
    heroState.hp = this.hp;
    this.alive = true;
    this.attackCd = 0;
    this.skillCds = {};
    this.target = null;
    this.buffs = [];
    this.atkBoostTimer = 0;

    // Sprite
    this.sprite = scene.add.image(x, y, 'hero_'+heroState.classId).setScale(2).setDepth(10);
    this.sprite.setTint(0xffffff);

    // HP bar
    this.hpBarBg = scene.add.graphics().setDepth(11);
    this.hpBarFg = scene.add.graphics().setDepth(11);
    this.drawHpBar();

    // Name tag
    scene.add.text(x, y+40, CLASSES[heroState.classId].name, {
      fontSize:'11px', fontFamily:'Courier New', fill: CLASSES[heroState.classId].textColor, stroke:'#000000', strokeThickness:2
    }).setOrigin(0.5).setDepth(12);
  }

  drawHpBar() {
    const x = this.x - 26, y = this.y + 32;
    this.hpBarBg.clear();
    this.hpBarFg.clear();
    this.hpBarBg.fillStyle(0x221111); this.hpBarBg.fillRect(x, y, 52, 7);
    const pct = Math.max(0, this.hp / this.maxHp);
    const col = pct > 0.5 ? 0x44cc44 : pct > 0.25 ? 0xffaa00 : 0xff2222;
    this.hpBarFg.fillStyle(col); this.hpBarFg.fillRect(x+1, y+1, Math.max(0,(50*pct)|0), 5);
  }

  update(delta, enemies, scene) {
    if (!this.alive) return;
    this.attackCd = Math.max(0, this.attackCd - delta);
    Object.keys(this.skillCds).forEach(k => { this.skillCds[k] = Math.max(0, (this.skillCds[k]||0) - delta); });

    // Find nearest enemy
    let nearest = null, nearestDist = Infinity;
    enemies.forEach(e => {
      if (!e.alive) return;
      const d = Math.abs(e.x - this.x) + Math.abs(e.y - this.y) * 0.5;
      if (d < this.stats.range && d < nearestDist) { nearestDist = d; nearest = e; }
    });
    this.target = nearest;

    if (this.target && this.attackCd <= 0) {
      this.attack(scene);
      this.attackCd = this.stats.aspd;
    }

    // Auto-skills (low cd ones)
    this.tryAutoSkills(scene, enemies);
    this.drawHpBar();
  }

  attack(scene) {
    if (!this.target || !this.target.alive) return;
    let dmg = this.stats.atk;
    const isCrit = Math.random() * 100 < this.stats.crit;
    if (isCrit) dmg = Math.round(dmg * this.stats.critDmg / 100);

    const cls = CLASSES[this.heroState.classId];
    const projColor = cls.color;
    scene.spawnProjectile(this.x + 20, this.y, this.target.x, this.target.y, projColor, dmg, this.target);

    if (isCrit) scene.floatText(this.target.x, this.target.y - 20, `CRIT! ${dmg}`, '#ffff00', 16);
  }

  tryAutoSkills(scene, enemies) {
    const cls = CLASSES[this.heroState.classId];
    const state = this.heroState;
    // Auto-fire first skill if cooldown up and enemies in range
    const sk = cls.skills[0];
    const skLv = (state.skills[sk.id]||0);
    if (skLv > 0) {
      const cd = (sk.cd || 5) * 1000;
      if ((this.skillCds[sk.id]||0) <= 0 && this.target) {
        this.fireSkill(scene, sk.id, skLv, enemies);
        this.skillCds[sk.id] = cd;
      }
    }
  }

  fireSkill(scene, skillId, lv, enemies) {
    const cls = CLASSES[this.heroState.classId];
    const dmgMult = 1.5 + lv * 0.4;
    const dmg = Math.round(this.stats.atk * dmgMult);

    switch(skillId) {
      case 'fireball': case 'arcane_blast': case 'magic_missile':
        // AoE: hit enemies in range of target
        if (this.target) {
          const radius = 80 + lv * 20;
          enemies.forEach(e => {
            if (!e.alive) return;
            const d = Math.hypot(e.x - this.target.x, e.y - this.target.y);
            if (d < radius) {
              scene.spawnProjectile(this.x+20, this.y, e.x, e.y, 0xff6600, dmg, e);
            }
          });
          scene.floatText(this.target.x, this.target.y-10, skillId.replace(/_/g,' '), '#ff8800', 14);
        }
        break;
      case 'shield_bash': case 'whirlwind': case 'holy_nova':
        // Melee AoE
        enemies.forEach(e => {
          if (!e.alive) return;
          const d = Math.hypot(e.x - this.x, e.y - this.y);
          if (d < 100 + lv * 20) {
            e.takeDamage(dmg, false, scene);
            e.slowed = 500;
          }
        });
        scene.floatText(this.x+30, this.y-20, skillId.replace(/_/g,' '), cls.textColor, 14);
        break;
      case 'heal': case 'holy_light':
        // Heal self
        this.hp = Math.min(this.maxHp, this.hp + this.maxHp * (0.1 + lv * 0.05));
        scene.floatText(this.x, this.y-20, `+${(this.maxHp*0.1)|0} 회복`, '#44ff88', 14);
        break;
      default:
        // Generic: shoot at target with bonus dmg
        if (this.target) {
          scene.spawnProjectile(this.x+20, this.y, this.target.x, this.target.y, cls.color, dmg, this.target);
        }
    }
  }

  fireUlt(scene, skillId) {
    const cls = CLASSES[this.heroState.classId];
    const lv = Math.max(1, this.heroState.skills[skillId] || 1);
    const dmgMult = 3.0 + lv * 1.0;
    const dmg = Math.round(this.stats.atk * dmgMult);
    const enemies = scene.allEnemies;

    // Ult: massive AoE or powerful single target
    switch(skillId) {
      case 'meteor': case 'soul_rend': case 'doom_bolt': case 'death_god':
        // Nuke all enemies on screen
        enemies.forEach(e => {
          if (!e.alive) return;
          scene.time.delayedCall(Math.random()*600, () => {
            if (e.alive) e.takeDamage(dmg, true, scene);
          });
        });
        scene.cameras.main.shake(400, 0.02);
        break;
      case 'fortress': case 'divine_shield':
        // Invincible for 3s and heal
        this.invincible = 3000;
        this.hp = this.maxHp;
        scene.floatText(this.x, this.y-30, '무적!', '#ffffff', 22);
        break;
      case 'bestial_wrath': case 'berserker_rage':
        this.atkBoostTimer = 5000;
        scene.floatText(this.x, this.y-30, '공격력 폭발!', '#ff4400', 20);
        break;
      default:
        enemies.slice(0,5).forEach(e => {
          if (!e.alive) return;
          scene.spawnProjectile(this.x+20, this.y, e.x, e.y, cls.color, dmg, e);
        });
    }
  }

  takeDamage(dmg, scene) {
    if (!this.alive) return;
    if (this.invincible > 0) return;
    const actual = Math.max(1, dmg - this.stats.def);
    this.hp -= actual;
    scene.floatText(this.x - 20, this.y - 20, `-${actual}`, '#ff4444', 14);
    this.sprite.setTint(0xff6666);
    scene.time.delayedCall(150, () => { if (this.sprite.active) this.sprite.clearTint(); });
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.sprite.setAlpha(0.3);
      scene.floatText(this.x, this.y - 30, '전사!', '#ff2222', 22);
    }
    this.heroState.hp = this.hp;
  }
}

// ── EnemyEntity ───────────────────────────────────────────
class EnemyEntity {
  constructor(scene, typeId, x, y, lane, diff) {
    this.typeId = typeId;
    this.def = ENEMY_DEFS[typeId];
    this.lane = lane;
    this.alive = true;
    this.x = x; this.y = y;
    this.hp = Math.round(this.def.hp * diff);
    this.maxHp = this.hp;
    this.atk = Math.round(this.def.atk * diff);
    this.defStat = Math.round(this.def.def * diff);
    this.spd = this.def.spd;
    this.slowed = 0;
    this.attackCd = 0;
    this.target = null;
    this.invincible = 0;

    this.sprite = scene.add.image(x, y, 'enemy_'+typeId).setDepth(8);
    if (this.def.isBoss) this.sprite.setScale(1.4);

    this.hpBg = scene.add.graphics().setDepth(9);
    this.hpFg = scene.add.graphics().setDepth(9);
    this.drawHpBar();
  }

  drawHpBar() {
    const bw = this.def.isBoss ? 80 : 40;
    const x = this.x - bw/2, y = this.y - 34 - (this.def.isBoss ? 8 : 0);
    this.hpBg.clear(); this.hpFg.clear();
    this.hpBg.fillStyle(0x330000); this.hpBg.fillRect(x, y, bw, 6);
    const pct = Math.max(0, this.hp / this.maxHp);
    const col = pct > 0.5 ? 0x44cc44 : pct > 0.25 ? 0xffaa00 : 0xff2222;
    this.hpFg.fillStyle(col); this.hpFg.fillRect(x+1, y+1, Math.max(0,((bw-2)*pct)|0), 4);
  }

  update(delta, heroes, scene) {
    if (!this.alive) return;
    this.invincible = Math.max(0, this.invincible - delta);
    if (this.slowed > 0) { this.slowed -= delta; }

    const spd = this.slowed > 0 ? this.spd * 0.4 : this.spd;

    // Find hero target in same lane or nearest
    let nearestHero = null, nearestDist = Infinity;
    heroes.forEach(he => {
      if (!he.alive) return;
      const laneMatch = Math.abs(he.y - LANE_Y[this.lane]) < 120;
      const d = Math.abs(he.x - this.x);
      if (laneMatch && d < nearestDist) { nearestDist = d; nearestHero = he; }
    });
    this.target = nearestHero;

    if (this.target && nearestDist < 60) {
      // Attack hero
      this.attackCd -= delta;
      if (this.attackCd <= 0) {
        this.target.takeDamage(this.atk, scene);
        this.attackCd = 1500;
      }
    } else {
      // March left
      this.x -= spd * delta / 1000;
      this.sprite.x = this.x;
      this.hpBg.x = 0; this.hpFg.x = 0;

      // Check if reached base
      if (this.x < BASE_X + 30) {
        scene.damageBase(this.atk * 3);
        this.destroy();
        return;
      }
    }

    // Update sprite position
    this.sprite.x = this.x;
    this.sprite.y = this.y;
    // Flip sprite to face left
    this.sprite.setFlipX(true);
    this.drawHpBar();
  }

  takeDamage(dmg, isCrit, scene) {
    if (!this.alive || this.invincible > 0) return;
    const actual = Math.max(1, dmg - this.defStat);
    this.hp -= actual;
    if (isCrit && scene) {
      this.sprite.setTint(0xffff44);
      scene.time.delayedCall(120, () => { if (this.sprite && this.sprite.active) this.sprite.clearTint(); });
    }
    if (this.hp <= 0) this.die(scene);
  }

  die(scene) {
    this.alive = false;
    // Rewards
    GS.gold += this.def.gold;
    GS.runeFrags += Math.floor(this.def.gold / 5) + (this.def.isBoss ? 5 : 0);
    // EXP to heroes
    GS.heroStates.forEach(hs => {
      hs.exp = (hs.exp||0) + this.def.exp;
      if (hs.exp >= hs.expNext) {
        hs.level++;
        hs.exp -= hs.expNext;
        hs.expNext = Math.round(hs.expNext * 1.4);
        hs.skillPts = (hs.skillPts||0) + 2;
        if (scene) scene.floatText(scene.W/2||640, 100, `${CLASSES[hs.classId].name} 레벨 업! Lv.${hs.level}`, '#ffdd00', 22);
      }
    });
    // Drop
    if (Math.random() < 0.25 || this.def.isBoss) {
      const drop = randomDropForAct(CHAPTERS[GS.chapter].act);
      GS.inventory.push(drop);
      if (scene) scene.floatText(this.x, this.y - 30, `아이템 획득! [${drop.name}]`, '#44aaff', 13);
    }
    if (scene) {
      scene.killCount++;
      // Death effect
      scene.tweens.add({ targets: this.sprite, alpha:0, scaleX:2, scaleY:2, duration:300, onComplete:() => this.destroy() });
      if (this.def.isBoss) scene.cameras.main.shake(600, 0.03);
    } else {
      this.destroy();
    }
  }

  destroy() {
    this.alive = false;
    if (this.sprite && this.sprite.active) this.sprite.destroy();
    if (this.hpBg && this.hpBg.active) this.hpBg.destroy();
    if (this.hpFg && this.hpFg.active) this.hpFg.destroy();
  }
}

// ── Projectile ────────────────────────────────────────────
class Projectile {
  constructor(scene, fromX, fromY, toX, toY, color, dmg, target) {
    this.x = fromX; this.y = fromY;
    this.target = target;
    this.dmg = dmg;
    this.spd = 500;
    this.alive = true;
    this.colorHex = '#' + color.toString(16).padStart(6,'0');

    const g = scene.add.graphics().setDepth(15);
    g.fillStyle(color, 1);
    g.fillCircle(0, 0, 5);
    this.gfx = g;
    this.gfx.x = fromX; this.gfx.y = fromY;

    // Direction
    const dx = toX - fromX, dy = toY - fromY;
    const dist = Math.hypot(dx, dy) || 1;
    this.vx = dx/dist * this.spd;
    this.vy = dy/dist * this.spd;
    this.scene = scene;
  }

  update(delta) {
    if (!this.alive) return;
    this.x += this.vx * delta/1000;
    this.y += this.vy * delta/1000;
    this.gfx.x = this.x; this.gfx.y = this.y;

    // Check if hit target
    if (this.target && this.target.alive) {
      const d = Math.hypot(this.target.x - this.x, this.target.y - this.y);
      if (d < 25) {
        this.target.takeDamage(this.dmg, false, this.scene);
        this.destroy();
      }
    } else {
      this.destroy();
    }
    // Off screen
    if (this.x < 0 || this.x > W+50 || this.y < 0 || this.y > H+50) this.destroy();
  }

  destroy() {
    this.alive = false;
    if (this.gfx && this.gfx.active) this.gfx.destroy();
  }
}

// ── InterludeScene (Between Chapters) ─────────────────────
class InterludeScene extends Phaser.Scene {
  constructor() { super('Interlude'); }

  create() {
    this.add.rectangle(W/2, H/2, W, H, 0x080410, 0.98);

    const ch = CHAPTERS[GS.chapter];
    this.add.text(W/2, 60, `✅ ${ch.label} 클리어!`, { fontSize:'40px', fontFamily:'Courier New', fill:'#ffdd00', stroke:'#996600', strokeThickness:6 }).setOrigin(0.5);

    // Stats
    this.add.text(W/2, 130, `💰 보유 골드: ${GS.gold}   🔮 룬 파편: ${GS.runeFrags}`, { fontSize:'20px', fontFamily:'Courier New', fill:'#ccccff' }).setOrigin(0.5);

    // Hero status
    GS.heroStates.forEach((hs, i) => {
      const x = W/2 + (i - (GS.heroStates.length-1)/2) * 280;
      const cls = CLASSES[hs.classId];
      this.add.rectangle(x, 220, 260, 120, 0x111133, 0.95).setStrokeStyle(2, 0x334466);
      this.add.image(x - 90, 220, 'hero_'+hs.classId).setScale(1.8);
      this.add.text(x - 55, 190, `${cls.name} Lv.${hs.level}`, { fontSize:'16px', fontFamily:'Courier New', fill: cls.textColor });
      this.add.text(x - 55, 212, `HP: ${(hs.hp||0)|0} / ${calcStats(hs).maxHp}`, { fontSize:'13px', fontFamily:'Courier New', fill:'#88ff88' });
      this.add.text(x - 55, 230, `EXP: ${hs.exp||0} / ${hs.expNext}`, { fontSize:'13px', fontFamily:'Courier New', fill:'#aaaacc' });
      this.add.text(x - 55, 248, `스킬 포인트: ${hs.skillPts||0}`, { fontSize:'13px', fontFamily:'Courier New', fill:'#ffcc44' });
    });

    // Inventory preview (recent drops)
    const recent = GS.inventory.slice(-6);
    this.add.text(W/2, 310, '── 보유 아이템 (최근 획득) ──', { fontSize:'15px', fontFamily:'Courier New', fill:'#666688' }).setOrigin(0.5);
    recent.forEach((item, i) => {
      const tier = ITEM_TIERS[item.tier];
      const x = W/2 + (i - 2.5) * 190;
      this.add.text(x, 340, `${tier.name} ${item.name}`, { fontSize:'12px', fontFamily:'Courier New', fill: tier.labelColor }).setOrigin(0.5);
    });

    // Shop (3 random items)
    this.buildShop();

    // Action buttons
    this.makeBtn(W/2 - 280, 630, '인벤토리', 0x223355, () => { this.scene.pause(); this.scene.launch('Inventory', { fromGame:false }); });
    this.makeBtn(W/2 - 100, 630, '스킬 강화', 0x332255, () => { this.scene.pause(); this.scene.launch('Skill', { fromGame:false }); });
    this.makeBtn(W/2 + 80,  630, '룬 테크트리', 0x223322, () => { this.scene.pause(); this.scene.launch('Rune', { fromGame:false }); });

    const nextLabel = GS.chapter + 1 >= CHAPTERS.length ? '최종 클리어!' : `다음: ${CHAPTERS[GS.chapter+1]?.label}`;
    this.makeBtn(W/2 + 280, 630, nextLabel, 0x224422, () => {
      if (GS.chapter + 1 >= CHAPTERS.length) { this.scene.start('Victory'); return; }
      GS.chapter++;
      // Restore some hero HP
      GS.heroStates.forEach(hs => {
        const maxHp = calcStats(hs).maxHp;
        hs.hp = Math.min(maxHp, (hs.hp||0) + maxHp * 0.5);
      });
      this.scene.start('Game');
    });
  }

  buildShop() {
    const act = CHAPTERS[GS.chapter].act;
    const shopItems = Array.from({length:4}, () => randomDropForAct(act));
    const prices = shopItems.map(item => ITEM_TIERS[item.tier].price);

    this.add.text(W/2, 395, '── 상점 (골드로 구매) ──', { fontSize:'15px', fontFamily:'Courier New', fill:'#666688' }).setOrigin(0.5);

    shopItems.forEach((item, i) => {
      const x = W/2 + (i-1.5)*250;
      const tier = ITEM_TIERS[item.tier];
      const price = prices[i];
      const bg = this.add.rectangle(x, 480, 230, 100, 0x111122, 0.95).setStrokeStyle(2, tier.color);
      this.add.text(x, 448, tier.name, { fontSize:'13px', fontFamily:'Courier New', fill: tier.labelColor }).setOrigin(0.5);
      this.add.text(x, 468, item.name, { fontSize:'14px', fontFamily:'Courier New', fill:'#ffffff' }).setOrigin(0.5);
      const statsStr = Object.entries(item.stats).map(([k,v])=>`${k}+${v}`).join(' ');
      this.add.text(x, 488, statsStr, { fontSize:'11px', fontFamily:'Courier New', fill:'#aaaacc' }).setOrigin(0.5);
      if (item.runeSlots > 0) this.add.text(x, 504, `룬 슬롯: ${item.runeSlots}`, { fontSize:'11px', fontFamily:'Courier New', fill:'#ffcc44' }).setOrigin(0.5);
      const priceT = this.add.text(x, 520, `💰 ${price}`, { fontSize:'13px', fontFamily:'Courier New', fill:'#ffcc00' }).setOrigin(0.5);
      const buyBtn = this.add.text(x, 538, '[구매]', { fontSize:'13px', fontFamily:'Courier New', fill:'#44cc44', backgroundColor:'#113311', padding:{x:6,y:2} }).setOrigin(0.5).setInteractive({ useHandCursor:true });
      buyBtn.on('pointerdown', () => {
        if (GS.gold >= price) {
          GS.gold -= price;
          GS.inventory.push(item);
          buyBtn.setText('구매완료').setStyle({ fill:'#666644' }).disableInteractive();
          priceT.setText(`💰 ${GS.gold}`);
        }
      });
    });
  }

  makeBtn(x, y, label, col, cb) {
    const bg = this.add.rectangle(x, y, 160, 44, col, 0.95).setInteractive({ useHandCursor:true }).setStrokeStyle(1, 0x5566aa);
    this.add.text(x, y, label, { fontSize:'15px', fontFamily:'Courier New', fill:'#ffffff' }).setOrigin(0.5);
    bg.on('pointerover', () => bg.setFillStyle(Phaser.Display.Color.ValueToColor(col).lighten(15).color));
    bg.on('pointerout',  () => bg.setFillStyle(col));
    bg.on('pointerdown', cb);
  }
}

// ── InventoryScene ────────────────────────────────────────
class InventoryScene extends Phaser.Scene {
  constructor() { super('Inventory'); }

  create(data) {
    this.fromGame = data && data.fromGame;
    this.add.rectangle(W/2, H/2, W-40, H-40, 0x080414, 0.98).setStrokeStyle(3, 0x334488);
    this.add.text(W/2, 30, '인벤토리 & 장비', { fontSize:'28px', fontFamily:'Courier New', fill:'#ffdd00', stroke:'#886600', strokeThickness:4 }).setOrigin(0.5);

    this.heroIdx = 0;
    this.buildHeroTabs();
    this.buildEquipPanel();
    this.buildInventoryGrid();

    this.closeBtn('닫기', () => { this.scene.stop(); this.scene.resume(this.fromGame ? 'Game' : 'Interlude'); });
  }

  buildHeroTabs() {
    GS.heroStates.forEach((hs, i) => {
      const cls = CLASSES[hs.classId];
      const x = 120 + i * 130;
      const bg = this.add.rectangle(x, 70, 120, 32, i===this.heroIdx ? 0x224488 : 0x111133, 0.95)
        .setStrokeStyle(1, i===this.heroIdx ? 0xffdd00 : 0x444466).setInteractive({ useHandCursor:true });
      this.add.text(x, 70, cls.name, { fontSize:'14px', fontFamily:'Courier New', fill: cls.textColor }).setOrigin(0.5);
      bg.on('pointerdown', () => { this.heroIdx = i; this.scene.restart({ fromGame: this.fromGame }); });
    });
  }

  buildEquipPanel() {
    const hs = GS.heroStates[this.heroIdx];
    const cls = CLASSES[hs.classId];
    this.add.text(40, 105, `${cls.name} Lv.${hs.level} — 장착 아이템`, { fontSize:'15px', fontFamily:'Courier New', fill:'#aaaacc' });

    const allSlotsDisplay = [...EQUIP_SLOTS, ...ACCESSORY_SLOTS];
    allSlotsDisplay.forEach((slot, i) => {
      const row = Math.floor(i / 3), col = i % 3;
      const x = 100 + col * 190, y = 145 + row * 90;
      const meta = SLOT_META[slot];
      const equip = (i < EQUIP_SLOTS.length) ? (hs.equipment||{})[slot] : (hs.accessories||{})[slot];

      this.add.rectangle(x, y, 175, 78, 0x111133, 0.95).setStrokeStyle(1, equip ? (ITEM_TIERS[equip.tier]?.color||0x444466) : 0x333355);
      this.add.text(x-82, y-30, `${meta?.icon||'?'} ${meta?.name||slot}`, { fontSize:'11px', fontFamily:'Courier New', fill:'#666688' });

      if (equip) {
        const tier = ITEM_TIERS[equip.tier];
        this.add.text(x-82, y-14, equip.name, { fontSize:'12px', fontFamily:'Courier New', fill: tier?.labelColor||'#ffffff' });
        const statsStr = Object.entries(equip.stats).map(([k,v])=>`${k}+${v}`).join(' ');
        this.add.text(x-82, y+2, statsStr, { fontSize:'10px', fontFamily:'Courier New', fill:'#aaaacc' });
        // Rune slots
        if (equip.runeSlots > 0) {
          const runeStr = (equip.runes||[]).map((r,ri) => r ? `[${RUNE_DEFS[r]?.name||r}]` : '[ ]').join(' ');
          this.add.text(x-82, y+18, `룬: ${runeStr}`, { fontSize:'9px', fontFamily:'Courier New', fill:'#cc88ff' });
        }
        // Unequip button
        const unEqBtn = this.add.text(x+60, y+22, '[해제]', { fontSize:'10px', fontFamily:'Courier New', fill:'#ff8888', backgroundColor:'#331111', padding:{x:3,y:1} })
          .setInteractive({ useHandCursor:true });
        unEqBtn.on('pointerdown', () => {
          if (i < EQUIP_SLOTS.length) {
            GS.inventory.push(hs.equipment[slot]);
            delete hs.equipment[slot];
          } else {
            GS.inventory.push(hs.accessories[slot]);
            delete hs.accessories[slot];
          }
          this.scene.restart({ fromGame: this.fromGame });
        });
      } else {
        this.add.text(x, y, '— 비어있음 —', { fontSize:'11px', fontFamily:'Courier New', fill:'#333355' }).setOrigin(0.5);
      }
    });

    // Calc stats
    const stats = calcStats(hs);
    const statLines = [`ATK ${stats.atk}  DEF ${stats.def}  HP ${stats.maxHp}`, `SPD ${stats.spd}  CRIT ${stats.crit}%  사거리 ${stats.range}`];
    this.add.text(40, 370, '─ 합산 능력치 ─', { fontSize:'13px', fontFamily:'Courier New', fill:'#666688' });
    statLines.forEach((l, i) => this.add.text(40, 390+i*18, l, { fontSize:'13px', fontFamily:'Courier New', fill:'#ccccff' }));
  }

  buildInventoryGrid() {
    this.add.text(640, 105, '가방 (클릭해서 장착)', { fontSize:'15px', fontFamily:'Courier New', fill:'#aaaacc' });
    const items = GS.inventory;
    const cols = 5, cellW = 122, cellH = 82;

    items.slice(0, 25).forEach((item, i) => {
      if (!item) return;
      const col = i % cols, row = Math.floor(i / cols);
      const x = 650 + col * cellW, y = 145 + row * cellH;
      const tier = ITEM_TIERS[item.tier];
      const bg = this.add.rectangle(x, y, cellW-4, cellH-4, 0x111133, 0.95)
        .setStrokeStyle(2, tier?.color||0x444466).setInteractive({ useHandCursor:true });
      this.add.text(x, y-26, item.name, { fontSize:'10px', fontFamily:'Courier New', fill: tier?.labelColor||'#fff', wordWrap:{width:cellW-8} }).setOrigin(0.5);
      const sStr = Object.entries(item.stats).map(([k,v])=>`${k}+${v}`).join('\n');
      this.add.text(x, y-2, sStr, { fontSize:'9px', fontFamily:'Courier New', fill:'#aaaacc', align:'center' }).setOrigin(0.5);
      if (item.runeSlots > 0) this.add.text(x, y+22, `룬 ${item.runeSlots}슬롯`, { fontSize:'9px', fontFamily:'Courier New', fill:'#cc88ff' }).setOrigin(0.5);

      bg.on('pointerover', () => bg.setFillStyle(0x222255));
      bg.on('pointerout',  () => bg.setFillStyle(0x111133));
      bg.on('pointerdown', () => this.tryEquip(item, i));
    });

    if (items.length > 25) {
      this.add.text(650+4*cellW, 145+4*cellH+20, `+${items.length-25}개 더`, { fontSize:'12px', fontFamily:'Courier New', fill:'#666688' });
    }
  }

  tryEquip(item, invIdx) {
    const hs = GS.heroStates[this.heroIdx];
    const slot = item.slot;
    if (ACCESSORY_SLOTS.includes(slot)) {
      const current = (hs.accessories||{})[slot];
      if (current) GS.inventory.push(current);
      if (!hs.accessories) hs.accessories = {};
      hs.accessories[slot] = item;
    } else {
      const current = (hs.equipment||{})[slot];
      if (current) GS.inventory.push(current);
      if (!hs.equipment) hs.equipment = {};
      hs.equipment[slot] = item;
    }
    GS.inventory.splice(invIdx, 1);
    this.scene.restart({ fromGame: this.fromGame });
  }

  closeBtn(label, cb) {
    const btn = this.add.text(W-60, 30, label, { fontSize:'16px', fontFamily:'Courier New', fill:'#ff8888', backgroundColor:'#331111', padding:{x:8,y:4} }).setOrigin(0.5).setInteractive({ useHandCursor:true });
    btn.on('pointerdown', cb);
  }
}

// ── SkillScene ────────────────────────────────────────────
class SkillScene extends Phaser.Scene {
  constructor() { super('Skill'); }
  create(data) {
    this.fromGame = data && data.fromGame;
    this.heroIdx = 0;
    this.add.rectangle(W/2, H/2, W-40, H-40, 0x080414, 0.98).setStrokeStyle(3, 0x334488);
    this.add.text(W/2, 30, '스킬 강화', { fontSize:'28px', fontFamily:'Courier New', fill:'#ffdd00', stroke:'#886600', strokeThickness:4 }).setOrigin(0.5);
    this.buildHeroTabs();
    this.buildSkillPanel();
    this.closeBtn(() => { this.scene.stop(); this.scene.resume(this.fromGame ? 'Game' : 'Interlude'); });
  }

  buildHeroTabs() {
    GS.heroStates.forEach((hs, i) => {
      const cls = CLASSES[hs.classId];
      const x = 120 + i * 130;
      const bg = this.add.rectangle(x, 70, 120, 32, i===this.heroIdx ? 0x224488 : 0x111133, 0.95)
        .setStrokeStyle(1, i===this.heroIdx ? 0xffdd00 : 0x444466).setInteractive({ useHandCursor:true });
      this.add.text(x, 70, cls.name, { fontSize:'14px', fontFamily:'Courier New', fill: cls.textColor }).setOrigin(0.5);
      bg.on('pointerdown', () => { this.heroIdx = i; this.scene.restart({ fromGame: this.fromGame }); });
    });
  }

  buildSkillPanel() {
    const hs = GS.heroStates[this.heroIdx];
    const cls = CLASSES[hs.classId];
    if (!hs.skills) hs.skills = {};

    this.add.text(60, 100, `${cls.name} — 스킬 포인트: ${hs.skillPts||0}`, { fontSize:'18px', fontFamily:'Courier New', fill:'#ffcc44' });
    this.add.text(60, 124, '스킬 포인트로 스킬을 강화하세요. 각 스킬은 최대 레벨까지 강화 가능합니다.', { fontSize:'12px', fontFamily:'Courier New', fill:'#666688' });

    cls.skills.forEach((sk, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const x = 120 + col * 550, y = 175 + row * 145;
      const lv = hs.skills[sk.id] || 0;
      const maxLv = sk.maxLv || 5;
      const cost = sk.cost || 1;
      const isMax = lv >= maxLv;

      const bg = this.add.rectangle(x, y+40, 510, 120, 0x111133, 0.95).setStrokeStyle(2, lv > 0 ? 0x3366cc : 0x333355);
      this.add.text(x-240, y+5, `${sk.icon||'•'} ${sk.name}`, { fontSize:'18px', fontFamily:'Courier New', fill: lv>0 ? '#ffffff' : '#666688' });
      this.add.text(x-240, y+26, sk.desc, { fontSize:'11px', fontFamily:'Courier New', fill:'#8888aa', wordWrap:{width:380} });
      this.add.text(x-240, y+50, `레벨: ${lv} / ${maxLv}   쿨타임: ${sk.cd}초`, { fontSize:'12px', fontFamily:'Courier New', fill:'#aaaacc' });

      // Level bars
      for (let b = 0; b < maxLv; b++) {
        const bx = x-240 + b*28, by = y+68;
        this.add.rectangle(bx+12, by+6, 24, 10, b < lv ? 0x4488ff : 0x222244).setStrokeStyle(1, 0x444466);
      }

      if (!isMax) {
        const canAfford = (hs.skillPts||0) >= cost;
        const btn = this.add.text(x+150, y+40, `[강화 +1]\n(${cost}pt)`, { fontSize:'13px', fontFamily:'Courier New', fill: canAfford ? '#44ff88' : '#666644', backgroundColor: canAfford ? '#113322' : '#222222', padding:{x:8,y:4}, align:'center' })
          .setOrigin(0.5).setInteractive({ useHandCursor: canAfford });
        if (canAfford) {
          btn.on('pointerdown', () => {
            hs.skills[sk.id] = lv + 1;
            hs.skillPts = (hs.skillPts||0) - cost;
            this.scene.restart({ fromGame: this.fromGame });
          });
        }
      } else {
        this.add.text(x+150, y+40, '최대 레벨\n달성!', { fontSize:'13px', fontFamily:'Courier New', fill:'#ffdd00', align:'center' }).setOrigin(0.5);
      }
    });
  }

  closeBtn(cb) {
    const btn = this.add.text(W-60, 30, '닫기', { fontSize:'16px', fontFamily:'Courier New', fill:'#ff8888', backgroundColor:'#331111', padding:{x:8,y:4} }).setOrigin(0.5).setInteractive({ useHandCursor:true });
    btn.on('pointerdown', cb);
  }
}

// ── RuneScene ─────────────────────────────────────────────
class RuneScene extends Phaser.Scene {
  constructor() { super('Rune'); }
  create(data) {
    this.fromGame = data && data.fromGame;
    this.add.rectangle(W/2, H/2, W-40, H-40, 0x060310, 0.98).setStrokeStyle(3, 0x2a1a44);
    this.add.text(W/2, 30, '룬 테크트리', { fontSize:'28px', fontFamily:'Courier New', fill:'#cc88ff', stroke:'#551188', strokeThickness:4 }).setOrigin(0.5);
    this.add.text(W/2, 62, `🔮 룬 파편: ${GS.runeFrags}   —   룬을 해금하면 전설/불멸 아이템의 룬 슬롯에 장착 가능`, { fontSize:'13px', fontFamily:'Courier New', fill:'#9966cc' }).setOrigin(0.5);

    this.drawConnections();
    this.drawNodes();

    const closeBtn = this.add.text(W-60, 30, '닫기', { fontSize:'16px', fontFamily:'Courier New', fill:'#ff8888', backgroundColor:'#331111', padding:{x:8,y:4} }).setOrigin(0.5).setInteractive({ useHandCursor:true });
    closeBtn.on('pointerdown', () => { this.scene.stop(); this.scene.resume(this.fromGame ? 'Game' : 'Interlude'); });

    // Legend
    const types = [{c:'#ff4400',l:'공격 룬'},{c:'#886600',l:'방어 룬'},{c:'#8844ff',l:'마법 룬'},{c:'#ffffff',l:'특수 룬'}];
    types.forEach((t,i) => {
      this.add.rectangle(100+i*160, H-30, 14, 14, parseInt(t.c.replace('#','0x'))).setOrigin(0.5);
      this.add.text(112+i*160, H-30, t.l, { fontSize:'12px', fontFamily:'Courier New', fill:'#aaaacc' }).setOrigin(0, 0.5);
    });
  }

  drawConnections() {
    const g = this.add.graphics().setAlpha(0.4);
    RUNE_TREE.forEach(node => {
      const pos = this.nodePos(node);
      node.req.forEach(reqId => {
        const reqNode = RUNE_TREE.find(n=>n.id===reqId);
        if (!reqNode) return;
        const rPos = this.nodePos(reqNode);
        const unlocked = GS.unlockedRunes.includes(reqId) && GS.unlockedRunes.includes(node.id);
        g.lineStyle(2, unlocked ? 0x8844ff : 0x333355);
        g.strokeLineShape(new Phaser.Geom.Line(rPos.x, rPos.y, pos.x, pos.y));
      });
    });
  }

  nodePos(node) {
    return { x: 120 + node.x * 115, y: 110 + node.y * 64 };
  }

  drawNodes() {
    RUNE_TREE.forEach(node => {
      const rune = RUNE_DEFS[node.id];
      if (!rune) return;
      const pos = this.nodePos(node);
      const unlocked = GS.unlockedRunes.includes(node.id);
      const reqsMet = node.req.every(r => GS.unlockedRunes.includes(r));
      const canUnlock = !unlocked && reqsMet;
      const cost = 3 + node.req.length * 2;

      const col = unlocked ? rune.color : (reqsMet ? 0x333355 : 0x1a1a2a);
      const border = unlocked ? rune.color : (reqsMet ? 0x5544aa : 0x222233);

      const bg = this.add.rectangle(pos.x, pos.y, 95, 52, col, unlocked ? 0.9 : 0.6)
        .setStrokeStyle(2, border);

      if (canUnlock) bg.setInteractive({ useHandCursor:true });

      this.add.text(pos.x, pos.y - 14, rune.icon||'•', { fontSize:'16px' }).setOrigin(0.5);
      this.add.text(pos.x, pos.y + 2, rune.name, { fontSize:'10px', fontFamily:'Courier New', fill: unlocked ? '#ffffff' : '#888899', wordWrap:{width:90} }).setOrigin(0.5);
      this.add.text(pos.x, pos.y + 16, unlocked ? `+${rune.val} ${rune.stat}` : `🔮${cost}`, { fontSize:'9px', fontFamily:'Courier New', fill: unlocked ? '#ccccff' : '#775599' }).setOrigin(0.5);

      if (canUnlock) {
        bg.on('pointerover', () => bg.setAlpha(1).setStrokeStyle(3, 0xffffff));
        bg.on('pointerout',  () => bg.setAlpha(0.8).setStrokeStyle(2, border));
        bg.on('pointerdown', () => {
          if (GS.runeFrags >= cost) {
            GS.runeFrags -= cost;
            GS.unlockedRunes.push(node.id);
            this.scene.restart({ fromGame: this.fromGame });
          } else {
            this.add.text(pos.x, pos.y - 30, '파편 부족!', { fontSize:'12px', fontFamily:'Courier New', fill:'#ff4444' }).setOrigin(0.5);
          }
        });
      }

      // Tooltip on hover for unlocked
      if (unlocked) {
        bg.setInteractive({ useHandCursor:false });
        bg.on('pointerover', () => {
          const t = this.add.text(pos.x, pos.y - 40, `${rune.name}: ${rune.stat} +${rune.val}`, {
            fontSize:'11px', fontFamily:'Courier New', fill:'#ffffff', backgroundColor:'#000033', padding:{x:4,y:2}
          }).setOrigin(0.5).setDepth(100).setName('tooltip');
          bg.on('pointerout', () => { t.destroy(); });
        });
      }
    });
  }
}

// ── GameOver & Victory ─────────────────────────────────────
class GameOverScene extends Phaser.Scene {
  constructor() { super('GameOver'); }
  create() {
    this.add.rectangle(W/2,H/2,W,H,0x0a0008,0.98);
    this.add.text(W/2,200,'게임 오버',{fontSize:'80px',fontFamily:'Courier New',fill:'#ff2222',stroke:'#880000',strokeThickness:8}).setOrigin(0.5);
    this.add.text(W/2,310,`${CHAPTERS[GS.chapter].label} 에서 기지가 함락되었습니다.`,{fontSize:'22px',fontFamily:'Courier New',fill:'#cc6666'}).setOrigin(0.5);
    this.add.text(W/2,360,`💰 골드: ${GS.gold}   처치한 적의 수를 확인하려면 다시 도전하세요!`,{fontSize:'16px',fontFamily:'Courier New',fill:'#888888'}).setOrigin(0.5);
    this.makeBtn(W/2-120,500,'처음부터 다시',0x442222,()=>{ Object.assign(GS,{chapter:0,baseHp:1000,baseHpMax:1000,gold:300,runeFrags:0,heroStates:[],placedHeroes:[],unlockedRunes:[],inventory:[]}); this.scene.start('HeroSelect'); });
    this.makeBtn(W/2+120,500,'메인 메뉴',0x222244,()=>this.scene.start('Menu'));
  }
  makeBtn(x,y,label,col,cb){
    const bg=this.add.rectangle(x,y,220,50,col,0.95).setInteractive({useHandCursor:true}).setStrokeStyle(1,0xffffff,0.2);
    this.add.text(x,y,label,{fontSize:'18px',fontFamily:'Courier New',fill:'#ffffff'}).setOrigin(0.5);
    bg.on('pointerdown',cb);
  }
}

class VictoryScene extends Phaser.Scene {
  constructor() { super('Victory'); }
  create() {
    this.add.rectangle(W/2,H/2,W,H,0x020a02,0.98);
    const t=this.add.text(W/2,160,'🏆 최종 승리! 🏆',{fontSize:'64px',fontFamily:'Courier New',fill:'#ffdd00',stroke:'#886600',strokeThickness:8}).setOrigin(0.5);
    this.tweens.add({targets:t,scaleX:1.05,scaleY:1.05,yoyo:true,duration:1000,repeat:-1});
    this.add.text(W/2,270,'5막 50챕터를 모두 클리어했습니다!',{fontSize:'26px',fontFamily:'Courier New',fill:'#aaffaa'}).setOrigin(0.5);
    this.add.text(W/2,320,`영웅들의 전설이 세상에 기록되었습니다.`,{fontSize:'18px',fontFamily:'Courier New',fill:'#ccccff'}).setOrigin(0.5);
    this.add.text(W/2,370,`💰 최종 골드: ${GS.gold}   🔮 룬 파편: ${GS.runeFrags}`,{fontSize:'18px',fontFamily:'Courier New',fill:'#ffcc44'}).setOrigin(0.5);

    GS.heroStates.forEach((hs,i)=>{
      const x=W/2+(i-(GS.heroStates.length-1)/2)*260;
      const cls=CLASSES[hs.classId];
      this.add.rectangle(x,470,240,110,0x111133,0.95).setStrokeStyle(2,cls.color);
      this.add.image(x-80,470,'hero_'+hs.classId).setScale(1.6);
      this.add.text(x-30,445,`${cls.name} Lv.${hs.level}`,{fontSize:'15px',fontFamily:'Courier New',fill:cls.textColor});
      this.add.text(x-30,468,`ATK ${calcStats(hs).atk}  DEF ${calcStats(hs).def}`,{fontSize:'12px',fontFamily:'Courier New',fill:'#aaaacc'});
    });

    // Stars
    for(let i=0;i<200;i++){
      const s=this.add.rectangle(Phaser.Math.Between(0,W),Phaser.Math.Between(0,H),2,2,0xffffff,Math.random());
      this.tweens.add({targets:s,alpha:0,duration:1000+Math.random()*2000,yoyo:true,repeat:-1,delay:Math.random()*2000});
    }

    this.makeBtn(W/2,590,'다시 플레이',0x224422,()=>{
      Object.assign(GS,{chapter:0,baseHp:1000,baseHpMax:1000,gold:300,runeFrags:0,heroStates:[],placedHeroes:[],unlockedRunes:[],inventory:[]});
      this.scene.start('HeroSelect');
    });
    this.makeBtn(W/2,645,'메인 메뉴',0x222244,()=>this.scene.start('Menu'));
  }
  makeBtn(x,y,label,col,cb){
    const bg=this.add.rectangle(x,y,200,44,col,0.95).setInteractive({useHandCursor:true}).setStrokeStyle(1,0xffffff,0.2);
    this.add.text(x,y,label,{fontSize:'17px',fontFamily:'Courier New',fill:'#ffffff'}).setOrigin(0.5);
    bg.on('pointerdown',cb);
  }
}

// ── Phaser Game Config ────────────────────────────────────
const config = {
  type: Phaser.AUTO,
  width: W, height: H,
  pixelArt: true,
  backgroundColor: '#0a0612',
  parent: 'game-container',
  scene: [BootScene, MenuScene, HeroSelectScene, GameScene, InterludeScene, InventoryScene, SkillScene, RuneScene, GameOverScene, VictoryScene],
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
};

window._heroDefenseGame = new Phaser.Game(config);
