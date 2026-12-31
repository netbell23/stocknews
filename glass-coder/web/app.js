/* Glass Coder — 폰 클라이언트
 *
 *  음성 입력(Web Speech STT) → 서버 → Claude Code → SSE → 화면 + 음성 출력(TTS)
 *
 *  설계상 중요한 두 가지
 *   1) TTS 중에는 인식을 반드시 끈다. 켜두면 스피커 소리를 자기가 받아써서 무한 루프가 된다.
 *      글래스가 A2DP 로 붙어 있으면 이 TTS 가 안경 스피커로 나간다(별도 구현 없음).
 *   2) 안드로이드 Chrome 의 SpeechRecognition 은 continuous=true 를 믿을 수 없다.
 *      항상 침묵에서 끝난다고 보고, onend 에서 모아둔 최종 텍스트를 보낸 뒤 필요하면 재시작한다.
 */

const TOKEN = new URLSearchParams(location.search).get('k') || '';
// 토큰은 서버가 쿠키로 심어 준다. 주소창과 방문 기록에는 남기지 않는다.
if (TOKEN) history.replaceState(null, '', location.pathname);
const api = (p) => p + (TOKEN ? (p.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(TOKEN) : '');

const $ = (id) => document.getElementById(id);
const el = {
  feed: $('feed'), interim: $('interim'), state: $('state'), dot: $('dot'),
  project: $('project'), mic: $('mic'), micIcon: $('micIcon'), micLabel: $('micLabel'),
  hands: $('hands'), tts: $('tts'), stop: $('stop'), fresh: $('fresh'), warn: $('warn'),
  typed: $('typed'), typeForm: $('typeForm'),
};

let lastId = 0;
let booted = false;   // 첫 hello 전까지는 지난 대화를 되감는 중이다. 소리도 마이크도 켜지 않는다.
let busy = false;
let current = '';
let handsFree = false;
let ttsOn = true;

/* ── STT 보정: 한국어 음성 인식이 개발 용어에서 자주 틀리는 것들 ──────────────
 * 나머지 오인식은 서버가 붙이는 시스템 프롬프트가 모델 쪽에서 교정하게 맡긴다. */
const FIXES = [
  [/깃\s?허브|깃헙|기텁/g, 'GitHub'],
  [/깃\s?이그노어/g, '.gitignore'],
  [/커밋\s?해줘|커밋해/g, '커밋해줘'],
  [/푸시|푸쉬/g, 'push'],
  [/풀\s?리퀘스트|피\s?알\b/g, 'PR'],
  [/리액트/g, 'React'],
  [/파이썬|파이 썬/g, 'Python'],
  [/타입\s?스크립트/g, 'TypeScript'],
  [/제이에스|자바스크립트/g, 'JavaScript'],
  [/씨에스에스/g, 'CSS'],
  [/에이치티엠엘/g, 'HTML'],
  [/제이슨/g, 'JSON'],
  [/에이피아이/g, 'API'],
  [/클로드/g, 'Claude'],
  [/터미널에서/g, '터미널에서'],
];
const fixText = (s) => FIXES.reduce((acc, [re, to]) => acc.replace(re, to), s).trim();

/* 제어어는 서버로 보내지 않고 로컬에서 처리한다. 모델에게 "중단"을 말로 부탁하면 늦다. */
const CONTROL = [
  { re: /^(중단|취소|스톱|스탑|그만|멈춰|정지)[.!]?$/, act: 'cancel' },
  { re: /^(새\s?세션|세션\s?초기화|리셋|초기화)[.!]?$/, act: 'restart' },
  { re: /^(조용히|읽지\s?마|음소거)[.!]?$/, act: 'mute' },
  { re: /^(읽어줘|소리\s?켜)[.!]?$/, act: 'unmute' },
  { re: /^(취소해|아니야\s?됐어|방금\s?거\s?취소)[.!]?$/, act: 'cancel' },
];

/* ── 화면 ────────────────────────────────────────────────────────────── */
function add(cls, html) {
  const atBottom = el.feed.scrollHeight - el.feed.scrollTop - el.feed.clientHeight < 120;
  const d = document.createElement('div');
  d.className = 'msg ' + cls;
  d.innerHTML = html;
  el.feed.appendChild(d);
  while (el.feed.children.length > 300) el.feed.removeChild(el.feed.firstChild);
  if (atBottom) el.feed.scrollTop = el.feed.scrollHeight;
  return d;
}

const esc = (s) => (s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/** 아주 가벼운 마크다운: 코드펜스와 인라인 코드만 살린다. */
function render(text) {
  const parts = String(text).split(/```/);
  return parts.map((p, i) => (i % 2
    ? '<pre>' + esc(p.replace(/^[a-zA-Z0-9]*\n/, '')) + '</pre>'
    : esc(p).replace(/`([^`\n]+)`/g, '<code>$1</code>'))).join('');
}

let streamBox = null;
function appendDelta(t) {
  if (!streamBox) streamBox = add('ai', '');
  streamBox.dataset.raw = (streamBox.dataset.raw || '') + t;
  streamBox.innerHTML = render(streamBox.dataset.raw.replace(/<speak>[\s\S]*?(<\/speak>|$)/gi, ''));
  el.feed.scrollTop = el.feed.scrollHeight;
}

function setState(txt, kind) {
  el.state.textContent = txt;
  el.dot.className = 'dot ' + (kind || '');
}

/* ── TTS ─────────────────────────────────────────────────────────────── */
let koVoice = null;
function pickVoice() {
  const vs = speechSynthesis.getVoices() || [];
  koVoice = vs.find((v) => /^ko/i.test(v.lang) && /google|naver|samsung/i.test(v.name))
         || vs.find((v) => /^ko/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}

let speaking = false;
const speakQueue = [];

function speak(text) {
  if (!ttsOn || !('speechSynthesis' in window) || !text) return;
  speakQueue.push(text);
  drainSpeak();
}

function drainSpeak() {
  if (speaking || !speakQueue.length) return;
  const text = speakQueue.shift();
  speaking = true;
  stopRec({ silent: true });           // ① 반드시 인식을 먼저 끈다
  el.mic.classList.add('speaking');
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ko-KR';
  if (koVoice) u.voice = koVoice;
  u.rate = 1.05;
  const done = () => {
    speaking = false;
    el.mic.classList.remove('speaking');
    if (speakQueue.length) { drainSpeak(); return; }
    if (handsFree && !busy) setTimeout(() => startRec(), 350);  // ② 읽기 끝나면 다시 듣는다
  };
  u.onend = done;
  u.onerror = done;
  try { speechSynthesis.speak(u); } catch (e) { done(); }
}

function hushTts() {
  speakQueue.length = 0;
  try { speechSynthesis.cancel(); } catch (e) { /* noop */ }
  speaking = false;
  el.mic.classList.remove('speaking');
}

/* ── STT ─────────────────────────────────────────────────────────────── */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
let recording = false;
let finalBuf = '';
let wantRestart = false;

function sttAvailable() { return !!SR && window.isSecureContext; }

function startRec() {
  if (!sttAvailable() || recording || speaking) return;
  hushTts();
  finalBuf = '';
  rec = new SR();
  rec.lang = 'ko-KR';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  rec.onstart = () => {
    recording = true;
    el.mic.classList.add('rec');
    el.micIcon.textContent = '⏹';
    el.micLabel.textContent = '듣는 중…';
    el.interim.hidden = false;
    el.interim.textContent = '…';
  };
  rec.onresult = (ev) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) finalBuf += r[0].transcript + ' ';
      else interim += r[0].transcript;
    }
    el.interim.textContent = (finalBuf + interim).trim() || '…';
  };
  rec.onerror = (ev) => {
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      handsFree = false; syncHands();
      warn('마이크 권한이 거부됐습니다. 브라우저 사이트 설정에서 마이크를 허용하세요.');
    } else if (ev.error === 'no-speech') {
      wantRestart = handsFree;
    } else if (ev.error === 'network') {
      warn('음성 인식 네트워크 오류 — 폰이 인터넷에 연결돼 있어야 합니다.');
    }
  };
  rec.onend = () => {
    recording = false;
    el.mic.classList.remove('rec');
    el.micIcon.textContent = '🎙';
    el.micLabel.textContent = '말하기';
    const text = fixText(finalBuf);
    finalBuf = '';
    if (text) {
      el.interim.hidden = true;
      handleUtterance(text);
    } else {
      el.interim.hidden = true;
      if (handsFree && wantRestart && !busy) setTimeout(() => startRec(), 400);
    }
    wantRestart = false;
  };
  try { rec.start(); } catch (e) { recording = false; }
}

