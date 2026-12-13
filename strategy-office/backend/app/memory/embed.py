"""임베더. 기본은 로컬 해시 임베딩(외부 전송 없음, 비용 0).

local-hash-v1 은 단어·문자 n-gram 을 해싱한 '어휘 기반' 벡터다. 의미(동의어) 검색 능력은 제한적이며,
OpenAI/Gemini 임베딩 키가 있으면 설정에서 교체 후 재색인할 수 있다(그 경로는 키가 없어 미검증).
"""
from __future__ import annotations

import hashlib
import re

import httpx
import numpy as np

from .tokenize import tokens

DIM = 768


def _h(feature: str) -> tuple[int, float]:
    d = hashlib.blake2b(feature.encode(), digest_size=8).digest()
    v = int.from_bytes(d, "little")
    return v % DIM, (1.0 if (v >> 63) & 1 else -1.0)


def local_hash_embed(text: str) -> np.ndarray:
    vec = np.zeros(DIM, dtype=np.float32)
    toks = tokens(text)
    feats = list(toks)
    feats += [f"{a}|{b}" for a, b in zip(toks, toks[1:])]  # 인접 토큰 쌍
    compact = re.sub(r"\s+", "", text.lower())
    feats += [compact[i:i + 3] for i in range(0, max(0, len(compact) - 2))]  # 문자 trigram
    for f in feats:
        i, s = _h(f)
        vec[i] += s
    n = float(np.linalg.norm(vec))
    return vec / n if n > 0 else vec


class Embedder:
    def __init__(self, provider: str = "local", model: str = "local-hash-v1", api_key: str | None = None):
        self.provider, self.model, self.api_key = provider, model, api_key

    @property
    def name(self) -> str:
        return self.model if self.provider == "local" else f"{self.provider}:{self.model}"

    def embed(self, texts: list[str]) -> list[np.ndarray]:
        if self.provider == "openai" and self.api_key:
            r = httpx.post("https://api.openai.com/v1/embeddings", timeout=120,
                           headers={"Authorization": f"Bearer {self.api_key}"},
                           json={"model": self.model, "input": texts})
            r.raise_for_status()
            return [self._norm(np.array(d["embedding"], dtype=np.float32)) for d in r.json()["data"]]
        if self.provider == "gemini" and self.api_key:
            out = []
            for t in texts:
                r = httpx.post(f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:embedContent",
                               headers={"x-goog-api-key": self.api_key}, timeout=120,
                               json={"content": {"parts": [{"text": t}]}})
                r.raise_for_status()
                out.append(self._norm(np.array(r.json()["embedding"]["values"], dtype=np.float32)))
            return out
        return [local_hash_embed(t) for t in texts]

    @staticmethod
    def _norm(v: np.ndarray) -> np.ndarray:
        n = float(np.linalg.norm(v))
        return v / n if n > 0 else v


def get_embedder(db) -> Embedder:  # noqa: ANN001
    from .. import appsettings
    cfg = appsettings.get(db, "embedding") or {}
    prov = cfg.get("provider", "local")
    if prov == "local":
        return Embedder()
    key, _ = appsettings.api_key(db, prov)
    if not key:
        return Embedder()  # 키가 없으면 로컬로 강등
    return Embedder(prov, cfg.get("model", ""), key)


def to_blob(v: np.ndarray) -> bytes:
    return v.astype(np.float32).tobytes()


def from_blob(b: bytes) -> np.ndarray:
    return np.frombuffer(b, dtype=np.float32)
