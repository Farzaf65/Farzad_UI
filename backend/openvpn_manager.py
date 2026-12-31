import os
import re
import subprocess
from pathlib import Path
from typing import Tuple

EASYRSA_DIR = Path("/etc/openvpn/easy-rsa")
SERVER_DIR = Path("/etc/openvpn/server")
CCD_DIR = Path("/etc/openvpn/ccd")


def sanitize_slug(raw: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9_-]+", "-", (raw or "").strip().lower()).strip("-")
    return s[:40] or "client"


def _read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="ignore").strip() if path.exists() else ""


def _extract_pem_block(text: str, begin_marker: str, end_marker: str) -> str:
    if not text:
        return ""
    start = text.find(begin_marker)
    end = text.find(end_marker)
    if start == -1 or end == -1 or end < start:
        return ""
    return text[start : end + len(end_marker)].strip()


def _extract_static_key(text: str) -> str:
    return _extract_pem_block(
        text,
        "-----BEGIN OpenVPN Static key V1-----",
        "-----END OpenVPN Static key V1-----",
    )


def has_server_pki(tls_mode: str = "tls-crypt") -> bool:
    ca = _extract_pem_block(_read_text(SERVER_DIR / "ca.crt"), "-----BEGIN CERTIFICATE-----", "-----END CERTIFICATE-----")
    tls_name = "tc.key" if tls_mode == "tls-crypt" else "ta.key"
    tls_key = _extract_static_key(_read_text(SERVER_DIR / tls_name))
    return bool(ca and tls_key)


