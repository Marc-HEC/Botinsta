# INSTALL — Guide d'installation complet du bot Instagram

> Avertissement : automatisation experimentale, compte dedie de test, quotas conservateurs.
> L'automatisation non officielle viole les CGU Instagram. Pas de spam, pas de scraping massif.

Ce document liste **toutes les dependances**, le **fichier .env complet**, les **modeles de VPS supportes**,
et **l'ordre exact** dans lequel tout installer pour que le bot puisse **tout faire**
(like, follow, commenter, DM multi-reply, feed live + reactions, scraping, publication de posts/stories).

---

## 1. Modeles de VPS recommandes (dependances minimum supportees)

Le bot lance un vrai navigateur Chromium (Puppeteer). Le poste graphique (VNC) consomme de la RAM.

| Besoin | CPU | RAM | Disque | Exemple de modele |
|--------|-----|-----|--------|-------------------|
| **Minimum absolu** (headless) | 1 vCPU | 2 Go | 20 Go SSD | Hetzner CX22, OVH VPS Value, DO Basic 2GB |
| **Recommande** (headful + VNC) | 2 vCPU | 4 Go | 40 Go SSD | Hetzner CX32, OVH VPS Comfort, DO Basic 4GB |
| **Confort** (plusieurs jobs) | 2-4 vCPU | 8 Go | 80 Go SSD | Hetzner CX42, Contabo VPS M |

**Systeme d'exploitation supporte :** Ubuntu Server **22.04 LTS** (recommande) ou **24.04 LTS** / **20.04 LTS**.

**A fournir de ton cote :**
- Acces SSH au VPS (`ssh utilisateur@IP_DU_VPS`)
- Les identifiants Instagram du **compte de test**
- (Optionnel) un depot Git pour deployer le code
- (Optionnel pour publier) des fichiers media (images/videos) dans le dossier `media/`

---

## 2. Dependances

### 2.1 Dependances systeme (sur le VPS)
Installees automatiquement par `scripts/setup-vps.sh` :
- **Node.js 20 LTS** (runtime)
- **Chromium** + librairies graphiques (libnss3, libgbm1, libgtk-3-0, etc.)
- **XFCE + tightvncserver + noVNC + websockify** (pour voir le navigateur)
- **pm2** (gestionnaire de process 24/7)
- **git** (deploiement)

### 2.2 Dependances Node (npm) — deja dans package.json
Runtime :
- `puppeteer` — navigateur automatise
- `puppeteer-extra` + `puppeteer-extra-plugin-stealth` — anti-detection
- `dotenv` — lecture du .env
- `winston` — logs

Developpement :
- `typescript`, `ts-node`, `@types/node`

Installation : `npm install` (lit package.json).

---

## 3. Fichier `.env` complet (toutes les variables, dans l'ordre)

Cree `.env` (`cp .env.example .env`) et remplis :

```dotenv
# 1. Identifiants (OBLIGATOIRE)
IG_USERNAME=ton_username
IG_PASSWORD=ton_password
IG_TARGET_PROFILE=profil_cible

# 2. Jobs actifs (like, feed, follow, dm, scrape)
JOBS_ENABLED=like,feed
FOLLOW_TARGETS=
DM_TARGETS=
DM_SCRIPT=welcome
FEED_MAX_POSTS=10
FEED_MAX_DURATION_MIN=10
SCRAPER_MAX_FOLLOWERS=50
SCRAPER_HASHTAG=
POST_MEDIA_DIR=./media

# 3. Quotas anti-ban
MAX_LIKES_PER_RUN=5
MAX_LIKES_PER_HOUR=15
MAX_FOLLOWS_PER_DAY=10
MAX_DMS_PER_DAY=5
MAX_COMMENTS_PER_HOUR=5

# 4. Navigateur
HEADLESS=false
CHROMIUM_PATH=

# 5. Delais humains (ms)
ACTION_DELAY_MIN_MS=30000
ACTION_DELAY_MAX_MS=120000

# 6. Logs
LOG_LEVEL=info
```

> Sur le VPS, mets `CHROMIUM_PATH=/usr/bin/chromium-browser`.
> Variables OBLIGATOIRES : `IG_USERNAME`, `IG_PASSWORD`. Le reste a des valeurs par defaut.

---

## 4. Ordre d'installation exact

