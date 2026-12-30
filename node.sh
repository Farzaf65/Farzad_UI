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

echo "Node agent configured. Ready to register at ${PANEL_URL}api/nodes/register"
