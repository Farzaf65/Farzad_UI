import os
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
        ccd_file.write_text("disable\n", encoding="utf-8")
    elif ccd_file.exists():
        content = ccd_file.read_text(encoding="utf-8")
        cleaned = "\n".join(line for line in content.splitlines() if line.strip() != "disable")
        ccd_file.write_text((cleaned + "\n") if cleaned else "", encoding="utf-8")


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
        "# Channel: @last_circle_king",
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
    return "\n".join(line for line in lines if line is not None) + "\n"
