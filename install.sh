#!/usr/bin/env bash
# ==============================================================================
# Farzad Panel v1.0 — Self-Hosted Installer
# Supported: Ubuntu 22.04/24.04/26.04 · Debian 12 · AlmaLinux 9 · Rocky 9
# Channel: @last_circle_king | Support: @AMIRREZAPINGX · @FARZAD_KM12345
# ==============================================================================
set -euo pipefail

if [[ "$EUID" -ne 0 ]]; then
  echo "Please run as root."
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-}")" 2>/dev/null && pwd || echo "")"
REPO_URL="${FARZAD_REPO_URL:-https://github.com/Farzaf65/Farzad_UI.git}"

# Detect OS
source /etc/os-release
OS_ID="${ID:-unknown}"
OS_VER="${VERSION_ID:-unknown}"
echo "Detected OS: $OS_ID $OS_VER"

case "$OS_ID" in
  ubuntu|debian)
    apt-get update -y
    DEBIAN_FRONTEND=noninteractive apt-get install -y python3 python3-venv python3-pip openvpn easy-rsa iptables curl git sqlite3 ufw jq openssl
    ;;
  almalinux|rocky)
    dnf install -y epel-release
    dnf install -y python3 python3-pip openvpn easy-rsa iptables curl git sqlite jq openssl firewalld
    ;;
  *)
    echo "Unsupported OS: $OS_ID $OS_VER (Supported: Ubuntu 22.04/24.04/26.04, Debian 12, AlmaLinux 9, Rocky 9)"
    exit 1
    ;;
esac

# Interactive prompts (Enter = default)
AUTO_IP="$(curl -4 -s https://api.ipify.org || echo '')"
read -r -p "Server IP or Domain [${AUTO_IP}]: " INPUT_HOST
HOST="${INPUT_HOST:-$AUTO_IP}"
read -r -p "Client DNS [1.1.1.1]: " INPUT_DNS
CLIENT_DNS="${INPUT_DNS:-1.1.1.1}"
read -r -p "OpenVPN UDP port [1194]: " INPUT_UDP
UDP_PORT="${INPUT_UDP:-1194}"
read -r -p "OpenVPN TCP port [8443]: " INPUT_TCP
TCP_PORT="${INPUT_TCP:-8443}"
read -r -p "Panel web port [8080]: " INPUT_PPORT
PANEL_PORT="${INPUT_PPORT:-8080}"
read -r -p "User portal port [8089]: " INPUT_SUBPORT
PORTAL_PORT="${INPUT_SUBPORT:-8089}"
read -r -p "Admin username [admin]: " INPUT_USER
ADMIN_USER="${INPUT_USER:-admin}"
RAND_PASS="$(openssl rand -base64 12 | tr -dc 'A-Za-z0-9' | head -c 12)"
read -r -p "Admin password [${RAND_PASS}]: " INPUT_PASS
ADMIN_PASS="${INPUT_PASS:-$RAND_PASS}"
PANEL_PATH="$(openssl rand -hex 4)"
SECRET_KEY="$(openssl rand -hex 32)"

mkdir -p /opt/farzad/app /opt/farzad/data /opt/farzad/backups /opt/farzad/ssl /etc/openvpn/server /etc/openvpn/ccd /var/log/openvpn /root/ovpn-clients

# Install backend + CLI (from local repo directory or GitHub clone)
if [[ -n "$SCRIPT_DIR" && -d "$SCRIPT_DIR/backend" ]]; then
  cp -rf "$SCRIPT_DIR/backend/." /opt/farzad/app/
  [[ -f "$SCRIPT_DIR/farzad" ]] && cp -f "$SCRIPT_DIR/farzad" /usr/local/bin/farzad
else
  if [[ -z "$REPO_URL" ]]; then
    read -r -p "GitHub repository URL (e.g. https://github.com/USER/farzad-nexus.git): " REPO_URL
  fi
  if [[ -n "$REPO_URL" ]]; then
    TMP_REPO="$(mktemp -d)"
    echo "Cloning ${REPO_URL}..."
    if git clone --depth 1 "$REPO_URL" "$TMP_REPO"; then
      [[ -d "$TMP_REPO/backend" ]] && cp -rf "$TMP_REPO/backend/." /opt/farzad/app/
      [[ -f "$TMP_REPO/farzad" ]] && cp -f "$TMP_REPO/farzad" /usr/local/bin/farzad
    fi
    rm -rf "$TMP_REPO"
  fi
fi
[[ -f /usr/local/bin/farzad ]] && chmod +x /usr/local/bin/farzad

# Set up isolated Python virtual environment for FastAPI + SQLite
if [[ -f /opt/farzad/app/requirements.txt ]]; then
  python3 -m venv /opt/farzad/venv
  /opt/farzad/venv/bin/pip install --upgrade pip >/dev/null
  /opt/farzad/venv/bin/pip install -r /opt/farzad/app/requirements.txt
