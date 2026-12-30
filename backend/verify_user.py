#!/usr/bin/env python3
"""OpenVPN auth-user-pass-verify script (via-file) for Farzad Panel."""
import sys
from datetime import datetime, timezone

sys.path.insert(0, "/opt/farzad/app")
from database import get_conn
from security import verify_password


def main() -> int:
    if len(sys.argv) < 2:
        return 1
    with open(sys.argv[1], "r", encoding="utf-8") as fh:
        lines = [line.strip() for line in fh.readlines()]
    if len(lines) < 2:
        return 1
    username, password = lines[0], lines[1]

    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM clients WHERE vpn_username = ? LIMIT 1", (username,)
        ).fetchone()
    if not row:
        return 1
    if row["status"] != "active":
        return 1
    if not verify_password(password, row["vpn_password_hash"], row["vpn_password_salt"]):
        return 1

    exp = row["expires_at"]
    if exp:
        try:
            exp_dt = datetime.fromisoformat(exp.replace("Z", "+00:00"))
            if exp_dt < datetime.now(timezone.utc):
                return 1
        except Exception:
            pass

    total_limit = float(row["total_limit_gb"] or 0)
    used = float(row["download_gb"] or 0) + float(row["upload_gb"] or 0)
    if total_limit > 0 and used >= total_limit:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
