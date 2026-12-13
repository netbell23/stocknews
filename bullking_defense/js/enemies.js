// ===== 적 크립 + 웨이브 매니저 (양 진영 대칭 스폰) =====
window.Enemies = (function () {
  const E = {};
  let G;
  const creeps = [[], []]; // 진영별
  const geoCache = {};

  function GEO(key, fn) { if (!geoCache[key]) geoCache[key] = fn(); return geoCache[key]; }
  function M(c, e) { return new THREE.MeshStandardMaterial({ color: c, emissive: e || 0x000000, emissiveIntensity: e ? 1.3 : 1, roughness: 0.7, metalness: 0.1 }); }

  // ---- 크립 외형 ----
  function buildCreepMesh(type) {
    const grp = new THREE.Group();
    if (type === 'boss') { // 거대 마왕
      const body = new THREE.Mesh(GEO('bossB', () => new THREE.CylinderGeometry(0.9, 1.2, 2.2, 8)), M(0x6a1a1a));
      body.position.y = 1.3; body.castShadow = true; grp.add(body);
      const head = new THREE.Mesh(GEO('bossH', () => new THREE.SphereGeometry(0.7, 12, 10)), M(0x8a2a2a));
      head.position.y = 2.9; head.castShadow = true; grp.add(head);
      [-0.5, 0.5].forEach(dx => {
        const horn = new THREE.Mesh(GEO('bossHorn', () => new THREE.ConeGeometry(0.16, 0.8, 6)), M(0xe8d8b0));
        horn.position.set(dx, 3.5, 0); horn.rotation.z = -dx * 0.5; grp.add(horn);
      });
      [-0.28, 0.28].forEach(dx => {
        const eye = new THREE.Mesh(GEO('eyeS', () => new THREE.SphereGeometry(0.12, 8, 6)), M(0xffd020, 0xaa6a00));
        eye.position.set(dx, 3.0, 0.58); grp.add(eye);
      });
      grp.bodyY = 0;
    } else if (type === 'tank') { // 돌 골렘
      const body = new THREE.Mesh(GEO('tankB', () => new THREE.DodecahedronGeometry(0.85)), M(0x6f7a85));
      body.position.y = 0.95; body.castShadow = true; grp.add(body);
      const head = new THREE.Mesh(GEO('tankH', () => new THREE.DodecahedronGeometry(0.4)), M(0x5a646e));
      head.position.y = 1.9; grp.add(head);
      const eye = new THREE.Mesh(GEO('eyeS', () => new THREE.SphereGeometry(0.12, 8, 6)), M(0x40c8ff, 0x1a6a9a));
      eye.position.set(0, 1.9, 0.38); grp.add(eye);
    } else if (type === 'fast') { // 늑대
      const body = new THREE.Mesh(GEO('wolfB', () => new THREE.CapsuleLike()), M(0x7a6a55));
      body.position.y = 0.55; body.castShadow = true; grp.add(body);
      const head = new THREE.Mesh(GEO('wolfH', () => new THREE.ConeGeometry(0.22, 0.5, 7).rotateX(Math.PI / 2)), M(0x6a5a45));
      head.position.set(0, 0.65, 0.55); grp.add(head);
    } else { // 고블린
      const body = new THREE.Mesh(GEO('gobB', () => new THREE.CylinderGeometry(0.26, 0.34, 0.7, 7)), M(0x4a7a2a));
      body.position.y = 0.45; body.castShadow = true; grp.add(body);
      const head = new THREE.Mesh(GEO('gobH', () => new THREE.SphereGeometry(0.26, 9, 7)), M(0x5a8a3a));
      head.position.y = 1.0; grp.add(head);
      [-0.25, 0.25].forEach(dx => {
        const ear = new THREE.Mesh(GEO('gobE', () => new THREE.ConeGeometry(0.08, 0.3, 5)), M(0x5a8a3a));
        ear.position.set(dx, 1.15, 0); ear.rotation.z = -dx * 2.2; grp.add(ear);
      });
    }
    // HP바
    const bg = new THREE.Mesh(GEO('hpBg', () => new THREE.PlaneGeometry(1.2, 0.16)),
      new THREE.MeshBasicMaterial({ color: 0x3a1010, depthWrite: false }));
    const fg = new THREE.Mesh(GEO('hpFg', () => new THREE.PlaneGeometry(1.2, 0.16)),
      new THREE.MeshBasicMaterial({ color: 0x40d840, depthWrite: false }));
    const barY = type === 'boss' ? 4.3 : type === 'tank' ? 2.5 : 1.6;
    bg.position.y = barY; fg.position.y = barY; fg.position.z = 0.01;
    bg.rotation.x = fg.rotation.x = -0.55; // 고정 카메라 방향
    grp.add(bg, grp.hpFg = fg);
    return grp;
  }
  // CapsuleGeometry는 r137에 없음 → 박스로 대체
  THREE.CapsuleLike = function () { return new THREE.BoxGeometry(0.45, 0.45, 1.0); };

  E.init = function (g) {
    G = g;
    E.paths = [World.pathFor(0), World.pathFor(1)];
  };

  E.reset = function () {
    for (let s = 0; s < 2; s++) {
      creeps[s].forEach(c => G.scene.remove(c.grp));
      creeps[s].length = 0;
    }
    E.wave = 0; E.phase = 'build'; E.phaseT = 6; E.waveT = 0;
    E.queue = [[], []]; E.spawnT = 0;
  };

  function spawnCreep(s, type, hp, speed, bounty, castleDmg, scale) {
    const grp = buildCreepMesh(type);
    const path = E.paths[s];
    grp.position.copy(path[0]);
    if (scale !== 1) grp.scale.setScalar(scale);
    G.scene.add(grp);
    const fc = CFG.creepFire[type];
    creeps[s].push({
      side: s, type, grp, pos: grp.position, alive: true,
      hp, maxHp: hp, speed, bounty, castleDmg,
      wp: 1, walkT: Math.random() * 5,
      dotDps: 0, dotT: 0, slowK: 0, slowT: 0,
      fireT: fc ? CFG.creepFire.startDelay + Math.random() * fc.every : 0, fc,
    });
  }

  // ---- 웨이브 구성 ----
  function makeQueue(w) {
    const WC = CFG.waves, d = G.diffCfg;
    const n = WC.creepBase + WC.creepInc * (w - 1);
    const hp = WC.hpBase * Math.pow(WC.hpGrow, w - 1) * d.hp;
    const sp = WC.speed * (1 + w * 0.006);
    const q = [];
    for (let i = 0; i < n; i++) {
      if (w % WC.bossEvery === 0 && i === n - 1)
        q.push({ type: 'boss', hp: hp * 16, speed: sp * 0.55, bounty: 12, castleDmg: 4, scale: 1.4 + w * 0.01 });
      else if (w % WC.tankEvery === 0 && i % 4 === 3)
        q.push({ type: 'tank', hp: hp * 3.2, speed: sp * 0.7, bounty: 3, castleDmg: 2, scale: 1 });
      else if (w >= 4 && i % 3 === 2)
        q.push({ type: 'fast', hp: hp * 0.6, speed: sp * 1.65, bounty: 1, castleDmg: 1, scale: 1 });
      else
        q.push({ type: 'normal', hp, speed: sp, bounty: 1, castleDmg: 1, scale: 1 });
    }
    return q;
  }

  function startWave() {
    E.wave++;
    E.phase = 'wave'; E.waveT = 0; E.spawnT = 0.5;
    E.queue = [makeQueue(E.wave), makeQueue(E.wave)];
    Coins.startBarrage(0, E.wave);
    Coins.startBarrage(1, E.wave);
    SFX.waveStart();
    if (G.onWaveStart) G.onWaveStart(E.wave);
  }
  E.skipBuild = function () { if (E.phase === 'build' && G.state === 'playing') E.phaseT = 0; };

  E.aliveCount = () => creeps[0].length + creeps[1].length;
  E.creepsFor = (s) => creeps[s];

  E.nearest = function (s, x, z, range) {
    let best = null, bd = range;
    for (const c of creeps[s]) {
      if (!c.alive) continue;
      const d = Math.hypot(c.pos.x - x, c.pos.z - z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  };

  E.damage = function (c, dmg, killerSide) {
    if (!c.alive) return;
    c.hp -= dmg;
    if (c.hp <= 0) {
      c.alive = false;
      const p = c.pos;
      Particles.burst(p.x, 0.8, p.z, c.type === 'boss' ? 40 : 10, 0x9a3a3a, 5, 0.6, 0.5, 7, 0.9);
      Particles.burst(p.x, 0.8, p.z, 4, 0xffd24a, 4, 0.5, 0.4, 6, 0.9); // 골드 반짝
      if (c.type === 'boss') { Particles.ring(p.x, 0.2, p.z, 0xff5030, 1, 7, 0.7); SFX.boom(); }
      G.players[killerSide >= 0 ? killerSide : c.side].addPoints(c.bounty * CFG.killPoint);
      G.scene.remove(c.grp);
      creeps[c.side].splice(creeps[c.side].indexOf(c), 1);
    }
  };

  E.update = function (dt) {
    if (G.state !== 'playing') return;
    const WC = CFG.waves;

    // 페이즈 진행
    if (E.phase === 'build') {
      E.phaseT -= dt;
      if (E.phaseT <= 0) startWave();
    } else {
      E.waveT += dt;
      // 스폰
      E.spawnT -= dt;
      if (E.spawnT <= 0 && (E.queue[0].length || E.queue[1].length)) {
        for (let s = 0; s < 2; s++) {
          const def = E.queue[s].shift();
          if (def) spawnCreep(s, def.type, def.hp, def.speed, def.bounty, def.castleDmg, def.scale);
        }
        E.spawnT = Math.max(0.55, WC.spawnInt - E.wave * 0.018);
      }
      const queueEmpty = !E.queue[0].length && !E.queue[1].length;
      if (queueEmpty && E.aliveCount() === 0 && !Coins.barrageActive(0) && !Coins.barrageActive(1)) {
        if (E.wave >= WC.count) { if (G.onWin) G.onWin(); return; }
        E.phase = 'build'; E.phaseT = WC.buildSec;
        if (G.onWaveClear) G.onWaveClear(E.wave);
      } else if (E.waveT > WC.maxSec && queueEmpty && E.wave < WC.count) {
        startWave(); // 오래 끌면 다음 웨이브 중첩
      }
    }

    // 크립 이동
    for (let s = 0; s < 2; s++) {
      const path = E.paths[s];
      for (let i = creeps[s].length - 1; i >= 0; i--) {
        const c = creeps[s][i];
        // 도트/슬로우
        if (c.dotT > 0) { c.dotT -= dt; E.damage(c, c.dotDps * dt, -1); if (!c.alive) continue; }
        if (c.slowT > 0) c.slowT -= dt;
        // 탄막 분사 (몹이 나오면서 탄을 뿌림)
        if (c.fc) {
          c.fireT -= dt;
          if (c.fireT <= 0) { Coins.creepShot(s, c.pos.x, c.pos.z, c.fc); c.fireT = c.fc.every; }
        }
        const spd = c.speed * (c.slowT > 0 ? 1 - c.slowK : 1);
        const tgt = path[c.wp];
        const dx = tgt.x - c.pos.x, dz = tgt.z - c.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.25) {
          c.wp++;
          if (c.wp >= path.length) { // 캐슬 도달(리크)
            G.castleHP -= c.castleDmg;
            Particles.burst(0, 3, 0, 24, 0xff4030, 7, 0.8, 0.6, 7, 0.9);
            Particles.ring(0, 0.3, 0, 0xff4030, 1, 5, 0.5);
            SFX.leak();
            G.scene.remove(c.grp);
            creeps[s].splice(i, 1);
            if (G.castleHP <= 0 && G.onLose) G.onLose();
            continue;
          }
        } else {
          c.pos.x += dx / d * spd * dt;
          c.pos.z += dz / d * spd * dt;
          c.grp.rotation.y = -Math.atan2(dz, dx) + Math.PI / 2;
        }
        // 걷기 모션 + HP바 (지형 위로 스냅)
        c.walkT += dt * spd * 2.2;
        c.pos.y = World.heightAt(c.pos.x, c.pos.z) + Math.abs(Math.sin(c.walkT * 2.4)) * 0.12;
        c.grp.hpFg.scale.x = Math.max(0.001, c.hp / c.maxHp);
        c.grp.hpFg.position.x = -(1 - c.grp.hpFg.scale.x) * 0.6;
        const k = c.hp / c.maxHp;
        c.grp.hpFg.material = c.grp.hpFg.material; // 공유 머티리얼 — 색은 고정(성능)
      }
    }
  };

  return E;
})();
