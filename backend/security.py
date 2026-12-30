import base64
import hashlib
import hmac
import os
import secrets
import time
from typing import Dict, Tuple

import pyotp

SECRET_KEY = os.environ.get("FARZAD_SECRET_KEY") or secrets.token_hex(32)
LOCK_SECONDS = 30
MAX_FAILS = 5
_FAILED_LOGINS: Dict[str, Tuple[int, float]] = {}


def hash_password(password: str, salt: str | None = None) -> Tuple[str, str]:
    s = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), s.encode("utf-8"), 120_000)
    return dk.hex(), s


def verify_password(password: str, expected_hash: str, salt: str) -> bool:
    computed, _ = hash_password(password, salt)
    return hmac.compare_digest(computed, expected_hash)


def check_rate_limit(key: str) -> Tuple[bool, int]:
    entry = _FAILED_LOGINS.get(key)
    if not entry:
        return True, 0
    fails, locked_until = entry
    now = time.time()
    if locked_until > now:
        return False, int(locked_until - now) + 1
    if fails >= MAX_FAILS and locked_until <= now:
        _FAILED_LOGINS.pop(key, None)
    return True, 0


def record_failure(key: str) -> None:
    fails, _ = _FAILED_LOGINS.get(key, (0, 0.0))
    fails += 1
    locked_until = time.time() + LOCK_SECONDS if fails >= MAX_FAILS else 0.0
    _FAILED_LOGINS[key] = (fails, locked_until)


def clear_failures(key: str) -> None:
    _FAILED_LOGINS.pop(key, None)


def create_session_token(username: str, ttl_seconds: int = 86_400) -> str:
    exp = int(time.time()) + ttl_seconds
    payload = f"{username}:{exp}".encode("utf-8")
    b64 = base64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")
    sig = hmac.new(SECRET_KEY.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def verify_session_token(token: str | None) -> str | None:
    if not token or "." not in token:
        return None
    b64, sig = token.split(".", 1)
    expected = hmac.new(SECRET_KEY.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    pad = "=" * ((4 - len(b64) % 4) % 4)
    try:
        raw = base64.urlsafe_b64decode((b64 + pad).encode("ascii")).decode("utf-8")
        username, exp_str = raw.rsplit(":", 1)
        if int(exp_str) < int(time.time()):
            return None
        return username
    except Exception:
        return None


def verify_totp(secret: str, code: str) -> bool:
    if not secret or not code:
        return False
    return pyotp.TOTP(secret).verify(code.strip(), valid_window=1)


def new_totp_secret() -> str:
    return pyotp.random_base32()
