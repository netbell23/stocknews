// ===== 메인: 상태/입력/UI/루프 =====
(function () {
  const G = window.G = {
    state: 'title', mode: 'solo', diff: 'normal',
    players: [null, null], castleHP: 20, castleMax: 20,
    uiDirty: true, time: 0, paused: false,
  };

  World.init(G);
  Particles.init(G);
  Coins.init(G);
  Units.init(G);
  Enemies.init(G);
  Heroes.init(G);

  // ---- 선택/하이라이트 링 ----
  const selRing = new THREE.Mesh(
    new THREE.RingGeometry(1.0, 1.2, 28).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
  selRing.visible = false; G.scene.add(selRing);
  const hlRings = [];
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.1, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x60ff80, transparent: true, opacity: 0.8, depthWrite: false }));
    m.visible = false; G.scene.add(m); hlRings.push(m);
  }
  // 드래그 배치 미리보기 링
  const placeRing = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.15, 30).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffe070, transparent: true, opacity: 0.85, depthWrite: false }));
  placeRing.visible = false; G.scene.add(placeRing);
  function refreshSelection() {
    const p = G.players[0];
    hlRings.forEach(m => m.visible = false);
    if (!p || !p.selected || !p.units.includes(p.selected)) { selRing.visible = false; return; }
    const u = p.selected;
    selRing.visible = true;
    selRing.position.set(u.grp.position.x, u.grp.position.y + 0.15, u.grp.position.z);
    let k = 0;
    for (const o of p.units)
      if (Units.canMerge(u, o) && k < hlRings.length) {
        const m = hlRings[k++];
        m.visible = true;
        m.position.set(o.grp.position.x, o.grp.position.y + 0.15, o.grp.position.z);
      }
  }

  // ---- 마우스 입력 ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const mouseWorld = new THREE.Vector3();
  let lmb = false, dragUnit = null, downX = 0, downY = 0, downT = 0;

  function toWorld(cx, cy) {
    ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, G.camera);
    ray.ray.intersectPlane(groundPlane, mouseWorld);
  }
  // dragUnit과 머지 가능한, 가장 가까운 다른 유닛
  function mergeTargetFor(p, u, x, z) {
    let best = null, bd = 1.8;
    for (const o of p.units) {
      if (o === u || !Units.canMerge(u, o)) continue;
      const d = Math.hypot(o.grp.position.x - x, o.grp.position.z - z);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  // ---- 통합 포인터(마우스/터치 공용) ----
  function pointerDown(cx, cy, target) {
    if ((target && target.closest && target.closest('button')) || G.state !== 'playing') return;
    const p = G.players[0];
    downX = cx; downY = cy; downT = performance.now(); toWorld(cx, cy);
    const u = mouseWorld.x < 0 ? Units.unitAt(p, mouseWorld.x, mouseWorld.z) : null;
    if (u) { dragUnit = u; p.selected = u; placeRing.visible = true; refreshSelection(); }
    else lmb = true; // 빈 곳 → 히어로 이동
  }
  function pointerMove(cx, cy) { toWorld(cx, cy); }
  function pointerUp(cx, cy) {
    if (G.state !== 'playing') { lmb = false; dragUnit = null; placeRing.visible = false; return; }
    const moved = Math.hypot(cx - downX, cy - downY) > 9;
    const p = G.players[0];
    if (dragUnit) {
      toWorld(cx, cy);
      if (moved) {
        const tgt = mergeTargetFor(p, dragUnit, mouseWorld.x, mouseWorld.z);
        if (tgt) p.selected = Units.merge(p, dragUnit, tgt);
        else Units.placeAt(dragUnit, mouseWorld.x, mouseWorld.z);
      }
      dragUnit = null; placeRing.visible = false; refreshSelection();
    } else if (lmb) {
      lmb = false;
      if (!moved) { p.selected = null; refreshSelection(); }
    }
  }
  function setZoom(factor) {
    World.zoom = Math.min(1.5, Math.max(0.5, World.zoom * factor));
    World.applyZoom();
  }

  // 마우스
  addEventListener('mousemove', e => pointerMove(e.clientX, e.clientY));
  addEventListener('mousedown', e => {
    if (e.button === 0) pointerDown(e.clientX, e.clientY, e.target);
    else if (e.button === 2 && G.state === 'playing' && !(e.target.closest && e.target.closest('button'))) {
      const p = G.players[0], t = p.bestAffordableTier(); if (t >= 0) p.summonTier(t);
    }
  });
  addEventListener('mouseup', e => { if (e.button === 0) pointerUp(e.clientX, e.clientY); });
  addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('wheel', e => {
    if (G.state !== 'playing') return;
    setZoom(e.deltaY > 0 ? 1.08 : 0.926); e.preventDefault();
  }, { passive: false });

  // 터치 (1손가락=드래그/탭, 2손가락=핀치 줌)
  let pinchDist = 0;
  const game = document.getElementById('game');
  function dist2(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
  game.addEventListener('touchstart', e => {
    if (e.touches.length === 1) pointerDown(e.touches[0].clientX, e.touches[0].clientY, e.target);
    else if (e.touches.length === 2) { lmb = false; dragUnit = null; placeRing.visible = false; pinchDist = dist2(e.touches); }
    e.preventDefault();
  }, { passive: false });
  game.addEventListener('touchmove', e => {
    if (e.touches.length === 1) pointerMove(e.touches[0].clientX, e.touches[0].clientY);
    else if (e.touches.length === 2) {
      const d = dist2(e.touches);
      if (pinchDist) setZoom(pinchDist / d); // 손가락 벌리면 확대
      pinchDist = d;
    }
    e.preventDefault();
  }, { passive: false });
  game.addEventListener('touchend', e => {
    if (e.touches.length === 0) { const t = e.changedTouches[0]; pointerUp(t.clientX, t.clientY); pinchDist = 0; }
    e.preventDefault();
  }, { passive: false });

  // ---- 키보드 ----
  addEventListener('keydown', e => {
    if (G.state !== 'playing') return;
    switch (e.code) {
      case 'Space': G.players[0].summonTier(0); e.preventDefault(); break; // 일반 소환
      case 'KeyF': G.players[0].tryAutoMerge(); refreshSelection(); break;
      case 'KeyE': if (G.mode === 'duo') { const t = G.players[1].bestAffordableTier(); if (t >= 0) G.players[1].summonTier(t); } break;
      case 'KeyQ': if (G.mode === 'duo') G.players[1].tryAutoMerge(); break;
      case 'KeyN': Enemies.skipBuild(); break;
      case 'Escape': G.players[0].selected = null; refreshSelection(); break;
      case 'KeyP': togglePause(); break;
      case 'KeyM': $('#muteHint').textContent = SFX.toggleMute() ? '🔇' : '🔊'; break;
    }
  });

  // ---- UI ----
  const $ = s => document.querySelector(s);
  function banner(text, color) {
    const b = $('#banner');
    b.textContent = text;
    b.style.color = color || '#ffd24a';
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  }

  function refreshUI() {
    G.uiDirty = false;
    for (let s = 0; s < 2; s++) {
      const p = G.players[s];
      if (!p) continue;
      const id = s ? '#p2' : '#p1';
      $(id + 'pts').textContent = p.points;
      const hp = $(id + 'hp');
      hp.style.width = (p.hero.energy / CFG.hero.energyMax * 100) + '%';
      hp.classList.toggle('ko', p.hero.ko > 0);
      // 티어 소환 버튼: 비용 표시 + 살 수 있으면 반짝
      tierBtns[s].forEach((btn, tier) => {
        const cost = p.tierCost(tier);
        btn.querySelector('span').textContent = cost;
        const afford = p.canAfford(tier);
        btn.disabled = !afford;
        btn.classList.toggle('afford', afford);
      });
      const pips = $(id + 'leg');
      pips.innerHTML = '';
      for (let i = 0; i < CFG.invincible.needLegendary; i++) {
        const d = document.createElement('span');
        d.className = 'pip' + (i < p.legendary ? ' on' : '');
        pips.appendChild(d);
      }
      if (p.legendary >= CFG.invincible.needLegendary) pips.classList.add('max'); else pips.classList.remove('max');
    }
    $('#waveLabel').textContent = `Wave ${Math.max(1, Enemies.wave)} / ${CFG.waves.count}`;
    const k = Math.max(0, G.castleHP / G.castleMax);
    $('#castleFill').style.width = (k * 100) + '%';
    $('#castleNum').textContent = `${Math.max(0, G.castleHP)} / ${G.castleMax}`;
  }

  function phaseText() {
    if (Enemies.phase === 'build') return `다음 웨이브까지 ${Math.ceil(Enemies.phaseT)}초 — [N] 바로 시작`;
    return `웨이브 진행 중 · 적 ${Enemies.aliveCount()}`;
  }

  // ---- 게임 시작/종료 ----
  function cleanup() {
    for (const p of G.players) {
      if (!p) continue;
      [...p.units].forEach(u => Units.remove(p, u));
      G.scene.remove(p.hero.grp);
    }
    G.players = [null, null];
    Units.clearProjectiles();
    Coins.clearAll();
    Coins.stopBarrage(0); Coins.stopBarrage(1);
    selRing.visible = false; hlRings.forEach(m => m.visible = false);
    placeRing.visible = false; dragUnit = null; lmb = false;
    World.zoom = 1; World.applyZoom();
  }

  function startGame() {
    cleanup();
    SFX.ensure(); SFX.startBGM();
    G.diffCfg = CFG.diff[G.diff];
    G.castleMax = G.castleHP = CFG.castleHP[G.diff];
    G.players[0] = Heroes.createPlayer(0, 'mouse');
    G.players[1] = Heroes.createPlayer(1, G.mode === 'duo' ? 'keys' : 'ai');
    Enemies.reset();
    G.time = 0; G.state = 'playing'; G.paused = false;
    $('#title').style.display = 'none';
    $('#result').style.display = 'none';
    $('#hud').style.display = 'block';
    $('#p2tag').textContent = G.mode === 'duo' ? 'P2 (WASD · E소환 · Q머지)' : 'P2 (AI 파트너)';
    refreshUI();
    banner('⚔ 황금 탄막을 도끼로 쳐내라! ⚔');
  }

  function endGame(win) {
    if (G.state !== 'playing') return;
    G.state = 'over';
    SFX.stopBGM();
    (win ? SFX.win : SFX.lose)();
    $('#result').style.display = 'flex';
    $('#resultTitle').textContent = win ? '🏆 승리! 캐슬을 지켜냈다!' : '💀 패배… 캐슬이 무너졌다';
    $('#resultTitle').style.color = win ? '#ffd24a' : '#ff6050';
    const mm = Math.floor(G.time / 60), ss = Math.floor(G.time % 60);
    $('#resultDesc').textContent =
      `난이도 ${G.diffCfg.label} · 도달 웨이브 ${Enemies.wave}/${CFG.waves.count} · 플레이 ${mm}분 ${ss}초\n` +
      `P1 소환 ${G.players[0].summonCount}회 / P2 소환 ${G.players[1].summonCount}회`;
  }
  G.onWin = () => endGame(true);
  G.onLose = () => endGame(false);
  G.onWaveStart = w => {
    banner(w % CFG.waves.bossEvery === 0 ? `⚠ Wave ${w} — 보스 출현! ⚠` : `Wave ${w} 시작!`,
      w % CFG.waves.bossEvery === 0 ? '#ff6050' : '#ffd24a');
    G.uiDirty = true;
  };
  G.onWaveClear = w => { banner(`Wave ${w} 클리어!`, '#80ff9a'); G.uiDirty = true; };
  G.onHeroKO = (p) => banner(`💫 P${p.side + 1} 우마왕 기절! ${CFG.hero.koSec}초 후 부활`, '#ff8c5a');
  G.onInvincible = (p, on) => {
    if (on) banner(`🔥 P${p.side + 1} 우마왕 무적 모드!! 도끼가 적을 베어버린다! 🔥`, '#ffd24a');
    else banner(`P${p.side + 1} 무적 모드 해제 (전설 ${CFG.invincible.needLegendary}개 필요)`, '#aab4c0');
  };

  function togglePause() {
    if (G.state !== 'playing' && !G.paused) return;
    G.paused = !G.paused;
    $('#pauseOverlay').style.display = G.paused ? 'flex' : 'none';
  }

  // 타이틀 버튼
  document.querySelectorAll('#diffBtns button').forEach(b => b.onclick = () => {
    G.diff = b.dataset.d;
    document.querySelectorAll('#diffBtns button').forEach(x => x.classList.toggle('sel', x === b));
  });
  document.querySelectorAll('#modeBtns button').forEach(b => b.onclick = () => {
    G.mode = b.dataset.m;
    document.querySelectorAll('#modeBtns button').forEach(x => x.classList.toggle('sel', x === b));
  });
  $('#startBtn').onclick = startGame;
  $('#restartBtn').onclick = startGame;
  // 티어 소환 버튼 수집 + 연결
  const tierBtns = [[], []];
  document.querySelectorAll('.tier').forEach(btn => {
    const s = +btn.dataset.p, tier = +btn.dataset.t;
    tierBtns[s][tier] = btn;
    btn.onclick = () => {
      const p = G.players[s];
      if (!p) return;
      if (s === 1 && G.mode !== 'duo') return; // AI 패널은 표시만
      p.summonTier(tier);
      refreshSelection();
    };
  });
  $('#p1merge').onclick = () => { G.players[0] && G.players[0].tryAutoMerge(); refreshSelection(); };
  $('#p2merge').onclick = () => { if (G.mode === 'duo' && G.players[1]) G.players[1].tryAutoMerge(); };

  // ---- 루프 ----
  const clock = new THREE.Clock();
  let uiT = 0;
  function update(dt) {
    G.time += dt;
    const t = G.time;
    if (lmb && G.players[0]) G.players[0].hero.target.copy(mouseWorld);
    if (dragUnit) { // 드래그 중 유닛이 커서를 따라옴
      Units.placeAt(dragUnit, mouseWorld.x, mouseWorld.z);
      placeRing.position.set(dragUnit.grp.position.x, dragUnit.grp.position.y + 0.18, dragUnit.grp.position.z);
      placeRing.rotation.y += dt * 2;
      refreshSelection();
    }
    World.update(dt, t);
    Coins.update(dt, t);
    Enemies.update(dt);
    Units.update(dt, t);
    Heroes.update(dt, t);
    Particles.update(dt);
    if (selRing.visible) selRing.rotation.y += dt * 1.5;
    uiT -= dt;
    if (G.uiDirty || uiT <= 0) { refreshUI(); uiT = 0.25; }
    $('#phaseLabel').textContent = G.state === 'playing' ? phaseText() : '';
  }
  const render = () => (G.render ? G.render() : G.renderer.render(G.scene, G.camera));
  window.update = update; // 디버그/검증용 수동 스텝
  window.step = (dt) => { update(dt || 1 / 60); render(); };

  function loop() {
    requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (G.state === 'playing' && !G.paused) update(dt);
    else { World.update(dt, G.time); Particles.update(dt); }
    render();
  }
  loop();
})();
