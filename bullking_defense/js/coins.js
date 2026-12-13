// ===== 동전 탄막 + 적 히어로(웨이브 시작 시 등장해 탄막 발사) =====
window.Coins = (function () {
  const C = {};
  let G, mesh, dummy;
  const MAX = CFG.coin.max;
  // SoA
  const alive = new Uint8Array(MAX), cx = new Float32Array(MAX), cz = new Float32Array(MAX),
    vx = new Float32Array(MAX), vz = new Float32Array(MAX), life = new Float32Array(MAX),
    side = new Uint8Array(MAX), defl = new Uint8Array(MAX); // defl=도끼에 비껴난 탄(무해)
  let head = 0;
  C.activeCount = 0;

  const bosses = [null, null]; // 진영별 적 히어로 {grp, t, dur, wave, fireT, patT, parts...}

  const _col = new THREE.Color();
  const DANGER = new THREE.Color(CFG.coin.colDanger), GRAZED = new THREE.Color(CFG.coin.colGrazed);

  C.init = function (g) {
    G = g; dummy = new THREE.Object3D();
    const geo = new THREE.CylinderGeometry(CFG.coin.r, CFG.coin.r, 0.16, 18);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: CFG.coin.emissive, emissiveIntensity: 1.5, metalness: 0.55, roughness: 0.3 });
    mesh = new THREE.InstancedMesh(geo, mat, MAX);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = MAX;
    for (let i = 0; i < MAX; i++) {
      dummy.position.set(0, -100, 0); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, DANGER);
    }
    G.scene.add(mesh);
  };

  function setColor(i, c) { mesh.setColorAt(i, c); mesh.instanceColor.needsUpdate = true; }

  C.spawn = function (s, x, z, dx, dz, speed) {
    const i = head; head = (head + 1) % MAX;
    alive[i] = 1; side[i] = s; defl[i] = 0;
    cx[i] = x; cz[i] = z;
    const len = Math.hypot(dx, dz) || 1;
    vx[i] = dx / len * speed; vz[i] = dz / len * speed;
    life[i] = CFG.coin.lifeSec;
    setColor(i, DANGER); // 위험(빨강)
  };

  C.clearAll = function () {
    for (let i = 0; i < MAX; i++) if (alive[i]) kill(i);
  };

  // AI용: 해당 진영에서 가장 가까운 동전
  C.nearestCoin = function (s, x, z) {
    let best = null, bd = 1e9;
    for (let i = 0; i < MAX; i++) {
      if (!alive[i] || side[i] !== s) continue;
      const d = (cx[i] - x) ** 2 + (cz[i] - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best === null ? null : { x: cx[best], z: cz[best], vx: vx[best], vz: vz[best] };
  };

  function kill(i) {
    alive[i] = 0;
    dummy.position.set(0, -100, 0); dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }

  // ---- 적 히어로(다크 임프 군주) ----
  function buildBossMesh() {
    const M = (c, e) => new THREE.MeshLambertMaterial({ color: c, emissive: e || 0x000000 });
    const grp = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.0, 8), M(0x3a2a4a)); // 로브
    body.position.y = 1.0; body.castShadow = true; grp.add(body);
    const headM = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 10), M(0x6a4a8a));
    headM.position.y = 2.25; headM.castShadow = true; grp.add(headM);
    // 눈(발광)
    [-0.22, 0.22].forEach(dx => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), M(0xff3030, 0xff2020));
      eye.position.set(dx, 2.3, 0.45); grp.add(eye);
    });
    // 왕관
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 0.35, 6), M(0xd4a017, 0x6a4a00));
    crown.position.y = 2.78; grp.add(crown);
    // 떠다니는 금화 오브 2개
    grp.orbs = [];
    for (let k = 0; k < 2; k++) {
      const orb = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.1, 14), M(0xffc833, 0x9a6a00));
      grp.add(orb); grp.orbs.push(orb);
    }
    return grp;
  }

  C.startBarrage = function (s, wave) {
    if (!bosses[s]) {
      const grp = buildBossMesh();
      G.scene.add(grp);
      bosses[s] = { grp, active: false };
    }
    const b = bosses[s];
    const d = G.diffCfg;
    b.active = true; b.t = 0; b.wave = wave;
    b.dur = CFG.barrage.durBase + wave * 0.25;
    b.fireInt = CFG.barrage.fireIntBase * d.coinInt / (1 + wave * 0.022);
    b.speed = CFG.barrage.speedBase * d.coinSpd * (1 + wave * 0.012);
    b.fireT = 0.8; b.spiralA = 0; b.ringA = 0; b.pattern = wave % 4; b.patSwitch = 3.5;
    b.grp.visible = true;
  };
  C.stopBarrage = function (s) { if (bosses[s]) { bosses[s].active = false; bosses[s].grp.visible = false; } };
  C.barrageActive = (s) => !!(bosses[s] && bosses[s].active);

  // ---- 몹이 탄막 분사(탄막게임 느낌) ----
  C.creepShot = function (s, x, z, cfg) {
    const hero = G.players[s] && G.players[s].hero;
    if (!hero) return;
    const baseA = Math.atan2(hero.pos.z - z, hero.pos.x - x);
    const n = cfg.n;
    for (let i = 0; i < n; i++) {
      const a = n > 1
        ? (cfg.spread >= 6.2 ? i / n * Math.PI * 2 : baseA + (i - (n - 1) / 2) * (cfg.spread / Math.max(1, n - 1)))
        : baseA;
      C.spawn(s, x, z, Math.cos(a), Math.sin(a), cfg.speed);
    }
  };

  function fire(b, s) {
    const hero = G.players[s].hero;
    const bx = b.grp.position.x, bz = b.grp.position.z;
    const tx = hero.pos.x - bx, tz = hero.pos.z - bz;
    const baseA = Math.atan2(tz, tx);
    const w = b.wave;
    switch (b.pattern) {
      case 0: { // 조준 부채꼴
        const n = 3 + Math.floor(w / 5);
        for (let i = 0; i < n; i++) {
          const a = baseA + (i - (n - 1) / 2) * 0.22;
          C.spawn(s, bx, bz, Math.cos(a), Math.sin(a), b.speed);
        }
        b.fireT = b.fireInt * 1.6; break;
      }
      case 1: { // 회전 원형 링(전방위로 직선 발사 — 슈팅 탄막)
        const n = 12 + Math.floor(w / 3);
        b.ringA += 0.32;
        for (let i = 0; i < n; i++) {
          const a = b.ringA + i / n * Math.PI * 2;
          C.spawn(s, bx, bz, Math.cos(a), Math.sin(a), b.speed * 0.9);
        }
        b.fireT = b.fireInt * 2.2; break;
      }
      case 2: { // 나선 + 주기적 조준탄
        b.spiralA += 0.55;
        for (let k = 0; k < 2; k++) {
          const a = b.spiralA + k * Math.PI;
          C.spawn(s, bx, bz, Math.cos(a), Math.sin(a), b.speed * 0.95);
        }
        if ((b.aimTick = (b.aimTick || 0) + 1) % 4 === 0)
          C.spawn(s, bx, bz, Math.cos(baseA), Math.sin(baseA), b.speed * 1.1);
        b.fireT = b.fireInt * 0.45; break;
      }
      default: { // 벽(수직 라인이 히어로 쪽으로 스윕)
        const n = 5 + Math.floor(w / 6);
        for (let i = 0; i < n; i++) {
          const off = (i - (n - 1) / 2) * 1.5;
          const px = bx - Math.sin(baseA) * off, pz = bz + Math.cos(baseA) * off;
          C.spawn(s, px, pz, Math.cos(baseA), Math.sin(baseA), b.speed * 0.85);
        }
        b.fireT = b.fireInt * 2.2; break;
      }
    }
  }

  const HB = CFG.heroBounds;
  C.update = function (dt, t) {
    // 적 히어로 이동/발사
    for (let s = 0; s < 2; s++) {
      const b = bosses[s];
      if (!b || !b.active) continue;
      b.t += dt;
      if (b.t >= b.dur) { C.stopBarrage(s); continue; }
      // 위쪽 길 위를 왕복 부유
      const x0 = World.mx(s, -29), x1 = World.mx(s, -9);
      const k = (Math.sin(b.t * 0.45 - Math.PI / 2) + 1) / 2;
      b.grp.position.set(x0 + (x1 - x0) * k, 2.1 + Math.sin(b.t * 2.2) * 0.3, -8);
      b.grp.rotation.y = Math.sin(b.t * 0.8) * 0.4 + (s === 0 ? 0.6 : -0.6);
      b.grp.orbs.forEach((o, i) => {
        const a = t * 2.4 + i * Math.PI;
        o.position.set(Math.cos(a) * 1.3, 1.4 + Math.sin(t * 3 + i) * 0.2, Math.sin(a) * 1.3);
        o.rotation.z = t * 4;
      });
      // 패턴 순환(슈팅 탄막처럼 다양하게)
      b.patSwitch -= dt;
      if (b.patSwitch <= 0) { b.pattern = (b.pattern + 1) % 4; b.patSwitch = 3.5; }
      b.fireT -= dt;
      if (b.fireT <= 0) fire(b, s);
    }

    // 동전 이동 + 히어로 충돌
    let count = 0;
    const wob = Math.sin(t * 9) * 0.25;
    for (let i = 0; i < MAX; i++) {
      if (!alive[i]) continue;
      life[i] -= dt;
      cx[i] += vx[i] * dt; cz[i] += vz[i] * dt;
      const s = side[i];
      const inX = s === 0 ? (cx[i] > HB.xMin - 3 && cx[i] < -0.5) : (cx[i] < -HB.xMin + 3 && cx[i] > 0.5);
      if (life[i] <= 0 || !inX || cz[i] < HB.zMin - 3 || cz[i] > HB.zMax + 3) { kill(i); continue; }

      const hero = G.players[s] && G.players[s].hero;
      if (hero && G.state === 'playing' && hero.ko <= 0) {
        // 몸통 피탄 → 에너지 감소(탄 소멸)
        if (!hero.invincible) {
          const dx2 = hero.pos.x - cx[i], dz2 = hero.pos.z - cz[i];
          if (dx2 * dx2 + dz2 * dz2 < (CFG.hero.bodyR + CFG.coin.r) ** 2) {
            hero.onHit();
            kill(i); continue;
          }
        }
        // 도끼로 스침(그레이즈): 탄을 없애지 않고 에너지·포인트만 충전(1회)
        if (!defl[i]) {
          const ax = hero.axePos.x - cx[i], az = hero.axePos.z - cz[i];
          if (ax * ax + az * az < (CFG.hero.grazeR + CFG.coin.r) ** 2) {
            defl[i] = 1; setColor(i, GRAZED); // 스친 탄(주황) — 여전히 위험
            G.players[s].addPoints(CFG.hero.grazePoint);
            hero.onGraze(); // 에너지 충전 포함
            const gy = World.heightAt(cx[i], cz[i]) + 1.1;
            Particles.flash(cx[i], gy, cz[i], 0xffe070, 2.2, 0.14);
            Particles.burst(cx[i], gy, cz[i], 4, 0xffd24a, 4, 0.4, 0.25, 7, 0.7);
            SFX.clink();
          }
        }
      }

      const yaw = Math.atan2(vz[i], vx[i]);
      dummy.position.set(cx[i], World.heightAt(cx[i], cz[i]) + 1.0, cz[i]);
      dummy.rotation.set(Math.PI / 2 + wob * 0.3, -yaw, wob, 'YXZ');
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      count++;
    }
    C.activeCount = count;
    mesh.instanceMatrix.needsUpdate = true;
  };

  return C;
})();
