import JSZip from 'jszip';
import { FIXED_SIGNATURE, FarzadClient, PanelSettings } from '../types/farzad';
import {
  generateExitServerScript,
  generateFarzadCliScript,
  generateFarzadInstallSh,
  generateIranTunnelScript,
  generateNodeJoinScript,
} from './farzadGenerators';

const REQUIREMENTS_TXT = `fastapi>=0.115.0
uvicorn[standard]>=0.30.0
pydantic>=2.7.0
pyotp>=2.9.0
python-multipart>=0.0.9
`;

const SECURITY_PY = `import base64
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
`;

const DATABASE_PY = `import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone

DATA_DIR = os.environ.get("FARZAD_DATA_DIR", "/opt/farzad/data")
DB_PATH = os.path.join(DATA_DIR, "farzad.db")


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_db() -> None:
    os.makedirs(DATA_DIR, exist_ok=True)
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS admins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'owner',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS nodes (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                country_code TEXT NOT NULL DEFAULT 'DE',
                country_name_fa TEXT NOT NULL DEFAULT '',
                country_name_en TEXT NOT NULL DEFAULT '',
                role TEXT NOT NULL DEFAULT 'exit',
                primary_ip TEXT NOT NULL DEFAULT '',
                extra_ips TEXT NOT NULL DEFAULT '',
                domain TEXT NOT NULL DEFAULT '',
                connected_exit_id TEXT,
                mode TEXT NOT NULL DEFAULT 'direct',
                status TEXT NOT NULL DEFAULT 'active',
                token TEXT NOT NULL,
                last_heartbeat TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS plans (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                duration_value INTEGER NOT NULL DEFAULT 30,
                duration_unit TEXT NOT NULL DEFAULT 'days',
                total_limit_gb REAL NOT NULL DEFAULT 0,
                daily_limit_gb REAL NOT NULL DEFAULT 0,
                speed_limit_mbps REAL NOT NULL DEFAULT 0,
                protocol TEXT NOT NULL DEFAULT 'udp',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS clients (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uid TEXT UNIQUE NOT NULL,
                name TEXT UNIQUE NOT NULL,
                display_name TEXT,
                protocol TEXT NOT NULL DEFAULT 'udp',
                port INTEGER NOT NULL DEFAULT 1194,
                node_id TEXT NOT NULL DEFAULT 'node-main',
                endpoint_override TEXT NOT NULL DEFAULT '',
                speed_limit_mbps REAL NOT NULL DEFAULT 0,
                daily_limit_gb REAL NOT NULL DEFAULT 0,
                total_limit_gb REAL NOT NULL DEFAULT 0,
                duration_value INTEGER NOT NULL DEFAULT 30,
                duration_unit TEXT NOT NULL DEFAULT 'days',
                created_at TEXT NOT NULL,
                expires_at TEXT,
                status TEXT NOT NULL DEFAULT 'active',
                download_gb REAL NOT NULL DEFAULT 0,
                upload_gb REAL NOT NULL DEFAULT 0,
                today_gb REAL NOT NULL DEFAULT 0,
                download_password TEXT NOT NULL,
                vpn_username TEXT NOT NULL,
                vpn_password_hash TEXT NOT NULL,
                vpn_password_salt TEXT NOT NULL,
                vpn_password_plain TEXT NOT NULL,
                primary_dns TEXT NOT NULL DEFAULT '1.1.1.1',
                secondary_dns TEXT NOT NULL DEFAULT '1.0.0.1',
                sub_token TEXT UNIQUE NOT NULL
            );
            """
        )


@contextmanager
def get_conn():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()
`;

const VERIFY_USER_PY = `#!/usr/bin/env python3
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
`;

const RESET_ADMIN_PY = `#!/usr/bin/env python3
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
`;

