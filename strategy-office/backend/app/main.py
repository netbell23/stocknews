"""FastAPI 진입점.  uvicorn app.main:app --host 127.0.0.1 --port 8810"""
from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .api import auth, documents, kakao, memory, ops, projects, work
from .config import settings
from .db import get_engine, session_scope
from .seed import ensure_seed

app = FastAPI(title="Personal AI Strategy Office", version="0.1.0")

MUTATING = {"POST", "PUT", "PATCH", "DELETE"}


@app.middleware("http")
async def security_mw(request: Request, call_next):  # noqa: ANN001, ANN201
    # CSRF: 상태 변경 요청은 커스텀 헤더 필수 (CORS 를 열지 않았으므로 타 사이트는 이 헤더를 보낼 수 없다)
    if request.method in MUTATING and request.url.path.startswith("/api/"):
        if request.headers.get("x-so-csrf") != "1":
            return JSONResponse({"detail": "CSRF 헤더 누락"}, status_code=403)
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "same-origin"
    return resp


@app.on_event("startup")
def _startup() -> None:
    settings.ensure_dirs()
    get_engine()
    with session_scope() as db:
        ensure_seed(db)


@app.get("/api/health")
def health():
    return {"ok": True, "force_mock": settings.force_mock}


for r in (auth.router, projects.router, documents.router, memory.router, work.router, ops.router, kakao.router):
    app.include_router(r)
