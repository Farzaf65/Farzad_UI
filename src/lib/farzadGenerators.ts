import {
  FarzadClient,
  FarzadNode,
  FarzadState,
  FIXED_SIGNATURE,
  PanelSettings,
  SharedCertificates,
} from '../types/farzad';
import { downloadTextFile } from './download';
import { getNextAvailablePort, sanitizeName } from './farzadUtils';

export { getNextAvailablePort, sanitizeName };

export function resolvePanelHost(settings: PanelSettings): string {
  return settings.mode === 'domain' && settings.domain.trim()
    ? settings.domain.trim()
    : settings.serverIp.trim() || 'SERVER_IP';
}

export function resolvePanelScheme(): 'http' | 'https' {
  if (typeof window !== 'undefined' && window.location?.protocol === 'http:') {
    return 'http';
  }
  return 'https';
}

export function resolvePanelUrl(settings: PanelSettings): string {
  const host = resolvePanelHost(settings);
  const path = settings.panelPath.trim().replace(/^\/+|\/+$/g, '');
  return `${resolvePanelScheme()}://${host}:${settings.panelPort}/${path ? path + '/' : ''}`;
}

export function resolvePortalBaseUrl(settings: PanelSettings): string {
  const host = resolvePanelHost(settings);
  return `${resolvePanelScheme()}://${host}:${settings.panelPort}/sub`;
}

export function resolveClientEndpoint(
  client: FarzadClient,
  settings: PanelSettings,
  nodes: FarzadNode[],
): string {
  if (client.endpointOverride && client.endpointOverride.trim()) {
    return client.endpointOverride.trim();
  }
  if (settings.globalOvpnAddress && settings.globalOvpnAddress.trim()) {
    return settings.globalOvpnAddress.trim();
  }
  const node = nodes.find((n) => n.id === client.nodeId);
  if (node?.primaryIp) return node.primaryIp;
  return resolvePanelHost(settings);
}

export function resolveClientPort(
  client: FarzadClient,
  settings: PanelSettings,
  proto: 'udp' | 'tcp',
): number {
  if (settings.sharedPortMode) {
    return proto === 'tcp' ? settings.tcpPort : settings.udpPort;
  }
  return client.port;
}

export function getRemainingInfo(expiresAt: string | null): {
  unlimited: boolean;
  expired: boolean;
  expiringSoon: boolean;
  days: number;
  hours: number;
  minutes: number;
  progressPct: number;
} {
  if (!expiresAt) {
    return {
      unlimited: true,
      expired: false,
      expiringSoon: false,
      days: 0,
      hours: 0,
      minutes: 0,
      progressPct: 100,
    };
  }
  const now = Date.now();
  const target = new Date(expiresAt).getTime();
  const diffMs = target - now;
  if (diffMs <= 0) {
    return {
      unlimited: false,
      expired: true,
      expiringSoon: false,
      days: 0,
      hours: 0,
      minutes: 0,
      progressPct: 0,
    };
  }
  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  const expiringSoon = days < 3;
  const progressPct = Math.min(100, Math.max(4, Math.round((days / 30) * 100)));
  return { unlimited: false, expired: false, expiringSoon, days, hours, minutes, progressPct };
}

export function getClientStatusLabel(
  client: FarzadClient,
  lang: 'fa' | 'en',
): { key: 'active' | 'expiring' | 'expired' | 'revoked'; label: string } {
  if (client.status === 'revoked') {
    return { key: 'revoked', label: lang === 'fa' ? 'لغو شده' : 'Revoked' };
  }
  const rem = getRemainingInfo(client.expiresAt);
  const used = client.downloadGb + client.uploadGb;
  const overQuota = client.totalLimitGb > 0 && used >= client.totalLimitGb;
  if (rem.expired || overQuota) {
    return { key: 'expired', label: lang === 'fa' ? 'منقضی / اتمام حجم' : 'Expired' };
  }
  const nearQuota = client.totalLimitGb > 0 && used / client.totalLimitGb >= 0.85;
  if (rem.expiringSoon || nearQuota) {
    return { key: 'expiring', label: lang === 'fa' ? 'رو به پایان' : 'Expiring soon' };
  }
  return { key: 'active', label: lang === 'fa' ? 'فعال' : 'Active' };
}

