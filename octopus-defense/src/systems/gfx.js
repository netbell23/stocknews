// =============================================================================
// gfx.js — 디즈니/픽사풍 부드러운 입체 셰이딩 헬퍼.
// Phaser Graphics 는 방사형 그라데이션이 없어서, 색을 보간한 동심 타원을
// 여러 겹 쌓아 매끈한 구체(오브) 음영을 만든다. 광원은 좌상단 가정.
// =============================================================================

export function lerpColor(a, b, t) {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (
    ((Math.round(ar + (br - ar) * t) << 16) |
      (Math.round(ag + (bg - ag) * t) << 8) |
      Math.round(ab + (bb - ab) * t)) >>> 0
  );
}

export function lighten(hex, amt) {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  return ((Math.round(r + (255 - r) * amt) << 16) | (Math.round(g + (255 - g) * amt) << 8) | Math.round(b + (255 - b) * amt)) >>> 0;
}

export function darken(hex, amt) {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  const m = 1 - amt;
  return ((Math.round(r * m) << 16) | (Math.round(g * m) << 8) | Math.round(b * m)) >>> 0;
}

// 부드러운 구체(타원) 셰이딩. dark(가장자리) → light(좌상단 하이라이트).
export function gradOrb(g, x, y, rx, ry, light, dark, alpha = 1, opts = {}) {
  const steps = opts.steps ?? 11;
  const lx = opts.lx ?? -0.32;
  const ly = opts.ly ?? -0.42;
  const shrink = opts.shrink ?? 0.84;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1); // 0 = 바깥(어둠), 1 = 안쪽(밝음)
    const col = lerpColor(dark, light, t);
    const cx = x + lx * rx * t;
    const cy = y + ly * ry * t;
    g.fillStyle(col, alpha);
    g.fillEllipse(cx, cy, rx * 2 * (1 - t * shrink), ry * 2 * (1 - t * shrink));
  }
}

// 큰 디즈니풍 눈: 흰자 + 그라데이션 홍채 + 동공 + 캐치라이트.
export function drawCuteEye(g, ex, ey, size, irisColor, lookX = 0, lookY = 0, alpha = 1) {
  // 흰자
  g.fillStyle(0xffffff, alpha);
  g.fillEllipse(ex, ey, size * 1.05, size * 1.3);
  // 윗부분 옅은 음영(접지감)
  g.fillStyle(0xdfe8f2, 0.5 * alpha);
  g.fillEllipse(ex, ey - size * 0.45, size * 0.95, size * 0.4);
  // 홍채 (그라데이션 구체)
  const ix = ex + lookX, iy = ey + lookY + size * 0.08;
  gradOrb(g, ix, iy, size * 0.55, size * 0.55, lighten(irisColor, 0.45), darken(irisColor, 0.45), alpha, { steps: 8, shrink: 0.9 });
  // 동공
  g.fillStyle(0x0a0a12, alpha);
  g.fillCircle(ix, iy, size * 0.3);
  // 캐치라이트(반짝)
  g.fillStyle(0xffffff, 0.95 * alpha);
  g.fillCircle(ix - size * 0.2, iy - size * 0.22, size * 0.14);
  g.fillStyle(0xffffff, 0.6 * alpha);
  g.fillCircle(ix + size * 0.14, iy + size * 0.16, size * 0.07);
}
