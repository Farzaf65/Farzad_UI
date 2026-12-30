#!/usr/bin/env bash
# ==============================================================================
# Farzad Panel — Iran <-> Kharej Tunnel Helper (BackPack by AminMGMT)
# Path: User -> Iran Relay -> BackPack Tunnel -> Kharej Exit (Farzad Panel)
# Note: Keep port 443 free for VLESS + Reality; use a separate tunnel port.
# ==============================================================================
set -euo pipefail

echo "[1/2] Installing curl..."
apt-get update -y && apt-get install -y curl

echo "[2/2] Launching BackPack installer..."
bash <(curl -fsSL https://raw.githubusercontent.com/AminMGMT/BackPack/main/install.sh)
