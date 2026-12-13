/**
 * core/ Kotlin 로직의 JS 미러.
 *
 * 목적은 **HUD 디자인 제약을 눈으로 검증**하는 것이다 (3줄·20자·3초 유지·빈 화면 기본·서열 선점).
 * 파이프라인 정확성은 Kotlin 단위 테스트가 담당한다.
 *
 * ⚠️ 로직이 두 곳에 존재한다. 정책 상수를 바꾸면 반드시 양쪽을 함께 고칠 것.
 *    (core/hud/HudPolicy.kt, core/keyword/KeywordWindow.kt,
 *     core/glossary/*, core/mention/*, core/transcript/*)
 */

export const MAX_LINES = 3;
export const MAX_LINE_WIDTH = 20.0;
export const MIN_HOLD_MS = 3000;

/** HudPriority.kt 미러. 값이 클수록 위 서열이며, 최소 유지 시간을 무시하고 선점한다. */
export const PRIORITY = { KEYWORD: 0, GLOSSARY: 1, MENTION: 2 };
export const PRIORITY_NAME = ['키워드', '용어', '호명'];

const WIDE_RANGES = [
  [0x1100, 0x11ff], [0x3000, 0x303f], [0x3130, 0x318f],
  [0x4e00, 0x9fff], [0xac00, 0xd7a3], [0xff00, 0xffef],
];

const isWide = (ch) => {
  const c = ch.codePointAt(0);
  return WIDE_RANGES.some(([lo, hi]) => c >= lo && c <= hi);
};

export const width = (s) => [...s].reduce((w, ch) => w + (isWide(ch) ? 1.0 : 0.5), 0);

export function truncate(s, max = MAX_LINE_WIDTH) {
  if (width(s) <= max) return s;
  const budget = max - width('…');
  let out = '', used = 0;
  for (const ch of s) {
    const w = isWide(ch) ? 1.0 : 0.5;
    if (used + w > budget) break;
    out += ch;
    used += w;
  }
  return out + '…';
}

// --- 키워드 추출 (KeywordExtractor.kt 미러) ---------------------------------

const JOSA = [
  '에서는', '에게서', '으로써', '으로서', '이라고', '에서도', '부터는', '까지는',
  '에게는', '한테는', '으로는', '이라는', '라는', '에서', '에게', '한테', '부터',
  '까지', '으로', '라고', '처럼', '보다', '마다', '조차', '밖에', '대로', '만큼',
  '이나', '든지', '이란', '은', '는', '이', '가', '을', '를', '의', '도', '만',
  '와', '과', '로', '에',
];

/** 2자 활용형. `다`/`요` 규칙이 3자 이상만 잡으므로 여기서 명시적으로 거른다. */
const SHORT_VERBS = new Set([
  '했다', '한다', '된다', '이다', '있다', '없다', '같다', '맞다', '본다',
  '싶다', '좋다', '크다', '적다', '많다', '낸다', '든다', '준다', '온다',
  // `야`로 끝나는 활용형. "분야" 같은 진짜 명사를 죽이지 않으려고 규칙 대신 열거한다.
  '봐야', '해야', '돼야', '가야', '와야', '써야', '놔야', '받아야', '넣어야',
  // 관형형에서 어미를 뗀 뒤 남는 용언 어간. "줄이는" -> "줄이" 처럼 새어 나온다.
  '줄이', '늘이', '보이', '쓰이', '놓이', '모이', '쌓이', '만드', '이루',
  '지키', '다루', '거치', '미치', '나누', '옮기', '맡기', '남기', '바꾸',
]);

const STOPWORDS = new Set([
  '다음', '이번', '지난', '오늘', '내일', '어제', '먼저', '나중', '당시',
  '가진', '있는', '없는', '하는', '되는', '많은', '다른', '새로운', '필요한',
  '그래서', '그러니까', '그니까', '그런데', '하지만', '그리고', '그러면', '그럼',
  '이제', '약간', '진짜', '정말', '되게', '너무', '아주', '조금', '이거', '그거',
  '저거', '이것', '그것', '저것', '여기', '거기', '저기', '이런', '그런', '저런',
  '우리', '저희', '제가', '내가', '너가', '네가', '다들', '모두', '각자',
  '때문', '경우', '정도', '관련', '대해', '통해', '위해', '따라', '대한',
  '생각', '얘기', '이야기', '말씀', '부분', '가지', '하나', '사실', '일단',
  '그냥', '혹시', '아마', '역시', '물론', '만약', '예를', '같은', '같이',
]);

const SPLIT = /[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9]+/;