def issue_client_cert(cn: str) -> Tuple[bool, str]:
    safe_cn = sanitize_slug(cn)
    if not EASYRSA_DIR.exists():
        return False, "Easy-RSA directory not found at /etc/openvpn/easy-rsa"
    cert_path = EASYRSA_DIR / "pki" / "issued" / f"{safe_cn}.crt"
    key_path = EASYRSA_DIR / "pki" / "private" / f"{safe_cn}.key"
    if cert_path.exists() and key_path.exists():
        return True, ""
    env = os.environ.copy()
    env["EASYRSA_BATCH"] = "1"
    result = subprocess.run(
        ["./easyrsa", "build-client-full", safe_cn, "nopass"],
        cwd=str(EASYRSA_DIR),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0 or not cert_path.exists() or not key_path.exists():
        err = (result.stderr or result.stdout or "Failed to generate client certificate").strip()
        return False, err[-300:]
    return True, ""


def revoke_client_cert(cn: str) -> None:
    safe_cn = sanitize_slug(cn)
    if not EASYRSA_DIR.exists():
        return
    env = os.environ.copy()
    env["EASYRSA_BATCH"] = "1"
    subprocess.run(["./easyrsa", "revoke", safe_cn], cwd=str(EASYRSA_DIR), env=env, check=False)
    subprocess.run(["./easyrsa", "gen-crl"], cwd=str(EASYRSA_DIR), env=env, check=False)
    crl_src = EASYRSA_DIR / "pki" / "crl.pem"
    if crl_src.exists():
        crl_dst = SERVER_DIR / "crl.pem"
        crl_dst.write_bytes(crl_src.read_bytes())
        crl_dst.chmod(0o644)


def set_ccd_disabled(cn: str, disabled: bool) -> None:
    safe_cn = sanitize_slug(cn)
    CCD_DIR.mkdir(parents=True, exist_ok=True)
    ccd_file = CCD_DIR / safe_cn
    if disabled:
        ccd_file.write_text("disable\n", encoding="utf-8")
    elif ccd_file.exists():
        content = ccd_file.read_text(encoding="utf-8")
        cleaned = "\n".join(line for line in content.splitlines() if line.strip() != "disable")
        ccd_file.write_text((cleaned + "\n") if cleaned else "", encoding="utf-8")


def build_ovpn(client: dict, proto: str, settings: dict) -> str:
    cn = sanitize_slug(client["name"])
    endpoint = (client.get("endpoint_override") or "").strip() or (settings.get("server_ip") or "").strip()
    if not endpoint:
        raise ValueError("Server IP or domain is not configured.")
    port = int(settings.get("tcp_port", 8443) if proto == "tcp" else settings.get("udp_port", 1194))
    dns1 = (client.get("primary_dns") or settings.get("dns") or "1.1.1.1").strip()
    dns2 = (client.get("secondary_dns") or settings.get("secondary_dns") or "").strip()
    if not dns2:
        dns2 = "8.8.8.8" if dns1 != "8.8.8.8" else "1.1.1.1"
    cipher = settings.get("cipher", "AES-256-GCM")
    auth = settings.get("auth", "SHA256")
    tls_mode = settings.get("tls_mode", "tls-crypt")
    if tls_mode not in ("tls-crypt", "tls-auth"):
        tls_mode = "tls-crypt"

    ca = _extract_pem_block(
        _read_text(SERVER_DIR / "ca.crt"),
        "-----BEGIN CERTIFICATE-----",
        "-----END CERTIFICATE-----",
    )
    cert = _extract_pem_block(
        _read_text(EASYRSA_DIR / "pki" / "issued" / f"{cn}.crt"),
        "-----BEGIN CERTIFICATE-----",
        "-----END CERTIFICATE-----",
    )
    raw_key = _read_text(EASYRSA_DIR / "pki" / "private" / f"{cn}.key")
    key = (
        _extract_pem_block(raw_key, "-----BEGIN PRIVATE KEY-----", "-----END PRIVATE KEY-----")
        or _extract_pem_block(raw_key, "-----BEGIN RSA PRIVATE KEY-----", "-----END RSA PRIVATE KEY-----")
        or _extract_pem_block(raw_key, "-----BEGIN EC PRIVATE KEY-----", "-----END EC PRIVATE KEY-----")
    )
    tls_name = "tc.key" if tls_mode == "tls-crypt" else "ta.key"
    tls_key = _extract_static_key(_read_text(SERVER_DIR / tls_name))

    missing = []
    if not ca:
        missing.append("ca.crt")
    if not cert:
        missing.append(f"{cn}.crt")
    if not key:
        missing.append(f"{cn}.key")
    if not tls_key:
        missing.append(tls_name)
    if missing:
        raise ValueError(f"Missing OpenVPN PKI files: {', '.join(missing)}")

    # Certificate-based auth matches server udp.conf/tcp.conf cleanly across
    # OpenVPN Connect (Android/iOS/Windows/macOS) and OpenVPN 2.6+ CLI clients.
    proto_client = "tcp-client" if proto == "tcp" else "udp"
    lines = [
        f"# Farzad Panel — {cn} ({proto.upper()})",
        "# Channel: @last_circle_king",
        "client",
        "dev tun",
        f"proto {proto_client}",
        f"remote {endpoint} {port}",
        "resolv-retry infinite",
        "nobind",
        "persist-key",
        "persist-tun",
        "remote-cert-tls server",
        "redirect-gateway def1 bypass-dhcp",
        "auth-nocache",
    ]
    if dns1:
        lines.append(f"dhcp-option DNS {dns1}")
    if dns2 and dns2 != dns1:
        lines.append(f"dhcp-option DNS {dns2}")
    lines.extend([
        f"cipher {cipher}",
        f"data-ciphers {cipher}:AES-128-GCM:CHACHA20-POLY1305",
        f"auth {auth}",
        "ignore-unknown-option block-outside-dns",
        "setenv opt block-outside-dns",
        "tun-mtu 1420",
        "mssfix 1360",
    ])
    if proto == "udp":
        lines.append("explicit-exit-notify")
    if tls_mode == "tls-auth":
        lines.append("key-direction 1")
    lines.extend([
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
    ])
    return "\n".join(lines) + "\n"