export function generateFarzadServerConf(settings: PanelSettings, proto: 'udp' | 'tcp'): string {
  const port = proto === 'udp' ? settings.udpPort : settings.tcpPort;
  const [net, cidrStr] = settings.subnet.split('/');
  const cidr = Number(cidrStr) || 24;
  const mask =
    cidr === 24 ? '255.255.255.0' : cidr === 16 ? '255.255.0.0' : '255.255.255.0';

  const lines = [
    `# Farzad Panel — OpenVPN ${proto.toUpperCase()} Server`,
    `# Channel: ${FIXED_SIGNATURE.channel}`,
    `port ${port}`,
    `proto ${proto}`,
    `dev tun-${proto}`,
    'user nobody',
    'group nogroup',
    'persist-key',
    'persist-tun',
    'ca /etc/openvpn/server/ca.crt',
    'cert /etc/openvpn/server/server.crt',
    'key /etc/openvpn/server/server.key',
    'dh none',
    'crl-verify /etc/openvpn/server/crl.pem',
    'topology subnet',
    `server ${net || '10.8.0.0'} ${mask}`,
    `ifconfig-pool-persist /var/log/openvpn/ipp-${proto}.txt`,
    'client-config-dir /etc/openvpn/ccd',
    'push "redirect-gateway def1 bypass-dhcp"',
    `push "dhcp-option DNS ${settings.dns || '1.1.1.1'}"`,
    settings.secondaryDns ? `push "dhcp-option DNS ${settings.secondaryDns}"` : '',
    'push "block-outside-dns"',
    'keepalive 10 120',
    settings.tlsMode === 'tls-crypt'
      ? 'tls-crypt /etc/openvpn/server/tc.key'
      : 'tls-auth /etc/openvpn/server/ta.key 0',
    `cipher ${settings.cipher}`,
    `data-ciphers ${settings.cipher}:AES-128-GCM`,
    `auth ${settings.auth}`,
    'tls-version-min 1.2',
    'remote-cert-tls client',
    `tun-mtu ${settings.mtu}`,
    proto === 'udp' ? `mssfix ${Math.max(1200, settings.mtu - 40)}` : '',
    proto === 'udp' ? 'explicit-exit-notify 1' : '',
    `status /var/log/openvpn/status-${proto}.log 5`,
    `log-append /var/log/openvpn/openvpn-${proto}.log`,
    'verb 3',
  ].filter(Boolean);

  return lines.join('\n') + '\n';
}

export function generateFarzadClientOvpn(
  settings: PanelSettings,
  client: FarzadClient,
  proto: 'udp' | 'tcp',
  nodes: FarzadNode[],
  sharedCerts: SharedCertificates,
): string {
  const safeName = sanitizeName(client.name) || 'client';
  const endpoint = resolveClientEndpoint(client, settings, nodes);
  const port = resolveClientPort(client, settings, proto);
  const node = nodes.find((n) => n.id === client.nodeId);
  const hasCa = sharedCerts.caCert.trim().includes('BEGIN CERTIFICATE');
  const hasTls = sharedCerts.tlsKey.trim().includes('BEGIN OpenVPN Static key');
  const hasCert = Boolean(client.clientCert?.includes('BEGIN CERTIFICATE'));
  const hasKey = Boolean(client.clientKey?.includes('PRIVATE KEY'));

  const dns1 = client.primaryDns?.trim() || settings.dns.trim();
  const dns2 =
    client.secondaryDns !== undefined
      ? client.secondaryDns.trim()
      : client.primaryDns
        ? ''
        : settings.secondaryDns.trim();
  const vpnUser = client.vpnUsername || safeName;
  const vpnPass = client.vpnPassword || '';

  const lines = [
    `# Farzad Panel — ${safeName} (${proto.toUpperCase()})`,
    `# Location: ${node ? `${node.countryCode} ${node.name}` : 'Main'}`,
    `# OpenVPN App Username: ${vpnUser}`,
    vpnPass ? `# OpenVPN App Password: ${vpnPass}` : '',
    dns1 ? `# DNS: ${dns1}${dns2 ? `, ${dns2}` : ''}` : '',
    `# Telegram Channel: ${FIXED_SIGNATURE.channel}`,
    `# Support: ${FIXED_SIGNATURE.supports.map((s) => s.handle).join(' | ')}`,
    'client',
    'dev tun',
    `proto ${proto}`,
    `remote ${endpoint} ${port}`,
    'resolv-retry infinite',
    'nobind',
    'persist-key',
    'persist-tun',
    'remote-cert-tls server',
    vpnPass ? 'auth-user-pass' : '',
    dns1 ? `dhcp-option DNS ${dns1}` : '',
    dns2 ? `dhcp-option DNS ${dns2}` : '',
    `cipher ${settings.cipher}`,
    `data-ciphers ${settings.cipher}:AES-128-GCM`,
    `auth ${settings.auth}`,
    'auth-nocache',
    'ignore-unknown-option block-outside-dns',
    'setenv opt block-outside-dns',
    `tun-mtu ${settings.mtu}`,
    proto === 'udp' ? `mssfix ${Math.max(1200, settings.mtu - 40)}` : '',
    settings.tlsMode === 'tls-auth' ? 'key-direction 1' : '',
    'verb 3',
    '',
    '<ca>',
    hasCa ? sharedCerts.caCert.trim() : '# PASTE /etc/openvpn/server/ca.crt HERE',
    '</ca>',
    '',
    '<cert>',
    hasCert && client.clientCert
      ? client.clientCert.trim()
      : `# PASTE /etc/openvpn/easy-rsa/pki/issued/${safeName}.crt HERE`,
    '</cert>',
    '',
    '<key>',
    hasKey && client.clientKey
      ? client.clientKey.trim()
      : `# PASTE /etc/openvpn/easy-rsa/pki/private/${safeName}.key HERE`,
    '</key>',
    '',
    settings.tlsMode === 'tls-crypt' ? '<tls-crypt>' : '<tls-auth>',
    hasTls
      ? sharedCerts.tlsKey.trim()
      : `# PASTE /etc/openvpn/server/${settings.tlsMode === 'tls-crypt' ? 'tc.key' : 'ta.key'} HERE`,
    settings.tlsMode === 'tls-crypt' ? '</tls-crypt>' : '</tls-auth>',
  ].filter((l) => l !== undefined);

  return lines.join('\n') + '\n';
}

