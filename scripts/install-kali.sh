#!/usr/bin/env bash
set -euo pipefail

# ScopeVault Kali Linux Setup Script
# Installs Node.js 22+ if missing, verifies Kali CLI tools, builds the production app,
# and creates a local launcher script.

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

echo "[ScopeVault] Preparing Kali Linux environment in $APP_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "[ScopeVault] Node.js not found. Installing Node.js 22 LTS..."
  sudo apt-get update
  sudo apt-get install -y ca-certificates curl gnupg
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
else
  NODE_MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"
  if [ "$NODE_MAJOR" -lt 22 ]; then
    echo "[ScopeVault] Node.js $(node -v) detected; Node.js >= 22 is required."
    echo "Upgrade via: curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs"
    exit 1
  fi
fi

echo "[ScopeVault] Installing Node dependencies..."
npm install

echo "[ScopeVault] Building production frontend..."
npm run build

if [ ! -f "$APP_DIR/.env" ]; then
  cat > "$APP_DIR/.env" <<EOF
PORT=3000
ENGAGEMENTS_DIR=$APP_DIR/engagements
ALLOW_INTERNAL_TARGETS=true
EOF
  echo "[ScopeVault] Created $APP_DIR/.env"
fi

echo ""
echo "[ScopeVault] Checking recommended Kali tools:"
for tool in nmap curl dig whois nikto gobuster ffuf whatweb sqlmap enum4linux xfce4-screenshooter scrot; do
  if command -v "$tool" >/dev/null 2>&1; then
    echo "  [OK] $tool"
  else
    echo "  [MISSING] $tool (optional)"
  fi
done

echo ""
echo "[ScopeVault] Setup complete! Start ScopeVault on Kali Linux with:"
echo "  NODE_ENV=production npm start"
echo "Then open http://127.0.0.1:3000 in Firefox or Chromium."
