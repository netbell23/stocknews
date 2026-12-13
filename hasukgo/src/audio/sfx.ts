/**
 * 소리를 코드로 짓는다.
 *
 * 이 저장소는 그림을 파일로 받지 않고 SVG 로 그린다. 소리도 같은 규칙을
 * 따른다 — 남의 게임에서 따온 효과음을 쓰지 않고, 받아올 파일도 두지 않는다.
 * 전부 Web Audio 로 그 자리에서 합성하므로 용량이 0 이고, 저작권이 얽힐
 * 여지가 없고, 소리의 성질을 숫자로 조절할 수 있다.
 *
 * 화투 소리의 뼈대는 둘이다.
 *   ① 딱 — 두꺼운 패가 상에 부딪는 소리. 짧은 잡음 + 낮은 공명 한 점.
 *   ② 스윽 — 패가 쓸려 나가는 소리. 잡음을 필터로 훑어 올린다.
 * 나머지(쪽·따닥·고·승리)는 이 둘 위에 맑은 음 몇 개를 얹은 것이다.
 *
 * 브라우저는 사용자가 한 번 건드리기 전에는 소리를 못 내게 막는다.
 * 그래서 AudioContext 는 미리 만들지 않고 첫 입력에 깨운다(`unlock`).
 */

export type SfxName =
  | 'tap' // 단추
  | 'deal' // 패 나눠주기
  | 'play' // 손에서 낸 패가 바닥에 닿는다
  | 'flip' // 더미에서 뒤집는다
  | 'take' // 먹은 패가 더미로 쓸려간다
  | 'bonus' // 보너스패
  | 'steal' // 상납
  | 'jjok' // 쪽
  | 'ttadak' // 따닥
  | 'sseul' // 쓸
  | 'ppeok' // 뻑
  | 'bomb' // 폭탄
  | 'shake' // 흔들기
  | 'go' // 고
  | 'stop' // 스톱
  | 'win'
  | 'lose';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let volume = 0.7;
/** 잡음은 만들 때마다 새로 뽑으면 아까우므로 한 번 만들어 돌려 쓴다 */
let noise: AudioBuffer | null = null;

function ac(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    return ctx;
  } catch {
    // 오디오가 막힌 환경(자동재생 정책·권한 없음)에서도 게임은 굴러가야 한다
    return null;
  }
}

/** 첫 입력에 소리를 깨운다. 건드리기 전에는 어떤 브라우저도 소리를 안 낸다. */
export function unlockAudio(): void {
  const c = ac();
  if (c && c.state === 'suspended') void c.resume().catch(() => {});
}

export function setSfxVolume(v: number): void {
  volume = Math.max(0, Math.min(1, v));
  if (master) master.gain.value = volume;
}

export function sfxEnabled(): boolean {
  return volume > 0;
}

/** 필터에 물릴 흰 잡음 한 토막 (1초면 어떤 효과음에도 넉넉하다) */
function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise) return noise;
  const buf = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noise = buf;
  return buf;
}

interface NoiseOpts {
  /** 길이(초) */
  dur: number;
  /** 시작 세기 */
  gain: number;
  /** 필터 종류와 시작/끝 주파수 — 끝이 다르면 훑고 지나간다 */
  type?: BiquadFilterType;
  from: number;
  to?: number;
  q?: number;
  /** 언제 시작할지 (초, 지금부터) */
  at?: number;
}

/** 잡음 한 겹 — 부딪는 소리와 쓸리는 소리의 재료 */
function burst(c: AudioContext, o: NoiseOpts): void {
  const t = c.currentTime + (o.at ?? 0);
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;

  const f = c.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.from, t);
  if (o.to !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(40, o.to), t + o.dur);
  f.Q.value = o.q ?? 1;

  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(o.gain, t + Math.min(0.006, o.dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);

  src.connect(f).connect(g).connect(master!);
  src.start(t);
  src.stop(t + o.dur + 0.02);
}

interface ToneOpts {
  freq: number;
  dur: number;
  gain: number;
  type?: OscillatorType;
  at?: number;
  /** 끝 주파수 — 다르면 미끄러진다 */
  to?: number;
}

/** 맑은 음 하나 */
function tone(c: AudioContext, o: ToneOpts): void {
  const t = c.currentTime + (o.at ?? 0);
  const osc = c.createOscillator();
  osc.type = o.type ?? 'triangle';
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.to !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + o.dur);

  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(o.gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);

  osc.connect(g).connect(master!);
  osc.start(t);
  osc.stop(t + o.dur + 0.02);
}

/** 패가 상에 부딪는 "딱" — 세기로 손끝 힘을 준다 */
function slap(c: AudioContext, strength = 1, at = 0): void {
  burst(c, { dur: 0.045 * strength, gain: 0.5 * strength, from: 2600, to: 900, q: 0.7, at });
  // 상판이 울리는 낮은 한 점. 이게 없으면 종이 부스럭거리는 소리로 들린다
  tone(c, { freq: 190, to: 110, dur: 0.075 * strength, gain: 0.32 * strength, type: 'sine', at });
}

/** 국악 음계(평조)에서 고른 음들 — 서양 장음계보다 이 판에 어울린다 */
const SCALE = [392, 440, 523.25, 587.33, 659.25, 784];

