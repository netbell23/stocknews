#!/usr/bin/env python3
"""Glass Coder — 음성으로 Claude Code를 조작하는 릴레이 서버.

구조:
  글래스/폰(브라우저) --HTTP--> 이 서버 --stdin/stdout--> claude.exe -p (영속 세션)

claude CLI 를 `--input-format stream-json --output-format stream-json` 으로 한 번 띄워두고
표준입력에 사용자 메시지를 JSON 한 줄씩 넣는다. 프로세스가 살아 있는 동안 대화가 이어지므로
매 턴 --resume 비용을 내지 않는다.

의존성 없음(표준 라이브러리만). 실행: python server.py [config.json]
"""

from __future__ import annotations

import json
import mimetypes
import os
import queue
import re
import socket
import ssl
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
LOGS = ROOT / "logs"
CERTS = ROOT / "certs"

# ── Claude Code 를 음성 인터페이스에 맞추는 시스템 프롬프트 ───────────────────────
# 핵심: 매 턴 끝에 <speak>…</speak> 로 TTS 용 한 줄 보고를 받는다.
# 긴 응답 전체를 읽어주면 못 듣기 때문에, 요약을 로컬 규칙이 아니라 모델에게 맡긴다.
VOICE_SYSTEM_PROMPT = """\
이 세션은 음성으로 조작된다. 사용자는 스마트 글래스(600x600 HUD)와 휴대폰으로 결과를 받는다.

입력 처리:
- 들어오는 사용자 메시지는 한국어 음성 인식(STT) 결과다. 띄어쓰기 오류, 동음이의어 오인식,
  영어 기술 용어의 한글 음차("깃허브", "리액트", "커밋", "피알")가 섞인다. 문맥으로 교정해서
  이해하고, 진짜로 뜻이 갈릴 때만 한 번 짧게 되묻는다. 받아쓰기 오류를 지적하지 마라.
- "그거", "방금 거기", "아까 그 파일" 같은 지시어는 직전 턴의 대상을 가리킨다.

출력 규칙(반드시 지킨다):
- 매 턴의 마지막에 <speak>…</speak> 를 정확히 한 번 쓴다. 안에는 TTS가 소리내어 읽을
  한국어 한두 문장만 넣는다. 코드, 경로, 괄호, 따옴표, 마크다운, 기호를 넣지 말고
  읽을 수 있는 말로만 쓴다. 파일 이름은 "포털 앱 제이에스" 처럼 읽히게 쓴다.
- 사용자에게 물어볼 것이 있으면 그 질문을 <speak> 안에 넣는다. 사용자는 음성으로 답한다.
- <speak> 바깥의 본문은 휴대폰 화면용이다. 짧게, 핵심만. 긴 코드 덤프와 전체 파일 인용은 피하고
  바꾼 줄만 보여준다.
- 작업이 길어질 것 같으면 먼저 한 문장으로 계획을 말하고 바로 시작한다. 승인을 기다리지 마라.
"""

# 데스크톱 앱에서 이 서버를 띄웠을 때 자식 claude 가 --bare 동작(키체인 미조회)을 물려받지
# 않도록 걷어내는 환경변수들.
SCRUB_PREFIXES = ("CLAUDE_CODE_", "CLAUDE_AGENT_", "CLAUDE_PREVIEW_")
SCRUB_EXACT = {
    "CLAUDECODE",
    "CLAUDE_EFFORT",
    "CLAUDE_PID",
    "AI_AGENT",
    "BAGGAGE",
    "ANTHROPIC_BASE_URL",
}

CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0

DEFAULT_CONFIG = {
    "token": "change-me",
    "host": "0.0.0.0",
    "port": 8801,
    "tls_port": 8802,
    "claude_bin": "claude",
    "model": "sonnet",
    "permission_mode": "acceptEdits",
    "disallowed_tools": [],
    "stream_partial": True,
    "idle_shutdown_sec": 0,
    "default_project": "",
    "projects": {},
}


def log_line(kind: str, payload: dict) -> None:
    LOGS.mkdir(exist_ok=True)
    rec = {"t": time.strftime("%Y-%m-%dT%H:%M:%S"), "kind": kind}
    rec.update(payload)
    path = LOGS / (time.strftime("%Y-%m-%d") + ".jsonl")
    with path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")


