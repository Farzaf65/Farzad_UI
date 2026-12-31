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

OVPN_GROUP="nogroup"
case "$OS_ID" in
  ubuntu|debian)
    apt-get update -y
    DEBIAN_FRONTEND=noninteractive apt-get install -y python3 python3-venv python3-pip openvpn easy-rsa iptables curl git sqlite3 ufw jq openssl ca-certificates
    # Install Node.js 22 LTS (required for Vite web UI build)
    if ! command -v node &>/dev/null || [[ "$(node -v | tr -d 'v' | cut -d. -f1)" -lt 20 ]]; then
      echo "Installing Node.js 22 LTS..."
      curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
      DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
    fi
    ;;
  almalinux|rocky)
    OVPN_GROUP="nobody"
    dnf install -y epel-release
    dnf install -y python3 python3-pip openvpn easy-rsa iptables curl git sqlite jq openssl firewalld ca-certificates
    if ! command -v node &>/dev/null || [[ "$(node -v | tr -d 'v' | cut -d. -f1)" -lt 20 ]]; then
      curl -fsSL https://rpm.nodesource.com/setup_22.x | bash -
      dnf install -y nodejs
    fi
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
DEFAULT_SCHEME="http"
if [[ ! "$HOST" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  DEFAULT_SCHEME="https"
fi
read -r -p "Panel protocol (http/https) [${DEFAULT_SCHEME}]: " INPUT_SCHEME
PANEL_SCHEME="$(echo "${INPUT_SCHEME:-$DEFAULT_SCHEME}" | tr '[:upper:]' '[:lower:]')"
[[ "$PANEL_SCHEME" != "https" ]] && PANEL_SCHEME="http"
read -r -p "Admin username [admin]: " INPUT_USER
ADMIN_USER="${INPUT_USER:-admin}"
RAND_PASS="$(openssl rand -base64 12 | tr -dc 'A-Za-z0-9' | head -c 12)"
read -r -p "Admin password [${RAND_PASS}]: " INPUT_PASS
ADMIN_PASS="${INPUT_PASS:-$RAND_PASS}"
SECRET_KEY="$(openssl rand -hex 32)"

mkdir -p /opt/farzad/app /opt/farzad/web /opt/farzad/data /opt/farzad/backups /opt/farzad/ssl /etc/openvpn/server /etc/openvpn/ccd /var/log/openvpn /root/ovpn-clients

# Prepare full source directory (local folder or fresh GitHub clone)
SRC_DIR=""
TMP_REPO=""
if [[ -n "$SCRIPT_DIR" && -d "$SCRIPT_DIR/backend" && -f "$SCRIPT_DIR/package.json" ]]; then
  SRC_DIR="$SCRIPT_DIR"
else
  TMP_REPO="$(mktemp -d)"
  echo "Downloading Farzad Panel from ${REPO_URL}..."
  git clone --depth 1 "$REPO_URL" "$TMP_REPO"
  SRC_DIR="$TMP_REPO"
fi

# Copy backend + CLI
cp -rf "$SRC_DIR/backend/." /opt/farzad/app/
install -m 755 "$SRC_DIR/farzad" /usr/local/bin/farzad.new && mv -f /usr/local/bin/farzad.new /usr/local/bin/farzad

# Build React Web UI and deploy to /opt/farzad/web
echo "Building Farzad Web UI (this takes ~20-40 seconds)..."
(
  cd "$SRC_DIR"
  npm install --legacy-peer-deps --no-audit --no-fund
  npm run build
)
rm -rf /opt/farzad/web/*
cp -rf "$SRC_DIR/dist/." /opt/farzad/web/

[[ -n "$TMP_REPO" ]] && rm -rf "$TMP_REPO"

# Set up isolated Python virtual environment for FastAPI + SQLite
python3 -m venv /opt/farzad/venv
/opt/farzad/venv/bin/pip install --upgrade pip >/dev/null
/opt/farzad/venv/bin/pip install -r /opt/farzad/app/requirements.txt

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

BACKUP_DNS="8.8.8.8"
[[ "$CLIENT_DNS" == "8.8.8.8" ]] && BACKUP_DNS="1.1.1.1"
chmod 644 /etc/openvpn/server/ca.crt /etc/openvpn/server/server.crt /etc/openvpn/server/crl.pem 2>/dev/null || true

cat > /etc/openvpn/server/udp.conf <<EOF
port ${UDP_PORT}
proto udp
dev tun-udp
user nobody
group ${OVPN_GROUP}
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
push "dhcp-option DNS ${BACKUP_DNS}"
push "block-outside-dns"
keepalive 10 120
tls-crypt /etc/openvpn/server/tc.key
cipher AES-256-GCM
data-ciphers AES-256-GCM:AES-128-GCM:CHACHA20-POLY1305
auth SHA256
tls-version-min 1.2
remote-cert-tls client
tun-mtu 1420
mssfix 1360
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
group ${OVPN_GROUP}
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
push "dhcp-option DNS ${BACKUP_DNS}"
push "block-outside-dns"
keepalive 10 120
tls-crypt /etc/openvpn/server/tc.key
cipher AES-256-GCM
data-ciphers AES-256-GCM:AES-128-GCM:CHACHA20-POLY1305
auth SHA256
tls-version-min 1.2
remote-cert-tls client
tun-mtu 1420
mssfix 1360
status /var/log/openvpn/status-tcp.log 5
log-append /var/log/openvpn/openvpn-tcp.log
verb 3
EOF

# Persistent forwarding, rp_filter=0, NAT MASQUERADE, FORWARD ACCEPT & TCPMSS clamping
cat > /opt/farzad/farzad-nat.sh <<'NATSH'
#!/usr/bin/env bash
set -uo pipefail
cat > /etc/sysctl.d/99-farzad.conf <<'SYSCTL'
net.ipv4.ip_forward=1
net.ipv4.conf.all.rp_filter=0
net.ipv4.conf.default.rp_filter=0
net.ipv4.tcp_mtu_probing=1
SYSCTL
sysctl -p /etc/sysctl.d/99-farzad.conf >/dev/null 2>&1 || true

chmod 644 /etc/openvpn/server/ca.crt /etc/openvpn/server/server.crt /etc/openvpn/server/crl.pem 2>/dev/null || true

IFACES="$(ip -4 route show default | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1)}}' | sort -u)"
for IFACE in $IFACES; do
  iptables -w -t nat -C POSTROUTING -s 10.8.0.0/24 -o "$IFACE" -j MASQUERADE 2>/dev/null || \
    iptables -w -t nat -A POSTROUTING -s 10.8.0.0/24 -o "$IFACE" -j MASQUERADE || true
  iptables -w -t nat -C POSTROUTING -s 10.9.0.0/24 -o "$IFACE" -j MASQUERADE 2>/dev/null || \
    iptables -w -t nat -A POSTROUTING -s 10.9.0.0/24 -o "$IFACE" -j MASQUERADE || true
  iptables -w -C FORWARD -i tun-udp -o "$IFACE" -j ACCEPT 2>/dev/null || \
    iptables -w -I FORWARD 1 -i tun-udp -o "$IFACE" -j ACCEPT || true
  iptables -w -C FORWARD -i "$IFACE" -o tun-udp -m state --state RELATED,ESTABLISHED -j ACCEPT 2>/dev/null || \
    iptables -w -I FORWARD 1 -i "$IFACE" -o tun-udp -m state --state RELATED,ESTABLISHED -j ACCEPT || true
  iptables -w -C FORWARD -i tun-tcp -o "$IFACE" -j ACCEPT 2>/dev/null || \
    iptables -w -I FORWARD 1 -i tun-tcp -o "$IFACE" -j ACCEPT || true
  iptables -w -C FORWARD -i "$IFACE" -o tun-tcp -m state --state RELATED,ESTABLISHED -j ACCEPT 2>/dev/null || \
    iptables -w -I FORWARD 1 -i "$IFACE" -o tun-tcp -m state --state RELATED,ESTABLISHED -j ACCEPT || true
done

iptables -w -t mangle -C FORWARD -o tun-udp -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu 2>/dev/null || \
  iptables -w -t mangle -A FORWARD -o tun-udp -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu || true
iptables -w -t mangle -C FORWARD -i tun-udp -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu 2>/dev/null || \
  iptables -w -t mangle -A FORWARD -i tun-udp -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu || true
iptables -w -t mangle -C FORWARD -o tun-tcp -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu 2>/dev/null || \
  iptables -w -t mangle -A FORWARD -o tun-tcp -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu || true
iptables -w -t mangle -C FORWARD -i tun-tcp -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu 2>/dev/null || \
  iptables -w -t mangle -A FORWARD -i tun-tcp -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu || true
NATSH
chmod +x /opt/farzad/farzad-nat.sh

cat > /etc/systemd/system/farzad-nat.service <<'NATUNIT'
[Unit]
Description=Farzad OpenVPN NAT and Forwarding Rules
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/opt/farzad/farzad-nat.sh
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
NATUNIT

systemctl daemon-reload
systemctl enable --now farzad-nat.service || /opt/farzad/farzad-nat.sh || true

# Firewall rules (single panel port + OpenVPN UDP/TCP + forwarding)
IFACE="$(ip -4 route show default | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')"
if command -v ufw &>/dev/null; then
  if [[ -f /etc/default/ufw ]]; then
    sed -i 's/^DEFAULT_FORWARD_POLICY=.*/DEFAULT_FORWARD_POLICY="ACCEPT"/' /etc/default/ufw || true
  fi
  ufw allow "${UDP_PORT}/udp" || true
  ufw allow "${TCP_PORT}/tcp" || true
  ufw allow "${PANEL_PORT}/tcp" || true
  if [[ -n "$IFACE" ]]; then
    ufw route allow in on tun-udp out on "$IFACE" >/dev/null 2>&1 || true
    ufw route allow in on tun-tcp out on "$IFACE" >/dev/null 2>&1 || true
  fi
  ufw reload >/dev/null 2>&1 || true
elif command -v firewall-cmd &>/dev/null; then
  systemctl enable --now firewalld || true
  firewall-cmd --permanent --add-port="${UDP_PORT}/udp" || true
  firewall-cmd --permanent --add-port="${TCP_PORT}/tcp" || true
  firewall-cmd --permanent --add-port="${PANEL_PORT}/tcp" || true
  firewall-cmd --permanent --add-masquerade || true
  firewall-cmd --reload || true
fi

# Save panel runtime metadata
cat > /opt/farzad/panel.env <<EOF
HOST=${HOST}
PANEL_PORT=${PANEL_PORT}
PANEL_SCHEME=${PANEL_SCHEME}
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

# Seed SQLite admin hash
FARZAD_DATA_DIR=/opt/farzad/data /opt/farzad/venv/bin/python3 /opt/farzad/app/reset_admin.py "${ADMIN_USER}" "${ADMIN_PASS}"

# Save systemd service
cat > /etc/systemd/system/farzad-panel.service <<'UNIT'
[Unit]
Description=Farzad OpenVPN Management Panel
After=network.target openvpn-server@udp.service openvpn-server@tcp.service

[Service]
Type=simple
WorkingDirectory=/opt/farzad/app
EnvironmentFile=/opt/farzad/panel.env
ExecStart=/opt/farzad/venv/bin/python3 /opt/farzad/app/run_panel.py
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
systemctl enable --now farzad-panel || true
systemctl restart farzad-panel || true

echo ""
echo "=================================================="
echo "  Farzad Panel v1.0 installed successfully!"
echo "  OS:          ${OS_ID} ${OS_VER}"
echo "  Panel URL:   ${PANEL_SCHEME}://${HOST}:${PANEL_PORT}/"
echo "  Username:    ${ADMIN_USER}"
echo "  Password:    ${ADMIN_PASS}  (shown once!)"
echo "  Open ports:  ${UDP_PORT}/udp, ${TCP_PORT}/tcp, ${PANEL_PORT}/tcp"
echo "  Commands:    farzad (menu) | http | https | info | status | logs | restart | update | reset-password | uninstall"
echo "  Channel:     @last_circle_king"
echo "=================================================="