export function generateVlessLink(settings: PanelSettings, client: FarzadClient): string {
  const host = settings.globalOvpnAddress.trim() || resolvePanelHost(settings);
  const v = settings.vless;
  const tag = encodeURIComponent(`Farzad-${client.name}-${FIXED_SIGNATURE.channel}`);
  // Deterministic preview UUID per client uid
  const hex = Array.from(client.uid + client.subToken)
    .map((c) => c.charCodeAt(0).toString(16))
    .join('')
    .padEnd(32, '0')
    .slice(0, 32);
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  return `vless://${uuid}@${host}:${v.port}?encryption=none&security=reality&sni=${encodeURIComponent(
    v.sni,
  )}&fp=${v.fingerprint}&pbk=${encodeURIComponent(v.publicKey)}&sid=${encodeURIComponent(
    v.shortId,
  )}&type=tcp&flow=xtls-rprx-vision#${tag}`;
}

export async function downloadClientOvpnOrZip(
  settings: PanelSettings,
  client: FarzadClient,
  nodes: FarzadNode[],
  sharedCerts: SharedCertificates,
): Promise<void> {
  const safeName = sanitizeName(client.name) || 'client';
  if (client.protocol === 'both') {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    zip.file(
      `${safeName}-udp.ovpn`,
      generateFarzadClientOvpn(settings, client, 'udp', nodes, sharedCerts),
    );
    zip.file(
      `${safeName}-tcp.ovpn`,
      generateFarzadClientOvpn(settings, client, 'tcp', nodes, sharedCerts),
    );
    zip.file(
      'README.txt',
      `Farzad Panel — ${FIXED_SIGNATURE.channel}\nSupport: @AMIRREZAPINGX | @FARZAD_KM12345\n\nOpenVPN App Username: ${
        client.vpnUsername || safeName
      }\nOpenVPN App Password: ${client.vpnPassword || '-'}\nDNS: ${
        client.primaryDns || settings.dns
      }${client.secondaryDns ? `, ${client.secondaryDns}` : ''}\n\nUDP file: ${safeName}-udp.ovpn\nTCP file: ${safeName}-tcp.ovpn\n`,
    );
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}-farzad-ovpn.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return;
  }
  const content = generateFarzadClientOvpn(
    settings,
    client,
    client.protocol,
    nodes,
    sharedCerts,
  );
  downloadTextFile(`${safeName}-${client.protocol}.ovpn`, content);
}

export async function downloadBackupZip(state: FarzadState): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file('farzad-backup.json', JSON.stringify(state, null, 2));
  if (state.sharedCerts.caCert.trim()) {
    zip.file('pki/ca.crt', state.sharedCerts.caCert.trim() + '\n');
  }
  if (state.sharedCerts.tlsKey.trim()) {
    zip.file(
      `pki/${state.settings.tlsMode === 'tls-crypt' ? 'tc.key' : 'ta.key'}`,
      state.sharedCerts.tlsKey.trim() + '\n',
    );
  }
  for (const c of state.clients) {
    if (c.clientCert?.trim()) zip.file(`pki/issued/${sanitizeName(c.name)}.crt`, c.clientCert);
    if (c.clientKey?.trim()) zip.file(`pki/private/${sanitizeName(c.name)}.key`, c.clientKey);
  }
  const dateStr = new Date().toISOString().slice(0, 10);
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `farzad-backup-${dateStr}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function generateInstallCommand(settings: PanelSettings): string {
  const user = settings.githubUser.trim() || 'GITHUB_USER';
  const repo = settings.repoName.trim() || 'farzad-panel';
  return `bash <(curl -fsSL https://raw.githubusercontent.com/${user}/${repo}/main/install.sh)`;
}

export function generateNodeJoinCommand(settings: PanelSettings, node: FarzadNode): string {
  const user = settings.githubUser.trim() || 'GITHUB_USER';
  const repo = settings.repoName.trim() || 'farzad-panel';
  const panelUrl = resolvePanelUrl(settings);
  return `bash <(curl -sL https://raw.githubusercontent.com/${user}/${repo}/main/node.sh) --panel "${panelUrl}" --token ${node.token} --role ${node.role}`;
}