# ── 이벤트 버스 ───────────────────────────────────────────────────────────────────
class Bus:
    """SSE 구독자에게 이벤트를 뿌리고, 재접속 시 되돌려줄 링버퍼를 유지한다."""

    def __init__(self, cap: int = 400) -> None:
        self._lock = threading.Lock()
        self._seq = 0
        self._buf: list[dict] = []
        self._cap = cap
        self._subs: set[queue.Queue] = set()

    def publish(self, ev: dict) -> dict:
        with self._lock:
            self._seq += 1
            ev = dict(ev)
            ev["id"] = self._seq
            ev["ts"] = time.time()
            self._buf.append(ev)
            if len(self._buf) > self._cap:
                del self._buf[: len(self._buf) - self._cap]
            subs = list(self._subs)
        for q in subs:
            try:
                q.put_nowait(ev)
            except queue.Full:
                pass
        return ev

    def subscribe(self, since: int = 0):
        q: queue.Queue = queue.Queue(maxsize=600)
        with self._lock:
            backlog = [e for e in self._buf if e["id"] > since]
            self._subs.add(q)
        return q, backlog

    def unsubscribe(self, q: queue.Queue) -> None:
        with self._lock:
            self._subs.discard(q)

    @property
    def seq(self) -> int:
        return self._seq


# ── claude CLI 한 세션 ───────────────────────────────────────────────────────────
SPEAK_RE = re.compile(r"<speak>(.*?)</speak>", re.S | re.I)


def child_env() -> dict:
    env = {}
    for k, v in os.environ.items():
        if k in SCRUB_EXACT or k.startswith(SCRUB_PREFIXES):
            continue
        env[k] = v
    env["PYTHONIOENCODING"] = "utf-8"
    return env


def tool_detail(name: str, inp: dict) -> str:
    """도구 호출을 글래스 한 줄에 들어갈 길이로 줄인다."""
    if not isinstance(inp, dict):
        return ""
    for key in ("description", "command", "file_path", "pattern", "path", "url", "prompt"):
        val = inp.get(key)
        if isinstance(val, str) and val.strip():
            val = " ".join(val.split())
            return val[:90]
    return ""


