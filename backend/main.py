import io
import os
import secrets
import shutil
import time
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Response
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse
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
        "dns": os.environ.get("CLIENT_DNS", "1.1.1.1"),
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


def _client_row_to_dict(r: Any) -> dict:
    d = dict(r)
    d.pop("vpn_password_hash", None)
    d.pop("vpn_password_salt", None)
    return d


class LoginIn(BaseModel):
    username: str
    password: str
    totp: str = ""


class ChangeCredsIn(BaseModel):
    current_password: str
    new_username: Optional[str] = None
    new_password: Optional[str] = None


class ClientCreateIn(BaseModel):
    uid: Optional[str] = None
    name: str
    display_name: Optional[str] = None
    protocol: Literal["udp", "tcp", "both"] = "udp"
    port: int = 1194
    node_id: str = ""
    endpoint_override: str = ""
    speed_limit_mbps: float = 0
    daily_limit_gb: float = 0
    total_limit_gb: float = 0
    duration_value: int = 30
    duration_unit: Literal["minutes", "hours", "days"] = "days"
    vpn_username: Optional[str] = None
    vpn_password: Optional[str] = None
    download_password: Optional[str] = None
    sub_token: Optional[str] = None
    primary_dns: str = "1.1.1.1"
    secondary_dns: str = "1.0.0.1"


class RenewIn(BaseModel):
    mode: Literal["add", "sub", "unlimited"] = "add"
    time_amount: int = 0
    time_unit: Literal["minutes", "hours", "days"] = "days"
    volume_gb: float = 0


class PlanIn(BaseModel):
    id: Optional[str] = None
    title: str
    duration_value: int = 30
    duration_unit: Literal["minutes", "hours", "days"] = "days"
    total_limit_gb: float = 0
    daily_limit_gb: float = 0
    speed_limit_mbps: float = 0
    protocol: Literal["udp", "tcp", "both"] = "udp"


class NodeCreateIn(BaseModel):
    id: Optional[str] = None
    name: str
    country_code: str = "DE"
    country_name_fa: str = ""
    country_name_en: str = ""
    role: Literal["main", "exit", "iran-relay"] = "exit"
    primary_ip: str = ""
    extra_ips: str = ""
    domain: str = ""
    connected_exit_id: Optional[str] = None
    mode: Literal["direct", "tunnel"] = "direct"
    status: Literal["active", "offline"] = "active"
    token: Optional[str] = None


class NodeRegisterIn(BaseModel):
    token: str
    ip: str = ""


class SettingsUpdateIn(BaseModel):
    values: dict[str, str]


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "panel": "Farzad",
        "version": "1.0.0",
        "host": os.environ.get("HOST", ""),
        "panel_port": int(os.environ.get("PANEL_PORT", "8080")),
        "udp_port": int(os.environ.get("UDP_PORT", "1194")),
        "tcp_port": int(os.environ.get("TCP_PORT", "8443")),
    }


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


@app.post("/api/auth/change-credentials")
def change_credentials(payload: ChangeCredsIn, current_user: str = Depends(get_current_admin)):
    with get_conn() as conn:
        adm = conn.execute("SELECT * FROM admins WHERE username = ?", (current_user,)).fetchone()
        if not adm or not verify_password(payload.current_password, adm["password_hash"], adm["salt"]):
            raise HTTPException(status_code=403, detail="Current password is incorrect")
        new_u = (payload.new_username or current_user).strip() or current_user
        if payload.new_password:
            pw_hash, salt = hash_password(payload.new_password)
            conn.execute(
                "UPDATE admins SET username = ?, password_hash = ?, salt = ? WHERE id = ?",
                (new_u, pw_hash, salt, adm["id"]),
            )
        else:
            conn.execute("UPDATE admins SET username = ? WHERE id = ?", (new_u, adm["id"]))
    return {"ok": True, "username": new_u, "token": create_session_token(new_u)}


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
    cpu_count = os.cpu_count() or 1
    cpu_pct = round(min(100.0, (load1 / cpu_count) * 100.0), 1)
    disk = shutil.disk_usage("/")
    disk_pct = round((disk.used / disk.total) * 100, 1) if disk.total else 0.0
    uptime_sec = 0
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as fh:
            uptime_sec = int(float(fh.read().split()[0]))
    except Exception:
        pass
    return {
        "cpu_pct": cpu_pct,
        "cpu_load_1m": round(load1, 2),
        "ram_pct": ram_pct,
        "disk_pct": disk_pct,
        "uptime_sec": uptime_sec,
        "timestamp": int(time.time()),
    }


