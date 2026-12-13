from __future__ import annotations

import hashlib
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..agents.analysis import compare_documents
from ..agents.guard import detect_injection
from ..audit import audit
from ..config import settings
from ..db import get_db
from ..ingest.parsers import ALLOWED_EXT, parse_file
from ..jobs import queue
from ..memory.search import index_source
from ..models import SECURITY_LEVELS, Chunk, Document, User
from .deps import current_user, to_dict

router = APIRouter(prefix="/api/documents", tags=["documents"])


@router.post("")
async def upload(file: UploadFile = File(...), project_id: int | None = Form(None),
                 security_level: str = Form("internal"), analyze: bool = Form(True), db: Session = Depends(get_db),
                 user: User = Depends(current_user)):
    name = Path(file.filename or "upload").name[:250]
    ext = Path(name).suffix.lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(400, f"허용되지 않는 형식({ext}). 허용: {', '.join(sorted(ALLOWED_EXT))}")
    if security_level not in SECURITY_LEVELS:
        raise HTTPException(400, "보안등급 오류")
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"{settings.max_upload_mb}MB 초과")
    sha = hashlib.sha256(data).hexdigest()
    settings.ensure_dirs()
    dest = settings.uploads_dir / sha[:2] / f"{uuid.uuid4().hex}{ext}"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    pr = parse_file(dest, ext)
    doc = Document(project_id=project_id, filename=name, ext=ext.lstrip("."), mime=file.content_type or "",
                   size=len(data), sha256=sha, storage_path=str(dest), security_level=security_level,
                   parse_status=pr.status, parser=pr.parser, parse_error=pr.error, parse_hint=pr.hint, text=pr.text or None,
                   char_count=len(pr.text or ""), page_count=pr.pages,
                   injection_flags=detect_injection(pr.text) or None)
    db.add(doc)
    db.commit()
    chunks = index_source(db, "document", doc.id, pr.text, project_id, security_level) if pr.text else 0
    job_id = None
    if analyze and (pr.text or pr.status == "needs_vision"):
        doc.analysis_status = "queued"
        db.commit()
        job, _ = queue.enqueue(db, "analyze_document", {"document_id": doc.id}, dedup_key=f"analyze:{doc.id}",
                               title=f"문서 분석: {name}", project_id=project_id)
        job_id = job.id
    dup = db.query(Document).filter(Document.sha256 == sha, Document.id != doc.id).count()
    audit(db, user.email, "document.upload", "document", doc.id, {"filename": name, "size": len(data),
                                                                  "level": security_level})
    return {**to_dict(doc, {"text"}), "chunks": chunks, "job_id": job_id, "duplicate_of_existing": dup > 0}


@router.get("")
def list_docs(project_id: int | None = None, kind: str | None = None, db: Session = Depends(get_db),
              _: User = Depends(current_user)):
    q = db.query(Document)
    if project_id:
        q = q.filter(Document.project_id == project_id)
    if kind:
        q = q.filter(Document.kind == kind)
    return [to_dict(d, {"text", "analysis_json"}) for d in q.order_by(Document.id.desc()).limit(500).all()]


@router.get("/{did}")
def get_doc(did: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    d = db.get(Document, did)
    if not d:
        raise HTTPException(404)
    out = to_dict(d, {"text"})
    out["text_preview"] = (d.text or "")[:5000]
    out["chunks"] = db.query(Chunk).filter(Chunk.source_type == "document", Chunk.source_id == did).count()
    return out


@router.get("/{did}/download")
def download(did: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    d = db.get(Document, did)
    if not d:
        raise HTTPException(404)
    p = Path(d.storage_path).resolve()
    base = settings.data_dir.resolve()
    if base not in p.parents or not p.exists():
        raise HTTPException(404, "파일 없음")
    audit(db, user.email, "document.download", "document", did)
    return FileResponse(p, filename=d.filename, media_type=d.mime or "application/octet-stream")


@router.post("/{did}/analyze")
def analyze(did: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    d = db.get(Document, did)
    if not d:
        raise HTTPException(404)
    d.analysis_status = "queued"
    db.commit()
    job, _created = queue.enqueue(db, "analyze_document", {"document_id": did}, title=f"문서 분석: {d.filename}",
                                  project_id=d.project_id)
    return {"job_id": job.id}


class CompareIn(BaseModel):
    previous_id: int
    current_id: int


@router.post("/compare")
def compare(body: CompareIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    a, b = db.get(Document, body.previous_id), db.get(Document, body.current_id)
    if not a or not b:
        raise HTTPException(404)
    if not a.analysis_json or not b.analysis_json:
        raise HTTPException(400, "두 문서 모두 분석이 완료되어야 비교할 수 있습니다")
    return compare_documents(db, a, b)


@router.delete("/{did}")
def delete(did: int, confirm: bool = False, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """사용자가 직접 요청한 삭제만 허용(confirm=true 필수). AI는 이 API를 호출하지 않는다."""
    if not confirm:
        raise HTTPException(400, "삭제 확인(confirm=true)이 필요합니다")
    d = db.get(Document, did)
    if not d:
        raise HTTPException(404)
    db.query(Chunk).filter(Chunk.source_type == "document", Chunk.source_id == did).delete()
    p = Path(d.storage_path)
    db.delete(d)
    db.commit()
    try:
        if settings.data_dir.resolve() in p.resolve().parents:
            p.unlink(missing_ok=True)
    except OSError:
        pass
    audit(db, user.email, "document.delete", "document", did, {"filename": d.filename})
    return {"ok": True}
