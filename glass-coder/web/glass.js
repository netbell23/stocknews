/* Glass Coder — 레이반 디스플레이 HUD (600x600)
 *
 * 글래스에서는 입력이 거의 없다. 뉴럴 밴드 D-pad(화살표키) + Enter 뿐이고
 * 마이크는 폰이 쥐고 있다. 그래서 "말하기"는 서버에 cmd:mic 를 띄워
 * 폰 PWA 가 받아서 자기 마이크를 여는 방식으로 돈다.
 *
 * 표시 원칙: 한 번에 한 가지. 모델이 <speak> 로 준 한 줄 보고가 주인공이고
 * 도구 호출은 아래 한 줄로만 흐른다. 전문은 D-pad 로 열어서 본다.
 */

const TOKEN = new URLSearchParams(location.search).get('k') || '';
if (TOKEN) history.replaceState(null, '', location.pathname);
const api = (p) => p + (TOKEN ? (p.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(TOKEN) : '');
const $ = (id) => document.getElementById(id);

const led = $('led'), st = $('st'), proj = $('proj'), qEl = $('q');
const say = $('say'), bodyEl = $('body'), tool = $('tool');
const bStop = $('bStop'), bMic = $('bMic'), bBody = $('bBody');

let lastId = 0;
let bodyText = '';
let busy = false;

const esc = (s) => (s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function setSay(text) {
  say.textContent = text;
  say.classList.toggle('small', text.length > 60);
}

function setStatus(label, kind) {
  st.textContent = label;
  led.className = 'led ' + (kind || '');
}

async function control(action) {
  try {
    await fetch(api('/api/control'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
  } catch (e) { setStatus('서버 끊김', 'dead'); }
}

/* ── D-pad ─────────────────────────────────────────────────────────────
 * 런타임이 .focusable 사이 포커스를 옮기고 Enter 로 누른다.
 * 일반 브라우저 검증용으로 좌/우 이동과 상/하 스크롤을 직접도 처리한다. */
const focusables = [bStop, bMic, bBody];
let fi = 1;
function focusAt(i) {
  fi = (i + focusables.length) % focusables.length;
  focusables[fi].focus();
}

function toggleBody() {
  document.body.classList.toggle('showbody');
  bBody.textContent = document.body.classList.contains('showbody') ? '닫기 ◀' : '본문 ▶';
  if (document.body.classList.contains('showbody')) bodyEl.scrollTop = 0;
}

bStop.addEventListener('click', () => { control('cancel'); setSay('중단했습니다.'); });
bMic.addEventListener('click', () => { control('mic'); setSay('폰 마이크를 열었습니다. 말하세요.'); });
bBody.addEventListener('click', toggleBody);

document.addEventListener('keydown', (e) => {
  const showing = document.body.classList.contains('showbody');
  if (e.key === 'ArrowDown') {
    if (showing) { bodyEl.scrollTop += 90; e.preventDefault(); return; }
  }
  if (e.key === 'ArrowUp') {
    if (showing) { bodyEl.scrollTop -= 90; e.preventDefault(); return; }
  }
  if (e.key === 'ArrowRight') { focusAt(fi + 1); e.preventDefault(); return; }
  if (e.key === 'ArrowLeft') { focusAt(fi - 1); e.preventDefault(); return; }
  if (e.key === 'Enter' || e.key === ' ') {
    focusables[fi].click(); e.preventDefault();
  }
});

/* ── SSE ───────────────────────────────────────────────────────────────── */
let es = null;
function connect() {
  if (es) es.close();
  es = new EventSource(api('/api/events?since=' + lastId));
  es.onopen = () => setStatus(busy ? '작업 중' : '대기', busy ? 'busy' : 'live');
  es.onerror = () => setStatus('재연결…', 'dead');
  es.onmessage = (m) => {
    let ev; try { ev = JSON.parse(m.data); } catch (err) { return; }
    if (ev.id) lastId = ev.id;
    onEvent(ev);
  };
}

function onEvent(ev) {
  switch (ev.type) {
    case 'hello':
      proj.textContent = ev.current || '';
      setStatus('대기', 'live');
      break;
    case 'switch':
      proj.textContent = ev.project;
      setSay('프로젝트: ' + ev.project);
      break;
    case 'state':
      busy = !!ev.busy;
      if (ev.project) proj.textContent = ev.project;
      qEl.textContent = ev.queue ? '+' + ev.queue : '';
      setStatus(busy ? '작업 중' : '대기', busy ? 'busy' : 'live');
      if (!busy) tool.textContent = '';
      break;
    case 'user':
      bodyText = '';
      bodyEl.textContent = '';
      tool.textContent = '';
      setSay('“' + ev.text + '”');
      break;
    case 'tool':
      tool.innerHTML = '▸ <b>' + esc(ev.name) + '</b>' + (ev.detail ? ' · ' + esc(ev.detail) : '');
      break;
    case 'text':
      bodyText += (bodyText ? '\n\n' : '') + ev.text;
      bodyEl.textContent = bodyText;
      break;
    case 'speak':
      setSay(ev.text);
      break;
    case 'result':
      tool.textContent = ev.ms ? (ev.ms / 1000).toFixed(1) + '초' : '';
      break;
    case 'error':
      setStatus('오류', 'dead');
      setSay(ev.text);
      break;
    case 'log':
      tool.textContent = ev.text;
      break;
  }
}

/* 20초 dim / 25초 sleep 이 있으므로, 작업 중일 때는 화면을 살짝 바꿔 꺼지지 않게 둔다.
   (디스플레이 쪽 공식 wake API 가 없어 DOM 변경으로만 버틴다.) */
setInterval(() => {
  if (busy) led.style.opacity = led.style.opacity === '0.99' ? '1' : '0.99';
}, 8000);

focusAt(1);
connect();