@app.get("/api/settings")
def read_settings(_: str = Depends(get_current_admin)):
    return get_settings_map()


@app.put("/api/settings")
def update_settings(payload: SettingsUpdateIn, _: str = Depends(get_current_admin)):
    with get_conn() as conn:
        for k, v in payload.values.items():
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                (str(k), str(v)),
            )
    return {"ok": True, "settings": get_settings_map()}


@app.get("/api/clients")
def list_clients(_: str = Depends(get_current_admin)):
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM clients ORDER BY id DESC").fetchall()
    return [_client_row_to_dict(r) for r in rows]


@app.post("/api/clients")
def create_client(payload: ClientCreateIn, _: str = Depends(get_current_admin)):
    slug = sanitize_slug(payload.name)
    vpn_user = sanitize_slug(payload.vpn_username or slug)
    vpn_pass = payload.vpn_password or secrets.token_urlsafe(8)
    pw_hash, salt = hash_password(vpn_pass)
    dl_pin = (payload.download_password or "").strip() or f"{secrets.randbelow(900000) + 100000}"
    sub_token = (payload.sub_token or "").strip() or secrets.token_hex(8)
    uid = (payload.uid or "").strip() or f"cli-{secrets.token_hex(6)}"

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
        existing = conn.execute("SELECT uid FROM clients WHERE name = ?", (slug,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="Client name already exists")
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
                uid,
                slug,
                payload.display_name,
                payload.protocol,
                payload.port,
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
        row = conn.execute("SELECT * FROM clients WHERE uid = ?", (uid,)).fetchone()
    issue_client_cert(slug)
    return {"ok": True, "client": _client_row_to_dict(row)}


@app.post("/api/clients/{uid}/renew")
def renew_client(uid: str, payload: RenewIn, _: str = Depends(get_current_admin)):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM clients WHERE uid = ?", (uid,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Client not found")
        if payload.mode == "unlimited":
            conn.execute(
                "UPDATE clients SET expires_at = NULL, total_limit_gb = 0, status = 'active' WHERE uid = ?",
                (uid,),
            )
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
    pid = payload.id or f"plan-{secrets.token_hex(5)}"
    with get_conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO plans (id, title, duration_value, duration_unit, total_limit_gb, daily_limit_gb, speed_limit_mbps, protocol, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                pid,
                payload.title,
                payload.duration_value,
                payload.duration_unit,
                payload.total_limit_gb,
                payload.daily_limit_gb,
                payload.speed_limit_mbps,
                payload.protocol,
                utcnow(),
            ),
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


@app.post("/api/nodes")
def create_node(payload: NodeCreateIn, _: str = Depends(get_current_admin)):
    nid = payload.id or f"node-{secrets.token_hex(5)}"
    tok = payload.token or f"fzd_{secrets.token_hex(12)}"
    with get_conn() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO nodes (
                id, name, country_code, country_name_fa, country_name_en, role,
                primary_ip, extra_ips, domain, connected_exit_id, mode, status, token, last_heartbeat
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                nid,
                payload.name,
                payload.country_code,
                payload.country_name_fa,
                payload.country_name_en,
                payload.role,
                payload.primary_ip,
                payload.extra_ips,
                payload.domain,
                payload.connected_exit_id,
                payload.mode,
                payload.status,
                tok,
                utcnow(),
            ),
        )
    return {"ok": True, "id": nid, "token": tok}


@app.delete("/api/nodes/{node_id}")
def delete_node(node_id: str, _: str = Depends(get_current_admin)):
    with get_conn() as conn:
        conn.execute("DELETE FROM nodes WHERE id = ?", (node_id,))
    return {"ok": True}


@app.post("/api/nodes/register")
def register_node(payload: NodeRegisterIn):
    with get_conn() as conn:
        node = conn.execute("SELECT id FROM nodes WHERE token = ?", (payload.token,)).fetchone()
        if not node:
            raise HTTPException(status_code=403, detail="Invalid join token")
        conn.execute(
            "UPDATE nodes SET status = 'active', last_heartbeat = ? WHERE id = ?",
            (utcnow(), node["id"]),
        )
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
                f"User: {client['vpn_username']}\nPass: {client['vpn_password_plain']}\nChannel: @last_circle_king\n",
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


# Serve built React web panel on the exact same HTTPS port (no separate portal port required!)
if (WEB_DIR / "index.html").exists():
    assets_dir = WEB_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = WEB_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(WEB_DIR / "index.html"))
else:
    @app.get("/", response_class=HTMLResponse)
    def root():
        return "<h1>Farzad Panel API Active</h1><p>Web UI build missing in /opt/farzad/web. Run <code>farzad update</code>.</p>"