class Runner:
    """프로젝트 하나에 대응하는 영속 claude 프로세스 + 직렬 작업 큐."""

    def __init__(self, name: str, cwd: Path, cfg: dict, bus: Bus) -> None:
        self.name = name
        self.cwd = cwd
        self.cfg = cfg
        self.bus = bus
        self.proc: subprocess.Popen | None = None
        self.session_id: str | None = None
        self.inbox: queue.Queue[str] = queue.Queue()
        self.turn_done = threading.Event()
        self.busy = False
        self.last_result = ""
        self.lock = threading.Lock()
        self._turn_text: list[str] = []
        self._spoke = False  # 이 턴에 <speak> 를 이미 내보냈는지 (result 가 같은 걸 또 준다)
        self._worker = threading.Thread(target=self._pump, daemon=True)
        self._worker.start()

    # -- 상태 ---------------------------------------------------------------
    def state(self) -> dict:
        return {
            "project": self.name,
            "cwd": str(self.cwd),
            "alive": bool(self.proc and self.proc.poll() is None),
            "busy": self.busy,
            "queue": self.inbox.qsize(),
            "session_id": self.session_id,
        }

    def emit(self, type_: str, **kw) -> None:
        self.bus.publish({"type": type_, "project": self.name, **kw})

    def emit_state(self) -> None:
        self.emit("state", **self.state())

    # -- 프로세스 ------------------------------------------------------------
    def _argv(self) -> list[str]:
        argv = [
            self.cfg.get("claude_bin") or "claude",
            "-p",
            "--input-format",
            "stream-json",
            "--output-format",
            "stream-json",
            "--verbose",
            "--append-system-prompt",
            VOICE_SYSTEM_PROMPT,
            "--permission-mode",
            self.cfg.get("permission_mode") or "acceptEdits",
        ]
        if self.cfg.get("model"):
            argv += ["--model", str(self.cfg["model"])]
        if self.cfg.get("stream_partial"):
            argv += ["--include-partial-messages"]
        bad = self.cfg.get("disallowed_tools") or []
        if bad:
            argv += ["--disallowed-tools", *bad]
        if self.session_id:
            # 프로세스가 죽었다 살아날 때 대화를 이어 붙인다.
            argv += ["--resume", self.session_id]
        return argv

    def ensure(self) -> None:
        with self.lock:
            if self.proc and self.proc.poll() is None:
                return
            argv = self._argv()
            log_line("spawn", {"project": self.name, "argv": argv[:6], "resume": self.session_id})
            self.proc = subprocess.Popen(
                argv,
                cwd=str(self.cwd),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                env=child_env(),
                creationflags=CREATE_NO_WINDOW,
            )
            threading.Thread(target=self._read_stdout, args=(self.proc,), daemon=True).start()
            threading.Thread(target=self._read_stderr, args=(self.proc,), daemon=True).start()
            self.emit("log", text=f"{self.name} 세션 시작")

    def stop(self) -> None:
        with self.lock:
            p, self.proc = self.proc, None
        if p and p.poll() is None:
            try:
                p.stdin.close()
            except Exception:
                pass
            try:
                p.terminate()
                p.wait(timeout=5)
            except Exception:
                try:
                    p.kill()
                except Exception:
                    pass

    def interrupt(self) -> None:
        """진행 중인 턴을 끊는다. 프로세스를 죽이고 --resume 으로 되살린다."""
        self.emit("log", text="중단 요청")
        self.stop()
        self.turn_done.set()
        self.busy = False
        with self.inbox.mutex:
            self.inbox.queue.clear()
        self.emit_state()

    # -- 입력 ---------------------------------------------------------------
    def submit(self, text: str) -> None:
        self.inbox.put(text)
        self.emit("user", text=text)
        self.emit_state()

    def _pump(self) -> None:
        while True:
            text = self.inbox.get()
            try:
                self.ensure()
                self.turn_done.clear()
                self._turn_text = []
                self._spoke = False
                self.busy = True
                self.emit_state()
                msg = {
                    "type": "user",
                    "message": {"role": "user", "content": [{"type": "text", "text": text}]},
                }
                p = self.proc
                p.stdin.write(json.dumps(msg, ensure_ascii=False) + "\n")
                p.stdin.flush()
                # 턴 종료(result 이벤트) 또는 프로세스 사망까지 대기
                while not self.turn_done.wait(timeout=1.0):
                    if not self.proc or self.proc.poll() is not None:
                        self.emit("error", text="claude 프로세스가 종료되었습니다")
                        break
            except Exception as exc:  # noqa: BLE001
                self.emit("error", text=f"전송 실패: {exc}")
            finally:
                self.busy = False
                self.emit_state()

    # -- 출력 ---------------------------------------------------------------
    def _read_stderr(self, p: subprocess.Popen) -> None:
        for line in p.stderr:
            line = line.rstrip()
            if line:
                log_line("stderr", {"project": self.name, "line": line[:500]})

    def _read_stdout(self, p: subprocess.Popen) -> None:
        for raw in p.stdout:
            raw = raw.strip()
            if not raw:
                continue
            try:
                ev = json.loads(raw)
            except json.JSONDecodeError:
                continue
            try:
                self._handle(ev)
            except Exception as exc:  # noqa: BLE001
                log_line("handle_error", {"project": self.name, "err": repr(exc)})
        # 스트림 종료
        self.turn_done.set()
        self.emit_state()

    def _handle(self, ev: dict) -> None:
        kind = ev.get("type")

        if kind == "system" and ev.get("subtype") == "init":
            self.session_id = ev.get("session_id") or self.session_id
            self.emit_state()
            return

        if kind == "stream_event":
            inner = ev.get("event") or {}
            if inner.get("type") == "content_block_delta":
                delta = inner.get("delta") or {}
                if delta.get("type") == "text_delta" and delta.get("text"):
                    self.emit("delta", text=delta["text"])
            return

        if kind == "assistant":
            msg = ev.get("message") or {}
            if ev.get("error") == "authentication_failed":
                self.emit(
                    "error",
                    text="claude CLI 가 로그인되어 있지 않습니다. 터미널에서 claude 를 실행해 /login 하세요.",
                )
                return
            for block in msg.get("content") or []:
                btype = block.get("type")
                if btype == "text":
                    txt = block.get("text") or ""
                    self._turn_text.append(txt)
                    spoken = SPEAK_RE.findall(txt)
                    body = SPEAK_RE.sub("", txt).strip()
                    if body:
                        self.emit("text", text=body)
                    for s in spoken:
                        s = " ".join(s.split())
                        if s:
                            self._spoke = True
                            self.emit("speak", text=s)
                elif btype == "tool_use":
                    self.emit(
                        "tool",
                        name=block.get("name") or "?",
                        detail=tool_detail(block.get("name") or "", block.get("input") or {}),
                    )
            return

        if kind == "result":
            text = ev.get("result") or ""
            body = SPEAK_RE.sub("", text).strip()
            spoken = SPEAK_RE.findall(text)
            self.last_result = body
            if ev.get("is_error"):
                self.emit("error", text=body or "실패")
            # result 는 마지막 assistant 메시지를 그대로 되풀이한다. 이미 읽어줬으면 건너뛴다.
            if not self._spoke:
                for s in spoken:
                    s = " ".join(s.split())
                    if s:
                        self._spoke = True
                        self.emit("speak", text=s)
            if not self._spoke and not ev.get("is_error"):
                # 모델이 <speak> 를 빼먹었을 때의 폴백: 본문 첫 문장
                fb = fallback_speak(body or "".join(self._turn_text))
                if fb:
                    self._spoke = True
                    self.emit("speak", text=fb)
            self.emit(
                "result",
                text=body,
                ok=not ev.get("is_error"),
                ms=ev.get("duration_ms"),
                cost=ev.get("total_cost_usd"),
                turns=ev.get("num_turns"),
            )
            log_line(
                "turn",
                {
                    "project": self.name,
                    "ms": ev.get("duration_ms"),
                    "cost": ev.get("total_cost_usd"),
                    "error": bool(ev.get("is_error")),
                },
            )
            self.turn_done.set()
            return