### Etape A — En local (ton PC, pour tester d'abord)
```powershell
# 1. Installer les dependances Node
npm install

# 2. Creer et remplir le .env
copy .env.example .env
notepad .env          # remplis IG_USERNAME / IG_PASSWORD / IG_TARGET_PROFILE

# 3. Lancer en mode debug (navigateur visible)
npm run dev
```
> Si Instagram demande une verification (2FA/challenge), resous-la a la main dans
> la fenetre du navigateur. La session est ensuite sauvegardee (`logs/session.json`).

### Etape B — Sur le VPS (deploiement 24/7)
```bash
# 1. Se connecter en SSH
ssh ubuntu@IP_DU_VPS

# 2. Recuperer le code (Git OU rsync depuis ton PC)
git clone https://github.com/TON_COMPTE/botInsta.git ~/botInsta
cd ~/botInsta

# 3. Installer les dependances SYSTEME (Node, Chromium, VNC, pm2...)
chmod +x scripts/setup-vps.sh
./scripts/setup-vps.sh

# 4. Installer les dependances Node
npm install

# 5. Configurer le .env
cp .env.example .env
nano .env
#   -> identifiants, CHROMIUM_PATH=/usr/bin/chromium-browser, JOBS_ENABLED=...

# 6. Compiler le TypeScript
npm run build

# 7. (si HEADLESS=false) Demarrer le bureau graphique VNC
chmod +x scripts/start-vnc.sh
./scripts/start-vnc.sh

# 8. Test rapide (une passe)
node dist/index.js

# 9. Lancer en continu avec pm2
pm2 start ecosystem.config.js
pm2 save
pm2 startup     # copie/colle la commande sudo affichee (demarrage au boot)
```

### Etape C — Voir le navigateur depuis ton PC (VNC)
```bash
# Sur TON PC : tunnel SSH securise
ssh -L 6080:localhost:6080 ubuntu@IP_DU_VPS
# puis ouvre dans ton navigateur : http://localhost:6080/vnc.html
```

---

## 5. Ce que le bot sait faire et comment l'activer

| Capacite | Activation |
|----------|-----------|
| Liker les posts d'un profil | `JOBS_ENABLED=like` + `IG_TARGET_PROFILE` |
| Surveiller le feed et reagir (like/commentaire intelligent) | `JOBS_ENABLED=feed` (regles dans `src/config/reactionRules.ts`) |
| Suivre des comptes | `JOBS_ENABLED=follow` + `FOLLOW_TARGETS=user1,user2` |
| DM multi-reply (conversations) | `JOBS_ENABLED=dm` + `DM_TARGETS=...` + `DM_SCRIPT=welcome` (scripts dans `src/config/dmScripts.ts`) |
| Scraper profils / hashtags | `JOBS_ENABLED=scrape` + `SCRAPER_HASHTAG=...` |
| Publier un post | `node dist/index.js "--post=./media/photo.jpg::Ma legende"` |
| Publier une story | `node dist/index.js "--story=./media/story.jpg"` |
| Boucle 24/7 | `node dist/index.js --loop` (ou via pm2) |
| Jobs planifies (intervalles + jitter) | `node dist/index.js --schedule` |

> Plusieurs jobs en meme temps : `JOBS_ENABLED=like,feed,follow,dm,scrape`.

---

## 6. Checklist avant de lancer en prod

- [ ] Compte de **test** (jamais ton compte principal)
- [ ] 2FA gere (resolu une fois en local, session reutilisee)
- [ ] `.env` rempli, `CHROMIUM_PATH` correct sur le VPS
- [ ] `npm run build` passe sans erreur
- [ ] Test `node dist/index.js` (une passe) reussi
- [ ] Quotas verifies (laisser les valeurs basses au debut)
- [ ] pm2 configure (`pm2 save && pm2 startup`)
- [ ] (si headful) VNC accessible via tunnel SSH
- [ ] Port 6080 NON expose publiquement (tunnel SSH ou pare-feu ufw)

---

## 7. Depannage rapide

| Probleme | Solution |
|----------|----------|
| `Could not find Chromium` | `CHROMIUM_PATH=/usr/bin/chromium-browser` dans `.env` |
| Login bloque / challenge | Lancer headful (local ou VNC), resoudre a la main une fois |
| Selecteur introuvable (like/follow KO) | IG a change son DOM : ajuster `src/instagram/actions.ts` |
| Crash memoire (petit VPS) | Passer `HEADLESS=true` (moins gourmand) |
| Le bot ne fait rien | Verifier `JOBS_ENABLED` et les cibles (`FOLLOW_TARGETS`, `DM_TARGETS`) |
| Compte restreint | Baisser les quotas, augmenter les delais, faire des pauses |