export function generateFarzadInstallSh(settings: PanelSettings): string {
  const udpConf = generateFarzadServerConf(settings, 'udp').trimEnd();
  const tcpConf = generateFarzadServerConf(settings, 'tcp').trimEnd();
  const ghUser = settings.githubUser.trim() || 'GITHUB_USER';
  const ghRepo = settings.repoName.trim() || 'farzad-panel';

  return `#!/usr/bin/env bash
# ==============================================================================
# Farzad Panel v1.0 — Self-Hosted Installer
# Supported: Ubuntu 22.04/24.04/26.04 · Debian 12 · AlmaLinux 9 · Rocky 9
# Channel: ${FIXED_SIGNATURE.channel} | Support: @AMIRREZAPINGX · @FARZAD_KM12345
# ==============================================================================
set -euo pipefail

if [[ "$EUID" -ne 0 ]]; then
  echo "Please run as root."
  exit 1
fi

GITHUB_USER="\${FARZAD_GITHUB_USER:-${ghUser}}"
REPO_NAME="\${FARZAD_REPO_NAME:-${ghRepo}}"
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]:-}")" 2>/dev/null && pwd || echo "")"

# Detect OS
source /etc/os-release
OS_ID="\${ID:-unknown}"
OS_VER="\${VERSION_ID:-unknown}"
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
AUTO_IP="$(curl -4 -s https://api.ipify.org || echo '${settings.serverIp || 'SERVER_IP'}')"
read -r -p "Server IP or Domain [\${AUTO_IP}]: " INPUT_HOST
HOST="\${INPUT_HOST:-$AUTO_IP}"
read -r -p "Client DNS [${settings.dns}]: " INPUT_DNS
CLIENT_DNS="\${INPUT_DNS:-${settings.dns}}"
read -r -p "OpenVPN UDP port [${settings.udpPort}]: " INPUT_UDP
UDP_PORT="\${INPUT_UDP:-${settings.udpPort}}"
read -r -p "OpenVPN TCP port [${settings.tcpPort}]: " INPUT_TCP
TCP_PORT="\${INPUT_TCP:-${settings.tcpPort}}"
read -r -p "Panel web port [${settings.panelPort}]: " INPUT_PPORT
PANEL_PORT="\${INPUT_PPORT:-${settings.panelPort}}"
read -r -p "User portal port [${settings.portalPort}]: " INPUT_SUBPORT
PORTAL_PORT="\${INPUT_SUBPORT:-${settings.portalPort}}"
read -r -p "Admin username [admin]: " INPUT_USER
ADMIN_USER="\${INPUT_USER:-admin}"
RAND_PASS="$(openssl rand -base64 12 | tr -dc 'A-Za-z0-9' | head -c 12)"
ADMIN_PASS="\${ADMIN_PASS:-$RAND_PASS}"
PANEL_PATH="$(openssl rand -hex 4)"
SECRET_KEY="$(openssl rand -hex 32)"

mkdir -p /opt/farzad/app /opt/farzad/data /opt/farzad/backups /opt/farzad/ssl /etc/openvpn/server /etc/openvpn/ccd /var/log/openvpn /root/ovpn-clients

# Install backend + CLI (from local repo directory or GitHub clone)
if [[ -n "$SCRIPT_DIR" && -d "$SCRIPT_DIR/backend" ]]; then
  cp -rf "$SCRIPT_DIR/backend/." /opt/farzad/app/
  [[ -f "$SCRIPT_DIR/farzad" ]] && cp -f "$SCRIPT_DIR/farzad" /usr/local/bin/farzad
else
  TMP_REPO="$(mktemp -d)"
  echo "Downloading Farzad backend from github.com/\${GITHUB_USER}/\${REPO_NAME}..."
  if git clone --depth 1 "https://github.com/\${GITHUB_USER}/\${REPO_NAME}.git" "$TMP_REPO"; then
    [[ -d "$TMP_REPO/backend" ]] && cp -rf "$TMP_REPO/backend/." /opt/farzad/app/
    [[ -f "$TMP_REPO/farzad" ]] && cp -f "$TMP_REPO/farzad" /usr/local/bin/farzad
  fi
  rm -rf "$TMP_REPO"
fi
[[ -f /usr/local/bin/farzad ]] && chmod +x /usr/local/bin/farzad

# Set up isolated Python virtual environment for FastAPI + SQLite
if [[ -f /opt/farzad/app/requirements.txt ]]; then
  python3 -m venv /opt/farzad/venv
  /opt/farzad/venv/bin/pip install --upgrade pip >/dev/null
  /opt/farzad/venv/bin/pip install -r /opt/farzad/app/requirements.txt
fi

# TLS Certificate (Let's Encrypt for domain, self-signed for IP)
if [[ "$HOST" =~ ^[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$ ]]; then
  openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \\
    -keyout /opt/farzad/ssl/panel.key \\
    -out /opt/farzad/ssl/panel.crt \\
    -subj "/CN=\${HOST}" \\
    -addext "subjectAltName=IP:\${HOST}" 2>/dev/null || true
else
  if command -v certbot &>/dev/null; then
    certbot certonly --standalone --non-interactive --agree-tos -m "admin@\${HOST}" -d "\${HOST}" || true
    if [[ -f "/etc/letsencrypt/live/\${HOST}/fullchain.pem" ]]; then
      ln -sf "/etc/letsencrypt/live/\${HOST}/fullchain.pem" /opt/farzad/ssl/panel.crt
      ln -sf "/etc/letsencrypt/live/\${HOST}/privkey.pem" /opt/farzad/ssl/panel.key
    fi
  fi
  if [[ ! -f /opt/farzad/ssl/panel.crt ]]; then
    openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \\
      -keyout /opt/farzad/ssl/panel.key \\
      -out /opt/farzad/ssl/panel.crt \\
      -subj "/CN=\${HOST}" 2>/dev/null || true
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
  openvpn --genkey secret /etc/openvpn/server/${settings.tlsMode === 'tls-crypt' ? 'tc.key' : 'ta.key'}
fi

cat > /etc/openvpn/server/udp.conf <<'EOF'
${udpConf}
EOF

cat > /etc/openvpn/server/tcp.conf <<'EOF'
${tcpConf}
EOF

# IP Forwarding & NAT
echo "net.ipv4.ip_forward=1" > /etc/sysctl.d/99-farzad.conf
sysctl --system
IFACE="$(ip route list default | awk '/default/ {print $5; exit}')"
iptables -t nat -C POSTROUTING -s ${settings.subnet} -o "$IFACE" -j MASQUERADE 2>/dev/null || \\
  iptables -t nat -A POSTROUTING -s ${settings.subnet} -o "$IFACE" -j MASQUERADE

# Firewall rules (UFW on Ubuntu/Debian, firewalld on AlmaLinux/Rocky)
if command -v ufw &>/dev/null; then
  ufw allow "\${UDP_PORT}/udp" || true
  ufw allow "\${TCP_PORT}/tcp" || true
  ufw allow "\${PANEL_PORT}/tcp" || true
  ufw allow "\${PORTAL_PORT}/tcp" || true
elif command -v firewall-cmd &>/dev/null; then
  systemctl enable --now firewalld || true
  firewall-cmd --permanent --add-port="\${UDP_PORT}/udp" || true
  firewall-cmd --permanent --add-port="\${TCP_PORT}/tcp" || true
  firewall-cmd --permanent --add-port="\${PANEL_PORT}/tcp" || true
  firewall-cmd --permanent --add-port="\${PORTAL_PORT}/tcp" || true
  firewall-cmd --permanent --add-masquerade || true
  firewall-cmd --reload || true
fi

# Save panel runtime metadata
cat > /opt/farzad/panel.env <<EOF
HOST=\${HOST}
PANEL_PORT=\${PANEL_PORT}
PORTAL_PORT=\${PORTAL_PORT}
PANEL_PATH=\${PANEL_PATH}
ADMIN_USER=\${ADMIN_USER}
CLIENT_DNS=\${CLIENT_DNS}
UDP_PORT=\${UDP_PORT}
TCP_PORT=\${TCP_PORT}
FARZAD_DATA_DIR=/opt/farzad/data
FARZAD_SECRET_KEY=\${SECRET_KEY}
TWO_FACTOR=off
GITHUB_USER=\${GITHUB_USER}
REPO_NAME=\${REPO_NAME}
EOF
chmod 600 /opt/farzad/panel.env

# Seed SQLite admin hash if backend exists
if [[ -f /opt/farzad/app/reset_admin.py && -x /opt/farzad/venv/bin/python3 ]]; then
  FARZAD_DATA_DIR=/opt/farzad/data /opt/farzad/venv/bin/python3 /opt/farzad/app/reset_admin.py "\${ADMIN_USER}" "\${ADMIN_PASS}"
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
ExecStart=/opt/farzad/venv/bin/uvicorn main:app --host 0.0.0.0 --port \${PANEL_PORT} --ssl-keyfile /opt/farzad/ssl/panel.key --ssl-certfile /opt/farzad/ssl/panel.crt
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
tar -czf "/opt/farzad/backups/farzad-\${TS}.tar.gz" /opt/farzad/panel.env /etc/openvpn/server /etc/openvpn/ccd /opt/farzad/data 2>/dev/null || true
ls -1t /opt/farzad/backups/farzad-*.tar.gz 2>/dev/null | tail -n +8 | xargs -r rm -f
CRON
chmod +x /etc/cron.daily/farzad-backup

systemctl daemon-reload
systemctl enable --now openvpn-server@udp openvpn-server@tcp || true
if [[ -f /opt/farzad/app/main.py && -x /opt/farzad/venv/bin/uvicorn ]]; then
  systemctl enable --now farzad-panel || true
fi

# Print summary (password shown ONCE)
echo ""
echo "=================================================="
echo "  Farzad Panel v1.0 installed successfully!"
echo "  OS:          \${OS_ID} \${OS_VER}"
echo "  Panel URL:   https://\${HOST}:\${PANEL_PORT}/\${PANEL_PATH}/"
echo "  Portal URL:  https://\${HOST}:\${PORTAL_PORT}/sub/"
echo "  Username:    \${ADMIN_USER}"
echo "  Password:    \${ADMIN_PASS}  (shown once!)"
echo "  Open ports:  \${UDP_PORT}/udp, \${TCP_PORT}/tcp, \${PANEL_PORT}/tcp, \${PORTAL_PORT}/tcp"
echo "  Commands:    farzad (menu) | info | status | logs | restart | update | reset-password | uninstall"
echo "  Channel:     ${FIXED_SIGNATURE.channel}"
echo "=================================================="
`;
}