const RECIPES: Record<SfxName, (c: AudioContext) => void> = {
  tap: (c) => {
    tone(c, { freq: 660, dur: 0.05, gain: 0.16, type: 'sine' });
  },
  deal: (c) => {
    // 여러 장이 촤르륵 — 같은 딱을 촘촘히 어긋나게 깐다
    for (let i = 0; i < 6; i++) slap(c, 0.5, i * 0.055 + Math.random() * 0.012);
  },
  play: (c) => slap(c, 1),
  flip: (c) => {
    // 뒤집을 때는 스치는 소리가 먼저, 닿는 소리가 나중
    burst(c, { dur: 0.1, gain: 0.2, from: 800, to: 3200, q: 0.6 });
    slap(c, 0.8, 0.1);
  },
  take: (c) => {
    // 쓸려 들어가는 소리. 위로 훑으면 "가져간다"로 들린다
    burst(c, { dur: 0.2, gain: 0.22, from: 600, to: 2600, q: 0.8 });
  },
  bonus: (c) => {
    tone(c, { freq: SCALE[2], dur: 0.1, gain: 0.18 });
    tone(c, { freq: SCALE[4], dur: 0.16, gain: 0.16, at: 0.07 });
  },
  steal: (c) => {
    // 한 장 빼앗김 — 아래로 미끄러진다
    tone(c, { freq: 520, to: 300, dur: 0.18, gain: 0.2, type: 'sawtooth' });
  },
  jjok: (c) => {
    slap(c, 0.9);
    tone(c, { freq: SCALE[3], dur: 0.14, gain: 0.2, at: 0.04 });
    tone(c, { freq: SCALE[5], dur: 0.22, gain: 0.18, at: 0.1 });
  },
  ttadak: (c) => {
    slap(c, 0.8);
    slap(c, 0.9, 0.09);
    tone(c, { freq: SCALE[4], dur: 0.2, gain: 0.2, at: 0.16 });
  },
  sseul: (c) => {
    // 바닥을 싹 쓸었다 — 길게 훑고 맑은 음 셋
    burst(c, { dur: 0.34, gain: 0.26, from: 500, to: 3600, q: 0.7 });
    [2, 4, 5].forEach((n, i) => tone(c, { freq: SCALE[n], dur: 0.26, gain: 0.17, at: 0.12 + i * 0.07 }));
  },
  ppeok: (c) => {
    // 막혔다 — 둔탁하게 낮은 쪽으로
    slap(c, 1.1);
    tone(c, { freq: 230, to: 90, dur: 0.3, gain: 0.26, type: 'square', at: 0.03 });
  },
  bomb: (c) => {
    burst(c, { dur: 0.3, gain: 0.5, type: 'lowpass', from: 900, to: 90, q: 0.8 });
    tone(c, { freq: 150, to: 45, dur: 0.34, gain: 0.34, type: 'sine' });
  },
  shake: (c) => {
    for (let i = 0; i < 3; i++) slap(c, 0.85, i * 0.075);
    tone(c, { freq: SCALE[1], dur: 0.3, gain: 0.18, at: 0.2 });
  },
  go: (c) => {
    // 한 바퀴 더 — 올라간다
    tone(c, { freq: SCALE[1], dur: 0.14, gain: 0.22 });
    tone(c, { freq: SCALE[3], dur: 0.14, gain: 0.22, at: 0.1 });
    tone(c, { freq: SCALE[5], dur: 0.3, gain: 0.24, at: 0.2 });
  },
  stop: (c) => {
    // 접는다 — 내려놓는다
    tone(c, { freq: SCALE[4], dur: 0.14, gain: 0.22 });
    tone(c, { freq: SCALE[1], dur: 0.34, gain: 0.24, at: 0.11 });
    slap(c, 0.7, 0.11);
  },
  win: (c) => {
    [0, 2, 4, 5].forEach((n, i) =>
      tone(c, { freq: SCALE[n], dur: 0.42, gain: 0.22, at: i * 0.1, type: 'triangle' }),
    );
  },
  lose: (c) => {
    [5, 3, 1].forEach((n, i) =>
      tone(c, { freq: SCALE[n] / 2, dur: 0.45, gain: 0.2, at: i * 0.13, type: 'sine' }),
    );
  },
};

/**
 * 소리 하나를 낸다.
 *
 * 소리가 안 나는 것이 게임이 멈추는 것보다 낫다 — 어떤 이유로 실패해도
 * 조용히 넘어간다. 소리는 거들 뿐이라 없어도 판은 돌아야 한다.
 */
export function playSfx(name: SfxName): void {
  if (volume <= 0) return;
  const c = ac();
  if (!c || !master) return;
  if (c.state === 'suspended') {
    void c.resume().catch(() => {});
    return;
  }
  try {
    RECIPES[name](c);
  } catch {
    /* 소리 하나 못 낸 것으로 판을 멈추지 않는다 */
  }
}

/** 시험용 — 이 이름으로 소리를 낼 수 있는지 (테스트가 표를 훑는다) */
export const SFX_NAMES = Object.keys(RECIPES) as SfxName[];
