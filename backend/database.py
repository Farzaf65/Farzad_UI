import os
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
                node_id TEXT NOT NULL DEFAULT '',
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