/** 첫 매칭(가장 긴 조사)에서 판단을 끝낸다. 재시도하면 "명으로" → "명으" 같은 쓰레기가 생긴다. */
function stripJosa(token) {
  for (const j of JOSA) {
    if (token.length <= j.length || !token.endsWith(j)) continue;
    const stem = token.slice(0, -j.length);
    if (stem.length >= 2) return stem;   // 정상
    if (j.length >= 2) return '';        // "명으로"의 "명" — 단위명사, 버린다
    return token;                        // "회의"의 "의" — 조사가 아니었다
  }
  return token;
}

/** 용언 활용형 걸러내기. 요구사항은 "핵심 명사"인데 서술어가 HUD를 잡아먹는다. */
const looksVerbal = (t) =>
  SHORT_VERBS.has(t) || (t.length >= 3 && (t.endsWith('다') || t.endsWith('요')));

export function extract(text) {
  return text
    .split(SPLIT)
    .filter(Boolean)
    .map(stripJosa)
    .filter((t) =>
      t.length >= 2 && !STOPWORDS.has(t) && !/^\d+$/.test(t) &&
      !looksVerbal(t) && /[가-힣a-zA-Z]/.test(t));
}

// --- 집계 창 (KeywordWindow.kt 미러) ----------------------------------------

export class KeywordWindow {
  constructor({ windowMs = 5000, halfLifeMs = 2500, repeatSuppressMs = 15000 } = {}) {
    Object.assign(this, { windowMs, halfLifeMs, repeatSuppressMs });
    this.segments = new Map();
    this.shownAt = new Map();
  }

  updateSegment(id, keywords, now) {
    this.segments.set(id, { keywords, updatedAt: now });
    this.prune(now);
  }

  top(n, now) {
    this.prune(now);
    const scores = new Map();
    for (const seg of this.segments.values()) {
      const decay = Math.pow(0.5, Math.max(0, now - seg.updatedAt) / this.halfLifeMs);
      for (const term of new Set(seg.keywords)) {
        scores.set(term, (scores.get(term) ?? 0) + decay);
      }
    }
    return [...scores.entries()]
      .filter(([term]) => !(now - (this.shownAt.get(term) ?? -Infinity) < this.repeatSuppressMs))
      .sort((a, b) => (b[1] + b[0].length * 0.01) - (a[1] + a[0].length * 0.01) || a[0].localeCompare(b[0]))
      .slice(0, n)
      .map(([term]) => term);
  }

  markShown(keywords, now) { keywords.forEach((k) => this.shownAt.set(k, now)); }

  reset() { this.segments.clear(); this.shownAt.clear(); }

  prune(now) {
    for (const [id, seg] of this.segments) {
      if (now - seg.updatedAt > this.windowMs) this.segments.delete(id);
    }
    for (const [term, t] of this.shownAt) {
      if (now - t > this.repeatSuppressMs) this.shownAt.delete(term);
    }
  }
}

// --- 용어집 (Glossary.kt / GlossaryMatcher.kt 미러) --------------------------

const normalize = (s) => s.toLowerCase().replace(/[^0-9a-z가-힣]/g, '');

export class Glossary {
  /** entries: [{ term, definition, aliases? }] */
  constructor(entries = []) {
    this.entries = entries;
    this.index = new Map();
    for (const e of entries) {
      for (const surface of [e.term, ...(e.aliases ?? [])]) {
        const key = normalize(surface);
        if (key && !this.index.has(key)) this.index.set(key, e); // 먼저 등록된 항목이 이긴다
      }
    }
  }
  get size() { return this.entries.length; }
  lookup(surface) { return this.index.get(normalize(surface)) ?? null; }
}

export class GlossaryMatcher {
  constructor(glossary, { repeatSuppressMs = 10 * 60 * 1000, maxNgram = 3 } = {}) {
    Object.assign(this, { glossary, repeatSuppressMs, maxNgram });
    this.shownAt = new Map();
  }

  match(text, now) {
    if (this.glossary.size === 0) return null;
    const tokens = text.split(SPLIT).filter(Boolean);
    if (!tokens.length) return null;

    // 긴 표현이 짧은 표현보다 구체적이므로 n-gram을 먼저 본다.
    for (let n = this.maxNgram; n >= 1; n--) {
      for (let i = 0; i + n <= tokens.length; i++) {
        const group = tokens.slice(i, i + n);
        let hit = this.glossary.lookup(group.join(' '));
        if (!hit) {
          // 마지막 어절의 조사를 떼고 한 번 더. "번 레이트를" 같은 형태를 놓치면
          // 여러 어절 용어는 사실상 안 잡힌다.
          const last = stripJosa(group[group.length - 1]);
          hit = this.glossary.lookup([...group.slice(0, -1), last].join(' '));
        }
        if (hit && !this.suppressed(hit, now)) return hit;
      }
    }
    return null;
  }

