"""색인 + 하이브리드 검색 (BM25 키워드 + 임베딩 코사인, RRF 결합)."""
from __future__ import annotations

import math
from collections import Counter
from dataclasses import dataclass

import numpy as np
from sqlalchemy.orm import Session

from ..ingest.chunk import chunk_text
from ..models import SECURITY_LEVELS, Chunk, Document, Memory
from .embed import from_blob, get_embedder, to_blob
from .tokenize import tokens


def level_rank(level: str) -> int:
    return SECURITY_LEVELS.index(level) if level in SECURITY_LEVELS else len(SECURITY_LEVELS)


# ---------------- 색인 ----------------
def index_source(db: Session, source_type: str, source_id: int, text: str, project_id: int | None,
                 security_level: str) -> int:
    db.query(Chunk).filter(Chunk.source_type == source_type, Chunk.source_id == source_id).delete()
    parts = chunk_text(text)
    if not parts:
        db.commit()
        return 0
    emb = get_embedder(db)
    vecs = emb.embed(parts)
    for i, (t, v) in enumerate(zip(parts, vecs)):
        db.add(Chunk(source_type=source_type, source_id=source_id, project_id=project_id, ord=i, text=t,
                     embedding=to_blob(v), embed_model=emb.name, security_level=security_level))
    db.commit()
    return len(parts)


def index_memory(db: Session, m: Memory) -> None:
    if m.status != "active":
        db.query(Chunk).filter(Chunk.source_type == "memory", Chunk.source_id == m.id).delete()
        db.commit()
        return
    index_source(db, "memory", m.id, f"{m.title}\n{m.content}", m.project_id, m.security_level)


def reindex_all(db: Session) -> int:
    n = 0
    for d in db.query(Document).filter(Document.text.isnot(None)).all():
        n += index_source(db, "document", d.id, d.text or "", d.project_id, d.security_level)
    for m in db.query(Memory).filter(Memory.status == "active").all():
        index_memory(db, m)
        n += 1
    return n


# ---------------- 검색 ----------------
@dataclass
class Hit:
    chunk_id: int
    source_type: str
    source_id: int
    project_id: int | None
    text: str
    score: float
    security_level: str
    title: str = ""
    created_at: str = ""
    kw_rank: int | None = None
    vec_rank: int | None = None


def _bm25(query_toks: list[str], docs: list[list[str]], k1: float = 1.5, b: float = 0.75) -> list[float]:
    n = len(docs)
    if n == 0:
        return []
    avgdl = sum(len(d) for d in docs) / n or 1.0
    df: Counter[str] = Counter()
    for d in docs:
        df.update(set(d))
    q = Counter(query_toks)
    scores = []
    for d in docs:
        tf = Counter(d)
        s = 0.0
        for term, qf in q.items():
            if term not in tf:
                continue
            idf = math.log(1 + (n - df[term] + 0.5) / (df[term] + 0.5))
            s += idf * (tf[term] * (k1 + 1)) / (tf[term] + k1 * (1 - b + b * len(d) / avgdl)) * qf
        scores.append(s)
    return scores


def search(db: Session, query: str, *, project_id: int | None = None, include_global: bool = True,
           max_level: str = "secret", source_types: tuple[str, ...] = ("document", "memory"), k: int = 8,
           rrf_k: int = 60) -> list[Hit]:
    q = db.query(Chunk).filter(Chunk.source_type.in_(source_types))
    if project_id is not None:
        if include_global:
            q = q.filter((Chunk.project_id == project_id) | (Chunk.project_id.is_(None)))
        else:
            q = q.filter(Chunk.project_id == project_id)
    allowed = SECURITY_LEVELS[: level_rank(max_level) + 1]
    q = q.filter(Chunk.security_level.in_(allowed))
    chunks = q.all()
    if not chunks or not query.strip():
        return []

    # 키워드
    qt = tokens(query)
    kw = _bm25(qt, [tokens(c.text) for c in chunks])
    kw_order = [i for i in sorted(range(len(chunks)), key=lambda i: -kw[i]) if kw[i] > 0]

    # 벡터 (같은 임베딩 모델로 색인된 청크만)
    emb = get_embedder(db)
    qv = emb.embed([query])[0]
    vec_scores = []
    for i, c in enumerate(chunks):
        if c.embedding and c.embed_model == emb.name:
            v = from_blob(c.embedding)
            if v.shape == qv.shape:
                vec_scores.append((i, float(np.dot(qv, v))))
    vec_order = [i for i, s in sorted(vec_scores, key=lambda x: -x[1]) if s > 0.05]

    fused: dict[int, float] = {}
    kw_rank = {i: r for r, i in enumerate(kw_order)}
    vec_rank = {i: r for r, i in enumerate(vec_order)}
    for i, r in kw_rank.items():
        fused[i] = fused.get(i, 0) + 1 / (rrf_k + r + 1)
    for i, r in vec_rank.items():
        fused[i] = fused.get(i, 0) + 1 / (rrf_k + r + 1)
    top = sorted(fused.items(), key=lambda x: -x[1])[:k]

    # 출처 메타데이터
    doc_ids = {chunks[i].source_id for i, _ in top if chunks[i].source_type == "document"}
    mem_ids = {chunks[i].source_id for i, _ in top if chunks[i].source_type == "memory"}
    docs = {d.id: d for d in db.query(Document).filter(Document.id.in_(doc_ids)).all()} if doc_ids else {}
    mems = {m.id: m for m in db.query(Memory).filter(Memory.id.in_(mem_ids)).all()} if mem_ids else {}
    hits = []
    for i, score in top:
        c = chunks[i]
        if c.source_type == "document" and c.source_id in docs:
            title, created = docs[c.source_id].filename, docs[c.source_id].created_at
        elif c.source_type == "memory" and c.source_id in mems:
            title, created = f"[{mems[c.source_id].type}] {mems[c.source_id].title}", mems[c.source_id].updated_at
        else:
            continue
        hits.append(Hit(chunk_id=c.id, source_type=c.source_type, source_id=c.source_id, project_id=c.project_id,
                        text=c.text, score=round(score, 5), security_level=c.security_level, title=title,
                        created_at=created.isoformat() if created else "", kw_rank=kw_rank.get(i),
                        vec_rank=vec_rank.get(i)))
    return hits
