#!/usr/bin/env bash
# ==============================================================================
# Farzad Panel — SOCKS5 Exit Server Setup (exit-server-setup.sh)
# ==============================================================================
set -euo pipefail

SOCKS_PORT="${1:-1080}"
SOCKS_USER="${2:-farzadexit}"
SOCKS_PASS="${3:-$(openssl rand -hex 8)}"

apt-get update -y
apt-get install -y dante-server ufw

IFACE="$(ip route list default | awk '/default/ {print $5; exit}')"
useradd -r -s /usr/sbin/nologin "$SOCKS_USER" 2>/dev/null || true
echo "${SOCKS_USER}:${SOCKS_PASS}" | chpasswd

cat > /etc/danted.conf <<EOF
logoutput: syslog
internal: 0.0.0.0 port = ${SOCKS_PORT}
external: ${IFACE}
socksmethod: username
user.privileged: root
user.unprivileged: nobody
client pass { from: 0.0.0.0/0 to: 0.0.0.0/0 log: error }
socks pass { from: 0.0.0.0/0 to: 0.0.0.0/0 protocol: tcp log: error }
EOF

ufw allow "${SOCKS_PORT}/tcp" || true
systemctl enable --now danted
echo "SOCKS5 Exit ready -> Port: ${SOCKS_PORT} | User: ${SOCKS_USER} | Pass: ${SOCKS_PASS}"
