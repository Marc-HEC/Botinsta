# Bot Instagram (Node.js + TypeScript + Puppeteer-stealth)

> **Avertissement legal et risques**
> L'automatisation non officielle viole en general les Conditions d'Utilisation d'Instagram.
> Ce projet est concu **uniquement pour l'experimentation**, avec un **compte dedie de test**,
> des **quotas tres conservateurs**, et **sans spam, scraping massif ni harcelement**.
> Tu utilises ce bot a tes propres risques (risque de blocage du compte).

---

## 1. Ce que fait le bot (V1)

- Se connecte a Instagram (login + mot de passe, avec sauvegarde de session par cookies).
- Va sur un profil cible et **like ses derniers posts** (quota tres bas).
- Tient une **memoire** (`logs/memory.json`) pour ne jamais reliker / refollow / respammer.
- Respecte des **quotas anti-ban** (`logs/quotas.json`).
- Mode **headful** (navigateur visible, pour debug / VNC) ou **headless** (prod).

Actions disponibles dans le code (a activer dans `src/index.ts`) :
`like`, `follow`, `comment`, `sendDM`, `viewStories`, `getPostsFromProfile`.

---

## 2. Architecture

```
botInsta/
├── package.json
├── tsconfig.json
├── ecosystem.config.js      # config pm2 (24/7)
├── .env.example             # template de configuration
├── .gitignore
├── deploy/
│   └── insta-bot.service    # alternative systemd
├── scripts/
│   ├── setup-vps.sh         # installe Node, Chromium, VNC, pm2 sur le VPS
│   └── start-vnc.sh         # demarre VNC + noVNC
└── src/
    ├── index.ts             # point d'entree (orchestration des jobs)
    ├── config/env.ts        # lecture + validation du .env
    ├── instagram/
    │   ├── client.ts        # navigateur + login + cookies de session
    │   └── actions.ts       # like, follow, comment, DM, stories, scraping
    ├── jobs/
    │   ├── likeJob.ts       # job V1 : liker N posts d'un profil
    │   ├── followJob.ts
    │   └── dmJob.ts
    ├── memory/store.ts      # memoire court / long terme (JSON)
    └── utils/
        ├── logger.ts        # logs winston (console + fichiers)
        ├── delays.ts        # sleep + jitter humain
        └── quotas.ts        # compteurs + refus si quota depasse
```

---

## 3. Lancer en local (debug, sur TON PC)

