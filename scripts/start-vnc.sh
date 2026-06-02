#!/usr/bin/env bash
# ============================================================================
#  Demarre un serveur VNC + noVNC pour voir le navigateur du bot depuis ton PC.
#  A executer SUR LE VPS (via SSH).
#
#  Apres lancement, ouvre dans ton navigateur : http://IP_DU_VPS:6080/vnc.html
#
#  IMPORTANT securite : ouvre le port 6080 uniquement vers TON IP (pare-feu),
#  ou passe par un tunnel SSH :  ssh -L 6080:localhost:6080 user@IP_VPS
# ============================================================================
set -euo pipefail

VNC_DISPLAY=":1"
VNC_PORT="5901"
NOVNC_PORT="6080"
GEOMETRY="1280x800"

# Premier lancement : definir un mot de passe VNC.
if [ ! -f "$HOME/.vnc/passwd" ]; then
  echo ">>> Premier lancement : definis un mot de passe VNC (8 caracteres max utiles)."
  vncpasswd
fi

# Configure XFCE comme bureau par defaut du VNC.
mkdir -p "$HOME/.vnc"
cat > "$HOME/.vnc/xstartup" <<'XEOF'
#!/bin/sh
unset SESSION_MANAGER
unset DBUS_SESSION_BUS_ADDRESS
startxfce4 &
XEOF
chmod +x "$HOME/.vnc/xstartup"

# (Re)demarre le serveur VNC.
vncserver -kill "$VNC_DISPLAY" >/dev/null 2>&1 || true
vncserver "$VNC_DISPLAY" -geometry "$GEOMETRY" -depth 24

echo ">>> VNC demarre sur le display $VNC_DISPLAY (port $VNC_PORT)."

# Lance noVNC (acces via navigateur web sur le port 6080).
echo ">>> Demarrage de noVNC sur le port $NOVNC_PORT..."
websockify --web=/usr/share/novnc/ "$NOVNC_PORT" "localhost:$VNC_PORT" &

cat <<EOF

============================================================================
 VNC + noVNC actifs.

 Acces navigateur :  http://IP_DU_VPS:$NOVNC_PORT/vnc.html
 (recommande) Tunnel SSH depuis ton PC :
     ssh -L $NOVNC_PORT:localhost:$NOVNC_PORT  user@IP_DU_VPS
   puis ouvre :  http://localhost:$NOVNC_PORT/vnc.html

 Pour que le bot s'affiche dans ce bureau, lance-le avec :
     DISPLAY=$VNC_DISPLAY pm2 start ecosystem.config.js
   ou
     DISPLAY=$VNC_DISPLAY npm run dev

 Pour arreter le VNC :  vncserver -kill $VNC_DISPLAY
============================================================================
EOF