def fallback_speak(text: str, limit: int = 160) -> str:
    """<speak> 가 없을 때 읽어줄 한 줄을 만든다. 코드블록·기호를 걷어낸다."""
    if not text:
        return ""
    text = re.sub(r"```.*?```", " ", text, flags=re.S)
    text = re.sub(r"`[^`]*`", " ", text)
    text = re.sub(r"[*_#>|\[\]()]", " ", text)
    text = " ".join(text.split())
    if not text:
        return ""
    parts = re.split(r"(?<=[.!?。])\s+|(?<=다\.)\s+", text)
    out = ""
    for p in parts:
        if len(out) + len(p) > limit:
            break
        out = (out + " " + p).strip()
    return (out or text)[:limit]


# ── 세션 매니저 ──────────────────────────────────────────────────────────────────
class Hub:
    def __init__(self, cfg: dict) -> None:
        self.cfg = cfg
        self.bus = Bus()
        self.runners: dict[str, Runner] = {}
        self.lock = threading.Lock()
        projects = cfg.get("projects") or {}
        self.current = cfg.get("default_project") or (next(iter(projects), ""))

    def projects(self) -> dict[str, str]:
        return {k: str(v) for k, v in (self.cfg.get("projects") or {}).items()}

    def runner(self, name: str | None = None) -> Runner:
        name = name or self.current
        projects = self.cfg.get("projects") or {}
        if name not in projects:
            raise KeyError(f"등록되지 않은 프로젝트: {name}")
        with self.lock:
            r = self.runners.get(name)
            if r is None:
                r = Runner(name, Path(projects[name]), self.cfg, self.bus)
                self.runners[name] = r
            return r

    def switch(self, name: str) -> None:
        if name not in (self.cfg.get("projects") or {}):
            raise KeyError(name)
        self.current = name
        self.bus.publish({"type": "switch", "project": name})

    def state(self) -> dict:
        return {
            "current": self.current,
            "projects": self.projects(),
            "seq": self.bus.seq,
            "runners": {k: v.state() for k, v in self.runners.items()},
            "model": self.cfg.get("model"),
            "permission_mode": self.cfg.get("permission_mode"),
        }