const OPENVPN_MANAGER_PY = `import os
import re
import subprocess
from pathlib import Path

EASYRSA_DIR = Path("/etc/openvpn/easy-rsa")
SERVER_DIR = Path("/etc/openvpn/server")
CCD_DIR = Path("/etc/openvpn/ccd")


def sanitize_slug(raw: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9_-]+", "-", (raw or "").strip().lower()).strip("-")
    return s[:40] or "client"


def _read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8").strip() if path.exists() else ""


def _run(cmd: list[str], cwd: Path | None = None) -> None:
    subprocess.run(cmd, cwd=str(cwd) if cwd else None, check=False)


def issue_client_cert(cn: str) -> None:
    if not EASYRSA_DIR.exists():
        return
    cert_path = EASYRSA_DIR / "pki" / "issued" / f"{cn}.crt"
    if cert_path.exists():
        return
    env = os.environ.copy()
    env["EASYRSA_BATCH"] = "1"
    subprocess.run(
        ["./easyrsa", "build-client-full", cn, "nopass"],
        cwd=str(EASYRSA_DIR),
        env=env,
        check=False,
    )


def revoke_client_cert(cn: str) -> None:
    if not EASYRSA_DIR.exists():
        return
    env = os.environ.copy()
    env["EASYRSA_BATCH"] = "1"
    subprocess.run(["./easyrsa", "revoke", cn], cwd=str(EASYRSA_DIR), env=env, check=False)
    subprocess.run(["./easyrsa", "gen-crl"], cwd=str(EASYRSA_DIR), env=env, check=False)
    crl_src = EASYRSA_DIR / "pki" / "crl.pem"
    if crl_src.exists():
        crl_dst = SERVER_DIR / "crl.pem"
        crl_dst.write_bytes(crl_src.read_bytes())
        crl_dst.chmod(0o644)


def set_ccd_disabled(cn: str, disabled: bool) -> None:
    CCD_DIR.mkdir(parents=True, exist_ok=True)
    ccd_file = CCD_DIR / cn
    if disabled:
        ccd_file.write_text("disable\\n", encoding="utf-8")
    elif ccd_file.exists():
        content = ccd_file.read_text(encoding="utf-8")
        cleaned = "\\n".join(line for line in content.splitlines() if line.strip() != "disable")
        ccd_file.write_text((cleaned + "\\n") if cleaned else "", encoding="utf-8")


def build_ovpn(client: dict, proto: str, settings: dict) -> str:
    cn = sanitize_slug(client["name"])
    endpoint = client.get("endpoint_override") or settings.get("server_ip") or "SERVER_IP"
    port = int(settings.get("tcp_port", 8443) if proto == "tcp" else settings.get("udp_port", 1194))
    dns1 = (client.get("primary_dns") or settings.get("dns") or "1.1.1.1").strip()
    dns2 = (client.get("secondary_dns") or "").strip()
    cipher = settings.get("cipher", "AES-256-GCM")
    auth = settings.get("auth", "SHA256")
    tls_mode = settings.get("tls_mode", "tls-crypt")

    ca = _read_text(SERVER_DIR / "ca.crt")
    cert = _read_text(EASYRSA_DIR / "pki" / "issued" / f"{cn}.crt")
    key = _read_text(EASYRSA_DIR / "pki" / "private" / f"{cn}.key")
    tls_key = _read_text(SERVER_DIR / ("tc.key" if tls_mode == "tls-crypt" else "ta.key"))

    lines = [
        f"# Farzad Panel — {cn} ({proto.upper()})",
        f"# OpenVPN App Username: {client['vpn_username']}",
        f"# OpenVPN App Password: {client['vpn_password_plain']}",
        f"# Channel: ${FIXED_SIGNATURE.channel}",
        "client",
        "dev tun",
        f"proto {proto}",
        f"remote {endpoint} {port}",
        "resolv-retry infinite",
        "nobind",
        "persist-key",
        "persist-tun",
        "remote-cert-tls server",
        "auth-user-pass",
        f"dhcp-option DNS {dns1}" if dns1 else "",
        f"dhcp-option DNS {dns2}" if dns2 else "",
        f"cipher {cipher}",
        f"data-ciphers {cipher}:AES-128-GCM",
        f"auth {auth}",
        "auth-nocache",
        "ignore-unknown-option block-outside-dns",
        "setenv opt block-outside-dns",
        "tun-mtu 1420",
        "mssfix 1380" if proto == "udp" else "",
        "key-direction 1" if tls_mode == "tls-auth" else "",
        "verb 3",
        "",
        "<ca>",
        ca,
        "</ca>",
        "",
        "<cert>",
        cert,
        "</cert>",
        "",
        "<key>",
        key,
        "</key>",
        "",
        f"<{tls_mode}>",
        tls_key,
        f"</{tls_mode}>",
    ]
    return "\\n".join(line for line in lines if line is not None) + "\\n"
`;