> Prerequis : [Node.js 20+](https://nodejs.org) installe sur ton PC.

```powershell
# Dans le dossier du projet (ex : D:\botInsta)
npm install
copy .env.example .env
notepad .env       # remplis IG_USERNAME, IG_PASSWORD, IG_TARGET_PROFILE
npm run dev
```

- Le navigateur s'ouvre (mode headful car `HEADLESS=false`), tu vois le bot agir.
- Si Instagram demande une **verification (2FA / challenge)** : resous-la a la main
  dans la fenetre, le bot continuera (la session sera sauvegardee pour les prochains runs).
- Logs en direct dans la console + dans `logs/bot.log`.

---

## 4. Deploiement sur le VPS (Ubuntu)

### 4.1 Prerequis VPS
- Ubuntu 22.04 LTS, **2 Go RAM minimum** (4 Go recommande).
- Acces SSH (`ssh ubuntu@IP_DU_VPS`).

### 4.2 Installer les dependances systeme (SUR LE VPS)
```bash
# Une fois le projet copie sur le VPS (voir 4.3), depuis le dossier du projet :
chmod +x scripts/setup-vps.sh
./scripts/setup-vps.sh
```
Ce script installe : Node.js 20, Chromium, les libs graphiques, XFCE + VNC + noVNC, pm2, git.

### 4.3 Copier le code sur le VPS

**Option A - via Git (recommande)**
```bash
# SUR TON PC : pousser le projet sur GitHub/GitLab
git init && git add . && git commit -m "initial"
git remote add origin https://github.com/TON_COMPTE/botInsta.git
git push -u origin main

# SUR LE VPS : cloner
git clone https://github.com/TON_COMPTE/botInsta.git /home/ubuntu/botInsta
cd /home/ubuntu/botInsta
```

**Option B - via SCP/rsync depuis ton PC**
```bash
# SUR TON PC (depuis le dossier parent)
rsync -avz --exclude node_modules --exclude dist --exclude logs \
  ./botInsta/ ubuntu@IP_DU_VPS:/home/ubuntu/botInsta/
```

### 4.4 Installer + configurer (SUR LE VPS)
```bash
cd /home/ubuntu/botInsta
npm install
cp .env.example .env
nano .env
#   -> IG_USERNAME / IG_PASSWORD / IG_TARGET_PROFILE
#   -> CHROMIUM_PATH=/usr/bin/chromium-browser
#   -> HEADLESS=false  (si tu veux voir le navigateur via VNC) sinon true
npm run build      # compile TypeScript -> dist/
```

### 4.5 Test rapide (SUR LE VPS)
```bash
node dist/index.js        # une seule passe, pour verifier que le login marche
```

---

## 5. Vision graphique (VNC / noVNC) - voir le navigateur

> Necessaire si `HEADLESS=false` sur le VPS (le bot a besoin d'un display).

```bash
# SUR LE VPS
chmod +x scripts/start-vnc.sh
./scripts/start-vnc.sh      # demande un mot de passe VNC au premier lancement
```

Acces depuis ton PC (recommande via tunnel SSH, plus sur) :
```bash
# SUR TON PC
ssh -L 6080:localhost:6080 ubuntu@IP_DU_VPS
# puis ouvre dans ton navigateur :
#   http://localhost:6080/vnc.html
```

> Securite : n'ouvre pas le port 6080 a tout internet. Utilise le tunnel SSH,
> ou restreins le port a ton IP dans le pare-feu (ufw).

---

## 6. Execution en continu 24/7

### Option A - pm2 (RECOMMANDE)
pm2 est concu pour Node : redemarrage auto, logs, monitoring, et `pm2 startup`
genere le service systemd pour le demarrage au boot. C'est le meilleur choix 24/7.

```bash
# SUR LE VPS, depuis le projet
# (si headful via VNC, decommente la ligne env DISPLAY dans ecosystem.config.js)
pm2 start ecosystem.config.js
pm2 save           # sauvegarde la liste des process
pm2 startup        # affiche une commande sudo a copier/coller (demarrage au boot)

# Suivi
pm2 logs insta-bot     # logs en direct
pm2 status             # etat
pm2 monit              # dashboard
pm2 restart insta-bot  # redemarrer
pm2 stop insta-bot     # arreter
```

### Option B - systemd direct (fallback)
Voir [`deploy/insta-bot.service`](deploy/insta-bot.service) (instructions en commentaire).
```bash
sudo cp deploy/insta-bot.service /etc/systemd/system/insta-bot.service
sudo systemctl daemon-reload
sudo systemctl enable insta-bot
sudo systemctl start insta-bot
sudo systemctl status insta-bot
journalctl -u insta-bot -f
```

### Option C - screen (debug ponctuel uniquement)
```bash
screen -S insta-bot
node dist/index.js --loop
# se detacher : Ctrl+A puis D
# se reconnecter : screen -r insta-bot
```

> **Pour du 24/7, utilise pm2.** screen ne redemarre pas le bot en cas de crash
> ni au reboot du VPS ; systemd et pm2 si.

---

## 7. Quotas anti-ban (a respecter)

Configurables dans `.env`. Valeurs par defaut **volontairement basses** :

| Action          | Defaut V1   | Max raisonnable |
|-----------------|-------------|-----------------|
| Likes / run     | 5           | -               |
| Likes / heure   | 15          | 60              |
| Follows / jour  | 10          | 50              |
| DMs / jour      | 5           | 20              |
| Comments / heure| 5           | 20              |

- Delai entre actions : **30 a 120 secondes** (randomise).
- En mode boucle, pause de **1h30 a 3h** entre chaque cycle.
- Plus tu montes les volumes, plus le risque de blocage augmente. Reste conservateur.

> La voie "propre" pour des usages serieux est l'**API officielle Meta / Instagram Graph**
> (necessite un compte pro/business et une app Meta). Ce bot ne couvre pas ce cas.

---

## 8. Fichiers generes a l'execution (gitignores)

- `logs/bot.log`, `logs/error.log` : logs winston.
- `logs/session.json` : cookies de session (evite de se relogger).
- `logs/quotas.json` : compteurs de quotas persistes.
- `logs/memory.json` : memoire long terme (qui a ete like / suivi / contacte).

---

## 9. Depannage

- **Login bloque / challenge** : lance en headful (local ou VNC) et resous a la main une fois ;
  la session sera reutilisee ensuite.
- **`Could not find Chromium`** sur le VPS : mets `CHROMIUM_PATH=/usr/bin/chromium-browser` dans `.env`.
- **Selecteur introuvable** (like/follow KO) : Instagram a change son DOM ;
  ajuste les selecteurs dans `src/instagram/actions.ts`.
- **Crash memoire** sur petit VPS : passe en `HEADLESS=true` (moins gourmand que headful+VNC).
