/**
 * Client bas niveau Instagram :
 * - lance Puppeteer-extra avec le plugin stealth (anti-detection),
 * - gere le login via username/password,
 * - sauvegarde / restaure les cookies de session pour eviter de se reconnecter
 *   a chaque run (limite les login repetes, qui sont un signal de risque).
 */
import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import type { Browser, Page, Cookie } from 'puppeteer';
import * as fs from 'fs';
import * as path from 'path';
import { config } from '../config/env';
import logger from '../utils/logger';
import { randomWait, sleep, humanTypeDelay } from '../utils/delays';

puppeteer.use(StealthPlugin());

const SESSION_FILE = path.resolve(process.cwd(), 'logs', 'session.json');
const IG_BASE = 'https://www.instagram.com';

export interface IgSession {
  browser: Browser;
  page: Page;
}

/** Lance le navigateur avec les bons arguments selon le mode (headful/headless). */
export async function launchBrowser(): Promise<Browser> {
  logger.info(`Lancement du navigateur (headless=${config.browser.headless})`);
  const browser = await puppeteer.launch({
    headless: config.browser.headless,
    executablePath: config.browser.chromiumPath,
    defaultViewport: { width: 1280, height: 800 },
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled',
      '--window-size=1280,800',
      '--lang=fr-FR,fr',
    ],
  });
  return browser;
}

/** Sauvegarde les cookies de la session courante dans logs/session.json. */
async function saveCookies(page: Page): Promise<void> {
  try {
    const cookies = await page.cookies();
    fs.writeFileSync(SESSION_FILE, JSON.stringify(cookies, null, 2), 'utf-8');
    logger.info('Cookies de session sauvegardes.');
  } catch (err) {
    logger.error(`Echec sauvegarde cookies : ${String(err)}`);
  }
}

/** Restaure les cookies depuis logs/session.json s'ils existent. */
async function restoreCookies(page: Page): Promise<boolean> {
  try {
    if (!fs.existsSync(SESSION_FILE)) return false;
    const raw = fs.readFileSync(SESSION_FILE, 'utf-8');
    const cookies = JSON.parse(raw) as Cookie[];
    if (!Array.isArray(cookies) || cookies.length === 0) return false;
    await page.setCookie(...cookies);
    logger.info('Cookies de session restaures.');
    return true;
  } catch (err) {
    logger.warn(`Impossible de restaurer les cookies : ${String(err)}`);
    return false;
  }
}

/** Verifie si l'on est connecte en cherchant un element propre a la home connectee. */
async function isLoggedIn(page: Page): Promise<boolean> {
  try {
    await page.goto(`${IG_BASE}/`, { waitUntil: 'networkidle2', timeout: 60000 });
    // La presence d'un lien vers la creation de post ou du profil indique une session active.
    const loggedIn = await page.evaluate(() => {
      const hasNav = document.querySelector('svg[aria-label="Accueil"], svg[aria-label="Home"]');
      const hasLoginForm = document.querySelector('input[name="username"]');
      return Boolean(hasNav) && !hasLoginForm;
    });
    return loggedIn;
  } catch {
    return false;
  }
}

/** Ferme la pop-up "Enregistrer les informations" / "Activer les notifications". */
async function dismissDialogs(page: Page): Promise<void> {
  const labels = [
    'Plus tard',
    'Not Now',
    'Pas maintenant',
    'Annuler',
    'Cancel',
  ];
  for (const label of labels) {
    try {
      const clicked = await page.evaluate((text) => {
        const buttons = Array.from(document.querySelectorAll('button, div[role="button"]'));
        const btn = buttons.find((b) => b.textContent?.trim() === text) as HTMLElement | undefined;
        if (btn) {
          btn.click();
          return true;
        }
        return false;
      }, label);
      if (clicked) {
        await sleep(1500);
      }
    } catch {
      // ignore : la pop-up n'est pas toujours presente
    }
  }
}

/**
 * Effectue le login via username/password.
 * Gere les ecrans de cookies (consentement) et les pop-ups post-login.
 */
async function performLogin(page: Page): Promise<void> {
  logger.info('Navigation vers la page de login Instagram...');
  await page.goto(`${IG_BASE}/accounts/login/`, {
    waitUntil: 'networkidle2',
    timeout: 60000,
  });

  // Accepte la banniere de cookies si presente (bouton "Autoriser"/"Accepter").
  try {
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const accept = buttons.find((b) => {
        const t = b.textContent?.trim().toLowerCase() || '';
        return (
          t.includes('autoriser tous les cookies') ||
          t.includes('allow all cookies') ||
          t.includes('accepter') ||
          t.includes('accept')
        );
      }) as HTMLElement | undefined;
      accept?.click();
    });
    await sleep(2000);
  } catch {
    // pas de banniere : on continue
  }

  await page.waitForSelector('input[name="username"]', { timeout: 30000 });
  await randomWait(800, 2000);

  // Saisie "humaine" du username caractere par caractere.
  await page.click('input[name="username"]');
  for (const ch of config.instagram.username) {
    await page.type('input[name="username"]', ch, { delay: humanTypeDelay() });
  }
  await randomWait(500, 1500);

  await page.click('input[name="password"]');
  for (const ch of config.instagram.password) {
    await page.type('input[name="password"]', ch, { delay: humanTypeDelay() });
  }
  await randomWait(800, 2000);

  logger.info('Soumission du formulaire de login...');
  await Promise.all([
    page.click('button[type="submit"]'),
    page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 60000 }).catch(() => null),
  ]);

  await sleep(5000);

  // Detection d'un challenge / 2FA.
  const url = page.url();
  if (url.includes('/challenge/') || url.includes('/two_factor/')) {
    throw new Error(
      'Instagram demande une verification (challenge / 2FA). ' +
        'Resous-la manuellement (mode headful) puis relance, ou desactive le 2FA sur le compte de test.'
    );
  }

  // Verifie qu'on a bien depasse l'ecran de login.
  const stillOnLogin = await page.$('input[name="password"]');
  if (stillOnLogin) {
    throw new Error('Login echoue : identifiants incorrects ou blocage Instagram.');
  }

  await dismissDialogs(page);
  logger.info('Login reussi.');
}

/**
 * Point d'entree haut niveau : ouvre le navigateur, restaure la session si possible,
 * sinon effectue un login complet. Retourne le browser + la page prete a l'emploi.
 */
export async function loginInstagram(): Promise<IgSession> {
  const browser = await launchBrowser();
  const page = await browser.newPage();
  await page.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
  );

  try {
    const restored = await restoreCookies(page);
    if (restored && (await isLoggedIn(page))) {
      logger.info('Session restauree avec succes, pas besoin de re-login.');
      await dismissDialogs(page);
      return { browser, page };
    }

    await performLogin(page);
    await saveCookies(page);
    return { browser, page };
  } catch (err) {
    logger.error(`Erreur durant le login : ${String(err)}`);
    await browser.close();
    throw err;
  }
}

/** Fermeture propre du navigateur. */
export async function closeBrowser(browser: Browser): Promise<void> {
  try {
    await browser.close();
    logger.info('Navigateur ferme proprement.');
  } catch (err) {
    logger.warn(`Erreur a la fermeture du navigateur : ${String(err)}`);
  }
}

export { IG_BASE };