const MAIN_PY = `import io
import os
import secrets
import shutil
import time
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Response
from fastapi.responses import HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from database import DB_PATH, get_conn, init_db, utcnow
from openvpn_manager import (
    build_ovpn,
    issue_client_cert,
    revoke_client_cert,
    sanitize_slug,
    set_ccd_disabled,
)
from security import (
    check_rate_limit,
    clear_failures,
    create_session_token,
    hash_password,
    new_totp_secret,
    record_failure,
    verify_password,
    verify_session_token,
    verify_totp,
)

app = FastAPI(title="Farzad Panel API", version="1.0.0")
WEB_DIR = Path("/opt/farzad/web")


@app.on_event("startup")
def startup() -> None:
    init_db()
    with get_conn() as conn:
        cnt = conn.execute("SELECT COUNT(*) FROM admins").fetchone()[0]
        if cnt == 0:
            admin_user = os.environ.get("ADMIN_USER", "admin")
            admin_pass = os.environ.get("ADMIN_PASS") or secrets.token_urlsafe(9)
            pw_hash, salt = hash_password(admin_pass)
            conn.execute(
                "INSERT INTO admins (username, password_hash, salt, role, created_at) VALUES (?, ?, ?, 'owner', ?)",
                (admin_user, pw_hash, salt, utcnow()),
            )
            print(f"[Farzad] Initial admin created -> {admin_user} / {admin_pass}")

        n_cnt = conn.execute("SELECT COUNT(*) FROM nodes").fetchone()[0]
        if n_cnt == 0:
            conn.execute(
                "INSERT INTO nodes (id, name, country_code, country_name_fa, country_name_en, role, primary_ip, token, last_heartbeat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                ("node-main", "Main", "DE", "سرور اصلی", "Main Server", "main", os.environ.get("HOST", ""), f"fzd_{secrets.token_hex(8)}", utcnow()),
            )


def get_current_admin(authorization: Optional[str] = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized")
    token = authorization.split(" ", 1)[1].strip()
    username = verify_session_token(token)
    if not username:
        raise HTTPException(status_code=401, detail="Session expired")
    return username


def get_settings_map() -> dict:
    defaults = {
        "server_ip": os.environ.get("HOST", ""),
        "udp_port": os.environ.get("UDP_PORT", "1194"),
        "tcp_port": os.environ.get("TCP_PORT", "8443"),
        "panel_port": os.environ.get("PANEL_PORT", "8080"),
        "portal_port": os.environ.get("PORTAL_PORT", "8089"),
        "dns": "1.1.1.1",
        "secondary_dns": "1.0.0.1",
        "cipher": "AES-256-GCM",
        "auth": "SHA256",
        "tls_mode": "tls-crypt",
        "two_factor_enabled": "0",
        "two_factor_secret": "",
    }
    with get_conn() as conn:
        for row in conn.execute("SELECT key, value FROM settings").fetchall():
            defaults[row["key"]] = row["value"]
    return defaults


class LoginIn(BaseModel):
    username: str
    password: str
    totp: str = ""


class ClientCreateIn(BaseModel):
    name: str
    display_name: Optional[str] = None
    protocol: Literal["udp", "tcp", "both"] = "udp"
    node_id: str = "node-main"
    endpoint_override: str = ""
    speed_limit_mbps: float = 0
    daily_limit_gb: float = 0
    total_limit_gb: float = 0
    duration_value: int = 30
    duration_unit: Literal["minutes", "hours", "days"] = "days"
    vpn_username: Optional[str] = None
    vpn_password: Optional[str] = None
    primary_dns: str = "1.1.1.1"
    secondary_dns: str = "1.0.0.1"


class RenewIn(BaseModel):
    mode: Literal["add", "sub", "unlimited"] = "add"
    time_amount: int = 0
    time_unit: Literal["minutes", "hours", "days"] = "days"
    volume_gb: float = 0


class PlanIn(BaseModel):
    title: str
    duration_value: int = 30
    duration_unit: Literal["minutes", "hours", "days"] = "days"
    total_limit_gb: float = 0
    protocol: Literal["udp", "tcp", "both"] = "udp"


class NodeRegisterIn(BaseModel):
    token: str
    ip: str = ""


@app.post("/api/auth/login")
def login(payload: LoginIn):
    ok, wait_sec = check_rate_limit(payload.username)
    if not ok:
        raise HTTPException(status_code=429, detail=f"Too many attempts. Wait {wait_sec}s.")
    with get_conn() as conn:
        adm = conn.execute("SELECT * FROM admins WHERE username = ?", (payload.username.strip(),)).fetchone()
    if not adm or not verify_password(payload.password, adm["password_hash"], adm["salt"]):
        record_failure(payload.username)
        raise HTTPException(status_code=401, detail="Invalid credentials")

    st = get_settings_map()
    if st.get("two_factor_enabled") == "1" and st.get("two_factor_secret"):
        if not verify_totp(st["two_factor_secret"], payload.totp):
            raise HTTPException(status_code=401, detail="Invalid 2FA code")

    clear_failures(payload.username)
    return {"token": create_session_token(adm["username"]), "username": adm["username"]}


@app.get("/api/metrics")
def metrics(_: str = Depends(get_current_admin)):
    mem_total = mem_avail = 0
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("MemTotal:"):
                    mem_total = int(line.split()[1])
                elif line.startswith("MemAvailable:"):
                    mem_avail = int(line.split()[1])
    except Exception:
        pass
    ram_pct = round((1 - (mem_avail / mem_total)) * 100, 1) if mem_total else 0.0
    load1 = os.getloadavg()[0] if hasattr(os, "getloadavg") else 0.0
    disk = shutil.disk_usage("/")
    disk_pct = round((disk.used / disk.total) * 100, 1) if disk.total else 0.0
    uptime_sec = 0
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as fh:
            uptime_sec = int(float(fh.read().split()[0]))
    except Exception:
        pass
    return {
        "cpu_load_1m": round(load1, 2),
        "ram_pct": ram_pct,
        "disk_pct": disk_pct,
        "uptime_sec": uptime_sec,
        "timestamp": int(time.time()),
    }


@app.get("/api/clients")
def list_clients(_: str = Depends(get_current_admin)):
    with get_conn() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM clients ORDER BY id DESC").fetchall()]
    for r in rows:
        r.pop("vpn_password_hash", None)
        r.pop("vpn_password_salt", None)
    return rows


@app.post("/api/clients")
def create_client(payload: ClientCreateIn, _: str = Depends(get_current_admin)):
    slug = sanitize_slug(payload.name)
    vpn_user = sanitize_slug(payload.vpn_username or slug)
    vpn_pass = payload.vpn_password or secrets.token_urlsafe(8)
    pw_hash, salt = hash_password(vpn_pass)
    dl_pin = f"{secrets.randbelow(900000) + 100000}"
    sub_token = secrets.token_hex(8)

    expires_at = None
    if payload.duration_value > 0:
        delta = (
            timedelta(minutes=payload.duration_value)
            if payload.duration_unit == "minutes"
            else timedelta(hours=payload.duration_value)
            if payload.duration_unit == "hours"
            else timedelta(days=payload.duration_value)
        )
        expires_at = (datetime.now(timezone.utc) + delta).isoformat()

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO clients (
                uid, name, display_name, protocol, port, node_id, endpoint_override,
                speed_limit_mbps, daily_limit_gb, total_limit_gb, duration_value, duration_unit,
                created_at, expires_at, status, download_password, vpn_username,
                vpn_password_hash, vpn_password_salt, vpn_password_plain,
                primary_dns, secondary_dns, sub_token
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                f"cli-{secrets.token_hex(6)}",
                slug,
                payload.display_name,
                payload.protocol,
                1194,
                payload.node_id,
                payload.endpoint_override,
                payload.speed_limit_mbps,
                payload.daily_limit_gb,
                payload.total_limit_gb,
                payload.duration_value,
                payload.duration_unit,
                utcnow(),
                expires_at,
                dl_pin,
                vpn_user,
                pw_hash,
                salt,
                vpn_pass,
                payload.primary_dns,
                payload.secondary_dns,
                sub_token,
            ),
        )
    issue_client_cert(slug)
    return {"ok": True, "name": slug, "vpn_username": vpn_user, "vpn_password": vpn_pass, "download_password": dl_pin, "sub_token": sub_token}


@app.post("/api/clients/{uid}/renew")
def renew_client(uid: str, payload: RenewIn, _: str = Depends(get_current_admin)):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM clients WHERE uid = ?", (uid,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Client not found")
        if payload.mode == "unlimited":
            conn.execute("UPDATE clients SET expires_at = NULL, total_limit_gb = 0, status = 'active' WHERE uid = ?", (uid,))
            set_ccd_disabled(row["name"], False)
            return {"ok": True}

        sign = -1 if payload.mode == "sub" else 1
        new_exp = row["expires_at"]
        if payload.time_amount > 0:
            delta = (
                timedelta(minutes=payload.time_amount)
                if payload.time_unit == "minutes"
                else timedelta(hours=payload.time_amount)
                if payload.time_unit == "hours"
                else timedelta(days=payload.time_amount)
            )
            now = datetime.now(timezone.utc)
            base = datetime.fromisoformat(row["expires_at"].replace("Z", "+00:00")) if row["expires_at"] else now
            if base < now:
                base = now
            new_exp = (base + (delta * sign)).isoformat()

        new_vol = max(0.0, float(row["total_limit_gb"] or 0) + (payload.volume_gb * sign))
        conn.execute(
            "UPDATE clients SET expires_at = ?, total_limit_gb = ?, status = 'active' WHERE uid = ?",
            (new_exp, new_vol, uid),
        )
        set_ccd_disabled(row["name"], False)
    return {"ok": True}


@app.post("/api/clients/{uid}/toggle-status")
def toggle_status(uid: str, _: str = Depends(get_current_admin)):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM clients WHERE uid = ?", (uid,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Client not found")
        next_status = "active" if row["status"] == "revoked" else "revoked"
        conn.execute("UPDATE clients SET status = ? WHERE uid = ?", (next_status, uid))
        set_ccd_disabled(row["name"], next_status == "revoked")
    return {"ok": True, "status": next_status}


@app.delete("/api/clients/{uid}")
def delete_client(uid: str, _: str = Depends(get_current_admin)):
    with get_conn() as conn:
        row = conn.execute("SELECT name FROM clients WHERE uid = ?", (uid,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Client not found")
        conn.execute("DELETE FROM clients WHERE uid = ?", (uid,))
        revoke_client_cert(row["name"])
    return {"ok": True}


@app.get("/api/plans")
def list_plans(_: str = Depends(get_current_admin)):
    with get_conn() as conn:
        return [dict(r) for r in conn.execute("SELECT * FROM plans ORDER BY created_at DESC").fetchall()]


@app.post("/api/plans")
def create_plan(payload: PlanIn, _: str = Depends(get_current_admin)):
    pid = f"plan-{secrets.token_hex(5)}"
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO plans (id, title, duration_value, duration_unit, total_limit_gb, protocol, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (pid, payload.title, payload.duration_value, payload.duration_unit, payload.total_limit_gb, payload.protocol, utcnow()),
        )
    return {"ok": True, "id": pid}


@app.delete("/api/plans/{plan_id}")
def delete_plan(plan_id: str, _: str = Depends(get_current_admin)):
    with get_conn() as conn:
        conn.execute("DELETE FROM plans WHERE id = ?", (plan_id,))
    return {"ok": True}


@app.get("/api/nodes")
def list_nodes(_: str = Depends(get_current_admin)):
    with get_conn() as conn:
        return [dict(r) for r in conn.execute("SELECT * FROM nodes").fetchall()]


@app.post("/api/nodes/register")
def register_node(payload: NodeRegisterIn):
    with get_conn() as conn:
        node = conn.execute("SELECT id FROM nodes WHERE token = ?", (payload.token,)).fetchone()
        if not node:
            raise HTTPException(status_code=403, detail="Invalid join token")
        conn.execute("UPDATE nodes SET status = 'active', last_heartbeat = ? WHERE id = ?", (utcnow(), node["id"]))
    return {"ok": True, "node_id": node["id"]}


@app.get("/api/backup/export")
def export_backup(_: str = Depends(get_current_admin)):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        if os.path.exists(DB_PATH):
            zf.write(DB_PATH, arcname="data/farzad.db")
        for fname in ("ca.crt", "crl.pem", "tc.key", "ta.key"):
            fpath = Path("/etc/openvpn/server") / fname
            if fpath.exists():
                zf.write(fpath, arcname=f"pki/{fname}")
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="farzad-backup.zip"'},
    )


@app.get("/sub/{token}/download")
def sub_download(token: str, password: str):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM clients WHERE sub_token = ?", (token,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Invalid link")
    if password.strip() != row["download_password"]:
        raise HTTPException(status_code=403, detail="Invalid download password")
    client = dict(row)
    settings = get_settings_map()
    if client["protocol"] == "both":
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(f"{client['name']}-udp.ovpn", build_ovpn(client, "udp", settings))
            zf.writestr(f"{client['name']}-tcp.ovpn", build_ovpn(client, "tcp", settings))
            zf.writestr(
                "README.txt",
                f"User: {client['vpn_username']}\\nPass: {client['vpn_password_plain']}\\nChannel: ${FIXED_SIGNATURE.channel}\\n",
            )
        buf.seek(0)
        return StreamingResponse(
            buf,
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{client["name"]}-farzad.zip"'},
        )
    ovpn = build_ovpn(client, client["protocol"], settings)
    return Response(
        content=ovpn,
        media_type="application/x-openvpn-profile",
        headers={"Content-Disposition": f'attachment; filename="{client["name"]}-{client["protocol"]}.ovpn"'},
    )


@app.get("/api/health")
def health():
    return {"status": "ok", "panel": "Farzad", "version": "1.0.0"}


if WEB_DIR.exists():
    app.mount("/", StaticFiles(directory=str(WEB_DIR), html=True), name="web")
else:
    @app.get("/", response_class=HTMLResponse)
    def root():
        return "<h1>Farzad Panel API Active</h1><p>Channel: ${FIXED_SIGNATURE.channel}</p>"
`;