export function generateFarzadCliScript(): string {
  return `#!/usr/bin/env bash
# Farzad Panel v1.0 CLI Manager (/usr/local/bin/farzad)
set -euo pipefail

ENV_FILE="/opt/farzad/panel.env"
[[ -f "$ENV_FILE" ]] && source "$ENV_FILE"

save_env() {
  local key="$1" val="$2"
  if grep -q "^\${key}=" "$ENV_FILE" 2>/dev/null; then
    sed -i "s|^\${key}=.*|\${key}=\${val}|" "$ENV_FILE"
  else
    echo "\${key}=\${val}" >> "$ENV_FILE"
  fi
}

show_info() {
  source "$ENV_FILE" 2>/dev/null || true
  echo "Panel URL:  https://\${HOST:-SERVER_IP}:\${PANEL_PORT:-8080}/\${PANEL_PATH:-farzad}/"
  echo "Portal URL: https://\${HOST:-SERVER_IP}:\${PORTAL_PORT:-8089}/sub/"
  echo "Username:   \${ADMIN_USER:-admin}"
  echo "2FA:        \${TWO_FACTOR:-off}"
}

open_port() {
  local port="$1" proto="\${2:-tcp}"
  if command -v ufw &>/dev/null; then
    ufw allow "\${port}/\${proto}" >/dev/null || true
  elif command -v firewall-cmd &>/dev/null; then
    firewall-cmd --permanent --add-port="\${port}/\${proto}" >/dev/null || true
    firewall-cmd --reload >/dev/null || true
  fi
}

CMD="\${1:-menu}"
case "$CMD" in
  info) show_info; exit 0 ;;
  status) systemctl status farzad-panel openvpn-server@udp openvpn-server@tcp --no-pager; exit 0 ;;
  logs) journalctl -u farzad-panel -n 80 --no-pager; exit 0 ;;
  restart) systemctl restart farzad-panel openvpn-server@udp openvpn-server@tcp; echo "Restarted."; exit 0 ;;
  reset-password)
    read -r -p "New admin username [\${ADMIN_USER:-admin}]: " NEW_U
    read -r -s -p "New admin password: " NEW_P; echo ""
    FINAL_U="\${NEW_U:-\${ADMIN_USER:-admin}}"
    save_env ADMIN_USER "$FINAL_U"
    if [[ -n "$NEW_P" && -f /opt/farzad/app/reset_admin.py && -x /opt/farzad/venv/bin/python3 ]]; then
      FARZAD_DATA_DIR=/opt/farzad/data /opt/farzad/venv/bin/python3 /opt/farzad/app/reset_admin.py "$FINAL_U" "$NEW_P"
    else
      echo "Password not changed (empty password or backend missing)."
    fi
    systemctl restart farzad-panel || true
    exit 0 ;;
  update)
    echo "Updating Farzad Panel..."
    if [[ -n "\${GITHUB_USER:-}" && -n "\${REPO_NAME:-}" ]]; then
      TMP_REPO="$(mktemp -d)"
      if git clone --depth 1 "https://github.com/\${GITHUB_USER}/\${REPO_NAME}.git" "$TMP_REPO"; then
        [[ -d "$TMP_REPO/backend" ]] && cp -rf "$TMP_REPO/backend/." /opt/farzad/app/
        [[ -f "$TMP_REPO/farzad" ]] && cp -f "$TMP_REPO/farzad" /usr/local/bin/farzad && chmod +x /usr/local/bin/farzad
        [[ -f /opt/farzad/app/requirements.txt && -x /opt/farzad/venv/bin/pip ]] && /opt/farzad/venv/bin/pip install -r /opt/farzad/app/requirements.txt >/dev/null
      fi
      rm -rf "$TMP_REPO"
    fi
    systemctl restart farzad-panel || true
    exit 0 ;;
  uninstall)
    read -r -p "Uninstall Farzad Panel? [y/N]: " ANS
    if [[ "$ANS" =~ ^[Yy]$ ]]; then
      systemctl disable --now farzad-panel openvpn-server@udp openvpn-server@tcp || true
      rm -rf /opt/farzad /etc/systemd/system/farzad-panel.service /usr/local/bin/farzad /etc/cron.daily/farzad-backup
      systemctl daemon-reload
      echo "Uninstalled."
    fi
    exit 0 ;;
esac

while true; do
  STATE="$(systemctl is-active farzad-panel 2>/dev/null || echo active)"
  echo ""
  echo ":: Farzad Panel v1.0 (\${STATE})"
  echo "   1) Show panel address and username"
  echo "   2) Change username and password"
  echo "   3) Change panel port"
  echo "   4) Change panel path"
  echo "   5) Change domain"
  echo "   6) Change server IP"
  echo "   7) Turn two-factor sign-in on/off"
  echo "   8) Restart"
  echo "   9) Stop"
  echo "  10) Show log"
  echo "  11) Update"
  echo "  12) Backup"
  echo "  13) Restore"
  echo "  14) Uninstall"
  echo "   0) Exit"
  read -r -p "Enter a number (default=0): " CHOICE
  CHOICE="\${CHOICE:-0}"

  case "$CHOICE" in
    1) show_info ;;
    2)
      read -r -p "New username [\${ADMIN_USER:-admin}]: " NEW_U
      read -r -s -p "New password: " NEW_P; echo ""
      FINAL_U="\${NEW_U:-\${ADMIN_USER:-admin}}"
      save_env ADMIN_USER "$FINAL_U"
      if [[ -n "$NEW_P" && -f /opt/farzad/app/reset_admin.py && -x /opt/farzad/venv/bin/python3 ]]; then
        FARZAD_DATA_DIR=/opt/farzad/data /opt/farzad/venv/bin/python3 /opt/farzad/app/reset_admin.py "$FINAL_U" "$NEW_P"
      fi
      systemctl restart farzad-panel || true
      echo "Credentials updated." ;;
    3)
      read -r -p "New panel port [\${PANEL_PORT:-8080}]: " NEW_PORT
      if [[ -n "$NEW_PORT" ]]; then
        save_env PANEL_PORT "$NEW_PORT"
        open_port "$NEW_PORT" tcp
        systemctl restart farzad-panel || true
        echo "Panel port updated to $NEW_PORT."
      fi ;;
    4)
      read -r -p "New panel path (no slashes): " NEW_PATH
      if [[ -n "$NEW_PATH" ]]; then
        save_env PANEL_PATH "$NEW_PATH"
        systemctl restart farzad-panel || true
        echo "Panel path updated."
      fi ;;
    5)
      read -r -p "New domain (Cloudflare proxy OFF): " NEW_DOM
      if [[ -n "$NEW_DOM" ]]; then
        save_env HOST "$NEW_DOM"
        command -v certbot &>/dev/null && certbot certonly --standalone -d "$NEW_DOM" || true
        systemctl restart farzad-panel || true
        echo "Domain updated."
      fi ;;
    6)
      read -r -p "New server IP: " NEW_IP
      if [[ -n "$NEW_IP" ]]; then
        save_env HOST "$NEW_IP"
        openssl req -x509 -nodes -days 3650 -newkey rsa:2048 -keyout /opt/farzad/ssl/panel.key -out /opt/farzad/ssl/panel.crt -subj "/CN=\${NEW_IP}" -addext "subjectAltName=IP:\${NEW_IP}" 2>/dev/null || true
        systemctl restart farzad-panel || true
        echo "Server IP updated."
      fi ;;
    7)
      if [[ "\${TWO_FACTOR:-off}" == "on" ]]; then
        save_env TWO_FACTOR off
        [[ -f /opt/farzad/data/farzad.db ]] && sqlite3 /opt/farzad/data/farzad.db "INSERT OR REPLACE INTO settings(key, value) VALUES ('two_factor_enabled', '0');" || true
        echo "2FA turned OFF."
      else
        save_env TWO_FACTOR on
        [[ -f /opt/farzad/data/farzad.db ]] && sqlite3 /opt/farzad/data/farzad.db "INSERT OR REPLACE INTO settings(key, value) VALUES ('two_factor_enabled', '1');" || true
        echo "2FA turned ON. Open Settings -> Server Settings to scan the QR code."
      fi
      systemctl restart farzad-panel || true ;;
    8) systemctl restart farzad-panel openvpn-server@udp openvpn-server@tcp && echo "Restarted." ;;
    9) systemctl stop farzad-panel && echo "Stopped." ;;
    10) journalctl -u farzad-panel -n 60 --no-pager ;;
    11) "$0" update ;;
    12)
      TS="$(date +%F-%H%M)"
      tar -czf "/opt/farzad/backups/farzad-\${TS}.tar.gz" /opt/farzad/panel.env /opt/farzad/data /etc/openvpn/server /etc/openvpn/ccd 2>/dev/null || true
      echo "Saved /opt/farzad/backups/farzad-\${TS}.tar.gz" ;;
    13)
      ls -1t /opt/farzad/backups/farzad-*.tar.gz 2>/dev/null || echo "No backups found."
      read -r -p "Backup file path to restore: " BFILE
      if [[ -f "$BFILE" ]]; then
        tar -xzf "$BFILE" -C /
        systemctl restart farzad-panel openvpn-server@udp openvpn-server@tcp || true
        echo "Restored."
      fi ;;
    14) "$0" uninstall; exit 0 ;;
    0) echo "Bye."; exit 0 ;;
    *) echo "Invalid option." ;;
  esac
done
`;
}

