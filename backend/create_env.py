"""Creates .env with a random JWT secret. Never overwrites an existing file."""
import secrets
from pathlib import Path

here = Path(__file__).parent
target = here / ".env"
if target.exists():
    raise SystemExit("Το .env υπάρχει ήδη, δεν το πείραξα.")
text = (here / ".env.example").read_text(encoding="utf-8")
text = text.replace("JWT_SECRET=\n", f"JWT_SECRET={secrets.token_hex(32)}\n")
target.write_text(text, encoding="utf-8")
print(f"Δημιουργήθηκε: {target}")
