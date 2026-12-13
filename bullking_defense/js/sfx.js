// ===== 사운드: Web Audio 합성 효과음 + 가벼운 BGM (M 음소거) =====
window.SFX = (function () {
  const S = { muted: false };
  let ctx = null, master = null, bgmGain = null, bgmTimer = null;

  S.ensure = function () {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    bgmGain = ctx.createGain(); bgmGain.gain.value = 0.10; bgmGain.connect(master);
  };
  S.toggleMute = function () {
    S.muted = !S.muted;
    if (master) master.gain.value = S.muted ? 0 : 0.5;
    return S.muted;
  };

  function tone(freq, dur, type, vol, slide) {
    if (!ctx || S.muted) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), ctx.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.15, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g); g.connect(master);
    o.start(); o.stop(ctx.currentTime + dur + 0.02);
  }
  function noise(dur, vol, freq) {
    if (!ctx || S.muted) return;
    const n = ctx.sampleRate * dur, buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 900;
    const g = ctx.createGain(); g.gain.value = vol || 0.2;
    src.connect(f); f.connect(g); g.connect(master); src.start();
  }

  let clinkAlt = 0;
  S.clink = () => { clinkAlt ^= 1; tone(clinkAlt ? 1320 : 1560, 0.09, 'square', 0.10, 600); tone(2640, 0.05, 'sine', 0.06); };
  S.summon = () => { tone(440, 0.12, 'triangle', 0.18); tone(660, 0.16, 'triangle', 0.14); };
  S.rare = (r) => { [523, 659, 784, 1047].slice(0, r + 1).forEach((f, i) => setTimeout(() => tone(f * (1 + r * 0.1), 0.18, 'triangle', 0.2), i * 70)); };
  S.merge = () => { tone(523, 0.1, 'triangle', 0.18, 300); setTimeout(() => tone(784, 0.16, 'triangle', 0.18, 300), 80); };
  S.boom = () => { noise(0.35, 0.3, 600); tone(90, 0.3, 'sine', 0.25, -40); };
  S.hit = () => { noise(0.15, 0.25, 400); tone(120, 0.18, 'sawtooth', 0.18, -60); };
  S.leak = () => { tone(220, 0.3, 'sawtooth', 0.22, -120); };
  S.invincible = () => { [392, 523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'square', 0.16), i * 110)); noise(0.5, 0.15, 2000); };
  S.waveStart = () => { tone(330, 0.2, 'sawtooth', 0.15); setTimeout(() => tone(440, 0.25, 'sawtooth', 0.15), 150); };
  S.win = () => { [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'triangle', 0.2), i * 150)); };
  S.lose = () => { [392, 330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.45, 'sawtooth', 0.18), i * 200)); };

  // 미니멀 판타지 BGM 루프(아르페지오)
  const SCALE = [220, 262, 330, 392, 440, 523, 659];
  let step = 0;
  S.startBGM = function () {
    if (bgmTimer) return;
    bgmTimer = setInterval(() => {
      if (!ctx || S.muted) return;
      const f = SCALE[[0, 2, 4, 6, 4, 2][step % 6]] * (step % 24 < 12 ? 1 : 1.122);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.5, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
      o.connect(g); g.connect(bgmGain); o.start(); o.stop(ctx.currentTime + 0.55);
      step++;
    }, 280);
  };
  S.stopBGM = function () { clearInterval(bgmTimer); bgmTimer = null; };

  return S;
})();