export function generateNodeJoinScript(settings: PanelSettings, node?: FarzadNode): string {
  const panelUrl = resolvePanelUrl(settings);
  const role = node?.role || 'exit';
  const token = node?.token || '<ONE_TIME_TOKEN>';
  return `#!/usr/bin/env bash
# ==============================================================================
# Farzad Panel — Node Join Script (node.sh)
# Connects an Exit or Iran Relay VPS securely to the main Farzad Panel.
# ==============================================================================
set -euo pipefail

PANEL_URL="${panelUrl}"
JOIN_TOKEN="${token}"
NODE_ROLE="${role}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --panel) PANEL_URL="$2"; shift 2 ;;
    --token) JOIN_TOKEN="$2"; shift 2 ;;
    --role)  NODE_ROLE="$2"; shift 2 ;;
    *) shift ;;
  esac
done

# Normalize trailing slash on PANEL_URL
PANEL_URL="\${PANEL_URL%/}/"

echo "Joining node (role: \${NODE_ROLE}) -> \${PANEL_URL}"
mkdir -p /opt/farzad-node
cat > /opt/farzad-node/agent.env <<EOF
PANEL_URL=\${PANEL_URL}
JOIN_TOKEN=\${JOIN_TOKEN}
NODE_ROLE=\${NODE_ROLE}
EOF
chmod 600 /opt/farzad-node/agent.env

echo "net.ipv4.ip_forward=1" > /etc/sysctl.d/99-farzad-node.conf
sysctl --system >/dev/null || true

if command -v apt-get &>/dev/null; then
  apt-get update -y && DEBIAN_FRONTEND=noninteractive apt-get install -y curl jq openvpn iptables
elif command -v dnf &>/dev/null; then
  dnf install -y curl jq openvpn iptables firewalld
fi

NODE_IP="$(curl -fsSL --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}' || true)"
PAYLOAD="$(printf '{"token":"%s","ip":"%s"}' "$JOIN_TOKEN" "$NODE_IP")"
REGISTER_URL="\${PANEL_URL}api/nodes/register"

echo "Registering node with \${REGISTER_URL}..."
RESP="$(curl -fsS --max-time 15 -X POST "$REGISTER_URL" -H "Content-Type: application/json" -d "$PAYLOAD" 2>&1 || true)"
if echo "$RESP" | grep -q '"ok"[[:space:]]*:[[:space:]]*true'; then
  echo "Node registered successfully! IP=\${NODE_IP}"
else
  echo "Warning: Could not auto-register with panel (\${REGISTER_URL})."
  echo "Response: \${RESP}"
fi
`;
}