function stopRec(opts) {
  if (!rec || !recording) return;
  if (opts && opts.silent) finalBuf = '';
  try { rec.stop(); } catch (e) { /* noop */ }
}

/* ── 발화 처리 ───────────────────────────────────────────────────────── */
async function handleUtterance(text) {
  for (const c of CONTROL) {
    if (c.re.test(text)) {
      add('note', '제어: ' + esc(text));
      if (c.act === 'cancel') { hushTts(); await control('cancel'); }
      if (c.act === 'restart') { hushTts(); if ((await control('restart')).ok) location.reload(); return; }
      if (c.act === 'mute') { ttsOn = false; syncTts(); hushTts(); }
      if (c.act === 'unmute') { ttsOn = true; syncTts(); }
      if (handsFree && !busy) setTimeout(() => startRec(), 300);
      return;
    }
  }
  await send(text);
}

async function send(text) {
  streamBox = null;
  try {
    const r = await fetch(api('/api/say'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, project: el.project.value || undefined }),
    });
    const j = await r.json();
    if (!j.ok) add('err', '전송 실패: ' + esc(j.error || r.status));
  } catch (e) {
    add('err', '서버에 닿지 않습니다: ' + esc(e.message));
  }
}

async function control(action, extra) {
  try {
    const r = await fetch(api('/api/control'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ action, project: el.project.value || undefined }, extra || {})),
    });
    return await r.json();
  } catch (e) {
    add('err', '제어 실패: ' + esc(e.message));
    return { ok: false };
  }
}

