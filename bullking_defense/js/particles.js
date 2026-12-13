// ===== 파티클: 스파크(Points 셰이더) + 충격파 링 + 플래시 =====
window.Particles = (function () {
  const P = {};
  const MAX = 4000;
  let geo, pts, posA, colA, sizeA, head = 0;
  const parts = []; // {alive, x,y,z, vx,vy,vz, life, maxLife, size, r,g,b, grav}
  const rings = [], flashes = [];

  function makeDotTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.8)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, 64, 64);
    const tx = new THREE.CanvasTexture(c); return tx;
  }

  P.init = function (G) {
    geo = new THREE.BufferGeometry();
    posA = new Float32Array(MAX * 3); colA = new Float32Array(MAX * 3); sizeA = new Float32Array(MAX);
    geo.setAttribute('position', new THREE.BufferAttribute(posA, 3));
    geo.setAttribute('pcolor', new THREE.BufferAttribute(colA, 3));
    geo.setAttribute('psize', new THREE.BufferAttribute(sizeA, 1));
    for (let i = 0; i < MAX; i++) { parts.push({ alive: false }); posA[i * 3 + 1] = -100; }
    const matS = new THREE.ShaderMaterial({
      uniforms: { tex: { value: makeDotTexture() } },
      vertexShader: `attribute vec3 pcolor; attribute float psize; varying vec3 vc;
        void main(){ vc=pcolor; vec4 mv=modelViewMatrix*vec4(position,1.0);
        gl_PointSize = psize * (240.0 / -mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D tex; varying vec3 vc;
        void main(){ vec4 t=texture2D(tex,gl_PointCoord); gl_FragColor=vec4(vc,1.0)*t; }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    pts = new THREE.Points(geo, matS);
    pts.frustumCulled = false;
    G.scene.add(pts);

    // 충격파 링 풀
    const ringGeo = new THREE.RingGeometry(0.85, 1.0, 40); ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: 0xffd860, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }));
      m.visible = false; G.scene.add(m);
      rings.push({ m, t: 0, dur: 0, from: 1, to: 4 });
    }
    // 플래시(빛망울 스프라이트) 풀
    const ftex = makeDotTexture();
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: ftex, color: 0xffeeaa, transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      s.visible = false; G.scene.add(s);
      flashes.push({ s, t: 0, dur: 0, size: 4 });
    }
  };

  function spawn(x, y, z, vx, vy, vz, life, size, col, grav) {
    const i = head; head = (head + 1) % MAX;
    const p = parts[i];
    p.alive = true; p.i = i;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = life; p.maxLife = life; p.size = size; p.grav = grav || 0;
    p.r = col.r; p.g = col.g; p.b = col.b;
  }

  const _c = new THREE.Color();
  P.burst = function (x, y, z, n, color, speed, size, life, grav, upBias) {
    _c.set(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.2) * Math.PI * (upBias || 0.6);
      const sp = speed * (0.4 + Math.random() * 0.9);
      spawn(x, y, z,
        Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + (upBias ? speed * 0.3 : 0), Math.sin(a) * Math.cos(e) * sp,
        life * (0.6 + Math.random() * 0.7), size * (0.6 + Math.random() * 0.8), _c, grav);
    }
  };

  P.ring = function (x, y, z, color, from, to, dur) {
    const r = rings.find(r => !r.m.visible) || rings[0];
    r.m.visible = true; r.m.position.set(x, y, z);
    r.m.material.color.set(color); r.m.material.opacity = 0.95;
    r.t = 0; r.dur = dur || 0.45; r.from = from || 0.8; r.to = to || 4;
  };

  P.flash = function (x, y, z, color, size, dur) {
    const f = flashes.find(f => !f.s.visible) || flashes[0];
    f.s.visible = true; f.s.position.set(x, y, z);
    f.s.material.color.set(color); f.s.material.opacity = 1;
    f.t = 0; f.dur = dur || 0.22; f.size = size || 4;
    f.s.scale.setScalar(size || 4);
  };

  // ★ 동전×도끼 클래시 — 크고 화려하게
  P.coinClash = function (x, y, z) {
    P.burst(x, y, z, 22, 0xffd24a, 9, 0.9, 0.55, 9, 0.9);   // 금빛 스파크
    P.burst(x, y, z, 8, 0xffffff, 12, 0.5, 0.3, 4, 0.9);    // 흰 섬광 조각
    P.burst(x, y, z, 6, 0xff8c1a, 5, 1.3, 0.7, 6, 0.8);     // 주황 불꽃
    P.ring(x, 0.25, z, 0xffd24a, 0.6, 4.2, 0.4);
    P.flash(x, y, z, 0xfff2b0, 5.5, 0.18);
  };

  P.update = function (dt) {
    for (let i = 0; i < MAX; i++) {
      const p = parts[i];
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) { p.alive = false; posA[i * 3 + 1] = -100; sizeA[i] = 0; continue; }
      p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.4; p.vx *= 0.8; p.vz *= 0.8; }
      const k = p.life / p.maxLife;
      posA[i * 3] = p.x; posA[i * 3 + 1] = p.y; posA[i * 3 + 2] = p.z;
      colA[i * 3] = p.r * k; colA[i * 3 + 1] = p.g * k; colA[i * 3 + 2] = p.b * k;
      sizeA[i] = p.size * (0.5 + k * 0.5);
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.pcolor.needsUpdate = true;
    geo.attributes.psize.needsUpdate = true;

    rings.forEach(r => {
      if (!r.m.visible) return;
      r.t += dt;
      const k = r.t / r.dur;
      if (k >= 1) { r.m.visible = false; return; }
      const sc = r.from + (r.to - r.from) * k;
      r.m.scale.setScalar(sc);
      r.m.material.opacity = 0.95 * (1 - k);
    });
    flashes.forEach(f => {
      if (!f.s.visible) return;
      f.t += dt;
      const k = f.t / f.dur;
      if (k >= 1) { f.s.visible = false; return; }
      f.s.material.opacity = 1 - k;
      f.s.scale.setScalar(f.size * (1 + k * 0.8));
    });
  };

  return P;
})();