export function generateIranTunnelScript(
  settings: PanelSettings,
  clients: FarzadClient[],
): string {
  const activePorts = Array.from(
    new Set(
      clients
        .filter((c) => c.status === 'active')
        .map((c) => (settings.sharedPortMode ? settings.udpPort : c.port)),
    ),
  );
  const portCsv = settings.sharedPortMode
    ? `${settings.udpPort},${settings.tcpPort}`
    : activePorts.length > 0
      ? activePorts.join(',')
      : `${settings.tunnelPortRangeStart}-${settings.tunnelPortRangeEnd}`;

  return `#!/usr/bin/env bash
# ==============================================================================
# Farzad Panel — Iran ↔ Kharej Tunnel Helper (BackPack by AminMGMT)
# Repo: https://github.com/AminMGMT/BackPack (AGPL-3.0)
# Path: User -> Iran Relay -> BackPack Tunnel -> Kharej Exit (Farzad Panel)
# Note: Port 443 is reserved for VLESS + Reality; use Tunnel Port ${settings.tunnelPort}.
# ==============================================================================
set -euo pipefail

echo "[1/3] Updating apt packages..."
apt-get update -y && apt-get install -y curl

echo "[2/3] Launching BackPack installer (pinned review recommended)..."
bash <(curl -fsSL https://raw.githubusercontent.com/AminMGMT/BackPack/main/install.sh)

cat <<GUIDE

Recommended BackPack "Setup Iran" (Reverse) values:
  Transport Family:     1) TCP
  TCP Transport:        4) TCP + PCK (root required)
  Iran IP Or Domain:    <YOUR_IRAN_SERVER_IP>
  Tunnel Port:          ${settings.tunnelPort}   (keep 443 free for VLESS!)
  Listen On IPv6:       n
  Forwarded Ports:      ${portCsv}
  Carry UDP As Well:    y
  Tuning:               2) Turbo
  Restart Every N Hrs:  0

On Kharej server, run the SETUP_LINK command printed by BackPack:
  bash <(curl -fsSL https://raw.githubusercontent.com/AminMGMT/BackPack/main/install.sh) link apply 'SETUP_LINK'

Then in Farzad Panel:
  Advanced -> .ovpn Address -> enter <YOUR_IRAN_SERVER_IP> -> Save.
  (Or select the Iran relay IP when creating/editing each user.)
GUIDE
`;
}

