"""Starts the app in Docker. Creates the JWT secret once and keeps it in a volume."""
import os
import secrets
from pathlib import Path

target = Path("/data/jwt_secret")
if not os.environ.get("JWT_SECRET"):
    if not target.exists() or not target.read_text():
        target.touch(mode=0o600)
        target.write_text(secrets.token_hex(32))
    os.environ["JWT_SECRET"] = target.read_text()
os.execvp("python", ["python", "-m", "uvicorn", "app.main:create_app", "--factory",
                     "--host", "0.0.0.0", "--port", os.environ.get("PORT") or "8000"])
