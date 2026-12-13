// ===== 플레이어 + 우마왕 히어로 (마우스/키보드/AI 컨트롤, 무적 모드) =====
window.Heroes = (function () {
  const H = {};
  let G;

  function M(c, e, opt) { return new THREE.MeshStandardMaterial(Object.assign({ color: c, emissive: e || 0x000000, roughness: 0.72, metalness: 0.08 }, opt)); }
  const METAL = { metalness: 0.92, roughness: 0.34 };

  // ---- 바이킹 버서커 외형 (첨부 이미지 컨셉) ----
  function buildHeroMesh(side) {
    const grp = new THREE.Group();
    const body = new THREE.Group(); grp.add(body); grp.body = body;
    const skin = side === 0 ? 0xc98a5a : 0xb8a070;     // 피부
    const fur = side === 0 ? 0xc7ad7e : 0xb8b8c0;       // 모피
    const hair = side === 0 ? 0x4a3526 : 0x5a5550;      // 머리/수염
    const leather = 0x7a4f2a;

    // 다리 + 모피 각반 + 부츠
    [-0.3, 0.3].forEach(dx => {
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.55, 7), M(skin));
      thigh.position.set(dx, 0.75, 0); thigh.castShadow = true; body.add(thigh);
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.6, 7), M(fur));
      wrap.position.set(dx, 0.35, 0); wrap.castShadow = true; body.add(wrap);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.5), M(0x6e4a28));
      boot.position.set(dx, 0.12, 0.08); body.add(boot);
    });
    // 가죽 허리치마
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, 0.55, 8), M(leather));
    skirt.position.y = 1.0; skirt.castShadow = true; body.add(skirt);
    // 맨몸 근육질 상체
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.46, 0.95, 9), M(skin));
    torso.position.y = 1.62; torso.castShadow = true; body.add(torso);
    const pecs = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), M(skin));
    pecs.position.set(0, 1.85, 0.06); pecs.scale.set(1, 0.55, 0.7); body.add(pecs);
    // 가죽끈(교차) + 가슴 메달
    [-0.5, 0.5].forEach(sgn => {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 0.06), M(leather));
      strap.position.set(0, 1.7, 0.46); strap.rotation.z = sgn * 0.5; body.add(strap);
    });
    const medal = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 12), M(0xcaa83a, 0x3a2e00, { metalness: 0.95, roughness: 0.3 }));
    medal.rotation.x = Math.PI / 2; medal.position.set(0, 1.78, 0.5); body.add(medal);
    // 허리벨트 + 해골 버클
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.54, 0.18, 9), M(0x4a3320));
    belt.position.y = 1.18; body.add(belt);
    const buckle = new THREE.Mesh(new THREE.SphereGeometry(0.17, 9, 8), M(0xe8e2d2));
    buckle.position.set(0, 1.18, 0.5); buckle.scale.set(1, 1.1, 0.7); body.add(buckle);
    [-0.06, 0.06].forEach(dx => {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), M(0x2a2018));
      socket.position.set(dx, 1.2, 0.62); body.add(socket);
    });

    // 모피 망토(등 뒤로 늘어짐)
    const cape = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.1, 0.18), M(fur));
    cape.position.set(0, 1.3, -0.45); cape.rotation.x = 0.12; cape.castShadow = true; body.add(cape);

    // 늑대머리 견갑(왼 어깨)
    const wolf = new THREE.Group();
    const wHead = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), M(0x9aa0a8));
    wHead.scale.set(1, 0.9, 1.1); wHead.castShadow = true; wolf.add(wHead);
    const wSnout = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 7).rotateX(Math.PI / 2), M(0x8a9098));
    wSnout.position.set(0, -0.03, 0.3); wolf.add(wSnout);
    [-0.16, 0.16].forEach(dx => {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 6), M(0x8a9098));
      ear.position.set(dx, 0.28, -0.05); wolf.add(ear);
    });
    wolf.position.set(-0.6, 1.95, 0); body.add(wolf);
    // 오른 어깨 모피 패드
    const rpad = new THREE.Mesh(new THREE.SphereGeometry(0.3, 9, 7), M(fur));
    rpad.position.set(0.58, 1.95, 0); rpad.castShadow = true; body.add(rpad);

    // 머리 + 수염 + 상투
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), M(skin));
    head.position.y = 2.42; head.castShadow = true; body.add(head);
    const beard = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.4, 8), M(hair));
    beard.rotation.x = Math.PI; beard.position.set(0, 2.26, 0.08); body.add(beard);
    const hairMass = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 9), M(hair));
    hairMass.scale.set(1, 1, 0.9); hairMass.position.set(0, 2.5, -0.07); body.add(hairMass);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 7), M(hair));
    bun.position.set(0, 2.78, -0.02); body.add(bun);
    [-0.1, 0.1].forEach(dx => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), M(0x3a2a1a));
      eye.position.set(dx, 2.46, 0.24); body.add(eye);
    });

    // ---- 오른팔 + 해골 대형 도끼 (버서커 상하 스윙) ----
    const arm = new THREE.Group();
    arm.position.set(0.6, 1.95, 0);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.9, 7), M(skin));
    upper.position.y = -0.42; upper.castShadow = true; arm.add(upper);
    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.17, 0.4, 8), M(0x9aa0a8, 0, METAL));
    bracer.position.y = -0.72; arm.add(bracer);
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 7), M(skin));
    fist.position.y = -0.95; arm.add(fist);

    const axe = new THREE.Group();
    axe.position.y = -0.95;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 2.0, 7), M(0x6e4b2a));
    handle.rotation.x = Math.PI / 2; handle.position.z = 0.85; axe.add(handle);
    // 큰 단날(크레센트) — YZ평면 수직 부채꼴
    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.09, 24, 1, false, -0.4, 2.2), M(0xd4dde6, 0x1a2028, METAL));
    blade.rotation.z = Math.PI / 2; blade.position.set(0, 0.1, 1.65); blade.castShadow = true; axe.add(blade);
    const backspike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.45, 5), M(0xb0bac4, 0, METAL));
    backspike.rotation.z = -Math.PI / 2; backspike.position.set(-0.3, 0, 1.7); axe.add(backspike);
    const topspike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5, 6), M(0xb0bac4, 0, METAL));
    topspike.rotation.x = Math.PI / 2; topspike.position.set(0, 0, 2.15); axe.add(topspike);
    // 해골 장식(도끼 머리)
    const askull = new THREE.Mesh(new THREE.SphereGeometry(0.18, 9, 8), M(0xe8e2d2));
    askull.scale.set(1, 1.1, 0.8); askull.position.set(0, 0, 1.55); axe.add(askull);
    arm.add(axe);
    arm.rotation.x = -0.55;
    body.add(arm); grp.arm = arm;

    // 머리 위 에너지바
    const ebg = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.18),
      new THREE.MeshBasicMaterial({ color: 0x222a33, depthWrite: false }));
    const efg = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.18),
      new THREE.MeshBasicMaterial({ color: 0xffb020, depthWrite: false }));
    ebg.position.y = 3.35; efg.position.y = 3.35; efg.position.z = 0.01;
    ebg.rotation.x = efg.rotation.x = -0.55;
    grp.add(ebg, grp.energyFg = efg);

    // 무적 오라(평소 숨김)
    const aura = new THREE.Mesh(
      new THREE.RingGeometry(1.3, 1.75, 30).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    aura.position.y = 0.18; grp.add(aura); grp.aura = aura;

    return grp;
  }

  // ---- 히어로 ----
  function createHero(player) {
    const grp = buildHeroMesh(player.side);
    const x0 = World.mx(player.side, -16), z0 = -4; // 언덕(플래토) 위에서 시작
    grp.position.set(x0, World.heightAt(x0, z0), z0);
    G.scene.add(grp);
    return {
      grp, pos: grp.position,
      target: new THREE.Vector3(x0, 0, z0),
      swingT: Math.random() * 6, axePos: new THREE.Vector3(),
      faceYaw: player.side === 0 ? Math.PI / 2 : -Math.PI / 2,
      energy: CFG.hero.energyMax, ko: 0,
      stagger: 0, invincible: false, hitFlash: 0, pulse: 0,
      onGraze() {
        this.pulse = 0.18;
        this.energy = Math.min(CFG.hero.energyMax, this.energy + CFG.hero.grazeEnergy);
        G.uiDirty = true;
      },
      onHit() {
        if (this.ko > 0) return;
        this.stagger = CFG.hero.staggerSec;
        this.hitFlash = 0.4;
        this.energy -= CFG.hero.hitDmg;
        Particles.burst(this.pos.x, 1.5, this.pos.z, 12, 0xff4030, 6, 0.6, 0.4, 8, 0.9);
        SFX.hit();
        if (this.energy <= 0) {
          this.energy = 0;
          this.ko = CFG.hero.koSec;
          Particles.ring(this.pos.x, 0.3, this.pos.z, 0xff4030, 0.8, 5, 0.6);
          if (G.onHeroKO) G.onHeroKO(player);
        }
        G.uiDirty = true;
      },
    };
  }

  // ---- 플레이어 ----
  H.createPlayer = function (side, control) { // control: 'mouse' | 'keys' | 'ai'
    const p = {
      side, control, points: CFG.summon.startPoints, summonCount: 0,
      units: [], legendary: 0, selected: null,
      aiT: 0, aiMergeT: 0,
      addPoints(n) { this.points = Math.max(0, this.points + n); G.uiDirty = true; },
      tierCost(tier) { return Math.round(CFG.summon.costs[tier] * (1 + CFG.summon.inflation * this.summonCount)); },
      canAfford(tier) { return this.points >= this.tierCost(tier); },
      bestAffordableTier() { // 가장 높은 소환 가능 등급(없으면 -1)
        for (let t = CFG.summon.costs.length - 1; t >= 0; t--) if (this.canAfford(t)) return t;
        return -1;
      },
      // 티어 소환: (x,z) 지정 없으면 히어로 근처에 등장
      summonTier(tier, x, z) {
        const cost = this.tierCost(tier);
        if (this.points < cost) return false;
        if (this.units.length >= CFG.summon.maxUnits) return false;
        if (x === undefined) { x = this.hero.pos.x; z = this.hero.pos.z + (this.side === 0 ? 2.5 : -2.5); }
        const u = Units.summonAt(this, tier, x, z);
        if (!u) return false;
        this.points -= cost; this.summonCount++;
        G.uiDirty = true;
        return u;
      },
      tryAutoMerge() { const u = Units.autoMerge(this); if (u) G.uiDirty = true; return u; },
      onUnitsChanged() {
        this.legendary = this.units.filter(u => u.rarity === 3).length;
        const inv = this.legendary >= CFG.invincible.needLegendary;
        if (inv && !this.hero.invincible) activateInvincible(this);
        if (!inv && this.hero.invincible) deactivateInvincible(this);
        G.uiDirty = true;
      },
    };
    p.hero = createHero(p);
    return p;
  };

  function activateInvincible(p) {
    const h = p.hero;
    h.invincible = true; h.invTick = 0;
    const pos = h.pos;
    Particles.burst(pos.x, 1.5, pos.z, 60, 0xffd24a, 11, 1.1, 0.9, 7, 0.9);
    Particles.ring(pos.x, 0.3, pos.z, 0xffd24a, 1, 9, 0.8);
    Particles.flash(pos.x, 2, pos.z, 0xfff2b0, 12, 0.5);
    SFX.invincible();
    if (G.onInvincible) G.onInvincible(p, true);
  }
  function deactivateInvincible(p) {
    p.hero.invincible = false;
    p.hero.grp.aura.material.opacity = 0;
    if (G.onInvincible) G.onInvincible(p, false);
  }

  H.init = function (g) { G = g; };

  // ---- 컨트롤 ----
  const keys = {};
  addEventListener('keydown', e => { keys[e.code] = true; });
  addEventListener('keyup', e => { keys[e.code] = false; });
  H.keys = keys;

  function controlKeys(p, dt) {
    const h = p.hero;
    let dx = 0, dz = 0;
    if (keys.KeyW || keys.ArrowUp) dz -= 1;
    if (keys.KeyS || keys.ArrowDown) dz += 1;
    if (keys.KeyA || keys.ArrowLeft) dx -= 1;
    if (keys.KeyD || keys.ArrowRight) dx += 1;
    if (dx || dz) {
      const l = Math.hypot(dx, dz);
      h.target.set(h.pos.x + dx / l * 3, 0, h.pos.z + dz / l * 3);
    } else h.target.copy(h.pos);
  }

  function controlAI(p, dt) {
    const h = p.hero;
    p.aiT -= dt; p.aiMergeT -= dt;
    // 가장 가까운 동전 추적(없으면 적 히어로 앞 대기)
    const c = Coins.nearestCoin ? Coins.nearestCoin(p.side, h.pos.x, h.pos.z) : null;
    if (c) h.target.set(c.x + c.vx * 0.22, 0, c.z + c.vz * 0.22);
    else if (Coins.barrageActive(p.side)) h.target.set(World.mx(p.side, -18), 0, -4.5);
    else h.target.set(World.mx(p.side, -16), 0, 0);
    // 소환: 가장 높은 가능 등급을 길 근처 랜덤 위치에 배치
    if (p.aiT <= 0) {
      const t = p.bestAffordableTier();
      if (t >= 0) {
        const B = CFG.buildZone;
        const rx = World.mx(p.side, B.xMin + Math.random() * (B.xMax - B.xMin));
        const rz = B.zMin + Math.random() * (B.zMax - B.zMin);
        p.summonTier(t, rx, rz);
      }
      p.aiT = 1.0;
    }
    if (p.aiMergeT <= 0) { p.tryAutoMerge(); p.aiMergeT = 2.2; }
  }

  H.update = function (dt, t) {
    for (let s = 0; s < 2; s++) {
      const p = G.players[s];
      if (!p) continue;
      const h = p.hero;

      // 기절 처리
      if (h.ko > 0) {
        h.ko -= dt;
        h.grp.body.rotation.x += (1.35 - h.grp.body.rotation.x) * Math.min(1, dt * 6); // 쓰러짐
        h.axePos.set(h.pos.x, -50, h.pos.z); // 판정 제거
        if (h.ko <= 0) { // 부활
          h.energy = CFG.hero.energyMax;
          Particles.burst(h.pos.x, 1.5, h.pos.z, 24, 0x80ff9a, 7, 0.7, 0.6, 7, 0.9);
          Particles.flash(h.pos.x, 1.5, h.pos.z, 0x80ff9a, 6, 0.3);
          G.uiDirty = true;
        }
        h.grp.energyFg.scale.x = 0.001;
        continue;
      }
      h.grp.body.rotation.x += (0 - h.grp.body.rotation.x) * Math.min(1, dt * 6);
      h.energy = Math.min(CFG.hero.energyMax, h.energy + CFG.hero.regen * dt);

      if (p.control === 'keys') controlKeys(p, dt);
      else if (p.control === 'ai') controlAI(p, dt);
      // 'mouse'는 main.js에서 target 갱신

      // 이동(경직 중엔 멈춤)
      if (h.stagger > 0) h.stagger -= dt;
      else {
        const B = CFG.heroBounds;
        const txMin = p.side === 0 ? B.xMin : -B.xMax, txMax = p.side === 0 ? B.xMax : -B.xMin;
        const tx = Math.min(txMax, Math.max(txMin, h.target.x));
        const tz = Math.min(B.zMax, Math.max(B.zMin, h.target.z));
        const dx = tx - h.pos.x, dz = tz - h.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.05) {
          const step = Math.min(d, CFG.hero.speed * dt);
          h.pos.x += dx / d * step;
          h.pos.z += dz / d * step;
          h.faceYaw = -Math.atan2(dz, dx) + Math.PI / 2;
        }
      }
      // 지형 스냅(3D 굴곡 위를 걷기)
      h.pos.y = World.heightAt(h.pos.x, h.pos.z);

      // 가까운 동전을 바라보며 도끼를 휘두름(패리 가능하게)
      const nc = Coins.nearestCoin(s, h.pos.x, h.pos.z);
      if (nc && Math.hypot(nc.x - h.pos.x, nc.z - h.pos.z) < 14)
        h.faceYaw = -Math.atan2(nc.z - h.pos.z, nc.x - h.pos.x) + Math.PI / 2;
      // 최단각 보간
      let dy = h.faceYaw - h.grp.body.rotation.y;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      h.grp.body.rotation.y += dy * Math.min(1, dt * 12);

      // 버서커 도끼 스윙: 머리 위로 들었다 전방으로 내려치기(상하)
      h.swingT += dt * CFG.hero.swingSpeed * (h.invincible ? 1.6 : 1);
      const ph = (Math.sin(h.swingT) + 1) / 2; // 0(올림)~1(내려침)
      h.grp.arm.rotation.y = 0;
      h.grp.arm.rotation.x = CFG.hero.chopUp + (CFG.hero.chopDown - CFG.hero.chopUp) * ph;
      const yaw = h.grp.body.rotation.y;
      const fx = Math.sin(yaw), fz = Math.cos(yaw); // 전방 벡터(수평)
      // 도끼 판정점: 전방 고정(수평) — 충돌은 xz 평면, 연출 y는 내려치며 변화
      h.axePos.set(h.pos.x + fx * CFG.hero.axeReach, h.pos.y + 1.1, h.pos.z + fz * CFG.hero.axeReach);

      // 모션/이펙트
      h.grp.body.position.y = Math.sin(t * 4 + s) * 0.06;
      h.grp.energyFg.scale.x = Math.max(0.001, h.energy / CFG.hero.energyMax);
      h.grp.energyFg.position.x = -(1 - h.grp.energyFg.scale.x) * 0.8;
      if (h.pulse > 0) { h.pulse -= dt; h.grp.scale.setScalar(1 + h.pulse * 0.5); }
      else h.grp.scale.setScalar(1);
      if (h.hitFlash > 0) {
        h.hitFlash -= dt;
        h.grp.body.rotation.z = Math.sin(h.hitFlash * 40) * 0.08;
      } else h.grp.body.rotation.z = 0;

      // 무적 오라 + 도끼로 크립 처치
      if (h.invincible) {
        h.grp.aura.material.opacity = 0.6 + Math.sin(t * 8) * 0.3;
        h.grp.aura.rotation.y = t * 2;
        h.invTick -= dt;
        if (h.invTick <= 0) {
          h.invTick = CFG.invincible.axeTick;
          const dmg = CFG.invincible.axeDmg * (1 + Enemies.wave * 0.15);
          for (const c of Enemies.creepsFor(s)) {
            if (!c.alive) continue;
            const dx = c.pos.x - h.axePos.x, dz = c.pos.z - h.axePos.z;
            if (dx * dx + dz * dz < (CFG.hero.axeR + 0.6) ** 2) {
              Enemies.damage(c, dmg, s);
              Particles.burst(c.pos.x, 1, c.pos.z, 8, 0xffd24a, 7, 0.6, 0.35, 8, 0.9);
            }
          }
          // 황금 잔상
          Particles.burst(h.axePos.x, 1.2, h.axePos.z, 2, 0xffd24a, 1.5, 0.5, 0.35, 2, 0.3);
        }
      }
    }
  };

  return H;
})();