# ── HTTP ─────────────────────────────────────────────────────────────────────────
class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "GlassCoder"
    hub: Hub = None  # type: ignore[assignment]

    def log_message(self, fmt, *args):  # 접근 로그 억제
        pass

    # -- helpers ------------------------------------------------------------
    def _token_ok(self, qs: dict) -> bool:
        want = str(self.hub.cfg.get("token") or "")
        if not want:
            return True
        got = (qs.get("k") or [None])[0]
        if got is None:
            got = self.headers.get("X-Token")
        if got is None:
            cookie = self.headers.get("Cookie") or ""
            m = re.search(r"gctoken=([^;]+)", cookie)
            got = m.group(1) if m else None
        return got == want

    def _send(self, code: int, body: bytes, ctype: str, extra: dict | None = None) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _json(self, obj, code: int = 200, extra: dict | None = None) -> None:
        self._send(code, json.dumps(obj, ensure_ascii=False).encode(), "application/json; charset=utf-8", extra)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:  # noqa: BLE001
            return {}

    # -- routes -------------------------------------------------------------
    def do_GET(self) -> None:  # noqa: N802
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        path = u.path

        if path == "/healthz":
            self._json({"ok": True})
            return

        if not self._token_ok(qs):
            self._send(401, b"unauthorized\n", "text/plain; charset=utf-8")
            return

        # 토큰이 쿼리로 들어왔으면 쿠키로 심어 정적 자원까지 통과시킨다.
        extra = {}
        if (qs.get("k") or [None])[0]:
            extra["Set-Cookie"] = f"gctoken={qs['k'][0]}; Path=/; Max-Age=2592000; SameSite=Lax"

        if path in ("/", "/index.html"):
            self._file(WEB / "index.html", extra)
            return
        if path == "/glass":
            self._file(WEB / "glass.html", extra)
            return

        if path == "/api/state":
            self._json(self.hub.state(), extra=extra)
            return
        if path == "/api/events":
            self._sse(int((qs.get("since") or [0])[0]))
            return

        # 정적 파일
        rel = path.lstrip("/")
        target = (WEB / rel).resolve()
        if str(target).startswith(str(WEB.resolve())) and target.is_file():
            self._file(target, extra)
            return
        self._send(404, b"not found\n", "text/plain; charset=utf-8")

    def do_POST(self) -> None:  # noqa: N802
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        if not self._token_ok(qs):
            self._json({"ok": False, "error": "unauthorized"}, 401)
            return
        body = self._body()
        path = u.path

        if path == "/api/say":
            text = (body.get("text") or "").strip()
            project = body.get("project") or None
            if not text:
                self._json({"ok": False, "error": "empty"}, 400)
                return
            try:
                r = self.hub.runner(project)
            except KeyError as exc:
                self._json({"ok": False, "error": str(exc)}, 400)
                return
            log_line("say", {"project": r.name, "text": text})
            r.submit(text)
            self._json({"ok": True, "project": r.name})
            return

        if path == "/api/control":
            action = body.get("action") or ""
            project = body.get("project") or None
            if action == "switch":
                try:
                    self.hub.switch(body.get("to") or "")
                except KeyError:
                    self._json({"ok": False, "error": "unknown project"}, 400)
                    return
                self._json({"ok": True, "current": self.hub.current})
                return
            if action == "mic":
                # 글래스에서 누른 "말하기" → 폰 PWA 가 받아서 마이크를 연다.
                self.hub.bus.publish({"type": "cmd", "action": "mic"})
                self._json({"ok": True})
                return
            if action in ("cancel", "interrupt"):
                try:
                    self.hub.runner(project).interrupt()
                except KeyError as exc:
                    self._json({"ok": False, "error": str(exc)}, 400)
                    return
                self._json({"ok": True})
                return
            if action == "restart":
                try:
                    r = self.hub.runner(project)
                except KeyError as exc:
                    self._json({"ok": False, "error": str(exc)}, 400)
                    return
                r.stop()
                r.session_id = None
                r.emit("log", text="세션 초기화")
                self._json({"ok": True})
                return
            if action == "ping":
                self.hub.bus.publish({"type": "log", "text": body.get("text") or "ping"})
                self._json({"ok": True})
                return
            self._json({"ok": False, "error": "unknown action"}, 400)
            return

        self._json({"ok": False, "error": "not found"}, 404)

    # -- static / sse -------------------------------------------------------
    def _file(self, p: Path, extra: dict | None = None) -> None:
        if not p.is_file():
            self._send(404, b"not found\n", "text/plain; charset=utf-8")
            return
        ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        self._send(200, p.read_bytes(), ctype, extra)

    def _sse(self, since: int) -> None:
        last = self.headers.get("Last-Event-ID")
        if last and last.isdigit():
            since = max(since, int(last))
        q, backlog = self.hub.bus.subscribe(since)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        try:
            self.wfile.write(b"retry: 2000\n\n")
            for ev in backlog:
                self._emit(ev)
            hello = dict(self.hub.state())
            hello["type"] = "hello"
            hello["id"] = self.hub.bus.seq
            self._emit(hello)
            while True:
                try:
                    ev = q.get(timeout=15)
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                    continue
                self._emit(ev)
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            self.hub.bus.unsubscribe(q)

    def _emit(self, ev: dict) -> None:
        data = json.dumps(ev, ensure_ascii=False)
        self.wfile.write(f"id: {ev.get('id', 0)}\ndata: {data}\n\n".encode())
        self.wfile.flush()