  markShown(entry, now) { this.shownAt.set(entry.term, now); }
  reset() { this.shownAt.clear(); }
  suppressed(entry, now) {
    const t = this.shownAt.get(entry.term);
    return t !== undefined && now - t < this.repeatSuppressMs;
  }
}

// --- 호명 감지 (MentionDetector.kt 미러) ------------------------------------

const FUZZY_MIN_LENGTH = 3;

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = curr;
  }
  return prev[b.length];
}

export class MentionDetector {
  constructor({ names = [], titles = [] } = {}, { cooldownMs = 20000 } = {}) {
    Object.assign(this, { names, titles, cooldownMs });
    this.lastFiredAt = null;
  }

  detect(text, now) {
    if (!this.names.length && !this.titles.length) return null;
    if (this.lastFiredAt !== null && now - this.lastFiredAt < this.cooldownMs) return null;

    const tokens = text.split(SPLIT).filter(Boolean);
    if (!tokens.length) return null;

    // 이름이 직책보다 근거가 강하므로 먼저 본다.
    for (const name of this.names) {
      if (tokens.some((t) => this.matches(t, name, name.length >= FUZZY_MIN_LENGTH))) return name;
    }
    // 직책은 오탐이 잦아 접두 일치만 허용한다.
    for (const title of this.titles) {
      if (tokens.some((t) => this.matches(t, title, false))) return title;
    }
    return null;
  }

  markFired(now) { this.lastFiredAt = now; }
  reset() { this.lastFiredAt = null; }

  matches(token, target, allowFuzzy) {
    if (token.startsWith(target)) return true;
    if (!allowFuzzy) return false;
    const head = token.slice(0, target.length);
    return head.length === target.length && editDistance(head, target) <= 1;
  }
}

// --- 직전 15초 버퍼 (RecentTranscript.kt 미러) -------------------------------

export class RecentTranscript {
  constructor({ windowMs = 15000 } = {}) {
    this.windowMs = windowMs;
    this.utterances = [];
  }

  addFinal(text, now) {
    if (!text.trim()) return;
    this.utterances.push({ text, atMs: now });
    this.prune(now);
  }

  summarize(now, maxItems = 2) {
    this.prune(now);
    const counts = new Map(), lastSeen = new Map();
    for (const u of this.utterances) {
      for (const term of new Set(extract(u.text))) {
        counts.set(term, (counts.get(term) ?? 0) + 1);
        lastSeen.set(term, u.atMs);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || (lastSeen.get(b[0]) ?? 0) - (lastSeen.get(a[0]) ?? 0))
      .slice(0, maxItems)
      .map(([t]) => t);
  }

  reset() { this.utterances = []; }
  prune(now) {
    this.utterances = this.utterances.filter((u) => now - u.atMs <= this.windowMs);
  }
}

// --- HUD 정책 (HudPolicy.kt 미러) -------------------------------------------

export class HudPolicy {
  constructor({ maxLines = MAX_LINES, minHoldMs = MIN_HOLD_MS } = {}) {
    Object.assign(this, { maxLines, minHoldMs });
    this.currentFrame = null;
    this.currentPriority = PRIORITY.KEYWORD;
    this.shownAtMs = 0;
    this.expiresAtMs = 0;
  }

  requestKeywords(keywords, now) {
    const lines = keywords.filter((k) => k.trim()).slice(0, this.maxLines).map((k) => truncate(k));
    return lines.length === 0 ? this.requestClear(now) : this.request(lines, PRIORITY.KEYWORD, now);
  }

  request(lines, priority, now, ttlMs = this.minHoldMs) {
    const safe = lines.slice(0, this.maxLines).map((l) => truncate(l));

    if (!this.currentFrame) return this.showFrame(safe, priority, now, ttlMs);
    if (this.currentFrame.join(' ') === safe.join(' ') && priority === this.currentPriority) {
      return { type: 'NoChange' };
    }

    const allowed =
      priority > this.currentPriority ? true                            // 위 서열은 선점
      : priority === this.currentPriority ? this.holdSatisfied(now)     // 같은 서열은 유지 시간
      : this.holdSatisfied(now) && this.expired(now);                   // 아래 서열은 수명까지 대기

    return allowed ? this.showFrame(safe, priority, now, ttlMs) : { type: 'NoChange' };
  }

