/* =========================================================================
   PEAK — 협동 등반 온라인 co-op 릴레이 서버 (의존성 없음, 순수 Node)
   실행:  node server.js   (기본 포트 8742, PORT 환경변수로 변경)
   - 같은 room 코드끼리 묶어 서로의 상태(state)/이벤트(event)를 중계만 함.
   - 권위 서버가 아니라 단순 릴레이(P2P 스타일). 2~4인 co-op.
   ========================================================================= */
'use strict';
const http = require('http');
const crypto = require('crypto');

const PORT = process.env.PORT || 8742;
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// room코드 -> Set<socket>
const rooms = new Map();
let nextId = 1;

// ---- HTTP 서버 (헬스체크 + 업그레이드) ----
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('PEAK co-op relay alive. rooms=' + rooms.size + ', clients=' + totalClients());
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  handleSocket(socket);
});

function totalClients() { let n = 0; for (const s of rooms.values()) n += s.size; return n; }

// ---- 소켓별 상태 + 프레임 파서 ----
function handleSocket(socket) {
  const client = { socket, id: 'p' + (nextId++), room: null, name: '등반가', alive: true };
  let buf = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    // 버퍼에 들어온 만큼 프레임을 반복 파싱
    while (true) {
      const frame = decodeFrame(buf);
      if (!frame) break;              // 아직 프레임이 다 안 옴
      buf = frame.rest;
      if (frame.opcode === 0x8) { close(client); return; }       // close
      if (frame.opcode === 0x9) { sendRaw(socket, 0xA, frame.payload); continue; } // ping->pong
      if (frame.opcode === 0xA) { continue; }                    // pong 무시
      if (frame.opcode === 0x1) {                                // text
        let msg; try { msg = JSON.parse(frame.payload.toString('utf8')); } catch { continue; }
        onMessage(client, msg);
      }
    }
  });

  socket.on('close', () => close(client));
  socket.on('error', () => close(client));
}

function onMessage(client, msg) {
  switch (msg.t) {
    case 'join': {
      const code = String(msg.room || 'PEAK').toUpperCase().slice(0, 12);
      client.name = String(msg.name || '등반가').slice(0, 16);
      client.peak = msg.peak;
      client.room = code;
      if (!rooms.has(code)) rooms.set(code, new Set());
      const set = rooms.get(code);
      // 방의 기준 봉우리(먼저 들어온 사람) 동기화
      const host = [...set][0];
      const roomPeak = host ? host.peak : client.peak;
      client.peak = roomPeak;
      set.add(client);
      // 본인에게 welcome (내 id + 기존 peer 목록 + 방 봉우리)
      send(client, {
        t: 'welcome', id: client.id, peak: roomPeak,
        peers: [...set].filter(c => c !== client).map(c => ({ id: c.id, name: c.name }))
      });
      // 기존 멤버에게 새 peer 알림
      broadcast(code, { t: 'peer-join', id: client.id, name: client.name }, client);
      console.log(`[${code}] +${client.id}(${client.name})  인원=${set.size}`);
      break;
    }
    case 'state':   // 위치/자세/상태 중계
    case 'event': { // 피톤설치/구조/승리 등 이벤트 중계
      if (!client.room) break;
      msg.id = client.id;
      broadcast(client.room, msg, client);
      break;
    }
  }
}

function close(client) {
  if (!client.alive) return;
  client.alive = false;
  try { client.socket.destroy(); } catch {}
  if (client.room && rooms.has(client.room)) {
    const set = rooms.get(client.room);
    set.delete(client);
    broadcast(client.room, { t: 'peer-leave', id: client.id }, client);
    console.log(`[${client.room}] -${client.id}  인원=${set.size}`);
    if (set.size === 0) rooms.delete(client.room);
  }
}

function send(client, obj) { sendText(client.socket, JSON.stringify(obj)); }
function broadcast(room, obj, except) {
  const set = rooms.get(room); if (!set) return;
  const s = JSON.stringify(obj);
  for (const c of set) if (c !== except && c.alive) sendText(c.socket, s);
}

// ---- WebSocket 프레임 인코딩 ----
function sendText(socket, str) { sendRaw(socket, 0x1, Buffer.from(str, 'utf8')); }
function sendRaw(socket, opcode, payload) {
  if (!socket.writable) return;
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | opcode; // FIN + opcode
  try { socket.write(Buffer.concat([header, payload])); } catch {}
}

// ---- WebSocket 프레임 디코딩 (클라 프레임은 항상 마스킹됨) ----
function decodeFrame(buf) {
  if (buf.length < 2) return null;
  const opcode = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f;
  let offset = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2); offset = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    len = Number(buf.readBigUInt64BE(2)); offset = 10;
  }
  const maskLen = masked ? 4 : 0;
  if (buf.length < offset + maskLen + len) return null; // 페이로드 미완성
  let payload;
  if (masked) {
    const mask = buf.slice(offset, offset + 4);
    payload = Buffer.alloc(len);
    const start = offset + 4;
    for (let i = 0; i < len; i++) payload[i] = buf[start + i] ^ mask[i & 3];
    offset = start + len;
  } else {
    payload = buf.slice(offset, offset + len);
    offset = offset + len;
  }
  return { opcode, payload, rest: buf.slice(offset) };
}

server.listen(PORT, () => {
  console.log('=================================================');
  console.log(' PEAK co-op 릴레이 서버 실행 중');
  console.log('  ws://localhost:' + PORT + '   (방 코드로 입장)');
  console.log('  헬스체크: http://localhost:' + PORT);
  console.log('=================================================');
});
