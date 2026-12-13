// ===== 유닛: 가챠 소환 / 머지 / 전투 (전사·궁수·마법사·흑마법사·슬라임 × 4등급) =====
window.Units = (function () {
  const U = {};
  let G;
  const projectiles = [];
  const TYPE_KEYS = Object.keys(CFG.units); // warrior, archer, mage, warlock, slime
  const RSCALE = [0.85, 1.0, 1.18, 1.34];

  U.init = function (g) { G = g; };

  function M(c, e) { return new THREE.MeshStandardMaterial({ color: c, emissive: e || 0x000000, emissiveIntensity: e ? 1.2 : 1, roughness: 0.68, metalness: 0.12 }); }

  // ---- 유닛 외형 (저폴리 캐릭터) ----
  function buildMesh(type, rarity) {
    const base = CFG.units[type];
    const rc = CFG.rarityColor[rarity];
    const grp = new THREE.Group();

    // 등급 오라 링
    const aura = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.95, 26).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: rc, transparent: true, opacity: 0.75, depthWrite: false })
    );
    aura.position.y = 0.14; grp.add(aura);

    const bodyGrp = new THREE.Group(); grp.add(bodyGrp); grp.bodyGrp = bodyGrp;

    if (type === 'slime') {
      const blob = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 12), new THREE.MeshLambertMaterial({
        color: base.color, emissive: 0x0a3a30, transparent: true, opacity: 0.9,
      }));
      blob.scale.y = 0.8; blob.position.y = 0.5; blob.castShadow = true; bodyGrp.add(blob);
      grp.blob = blob;
      [-0.18, 0.18].forEach(dx => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), M(0x10221f));
        eye.position.set(dx, 0.62, 0.5); bodyGrp.add(eye);
      });
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.18), M(rc, rc));
      core.position.y = 0.5; bodyGrp.add(core);
    } else {
      // 몸통 + 머리
      const robe = (type === 'mage' || type === 'warlock');
      const body = new THREE.Mesh(
        robe ? new THREE.ConeGeometry(0.42, 1.0, 8) : new THREE.CylinderGeometry(0.3, 0.36, 0.85, 8),
        M(base.color));
      body.position.y = robe ? 0.5 : 0.45; body.castShadow = true; bodyGrp.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), M(0xe8c39e));
      head.position.y = 1.12; head.castShadow = true; bodyGrp.add(head);

      if (type === 'warrior') { // 검 + 방패
        const sword = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.85, 0.16), M(0xc9d4dd));
        sword.position.set(0.45, 0.85, 0.1); bodyGrp.add(sword); grp.weapon = sword;
        const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.08, 8).rotateZ(Math.PI / 2), M(0x7a5a30));
        shield.position.set(-0.42, 0.6, 0); bodyGrp.add(shield);
        const helm = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.3, 8), M(0x8a939c));
        helm.position.y = 1.35; bodyGrp.add(helm);
      } else if (type === 'archer') { // 활 + 후드
        const bow = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.04, 6, 14, Math.PI).rotateY(Math.PI / 2), M(0x8a5a2a));
        bow.position.set(0.42, 0.8, 0); bodyGrp.add(bow); grp.weapon = bow;
        const hood = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.42, 8), M(0x1e6b3a));
        hood.position.y = 1.34; bodyGrp.add(hood);
      } else { // 마법사/흑마법사: 모자 + 지팡이
        const hat = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, 8), M(type === 'mage' ? 0x1a5a9a : 0x4a1a6a));
        hat.position.y = 1.42; bodyGrp.add(hat);
        const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.25, 6), M(0x6a4a2a));
        staff.position.set(0.42, 0.7, 0); bodyGrp.add(staff);
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14),
          M(type === 'mage' ? 0xff8c1a : 0xb24aff, type === 'mage' ? 0xaa4400 : 0x5a00aa));
        gem.position.set(0.42, 1.4, 0); bodyGrp.add(gem); grp.weapon = gem;
        if (type === 'warlock') {
          const skull = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), M(0xe8e4d8));
          skull.position.set(0.42, 1.58, 0); bodyGrp.add(skull);
        }
      }
      // 등급 견장(어깨 구슬)
      if (rarity >= 1) [-0.36, 0.36].forEach(dx => {
        const pad = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), M(rc, rc));
        pad.position.set(dx, 0.92, 0); bodyGrp.add(pad);
      });
    }
    // 전설: 떠 있는 왕관 + 발광
    if (rarity === 3) {
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.18, 6), M(0xffd24a, 0x9a6a00));
      crown.position.y = type === 'slime' ? 1.1 : 1.75; grp.add(crown); grp.crown = crown;
    }
    grp.scale.setScalar(RSCALE[rarity]);
    return grp;
  }

  // ---- 스탯 ----
  function stats(type, rarity) {
    const b = CFG.units[type], m = CFG.rarityMul;
    return {
      dmg: b.dmg * m.dmg[rarity],
      rate: b.rate * (1 - rarity * 0.06),
      range: b.range * m.range[rarity],
      aoe: b.aoe ? b.aoe * m.aoe[rarity] : (type === 'warrior' && rarity === 3 ? 1.6 : 0), // 전설 전사 = 휩쓸기
      dot: b.dot ? b.dot * m.dmg[rarity] : 0,
      slow: b.slow || 0,
    };
  }

  // ---- 자유 배치 영역 클램프 ----
  U.clampZone = function (side, x, z) {
    const B = CFG.buildZone;
    const xMin = side === 0 ? B.xMin : -B.xMax, xMax = side === 0 ? B.xMax : -B.xMin;
    return [Math.min(xMax, Math.max(xMin, x)), Math.min(B.zMax, Math.max(B.zMin, z))];
  };

  U.placeAt = function (u, x, z) {
    [x, z] = U.clampZone(u.side, x, z);
    u.grp.position.set(x, World.heightAt(x, z) + 0.04, z);
  };

  U.create = function (player, type, rarity, x, z) {
    const grp = buildMesh(type, rarity);
    grp.rotation.y = player.side === 0 ? -Math.PI / 2 : Math.PI / 2; // 길 쪽 바라보기
    G.scene.add(grp);
    const u = {
      side: player.side, type, rarity, grp,
      st: stats(type, rarity), cd: Math.random() * 0.5, bobT: Math.random() * 6,
    };
    U.placeAt(u, x, z);
    player.units.push(u);
    return u;
  };

  // 티어 직접 소환(등급 내 종류 랜덤) — (x,z)에 등장, 이후 드래그로 재배치 가능
  U.summonAt = function (player, rarity, x, z) {
    const type = TYPE_KEYS[Math.floor(Math.random() * TYPE_KEYS.length)];
    const u = U.create(player, type, rarity, x, z);
    const p = u.grp.position;
    Particles.burst(p.x, 0.8, p.z, 16, CFG.rarityColor[rarity], 5, 0.7, 0.5, 6, 0.9);
    Particles.ring(p.x, 0.2, p.z, CFG.rarityColor[rarity], 0.4, 2.2, 0.4);
    if (rarity >= 2) { Particles.flash(p.x, 1, p.z, CFG.rarityColor[rarity], 5, 0.3); SFX.rare(rarity); }
    else SFX.summon();
    player.onUnitsChanged();
    return u;
  };

  U.remove = function (player, u) {
    player.units.splice(player.units.indexOf(u), 1);
    G.scene.remove(u.grp);
  };

  U.canMerge = (a, b) => a && b && a !== b && a.type === b.type && a.rarity === b.rarity && a.rarity < 3;

  U.merge = function (player, a, b) {
    if (!U.canMerge(a, b)) return null;
    const type = a.type, rarity = a.rarity + 1;
    const bx = b.grp.position.x, bz = b.grp.position.z;
    U.remove(player, a); U.remove(player, b);
    const u = U.create(player, type, rarity, bx, bz);
    const p = u.grp.position;
    Particles.burst(p.x, 1, p.z, 26, CFG.rarityColor[rarity], 7, 0.8, 0.6, 7, 0.9);
    Particles.ring(p.x, 0.2, p.z, CFG.rarityColor[rarity], 0.5, 3.2, 0.5);
    Particles.flash(p.x, 1.2, p.z, CFG.rarityColor[rarity], 6, 0.3);
    SFX.merge();
    if (rarity === 3) SFX.rare(3);
    player.onUnitsChanged();
    return u;
  };

  // 자동 머지: 가장 낮은 등급 페어 하나
  U.autoMerge = function (player) {
    for (let r = 0; r < 3; r++) {
      for (const t of TYPE_KEYS) {
        const same = player.units.filter(u => u.type === t && u.rarity === r);
        if (same.length >= 2) return U.merge(player, same[0], same[1]);
      }
    }
    return null;
  };

  U.unitAt = function (player, wx, wz) {
    let best = null, bd = 1.7;
    for (const u of player.units) {
      const d = Math.hypot(u.grp.position.x - wx, u.grp.position.z - wz);
      if (d < bd) { bd = d; best = u; }
    }
    return best;
  };

  // ---- 전투 ----
  function fireProjectile(u, target) {
    const cfgs = {
      archer: { speed: 26, size: 0.12, color: 0xd8e8c0, arc: 0, len: 0.7 },
      mage: { speed: 13, size: 0.3, color: 0xff7a1a, arc: 0, glow: 0xaa3300 },
      warlock: { speed: 13, size: 0.28, color: 0x9a3aff, arc: 0, glow: 0x4a00aa },
      slime: { speed: 10, size: 0.34, color: 0x2adfbf, arc: 2.6, glow: 0x0a5a4a },
    };
    const c = cfgs[u.type];
    const geo = u.type === 'archer'
      ? new THREE.BoxGeometry(c.len, 0.06, 0.06)
      : new THREE.SphereGeometry(c.size, 8, 6);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: c.color, emissive: c.glow || 0x222222 }));
    const sp = u.grp.position;
    m.position.set(sp.x, 1.3, sp.z);
    G.scene.add(m);
    projectiles.push({
      mesh: m, u, target, speed: c.speed, arc: c.arc,
      x0: sp.x, z0: sp.z, t: 0,
      dist: Math.hypot(target.pos.x - sp.x, target.pos.z - sp.z),
    });
  }

  function hitArea(u, x, z) {
    const st = u.st;
    const creeps = Enemies.creepsFor(u.side);
    if (st.aoe > 0) {
      for (const c of creeps) {
        if (!c.alive) continue;
        if (Math.hypot(c.pos.x - x, c.pos.z - z) <= st.aoe) {
          Enemies.damage(c, st.dmg, u.side);
          if (st.dot) { c.dotDps = st.dot; c.dotT = 3; }
          if (st.slow) { c.slowK = st.slow; c.slowT = 2; }
        }
      }
      const col = u.type === 'mage' ? 0xff7a1a : u.type === 'warlock' ? 0x9a3aff : 0x2adfbf;
      Particles.burst(x, 0.8, z, 18, col, 6, 0.7, 0.5, 7, 0.9);
      Particles.ring(x, 0.2, z, col, 0.4, st.aoe * 1.6, 0.4);
      SFX.boom();
    }
  }

  U.update = function (dt, t) {
    // 유닛 공격
    for (let s = 0; s < 2; s++) {
      const player = G.players[s];
      if (!player) continue;
      for (const u of player.units) {
        u.bobT += dt;
        // 아이들 모션
        if (u.grp.blob) u.grp.blob.scale.y = 0.8 + Math.sin(u.bobT * 5) * 0.08;
        else u.grp.bodyGrp.position.y = Math.sin(u.bobT * 3) * 0.04;
        if (u.grp.crown) { u.grp.crown.rotation.y += dt * 2; }

        u.cd -= dt;
        if (u.cd > 0) continue;
        const target = Enemies.nearest(u.side, u.grp.position.x, u.grp.position.z, u.st.range);
        if (!target) continue;
        u.cd = u.st.rate;
        u.grp.rotation.y = -Math.atan2(target.pos.z - u.grp.position.z, target.pos.x - u.grp.position.x) + Math.PI / 2;
        if (u.type === 'warrior') {
          Enemies.damage(target, u.st.dmg, u.side);
          if (u.st.aoe) { // 전설 전사 휩쓸기
            for (const c of Enemies.creepsFor(u.side))
              if (c.alive && c !== target && Math.hypot(c.pos.x - target.pos.x, c.pos.z - target.pos.z) <= u.st.aoe)
                Enemies.damage(c, u.st.dmg * 0.6, u.side);
          }
          Particles.burst(target.pos.x, 1, target.pos.z, 7, 0xffe0a0, 5, 0.45, 0.3, 7, 0.8);
          if (u.grp.weapon) { u.grp.weapon.rotation.z = -1.4; } // 스윙(아래 복원)
        } else {
          fireProjectile(u, target);
        }
      }
      // 검 복원
      for (const u of player.units)
        if (u.type === 'warrior' && u.grp.weapon) u.grp.weapon.rotation.z += (0 - u.grp.weapon.rotation.z) * dt * 8;
    }

    // 투사체
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      const tgt = p.target;
      if (!tgt.alive) {
        // 목표 사망 → 마지막 지점에 그대로 진행 후 소멸
        G.scene.remove(p.mesh); projectiles.splice(i, 1); continue;
      }
      const dx = tgt.pos.x - p.mesh.position.x, dz = tgt.pos.z - p.mesh.position.z;
      const d = Math.hypot(dx, dz);
      const step = p.speed * dt;
      if (d <= step + 0.3) {
        // 명중
        if (p.u.st.aoe > 0) hitArea(p.u, tgt.pos.x, tgt.pos.z);
        else {
          Enemies.damage(tgt, p.u.st.dmg, p.u.side);
          Particles.burst(tgt.pos.x, 1, tgt.pos.z, 5, 0xd8e8c0, 4, 0.35, 0.25, 7, 0.7);
        }
        G.scene.remove(p.mesh); projectiles.splice(i, 1); continue;
      }
      p.mesh.position.x += dx / d * step;
      p.mesh.position.z += dz / d * step;
      p.t += dt;
      if (p.arc) { // 슬라임 포물선
        const k = Math.min(1, 1 - d / (p.dist || 1));
        p.mesh.position.y = 1.3 + Math.sin(k * Math.PI) * p.arc;
      }
      if (p.u.type === 'archer') p.mesh.rotation.y = -Math.atan2(dz, dx);
    }
  };

  U.clearProjectiles = function () {
    projectiles.forEach(p => G.scene.remove(p.mesh));
    projectiles.length = 0;
  };

  return U;
})();