export function generateExitServerScript(settings: PanelSettings): string {
  return `#!/usr/bin/env bash
# ==============================================================================
# Farzad Panel — Cheap SOCKS5 Exit Server Setup (exit-server-setup.sh)
# TCP traffic exits through this server while UDP (DNS/calls/gaming) stays direct.
# ==============================================================================
set -euo pipefail

SOCKS_PORT="\${1:-1080}"
SOCKS_USER="\${2:-farzadexit}"
SOCKS_PASS="\${3:-$(openssl rand -hex 8)}"

apt-get update -y
apt-get install -y dante-server ufw

IFACE="$(ip route list default | awk '/default/ {print $5; exit}')"
useradd -r -s /usr/sbin/nologin "$SOCKS_USER" 2>/dev/null || true
echo "\${SOCKS_USER}:\${SOCKS_PASS}" | chpasswd

cat > /etc/danted.conf <<EOF
logoutput: syslog
internal: 0.0.0.0 port = \${SOCKS_PORT}
external: \${IFACE}
socksmethod: username
user.privileged: root
user.unprivileged: nobody
client pass { from: 0.0.0.0/0 to: 0.0.0.0/0 log: error }
socks pass { from: 0.0.0.0/0 to: 0.0.0.0/0 protocol: tcp log: error }
EOF

ufw allow "\${SOCKS_PORT}/tcp" || true
systemctl enable --now danted
echo "SOCKS5 Exit ready -> Port: \${SOCKS_PORT} | User: \${SOCKS_USER} | Pass: \${SOCKS_PASS}"
echo "Health check interval in panel: ${settings.proxy.exitHealthCheckSec}s"
`;
}