const GITIGNORE = `node_modules/
dist/
__pycache__/
*.pyc
*.db
.env
/opt/
*.zip
*.ovpn
`;

export function buildReadmeMd(settings: PanelSettings): string {
  const user = settings.githubUser.trim() || 'GITHUB_USER';
  const repo = settings.repoName.trim() || 'farzad-panel';
  return `# Farzad Panel — OpenVPN Management Panel

پنل رایگان، متن‌باز و خودمیزبان مدیریت **OpenVPN (UDP/TCP)** بدون وابستگی به هوش مصنوعی یا دیتابیس ابری خارجی (همه اطلاعات داخل **SQLite** روی خود سرور ذخیره می‌شود).

- **کانال تلگرام:** ${FIXED_SIGNATURE.channel}
- **پشتیبانی:** @AMIRREZAPINGX · @FARZAD_KM12345

## نصب با یک دستور روی VPS

سیستم‌عامل‌های پشتیبانی‌شده: **Ubuntu 22.04 / 24.04 / 26.04 · Debian 12 · AlmaLinux 9 · Rocky 9**

\`\`\`bash
bash <(curl -fsSL https://raw.githubusercontent.com/${user}/${repo}/main/install.sh)
\`\`\`

## دستور مدیریت در ترمینال

بعد از نصب، برای مدیریت کامل سرور تایپ کنید:

\`\`\`bash
farzad
\`\`\`

## ساختار مخزن

- \`backend/\` — بک‌اند واقعی **Python + FastAPI + SQLite + Easy-RSA**
- \`install.sh\` — اسکریپت نصب خودکار (تشخیص OS، SSL، فایروال UFW/firewalld، systemd، بکاپ روزانه)
- \`farzad\` — منوی تعاملی ترمینال (گزینه‌های ۱ تا ۱۴ و ۰)
- \`node.sh\` — اسکریپت اتصال نودهای خروجی و رله ایران
- \`iran-tunnel-setup.sh\` — راهنمای تانل ایران با **BackPack**
- \`exit-server-setup.sh\` — راه‌اندازی سرور خروجی SOCKS5 (Dante)
`;
}