fi

# TLS Certificate (Let's Encrypt for domain, self-signed for IP)
if [[ "$HOST" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
    -keyout /opt/farzad/ssl/panel.key \
    -out /opt/farzad/ssl/panel.crt \
    -subj "/CN=${HOST}" \
    -addext "subjectAltName=IP:${HOST}" 2>/dev/null || true
else
  if command -v certbot &>/dev/null; then
    certbot certonly --standalone --non-interactive --agree-tos -m "admin@${HOST}" -d "${HOST}" || true
    if [[ -f "/etc/letsencrypt/live/${HOST}/fullchain.pem" ]]; then
      ln -sf "/etc/letsencrypt/live/${HOST}/fullchain.pem" /opt/farzad/ssl/panel.crt
      ln -sf "/etc/letsencrypt/live/${HOST}/privkey.pem" /opt/farzad/ssl/panel.key
    fi
  fi
  if [[ ! -f /opt/farzad/ssl/panel.crt ]]; then
    openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
      -keyout /opt/farzad/ssl/panel.key \
      -out /opt/farzad/ssl/panel.crt \
      -subj "/CN=${HOST}" 2>/dev/null || true
  fi
fi

# Preserve existing PKI if re-running installer
if [[ ! -f /etc/openvpn/server/ca.crt ]]; then
  cp -r /usr/share/easy-rsa /etc/openvpn/easy-rsa
  cd /etc/openvpn/easy-rsa
  ./easyrsa --batch init-pki
  EASYRSA_BATCH=1 EASYRSA_REQ_CN="Farzad-CA" ./easyrsa build-ca nopass
  EASYRSA_BATCH=1 ./easyrsa build-server-full server nopass
  EASYRSA_BATCH=1 ./easyrsa gen-crl
  cp pki/ca.crt pki/private/server.key pki/issued/server.crt pki/crl.pem /etc/openvpn/server/
  chmod 644 /etc/openvpn/server/ca.crt /etc/openvpn/server/crl.pem
  openvpn --genkey secret /etc/openvpn/server/tc.key
fi

cat > /etc/openvpn/server/udp.conf <<EOF
port ${UDP_PORT}
proto udp
dev tun-udp
user nobody
group nogroup
persist-key
persist-tun
ca /etc/openvpn/server/ca.crt
cert /etc/openvpn/server/server.crt
key /etc/openvpn/server/server.key
dh none
crl-verify /etc/openvpn/server/crl.pem
topology subnet
server 10.8.0.0 255.255.255.0
ifconfig-pool-persist /var/log/openvpn/ipp-udp.txt
client-config-dir /etc/openvpn/ccd
push "redirect-gateway def1 bypass-dhcp"
push "dhcp-option DNS ${CLIENT_DNS}"
push "block-outside-dns"
keepalive 10 120
tls-crypt /etc/openvpn/server/tc.key
cipher AES-256-GCM
data-ciphers AES-256-GCM:AES-128-GCM
auth SHA256
tls-version-min 1.2
remote-cert-tls client
tun-mtu 1420
mssfix 1380
explicit-exit-notify 1
status /var/log/openvpn/status-udp.log 5
log-append /var/log/openvpn/openvpn-udp.log
verb 3
EOF

cat > /etc/openvpn/server/tcp.conf <<EOF
port ${TCP_PORT}
proto tcp
dev tun-tcp
user nobody
group nogroup
persist-key
persist-tun
ca /etc/openvpn/server/ca.crt
cert /etc/openvpn/server/server.crt
key /etc/openvpn/server/server.key
dh none
crl-verify /etc/openvpn/server/crl.pem
topology subnet
server 10.9.0.0 255.255.255.0
ifconfig-pool-persist /var/log/openvpn/ipp-tcp.txt
client-config-dir /etc/openvpn/ccd
push "redirect-gateway def1 bypass-dhcp"
push "dhcp-option DNS ${CLIENT_DNS}"
push "block-outside-dns"
keepalive 10 120
tls-crypt /etc/openvpn/server/tc.key
cipher AES-256-GCM
data-ciphers AES-256-GCM:AES-128-GCM
auth SHA256
tls-version-min 1.2
remote-cert-tls client
tun-mtu 1420
status /var/log/openvpn/status-tcp.log 5
log-append /var/log/openvpn/openvpn-tcp.log
verb 3
EOF

# IP Forwarding & NAT
echo "net.ipv4.ip_forward=1" > /etc/sysctl.d/99-farzad.conf
sysctl --system >/dev/null
IFACE="$(ip route list default | awk '/default/ {print $5; exit}')"
iptables -t nat -C POSTROUTING -s 10.8.0.0/24 -o "$IFACE" -j MASQUERADE 2>/dev/null || \
  iptables -t nat -A POSTROUTING -s 10.8.0.0/24 -o "$IFACE" -j MASQUERADE
iptables -t nat -C POSTROUTING -s 10.9.0.0/24 -o "$IFACE" -j MASQUERADE 2>/dev/null || \
  iptables -t nat -A POSTROUTING -s 10.9.0.0/24 -o "$IFACE" -j MASQUERADE

# Firewall rules (UFW on Ubuntu/Debian, firewalld on AlmaLinux/Rocky)
if command -v ufw &>/dev/null; then
  ufw allow "${UDP_PORT}/udp" || true
  ufw allow "${TCP_PORT}/tcp" || true
  ufw allow "${PANEL_PORT}/tcp" || true
  ufw allow "${PORTAL_PORT}/tcp" || true
elif command -v firewall-cmd &>/dev/null; then
  systemctl enable --now firewalld || true
  firewall-cmd --permanent --add-port="${UDP_PORT}/udp" || true
  firewall-cmd --permanent --add-port="${TCP_PORT}/tcp" || true
  firewall-cmd --permanent --add-port="${PANEL_PORT}/tcp" || true
  firewall-cmd --permanent --add-port="${PORTAL_PORT}/tcp" || true
  firewall-cmd --permanent --add-masquerade || true
  firewall-cmd --reload || true
fi

# Save panel runtime metadata
cat > /opt/farzad/panel.env <<EOF
HOST=${HOST}
PANEL_PORT=${PANEL_PORT}
PORTAL_PORT=${PORTAL_PORT}
PANEL_PATH=${PANEL_PATH}
ADMIN_USER=${ADMIN_USER}
CLIENT_DNS=${CLIENT_DNS}
UDP_PORT=${UDP_PORT}
TCP_PORT=${TCP_PORT}
FARZAD_DATA_DIR=/opt/farzad/data
FARZAD_SECRET_KEY=${SECRET_KEY}
TWO_FACTOR=off
REPO_URL=${REPO_URL}
EOF
chmod 600 /opt/farzad/panel.env

# Seed SQLite admin hash if backend exists
if [[ -f /opt/farzad/app/reset_admin.py && -x /opt/farzad/venv/bin/python3 ]]; then
  FARZAD_DATA_DIR=/opt/farzad/data /opt/farzad/venv/bin/python3 /opt/farzad/app/reset_admin.py "${ADMIN_USER}" "${ADMIN_PASS}"
fi

# Save systemd service template
cat > /etc/systemd/system/farzad-panel.service <<'UNIT'
[Unit]
Description=Farzad OpenVPN Management Panel
After=network.target openvpn-server@udp.service openvpn-server@tcp.service

[Service]
Type=simple
WorkingDirectory=/opt/farzad/app
EnvironmentFile=/opt/farzad/panel.env
ExecStart=/opt/farzad/venv/bin/uvicorn main:app --host 0.0.0.0 --port ${PANEL_PORT} --ssl-keyfile /opt/farzad/ssl/panel.key --ssl-certfile /opt/farzad/ssl/panel.crt
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

# Daily auto-backup cron (keeps last 7 archives)
cat > /etc/cron.daily/farzad-backup <<'CRON'
#!/usr/bin/env bash
set -e
TS="$(date +%F)"
tar -czf "/opt/farzad/backups/farzad-${TS}.tar.gz" /opt/farzad/panel.env /etc/openvpn/server /etc/openvpn/ccd /opt/farzad/data 2>/dev/null || true
ls -1t /opt/farzad/backups/farzad-*.tar.gz 2>/dev/null | tail -n +8 | xargs -r rm -f
CRON
chmod +x /etc/cron.daily/farzad-backup

systemctl daemon-reload
systemctl enable --now openvpn-server@udp openvpn-server@tcp || true
if [[ -f /opt/farzad/app/main.py && -x /opt/farzad/venv/bin/uvicorn ]]; then
  systemctl enable --now farzad-panel || true
fi

echo ""
echo "=================================================="
echo "  Farzad Panel v1.0 installed successfully!"
echo "  OS:          ${OS_ID} ${OS_VER}"
echo "  Panel API:   https://${HOST}:${PANEL_PORT}/"
echo "  Portal URL:  https://${HOST}:${PORTAL_PORT}/sub/"
echo "  Username:    ${ADMIN_USER}"
echo "  Password:    ${ADMIN_PASS}  (shown once!)"
echo "  Open ports:  ${UDP_PORT}/udp, ${TCP_PORT}/tcp, ${PANEL_PORT}/tcp, ${PORTAL_PORT}/tcp"
echo "  Commands:    farzad (menu) | info | status | logs | restart | update | reset-password | uninstall"
echo "  Channel:     @last_circle_king"
echo "=================================================="
