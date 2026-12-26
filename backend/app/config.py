"""Settings from environment variables or backend/.env."""
import os
import sys
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv
from psycopg.conninfo import make_conninfo


@dataclass(frozen=True)
class Settings:
    dsn: str
    jwt_secret: str
    anthropic_api_key: str | None = None
    ai_model: str = "claude-opus-5-6"
    frontend_dir: str | None = None
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.6-flash"
    public_demo: bool = False
    max_upload_mb: int = 20


def load_settings():
    load_dotenv(Path(__file__).parent.parent / ".env", encoding="utf-8")
    env = os.environ
    missing = [name for name in ("DATABASE_URL", "JWT_SECRET") if not env.get(name)]
    if missing:
        raise RuntimeError(f"Λείπουν ρυθμίσεις από το .env: {', '.join(missing)}")
    if len(env["JWT_SECRET"]) < 32:
        raise RuntimeError("Το JWT_SECRET πρέπει να έχει τουλάχιστον 32 χαρακτήρες")
    password = env.get("DATABASE_PASSWORD")
    dsn = make_conninfo(env["DATABASE_URL"], **({"password": password} if password else {}))
    return Settings(
        dsn=dsn,
        jwt_secret=env["JWT_SECRET"],
        anthropic_api_key=env.get("ANTHROPIC_API_KEY") or None,
        ai_model=env.get("AI_MODEL") or "claude-opus-5-6",
        frontend_dir=env.get("FRONTEND_DIR") or None,
        gemini_api_key=env.get("GEMINI_API_KEY") or None,
        gemini_model=env.get("GEMINI_MODEL") or "gemini-3.6-flash",
        public_demo=env.get("PUBLIC_DEMO") == "1",
        max_upload_mb=int(env.get("MAX_UPLOAD_MB") or 20),
    )


def add_database_package():
    """Makes insightflow_db importable when it lives in another folder."""
    load_dotenv(Path(__file__).parent.parent / ".env", encoding="utf-8")
    path = os.environ.get("INSIGHTFLOW_DB_PATH")
    if path and path not in sys.path:
        sys.path.append(path)