# ── 기동 ─────────────────────────────────────────────────────────────────────────
def load_config(path: Path) -> dict:
    cfg = dict(DEFAULT_CONFIG)
    if path.is_file():
        cfg.update(json.loads(path.read_text(encoding="utf-8")))
    if not cfg.get("projects"):
        cfg["projects"] = {"stocknews": str(Path("D:/git/stocknews"))}
    if not cfg.get("default_project"):
        cfg["default_project"] = next(iter(cfg["projects"]))
    return cfg


def lan_ip() -> str:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:  # noqa: BLE001
        return "127.0.0.1"
    finally:
        s.close()


def serve(hub: Hub) -> None:
    Handler.hub = hub
    cfg = hub.cfg
    host, port = cfg["host"], int(cfg["port"])
    httpd = ThreadingHTTPServer((host, port), Handler)
    httpd.daemon_threads = True

    tls_httpd = None
    cert, key = CERTS / "cert.pem", CERTS / "key.pem"
    if cfg.get("tls_port") and cert.is_file() and key.is_file():
        tls_httpd = ThreadingHTTPServer((host, int(cfg["tls_port"])), Handler)
        tls_httpd.daemon_threads = True
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(str(cert), str(key))
        tls_httpd.socket = ctx.wrap_socket(tls_httpd.socket, server_side=True)
        threading.Thread(target=tls_httpd.serve_forever, daemon=True).start()

    ip = lan_ip()
    tok = cfg.get("token") or ""
    q = f"?k={tok}" if tok else ""
    print("Glass Coder 릴레이 서버")
    print(f"  프로젝트 : {', '.join(cfg['projects'])}  (기본 {hub.current})")
    print(f"  모델/권한: {cfg.get('model')} / {cfg.get('permission_mode')}")
    print(f"  폰       : http://{ip}:{port}/{q}")
    print(f"  글래스   : http://{ip}:{port}/glass{q}")
    if tls_httpd:
        print(f"  HTTPS    : https://{ip}:{cfg['tls_port']}/{q}")
    else:
        print("  HTTPS    : certs/cert.pem 없음 → tools/make-cert.ps1 참고")
    print("  Ctrl+C 로 종료")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n종료 중...")
    finally:
        for r in list(hub.runners.values()):
            r.stop()


def main() -> None:
    cfg_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "config.json"
    cfg = load_config(cfg_path)
    missing = [k for k, v in cfg["projects"].items() if not Path(v).is_dir()]
    if missing:
        print(f"경고: 경로가 없는 프로젝트 {missing}", file=sys.stderr)
    serve(Hub(cfg))


if __name__ == "__main__":
    main()
