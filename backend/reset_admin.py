#!/usr/bin/env python3
import sys

sys.path.insert(0, "/opt/farzad/app")
from database import get_conn, init_db, utcnow
from security import hash_password


def main() -> None:
    if len(sys.argv) < 3:
        print("Usage: reset_admin.py <username> <password>")
        raise SystemExit(1)
    username, password = sys.argv[1].strip(), sys.argv[2]
    init_db()
    pw_hash, salt = hash_password(password)
    with get_conn() as conn:
        existing = conn.execute("SELECT id FROM admins WHERE username = ?", (username,)).fetchone()
        if existing:
            conn.execute(
                "UPDATE admins SET password_hash = ?, salt = ? WHERE id = ?",
                (pw_hash, salt, existing["id"]),
            )
        else:
            conn.execute(
                "INSERT INTO admins (username, password_hash, salt, role, created_at) VALUES (?, ?, ?, 'owner', ?)",
                (username, pw_hash, salt, utcnow()),
            )
    print(f"Admin credentials saved for {username}")


if __name__ == "__main__":
    main()
