#!/usr/bin/env bash
# ==============================================================================
# Farzad Panel — Node Join Script (node.sh)
# Connects an Exit or Iran Relay VPS securely to the main Farzad Panel.
# ==============================================================================
set -euo pipefail

PANEL_URL=""
JOIN_TOKEN=""
NODE_ROLE="exit"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --panel) PANEL_URL="$2"; shift 2 ;;
    --token) JOIN_TOKEN="$2"; shift 2 ;;
    --role)  NODE_ROLE="$2"; shift 2 ;;
    *) shift ;;
  esac
done

[[ -z "$PANEL_URL" || -z "$JOIN_TOKEN" ]] && { echo "Usage: node.sh --panel URL --token TOKEN [--role exit|iran-relay]"; exit 1; }

# Normalize trailing slash on PANEL_URL
PANEL_URL="${PANEL_URL%/}/"

echo "Joining node (role: ${NODE_ROLE}) -> ${PANEL_URL}"
mkdir -p /opt/farzad-node
cat > /opt/farzad-node/agent.env <<EOF
PANEL_URL=${PANEL_URL}
JOIN_TOKEN=${JOIN_TOKEN}
NODE_ROLE=${NODE_ROLE}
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
REGISTER_URL="${PANEL_URL}api/nodes/register"

echo "Registering node with ${REGISTER_URL}..."
RESP="$(curl -fsS --max-time 15 -X POST "$REGISTER_URL" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD" 2>&1 || true)"

if echo "$RESP" | grep -q '"ok"[[:space:]]*:[[:space:]]*true'; then
  echo "Node registered successfully! IP=${NODE_IP}"
else
  echo "Warning: Could not auto-register with panel (${REGISTER_URL})."
  echo "Response: ${RESP}"
  echo "Config saved in /opt/farzad-node/agent.env — verify firewall/URL and re-run."
fi