export async function downloadCompleteGithubZip(
  settings: PanelSettings,
  clients: FarzadClient[],
): Promise<void> {
  const zip = new JSZip();

  // Backend (Python + FastAPI + SQLite + OpenVPN/Easy-RSA)
  zip.file('backend/requirements.txt', REQUIREMENTS_TXT);
  zip.file('backend/security.py', SECURITY_PY);
  zip.file('backend/database.py', DATABASE_PY);
  zip.file('backend/verify_user.py', VERIFY_USER_PY);
  zip.file('backend/reset_admin.py', RESET_ADMIN_PY);
  zip.file('backend/openvpn_manager.py', OPENVPN_MANAGER_PY);
  zip.file('backend/main.py', MAIN_PY);

  // Deploy & management scripts
  zip.file('install.sh', generateFarzadInstallSh(settings));
  zip.file('farzad', generateFarzadCliScript());
  zip.file('node.sh', generateNodeJoinScript(settings));
  zip.file('iran-tunnel-setup.sh', generateIranTunnelScript(settings, clients));
  zip.file('exit-server-setup.sh', generateExitServerScript(settings));

  // Docs & config
  zip.file('README.md', buildReadmeMd(settings));
  zip.file('.gitignore', GITIGNORE);

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'farzad-panel-github.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
