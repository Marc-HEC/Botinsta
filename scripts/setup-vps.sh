#!/usr/bin/env bash
# ============================================================================
#  Script de setup VPS Ubuntu pour le bot Instagram
#  A executer SUR LE VPS (via SSH), en tant qu'utilisateur avec sudo.
#
#  Usage :
#    chmod +x scripts/setup-vps.sh
#    ./scripts/setup-vps.sh
#
#  Teste sur Ubuntu 22.04 LTS (devrait fonctionner sur 20.04 / 24.04).
# ============================================================================
set -euo pipefail

echo ">>> [1/6] Mise a jour des paquets systeme..."
sudo apt-get update -y
sudo apt-get upgrade -y

echo ">>> [2/6] Installation de Node.js 20 LTS (via NodeSource)..."
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "Node : $(node -v) | npm : $(npm -v)"

echo ">>> [3/6] Installation de Chromium + dependances graphiques Puppeteer..."
sudo apt-get install -y \
  chromium-browser \
  libasound2 libatk1.0-0 libatk-bridge2.0-0 libcairo2 libcups2 libdbus-1-3 \
  libexpat1 libfontconfig1 libgbm1 libglib2.0-0 \
  libgtk-3-0 libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 \
  libstdc++6 libx11-6 libx11-xcb1 libxcb1 libxcomposite1 \
  libxcursor1 libxdamage1 libxext6 libxfixes3 libxi6 \
  libxrandr2 libxrender1 libxss1 libxtst6 ca-certificates \
  fonts-liberation lsb-release xdg-utils wget || true

echo ">>> [4/6] Installation du bureau leger XFCE + VNC + noVNC (vision graphique)..."
sudo apt-get install -y xfce4 xfce4-terminal tightvncserver novnc websockify

echo ">>> [5/6] Installation de pm2 (gestionnaire de process Node) + git..."
sudo npm install -g pm2
sudo apt-get install -y git

echo ">>> [6/6] Verifications finales..."
echo "Chromium : $(which chromium-browser || echo 'non trouve')"
echo "pm2 : $(pm2 -v)"

cat <<'EOF'

============================================================================
 Setup termine.

 Prochaines etapes :
   1) Cloner / copier le projet, puis : cd botInsta && npm install
   2) Copier .env.example en .env et remplir les identifiants :
        cp .env.example .env && nano .env
      -> mettre CHROMIUM_PATH=/usr/bin/chromium-browser
      -> mettre HEADLESS=false si tu veux voir le navigateur via VNC
   3) Compiler : npm run build
   4) Demarrer le VNC : voir scripts/start-vnc.sh
   5) Lancer via pm2 : voir ecosystem.config.js
============================================================================
EOF
