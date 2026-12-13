"""환경 설정. backend/.env 를 읽는다(외부 dotenv 의존성 없이 간단 파서)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip(), v.strip().strip('"').strip("'")
        # 이미 프로세스 환경에 값이 있으면 그것을 우선
        if k and v and not os.environ.get(k):
            os.environ[k] = v


_load_dotenv(BACKEND_DIR / ".env")


def _bool(name: str, default: bool = False) -> bool:
    v = os.environ.get(name)
    if v is None or v == "":
        return default
    return v.strip().lower() in {"1", "true", "yes", "on"}


@dataclass
class Settings:
    host: str = field(default_factory=lambda: os.environ.get("SO_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: int(os.environ.get("SO_PORT", "8810")))
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("SO_DATA_DIR") or (BACKEND_DIR / "data")))
    database_url: str = field(default_factory=lambda: os.environ.get("DATABASE_URL", ""))
    timezone: str = field(default_factory=lambda: os.environ.get("SO_TIMEZONE", "Asia/Seoul"))
    cookie_secure: bool = field(default_factory=lambda: _bool("SO_COOKIE_SECURE"))
    master_key: str = field(default_factory=lambda: os.environ.get("SO_MASTER_KEY", ""))
    force_mock: bool = field(default_factory=lambda: _bool("SO_FORCE_MOCK"))
    anthropic_base_url: str = field(
        default_factory=lambda: os.environ.get("SO_ANTHROPIC_BASE_URL", "https://api.anthropic.com"))
    daily_cost_limit: float = field(default_factory=lambda: float(os.environ.get("SO_DAILY_COST_LIMIT", "5")))
    monthly_cost_limit: float = field(default_factory=lambda: float(os.environ.get("SO_MONTHLY_COST_LIMIT", "50")))
    max_upload_mb: int = 50

    def __post_init__(self) -> None:
        if not self.data_dir.is_absolute():
            self.data_dir = (BACKEND_DIR / self.data_dir).resolve()
        if not self.database_url:
            self.database_url = f"sqlite:///{(self.data_dir / 'office.db').as_posix()}"

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def generated_dir(self) -> Path:
        return self.data_dir / "generated"

    @property
    def backups_dir(self) -> Path:
        return self.data_dir / "backups"

    def ensure_dirs(self) -> None:
        for d in (self.data_dir, self.uploads_dir, self.generated_dir, self.backups_dir):
            d.mkdir(parents=True, exist_ok=True)


settings = Settings()