/* ── SSE ─────────────────────────────────────────────────────────────── */
let es = null;
function connect() {
  if (es) es.close();
  es = new EventSource(api('/api/events?since=' + lastId));
  es.onopen = () => setState('연결됨', 'live');
  es.onerror = () => {
    setState('재연결…', 'dead');
    // 네트워크 끊김은 브라우저가 알아서 다시 붙는다. 서버가 거절해 닫힌 것만 여기서 처리한다.
    if (es.readyState === EventSource.CLOSED) setTimeout(recover, 3000);
  };
  es.onmessage = (m) => {
    let ev; try { ev = JSON.parse(m.data); } catch (e) { return; }
    if (ev.id) lastId = ev.id;
    onEvent(ev);
  };
}

async function recover() {
  try {
    const r = await fetch(api('/api/state'));
    if (r.status === 401) { location.replace('./'); return; }   // 토큰이 바뀌었다 → 로그인 화면
  } catch (e) { /* 서버가 아직 꺼져 있다 */ }
  connect();
}

function onEvent(ev) {
  switch (ev.type) {
    case 'hello':
      fillProjects(ev.projects, ev.current);
      if (!busy) setState('연결됨', 'live');
      if (!booted) { booted = true; el.feed.scrollTop = el.feed.scrollHeight; }
      break;
    case 'switch':
      current = ev.project;
      if (el.project.value !== ev.project) el.project.value = ev.project;
      add('note', '프로젝트 → ' + esc(ev.project));
      break;
    case 'state':
      busy = !!ev.busy;
      setState(busy ? '작업 중' + (ev.queue ? ` (+${ev.queue})` : '') : '대기', busy ? 'busy' : 'live');
      el.mic.disabled = false;
      break;
    case 'user':
      streamBox = null;
      add('user', render(ev.text));
      break;
    case 'delta':
      appendDelta(ev.text);
      break;
    case 'text':
      if (streamBox) {   // delta 로 이미 그렸다. 끊긴 사이 빠진 조각이 있을 수 있어 완성본으로 바꾼다.
        streamBox.innerHTML = render(ev.text);
        streamBox = null;
        break;
      }
      add('ai', render(ev.text));
      break;
    case 'tool':
      streamBox = null;
      add('tool', '<b>' + esc(ev.name) + '</b>' + (ev.detail ? ' · ' + esc(ev.detail) : ''));
      break;
    case 'speak':
      add('spoken', esc(ev.text));
      if (booted) speak(ev.text);
      break;
    case 'result':
      streamBox = null;
      if (ev.ms) add('note', `완료 · ${(ev.ms / 1000).toFixed(1)}초${ev.cost ? ' · $' + Number(ev.cost).toFixed(4) : ''}`);
      break;
    case 'error':
      streamBox = null;
      add('err', esc(ev.text));
      if (booted) speak('오류가 났습니다. 화면을 확인하세요.');
      break;
    case 'log':
      add('note', esc(ev.text));
      break;
    case 'cmd':
      if (booted && ev.action === 'mic') startRec();   // 글래스에서 눌렀다
      break;
  }
}

