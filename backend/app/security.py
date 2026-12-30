from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

TOKEN_LIFETIME = timedelta(minutes=30)  # then the password is asked again
_hasher = PasswordHasher()
_dummy_hash = _hasher.hash("no such user")


def hash_password(password):
    return _hasher.hash(password)


def verify_password(password, password_hash):
    """Pass None for an unknown user: it takes as long as a real check."""
    try:
        return _hasher.verify(password_hash or _dummy_hash, password) and password_hash is not None
    except (VerificationError, InvalidHashError):
        return False


def create_token(user_id, secret):
    expires = datetime.now(timezone.utc) + TOKEN_LIFETIME
    return jwt.encode({"sub": str(user_id), "exp": expires}, secret, algorithm="HS256")


def read_token(token, secret):
    """The user id, or None for an invalid or expired token."""
    try:
        claims = jwt.decode(token, secret, algorithms=["HS256"], options={"require": ["exp", "sub"]})
        return int(claims["sub"])
    except (jwt.InvalidTokenError, ValueError):
        return None