  requestClear(now) {
    if (!this.currentFrame) return { type: 'NoChange' };
    // 수명이 남은 프레임(호명 요약 등)을 키워드 고갈 때문에 지워선 안 된다.
    if (!this.holdSatisfied(now) || !this.expired(now)) return { type: 'NoChange' };
    return this.clearFrame(now);
  }

  forceClear(now) {
    return this.currentFrame ? this.clearFrame(now) : { type: 'NoChange' };
  }

  showFrame(lines, priority, now, ttlMs) {
    this.currentFrame = lines;
    this.currentPriority = priority;
    this.shownAtMs = now;
    this.expiresAtMs = now + ttlMs;
    return { type: 'Show', lines, priority };
  }

  clearFrame(now) {
    this.currentFrame = null;
    this.currentPriority = PRIORITY.KEYWORD;
    this.shownAtMs = now;
    this.expiresAtMs = now;
    return { type: 'Clear' };
  }

  holdSatisfied(now) { return now - this.shownAtMs >= this.minHoldMs; }
  expired(now) { return now >= this.expiresAtMs; }
}

// --- 실시간 트랙 (RealtimeTrack.kt 미러) ------------------------------------

const MENTION_TTL_MS = 6000;
const GLOSSARY_TTL_MS = 4000;
const PENDING_VALID_MS = 5000;
const MENTION_SUMMARY_ITEMS = 2;

export class RealtimeTrack {
  constructor({ glossary = new Glossary(), mentionProfile = {} } = {}) {
    this.window = new KeywordWindow();
    this.policy = new HudPolicy();
    this.transcript = new RecentTranscript();
    this.glossaryMatcher = new GlossaryMatcher(glossary);
    this.mentionDetector = new MentionDetector(mentionProfile);
    this.segmentId = 0;
    this.pendingMention = null;
    this.pendingGlossary = null;
  }

  onPartial(text, now) {
    this.window.updateSegment(this.segmentId, extract(text), now);
    this.detectEvents(text, now);
  }

  onFinal(text, now) {
    this.window.updateSegment(this.segmentId, extract(text), now);
    // 감지가 적재보다 먼저다. 순서를 바꾸면 부르는 문장 자체가 "직전 15초 요약"으로 올라온다.
    this.detectEvents(text, now);
    this.transcript.addFinal(text, now);
    this.segmentId++;
  }

  tick(now) {
    this.expirePending(now);

    if (this.pendingMention) {
      const m = this.pendingMention;
      const cmd = this.policy.request(
        [m.label + ' 호명', ...m.summary], PRIORITY.MENTION, now, MENTION_TTL_MS);
      if (cmd.type === 'Show') { this.mentionDetector.markFired(now); this.pendingMention = null; }
      return cmd;
    }

    if (this.pendingGlossary) {
      const e = this.pendingGlossary.entry;
      const cmd = this.policy.request(
        [e.term, e.definition], PRIORITY.GLOSSARY, now, GLOSSARY_TTL_MS);
      if (cmd.type === 'Show') { this.glossaryMatcher.markShown(e, now); this.pendingGlossary = null; }
      return cmd;
    }

    const cmd = this.policy.requestKeywords(this.window.top(MAX_LINES, now), now);
    if (cmd.type === 'Show') this.window.markShown(cmd.lines, now);
    return cmd;
  }

  finish(now) {
    this.window.reset();
    this.transcript.reset();
    this.glossaryMatcher.reset();
    this.mentionDetector.reset();
    this.pendingMention = null;
    this.pendingGlossary = null;
    this.segmentId = 0;
    return this.policy.forceClear(now);
  }

  detectEvents(text, now) {
    if (!this.pendingMention) {
      const label = this.mentionDetector.detect(text, now);
      if (label) {
        this.pendingMention = {
          label,
          // 요약은 감지 시점에 굳힌다. tick까지 미루면 그새 창이 흘러가 버린다.
          summary: this.transcript.summarize(now, MENTION_SUMMARY_ITEMS),
          untilMs: now + PENDING_VALID_MS,
        };
      }
    }
    if (!this.pendingGlossary) {
      const entry = this.glossaryMatcher.match(text, now);
      if (entry) this.pendingGlossary = { entry, untilMs: now + PENDING_VALID_MS };
    }
  }

  expirePending(now) {
    if (this.pendingMention && now >= this.pendingMention.untilMs) this.pendingMention = null;
    if (this.pendingGlossary && now >= this.pendingGlossary.untilMs) this.pendingGlossary = null;
  }
}