function fillProjects(projects, cur) {
  const names = Object.keys(projects || {});
  if (el.project.options.length !== names.length) {
    el.project.innerHTML = names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  }
  current = cur || names[0] || '';
  if (current) el.project.value = current;
}

/* ── UI 배선 ─────────────────────────────────────────────────────────── */
function syncHands() {
  el.hands.classList.toggle('on', handsFree);
  el.hands.setAttribute('aria-pressed', String(handsFree));
}
function syncTts() {
  el.tts.classList.toggle('on', ttsOn);
  el.tts.setAttribute('aria-pressed', String(ttsOn));
}
function warn(msg) {
  el.warn.hidden = false;
  el.warn.innerHTML = msg;
}

el.mic.addEventListener('click', () => {
  if (recording) { stopRec(); return; }
  if (speaking) { hushTts(); return; }
  startRec();
});
el.hands.addEventListener('click', () => {
  handsFree = !handsFree; syncHands();
  if (handsFree) { keepAwake(); startRec(); } else { stopRec({ silent: true }); }
});
el.tts.addEventListener('click', () => { ttsOn = !ttsOn; syncTts(); if (!ttsOn) hushTts(); });
el.stop.addEventListener('click', async () => { hushTts(); stopRec({ silent: true }); await control('cancel'); });
el.fresh.addEventListener('click', async () => {
  if (!confirm('지금 대화를 지우고 새 세션을 시작할까요?')) return;
  hushTts(); stopRec({ silent: true });
  const j = await control('restart');
  if (j.ok) location.reload();
});
el.project.addEventListener('change', () => control('switch', { to: el.project.value }));
el.typeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const t = el.typed.value.trim();
  if (!t) return;
  el.typed.value = '';
  handleUtterance(t);
});

/* 화면 꺼짐 방지 — 연속 대화 중 폰이 잠들면 TTS/STT 가 끊긴다. */
let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request('screen'); }
  catch (e) { /* 지원 안 함 */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { if (handsFree) keepAwake(); if (!es || es.readyState === 2) connect(); }
});

/* 보안 컨텍스트 경고 — http:// LAN 주소에서는 Web Speech 가 막힌다. */
if (!SR) {
  warn('이 브라우저는 음성 인식을 지원하지 않습니다. 안드로이드 Chrome 을 쓰거나 아래 입력창을 쓰세요.');
} else if (!window.isSecureContext) {
  warn('보안 컨텍스트가 아니라 마이크를 쓸 수 없습니다. <code>https</code> 주소로 접속하거나 '
     + 'Chrome 에서 <code>chrome://flags/#unsafely-treat-insecure-origin-as-secure</code> 에 '
     + '<code>' + esc(location.origin) + '</code> 를 추가하세요. 그동안은 아래 입력창으로 보낼 수 있습니다.');
}

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

syncHands(); syncTts(); connect();
