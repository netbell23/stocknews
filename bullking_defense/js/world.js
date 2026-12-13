// ===== 월드: 씬/카메라/조명/맵(길·그리드·장식·캐슬) =====
window.World = (function () {
  const W = {};

  // side 0=왼쪽(기준좌표), 1=오른쪽(x 미러)
  W.mx = (side, x) => (side === 0 ? x : -x);
  W.vec = (side, x, z, y = 0) => new THREE.Vector3(W.mx(side, x), y, z);

  // ---- 길(골짜기) 세그먼트 거리용 ----
  W._segs = [];
  W._buildSegs = function () {
    W._segs.length = 0;
    for (let side = 0; side < 2; side++) {
      const pts = CFG.path.map(p => [W.mx(side, p[0]), p[1]]);
      for (let i = 0; i < pts.length - 1; i++)
        W._segs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
      // 두 진영 안쪽 끝(캐슬 앞)을 이어 골짜기 연결
    }
    W._segs.push([W.mx(0, -2.2), 0, W.mx(1, -2.2), 0]);
  };
  function distToRoad(x, z) {
    let best = 1e9;
    for (const s of W._segs) {
      const dx = s[2] - s[0], dz = s[3] - s[1];
      const l2 = dx * dx + dz * dz || 1;
      let t = ((x - s[0]) * dx + (z - s[1]) * dz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = s[0] + t * dx, pz = s[1] + t * dz;
      const d = Math.hypot(x - px, z - pz);
      if (d < best) best = d;
    }
    return best;
  }
  const smooth = k => k * k * (3 - 2 * k);

  // ---- 지형 높이함수: 길=골짜기 아래, 그 외=언덕 ----
  W.heightAt = function (x, z) {
    const T = CFG.terrain;
    const d = distToRoad(x, z);
    let base;
    if (d <= T.roadHalf) base = T.valley;
    else if (d < T.roadHalf + T.blend) base = T.valley + (T.plateau - T.valley) * smooth((d - T.roadHalf) / T.blend);
    else base = T.plateau;
    // 언덕 위 잔잔한 굴곡(골짜기는 평탄)
    const onHill = (d - T.roadHalf) / T.blend;
    const undu = (Math.sin(x * 0.16) * Math.cos(z * 0.21) * 0.35 + Math.sin(x * 0.09 + z * 0.07) * 0.25)
               * Math.min(1, Math.max(0, onHill));
    // 플레이영역 밖으로 솟는 언덕
    const edge = Math.max(0, Math.abs(z) - 13) * T.edgeRise + Math.max(0, Math.abs(x) - 31) * T.edgeRise * 0.8;
    return base + undu + edge;
  };

  // ---- 카메라 줌(스크롤) ----
  const BASE_CAM = new THREE.Vector3(0, 40, 27);
  const LOOK = new THREE.Vector3(0, 0, 1.5);
  W.BLOOM = false; // 블룸 후처리(기본 OFF — 설원 화이트아웃 방지). 실험 시 true
  W.zoom = 1; // 1=기본, 작을수록 확대
  W.applyZoom = function () {
    if (!W.camera) return;
    W.camera.position.copy(BASE_CAM).multiplyScalar(W.zoom);
    W.camera.lookAt(LOOK);
  };

  W.init = function (G) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(CFG.colors.sky);
    scene.fog = new THREE.Fog(CFG.colors.sky, 78, 140);

    const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 1, 300);
    W.camera = camera;
    camera.position.copy(BASE_CAM);
    camera.lookAt(LOOK);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2.5));
    renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    document.getElementById('game').appendChild(renderer.domElement);

    // PBR 환경광(IBL) — 절차 그라데이션을 PMREM으로 변환해 금속/눈 반사에 사용
    scene.environment = makeEnvMap(renderer);

    // 조명: 차가운 겨울 햇살 + 설원 반사광 + 채움광 (과노출 방지)
    const hemi = new THREE.HemisphereLight(0xbfd6ee, 0xb0bcc8, 0.6);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff4e0, 1.5);
    sun.position.set(-18, 42, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0004;
    sun.shadow.radius = 3;
    const sc = sun.shadow.camera;
    sc.left = -44; sc.right = 44; sc.top = 32; sc.bottom = -32; sc.far = 120;
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0x9fc0e8, 0.35); // 그림자측 채움
    fill.position.set(24, 18, -16);
    scene.add(fill);

    G.scene = scene; G.camera = camera; G.renderer = renderer;

    // ---- 후처리(블룸) — 발광 탄막/수정/화톳불이 빛나게 ----
    // 주의: 설원이 매우 밝아 전체화면 블룸이 고DPI 실기에서 장면을 화이트아웃시킴.
    // 기본 OFF(직접 렌더). 실험적으로 켜려면 W.BLOOM=true 후 재시작.
    let composer = null, bloom = null;
    if (W.BLOOM && THREE.EffectComposer && THREE.UnrealBloomPass) {
      composer = new THREE.EffectComposer(renderer);
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.addPass(new THREE.RenderPass(scene, camera));
      bloom = new THREE.UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.4, 0.98);
      composer.addPass(bloom);
      composer.setSize(innerWidth, innerHeight);
    }
    W.composer = composer;
    G.render = () => (composer ? composer.render() : renderer.render(scene, camera));

    W._buildSegs();
    buildMap(scene);

    addEventListener('resize', () => {
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(innerWidth, innerHeight);
      if (composer) composer.setSize(innerWidth, innerHeight);
      if (bloom) bloom.setSize(innerWidth, innerHeight);
    });
  };

  // PBR 머티리얼(절차 고품질) — 기본은 거친 비금속, opt로 금속/거칠기 조정
  function mat(color, opt) {
    return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.85, metalness: 0.05 }, opt));
  }

  // 절차 그라데이션 → PMREM 환경맵
  function makeEnvMap(renderer) {
    const w = 16, h = 64, data = new Uint8Array(w * h * 4);
    const top = [88, 122, 172], hor = [150, 165, 188], bot = [112, 112, 126];
    const lerp = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
    for (let y = 0; y < h; y++) {
      const t = y / (h - 1);
      const c = t < 0.5 ? lerp(top, hor, t / 0.5) : lerp(hor, bot, (t - 0.5) / 0.5);
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    tex.mapping = THREE.EquirectangularReflectionMapping; tex.needsUpdate = true;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const env = pmrem.fromEquirectangular(tex).texture;
    tex.dispose(); pmrem.dispose();
    return env;
  }

  function buildMap(scene) {
    const C = CFG.colors;
    // 잔디 바닥(굴곡 지형 + 버텍스 컬러)
    const g = new THREE.PlaneGeometry(CFG.ground.w, CFG.ground.h, 120, 74);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, colA = new THREE.Color(C.grassA), colB = new THREE.Color(C.grassB);
    const rock = new THREE.Color(0x8a8f98), path = new THREE.Color(C.road), grass = new THREE.Color(C.snowGrass);
    const T = CFG.terrain;
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = W.heightAt(x, z);
      pos.setY(i, h + (Math.random() * 0.05 - 0.025));
      let c = colA.clone().lerp(colB, Math.random()); // 눈
      // 언덕 눈밭에 드문드문 드러난 마른 풀
      if (h > T.plateau - 0.3 && Math.random() < 0.12) c.lerp(grass, 0.4 + Math.random() * 0.3);
      // 골짜기(길)=다져진 눈/흙길
      const valK = Math.min(1, Math.max(0, (T.plateau - h) / (T.plateau - T.valley)));
      if (valK > 0) c.lerp(path, valK * 0.8);
      // 봉우리=바위
      const rockK = Math.min(1, Math.max(0, (h - 2.2) / 2.5));
      if (rockK > 0) c.lerp(rock, rockK * 0.7);
      colors.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.9, metalness: 0.02,
    }));
    ground.receiveShadow = true;
    scene.add(ground);

    // 길(양쪽 미러) — 지형에 드레이프
    for (let side = 0; side < 2; side++) {
      const pts = CFG.path.map(p => [W.mx(side, p[0]), p[1]]);
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
        const len = Math.hypot(x2 - x1, z2 - z1) + 2.4;
        // 세그먼트를 잘게 쪼개 지형을 따라 깔기
        const segs = Math.max(1, Math.round(len / 2.5));
        for (let k = 0; k < segs; k++) {
          const f0 = k / segs, f1 = (k + 1) / segs;
          const mxp = x1 + (x2 - x1) * (f0 + f1) / 2, mzp = z1 + (z2 - z1) * (f0 + f1) / 2;
          const slen = len / segs + 0.3;
          const road = new THREE.Mesh(new THREE.BoxGeometry(slen, 0.18, 2.4), mat(C.road));
          road.position.set(mxp, W.heightAt(mxp, mzp) + 0.09, mzp);
          road.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
          road.receiveShadow = true;
          scene.add(road);
        }
      }
      // 스폰 게이트(통나무 룬 기둥)
      const gx = W.mx(side, CFG.path[0][0]), gz = CFG.path[0][1];
      const gy = W.heightAt(gx, gz);
      const pillarG = new THREE.CylinderGeometry(0.45, 0.5, 4.2, 8);
      [-1.8, 1.8].forEach(dz => {
        const p = new THREE.Mesh(pillarG, mat(0x6e4b2a));
        p.position.set(gx, gy + 2.1, gz + dz); p.castShadow = true; scene.add(p);
        const skull = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 7), mat(0xe8e2d2));
        skull.position.set(gx, gy + 4.4, gz + dz); scene.add(skull);
      });
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 5.2), mat(0x5a3f22));
      lintel.position.set(gx, gy + 4.7, gz); lintel.castShadow = true; scene.add(lintel);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.25, 5.4), mat(0xd6e0ec));
      cap.position.set(gx, gy + 5.1, gz); scene.add(cap); // 눈
    }

    // 중앙 캐슬(수정탑)
    const castle = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 1.4, 8), mat(0x6b7682));
    base.position.y = 0.7; base.castShadow = true; castle.add(base);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.2, 3.6, 8), mat(0x8a95a2));
    tower.position.y = 3.1; tower.castShadow = true; castle.add(tower);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.6),
      new THREE.MeshStandardMaterial({ color: 0x7fd4ff, emissive: 0x2a7fbf, emissiveIntensity: 1.4, metalness: 0.3, roughness: 0.15 }));
    crystal.position.y = 6.4; castle.add(crystal);
    W.crystal = crystal;
    castle.position.set(0, 0, 0);
    scene.add(castle);

    // ---- 눈 덮인 침엽수 ----
    const trunkG = new THREE.CylinderGeometry(0.18, 0.28, 1.0, 6);
    const tierG = new THREE.ConeGeometry(1.0, 1.4, 8);
    function snowyPine(x, z, y) {
      const t = new THREE.Group();
      const trunk = new THREE.Mesh(trunkG, mat(0x5a3f28)); trunk.position.y = 0.5; trunk.castShadow = true; t.add(trunk);
      for (let k = 0; k < 3; k++) {
        const tier = new THREE.Mesh(tierG, mat(0x2c5a36));
        tier.position.y = 1.1 + k * 0.85; tier.scale.setScalar(1 - k * 0.22); tier.castShadow = true; t.add(tier);
        const snow = new THREE.Mesh(tierG, mat(0xd6e0ec));
        snow.position.y = 1.32 + k * 0.85; snow.scale.set((1 - k * 0.22) * 0.92, 0.45, (1 - k * 0.22) * 0.92); t.add(snow);
      }
      t.position.set(x, y, z); t.scale.setScalar(0.7 + Math.random() * 0.8); scene.add(t);
    }

    // ---- 통나무 롱하우스 ----
    function longhouse(x, z, y, rot) {
      const h = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.0, 3.0), mat(0x6e4b2a));
      body.position.y = 1.0; body.castShadow = true; h.add(body);
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.001, 2.1, 3.4, 4, 1).rotateY(Math.PI / 4), mat(0x4a3320));
      roof.scale.x = 2.2 / 2.1; roof.position.y = 2.9; roof.castShadow = true; h.add(roof);
      const snow = new THREE.Mesh(new THREE.CylinderGeometry(0.001, 2.0, 3.2, 4, 1).rotateY(Math.PI / 4), mat(0xd6e0ec));
      snow.scale.set(2.1 / 2.0, 0.5, 1); snow.position.y = 3.5; h.add(snow);
      h.position.set(x, y, z); h.rotation.y = rot; h.scale.setScalar(0.9 + Math.random() * 0.4);
      scene.add(h);
    }

    // ---- 화톳불(점멸) ----
    W.fires = [];
    function brazier(x, z, y) {
      const g = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.4, 6), mat(0x4a3320));
      post.position.y = 0.7; post.castShadow = true; g.add(post);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.3, 0.4, 8), mat(0x3a3a40));
      bowl.position.y = 1.5; g.add(bowl);
      const fire = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.9, 7),
        new THREE.MeshBasicMaterial({ color: 0xff8c1a }));
      fire.position.y = 2.0; g.add(fire);
      const light = new THREE.PointLight(0xff9a30, 1.2, 12); light.position.set(0, 2.0, 0); g.add(light);
      g.position.set(x, y, z); scene.add(g);
      W.fires.push({ fire, light, p: Math.random() * 6 });
    }

    // ---- 설산 배경 ----
    const mtnG = new THREE.ConeGeometry(1, 1.6, 5);
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2;
      const m = new THREE.Mesh(mtnG, mat(0xccd8e6));
      const R = 60 + Math.random() * 25;
      m.position.set(Math.cos(ang) * R, -6, Math.sin(ang) * R);
      m.scale.set(18 + Math.random() * 12, 24 + Math.random() * 16, 18 + Math.random() * 12);
      scene.add(m);
    }

    // 배치: 가장자리에 침엽수 + 모서리 롱하우스 + 게이트/캐슬 옆 화톳불
    for (let i = 0; i < 48; i++) {
      const x = (Math.random() - 0.5) * (CFG.ground.w - 2);
      const z = (Math.random() < 0.5 ? -1 : 1) * (12.5 + Math.random() * 9);
      snowyPine(x, z, W.heightAt(x, z));
    }
    [[-26, -17], [26, -17], [-26, 17], [26, 17], [0, -19], [0, 19], [-14, -18], [14, 18]].forEach(([x, z]) =>
      longhouse(x, z, W.heightAt(x, z), Math.atan2(-z, -x) + Math.PI / 2));
    for (let side = 0; side < 2; side++) {
      const gx = W.mx(side, CFG.path[0][0]), gz = CFG.path[0][1];
      brazier(gx + W.mx(side, 2.6), gz - 1, W.heightAt(gx, gz));
      brazier(W.mx(side, -9), 11, W.heightAt(W.mx(side, -9), 11));
      brazier(W.mx(side, -9), -11, W.heightAt(W.mx(side, -9), -11));
    }
  }

  W.update = function (dt, t) {
    if (W.crystal) { W.crystal.rotation.y += dt * 0.8; W.crystal.position.y = 6.4 + Math.sin(t * 1.5) * 0.18; }
    if (W.fires) for (const f of W.fires) {
      const k = 0.8 + Math.sin(t * 12 + f.p) * 0.15 + Math.sin(t * 27 + f.p) * 0.08;
      f.fire.scale.set(0.9 + (k - 0.9) * 0.5, k, 0.9 + (k - 0.9) * 0.5);
      f.light.intensity = 1.0 + (k - 0.9) * 2;
    }
  };

  // 경로 웨이포인트(미러 적용) 반환
  W.pathFor = function (side) {
    return CFG.path.map(p => new THREE.Vector3(W.mx(side, p[0]), 0, p[1]));
  };

  return W;
})();
