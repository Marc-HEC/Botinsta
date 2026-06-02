/**
 * Actions haut niveau Instagram.
 * Chaque action :
 * - verifie le quota avant d'agir,
 * - utilise des selecteurs robustes (aria-label multilingue) avec fallback,
 * - logge le resultat,
 * - applique un delai humain (gere par l'appelant entre deux actions).
 *
 * NOTE : Instagram change regulierement son DOM. Les selecteurs ici sont
 * defensifs (plusieurs strategies) mais restent a verifier si IG evolue.
 */
import type { Page } from 'puppeteer';
import { IG_BASE } from './client';
import { randomWait, randomInt, sleep, humanTypeDelay } from '../utils/delays';
import quotas from '../utils/quotas';
import logger from '../utils/logger';
import { config } from '../config/env';

/** Scrolle la page de maniere progressive pour charger le contenu (lazy loading). */
export async function humanScroll(page: Page, steps = 3): Promise<void> {
  for (let i = 0; i < steps; i++) {
    await page.evaluate(() => {
      window.scrollBy(0, window.innerHeight * 0.8);
    });
    await randomWait(800, 2200);
  }
}

/**
 * Recupere les URLs des derniers posts d'un profil (scraping leger).
 * @param username profil cible (sans @)
 * @param count nombre de posts a recuperer
 */
export async function getPostsFromProfile(
  page: Page,
  username: string,
  count: number
): Promise<string[]> {
  logger.info(`Recuperation de ${count} post(s) du profil @${username}`);
  await page.goto(`${IG_BASE}/${username}/`, {
    waitUntil: 'networkidle2',
    timeout: 60000,
  });
  await randomWait(2000, 4000);

  // Verifie que le profil n'est pas prive / inexistant.
  const isPrivate = await page.evaluate(() =>
    Boolean(
      Array.from(document.querySelectorAll('h2, span')).find((el) =>
        /compte priv|account is private/i.test(el.textContent || '')
      )
    )
  );
  if (isPrivate) {
    logger.warn(`Le profil @${username} est prive ou inaccessible.`);
    return [];
  }

  await humanScroll(page, 2);

  const links = await page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]'));
    const hrefs = anchors
      .map((a) => (a as HTMLAnchorElement).href)
      .filter((h) => /\/(p|reel)\//.test(h));
    return Array.from(new Set(hrefs));
  });

  const result = links.slice(0, count);
  logger.info(`${result.length} post(s) trouve(s) pour @${username}`);
  return result;
}

/** Like un post a partir de son URL. Retourne true si l'action a ete effectuee. */
export async function likePost(page: Page, postUrl: string): Promise<boolean> {
  if (!quotas.consume('like')) return false;

  logger.info(`Like du post : ${postUrl}`);
  await page.goto(postUrl, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(1500, 3500);

  try {
    const result = await page.evaluate(() => {
      // Cherche le bouton like via aria-label (FR + EN), evite le bouton "deja like".
      const likeSvg = document.querySelector(
        'svg[aria-label="J\u2019aime"], svg[aria-label="J\'aime"], svg[aria-label="Like"]'
      );
      const unlikeSvg = document.querySelector(
        'svg[aria-label="Je n\u2019aime plus"], svg[aria-label="Unlike"]'
      );
      if (unlikeSvg) return 'already';
      if (likeSvg) {
        const btn = likeSvg.closest('div[role="button"], button') as HTMLElement | null;
        if (btn) {
          btn.click();
          return 'liked';
        }
      }
      return 'notfound';
    });

    if (result === 'liked') {
      logger.info('Post like avec succes.');
      return true;
    }
    if (result === 'already') {
      logger.info('Post deja like, on passe.');
      return false;
    }
    logger.warn('Bouton like introuvable sur ce post.');
    return false;
  } catch (err) {
    logger.error(`Erreur lors du like : ${String(err)}`);
    return false;
  }
}

/** Suit un utilisateur depuis son profil. */
export async function followUser(page: Page, username: string): Promise<boolean> {
  if (!quotas.consume('follow')) return false;

  logger.info(`Follow de @${username}`);
  await page.goto(`${IG_BASE}/${username}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(1500, 3500);

  try {
    const result = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const followBtn = buttons.find((b) => {
        const t = b.textContent?.trim().toLowerCase() || '';
        return t === 'suivre' || t === 'follow';
      });
      const alreadyBtn = buttons.find((b) => {
        const t = b.textContent?.trim().toLowerCase() || '';
        return t === 'abonnement' || t === 'following' || t === 'suivi(e)';
      });
      if (alreadyBtn) return 'already';
      if (followBtn) {
        (followBtn as HTMLElement).click();
        return 'followed';
      }
      return 'notfound';
    });

    if (result === 'followed') {
      logger.info(`@${username} suivi avec succes.`);
      return true;
    }
    if (result === 'already') {
      logger.info(`Deja abonne a @${username}.`);
      return false;
    }
    logger.warn(`Bouton suivre introuvable pour @${username}.`);
    return false;
  } catch (err) {
    logger.error(`Erreur lors du follow : ${String(err)}`);
    return false;
  }
}

/** Commente un post. */
export async function commentPost(
  page: Page,
  postUrl: string,
  text: string
): Promise<boolean> {
  if (!quotas.consume('comment')) return false;

  logger.info(`Commentaire sur ${postUrl} : "${text}"`);
  await page.goto(postUrl, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(1500, 3500);

  try {
    const textarea = await page.$('textarea[aria-label*="ommentaire"], textarea[aria-label*="omment"]');
    if (!textarea) {
      logger.warn('Zone de commentaire introuvable.');
      return false;
    }
    await textarea.click();
    await randomWait(500, 1200);
    for (const ch of text) {
      await page.keyboard.type(ch, { delay: humanTypeDelay() });
    }
    await randomWait(800, 1800);

    // Soumet via le bouton "Publier" / "Post".
    const posted = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button, div[role="button"]'));
      const btn = buttons.find((b) => {
        const t = b.textContent?.trim().toLowerCase() || '';
        return t === 'publier' || t === 'post';
      }) as HTMLElement | undefined;
      if (btn) {
        btn.click();
        return true;
      }
      return false;
    });

    if (posted) {
      logger.info('Commentaire publie.');
      await randomWait(1000, 2000);
      return true;
    }
    logger.warn('Bouton de publication du commentaire introuvable.');
    return false;
  } catch (err) {
    logger.error(`Erreur lors du commentaire : ${String(err)}`);
    return false;
  }
}

/** Envoie un message prive (DM) a un utilisateur via la page de profil. */
export async function sendDM(
  page: Page,
  username: string,
  message: string
): Promise<boolean> {
  if (!quotas.consume('dm')) return false;

  logger.info(`Envoi d'un DM a @${username}`);
  await page.goto(`${IG_BASE}/${username}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(2000, 4000);

  try {
    // Clique sur le bouton "Envoyer un message" / "Message".
    const opened = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button, div[role="button"]'));
      const btn = buttons.find((b) => {
        const t = b.textContent?.trim().toLowerCase() || '';
        return t === 'envoyer un message' || t === 'message';
      }) as HTMLElement | undefined;
      if (btn) {
        btn.click();
        return true;
      }
      return false;
    });

    if (!opened) {
      logger.warn(`Bouton "Message" introuvable pour @${username}.`);
      return false;
    }

    await randomWait(2500, 4500);
    await dismissNotNowDialog(page);

    const inputSelector = 'textarea[placeholder], div[contenteditable="true"][role="textbox"]';
    await page.waitForSelector(inputSelector, { timeout: 20000 });
    const input = await page.$(inputSelector);
    if (!input) {
      logger.warn('Champ de saisie du DM introuvable.');
      return false;
    }
    await input.click();
    await randomWait(500, 1200);
    for (const ch of message) {
      await page.keyboard.type(ch, { delay: humanTypeDelay() });
    }
    await randomWait(800, 1800);
    await page.keyboard.press('Enter');

    logger.info(`DM envoye a @${username}.`);
    await randomWait(1500, 3000);
    return true;
  } catch (err) {
    logger.error(`Erreur lors de l'envoi du DM : ${String(err)}`);
    return false;
  }
}

export interface InboxThread {
  username: string;
  lastMessage: string;
  unread: boolean;
}

/**
 * Lit la boite de reception (DM) et retourne les threads avec leur dernier message.
 * Lecture seule (ne consomme pas de quota).
 */
export async function readInbox(page: Page): Promise<InboxThread[]> {
  logger.info('Lecture de la boite de reception (DM)...');
  await page.goto(`${IG_BASE}/direct/inbox/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(2000, 4000);
  await dismissNotNowDialog(page);

  try {
    const threads = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll('div[role="listitem"], a[href*="/direct/t/"]'));
      const seen = new Set<string>();
      const out: { username: string; lastMessage: string; unread: boolean }[] = [];
      for (const item of items) {
        const username =
          item.querySelector('span[dir="auto"]')?.textContent?.trim() ||
          (item as HTMLElement).getAttribute('aria-label')?.trim() ||
          '';
        if (!username || seen.has(username)) continue;
        seen.add(username);
        const texts = Array.from(item.querySelectorAll('span'))
          .map((s) => s.textContent?.trim() || '')
          .filter(Boolean);
        const lastMessage = texts[texts.length - 1] || '';
        // Heuristique "non lu" : presence d'un point/badge ou texte en gras.
        const unread = Boolean(item.querySelector('div[aria-label*="non lu"], div[aria-label*="Unread"]'));
        out.push({ username, lastMessage, unread });
      }
      return out;
    });
    logger.info(`${threads.length} conversation(s) trouvee(s) dans l'inbox.`);
    return threads;
  } catch (err) {
    logger.error(`Erreur lecture inbox : ${String(err)}`);
    return [];
  }
}

/**
 * Repond a un thread DM existant (ouvre la conversation par username, envoie le texte).
 * Consomme un quota DM.
 */
export async function replyInThread(
  page: Page,
  username: string,
  message: string
): Promise<boolean> {
  if (!quotas.consume('dm')) return false;

  logger.info(`Reponse dans le thread de @${username}`);
  await page.goto(`${IG_BASE}/direct/inbox/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(2000, 3500);
  await dismissNotNowDialog(page);

  try {
    // Ouvre la conversation correspondant au username.
    const opened = await page.evaluate((user: string) => {
      const items = Array.from(document.querySelectorAll('div[role="listitem"], a[href*="/direct/t/"]'));
      const target = items.find((it) =>
        (it.textContent || '').toLowerCase().includes(user.toLowerCase())
      ) as HTMLElement | undefined;
      if (target) {
        target.click();
        return true;
      }
      return false;
    }, username);

    if (!opened) {
      logger.warn(`Conversation avec @${username} introuvable dans l'inbox.`);
      return false;
    }
    await randomWait(2000, 3500);

    const inputSelector = 'div[contenteditable="true"][role="textbox"], textarea[placeholder]';
    await page.waitForSelector(inputSelector, { timeout: 15000 });
    const input = await page.$(inputSelector);
    if (!input) {
      logger.warn('Champ de saisie de reponse introuvable.');
      return false;
    }
    await input.click();
    await randomWait(500, 1200);
    for (const ch of message) {
      await page.keyboard.type(ch, { delay: humanTypeDelay() });
    }
    await randomWait(700, 1600);
    await page.keyboard.press('Enter');
    logger.info(`Reponse envoyee a @${username}.`);
    await randomWait(1500, 3000);
    return true;
  } catch (err) {
    logger.error(`Erreur reponse thread @${username} : ${String(err)}`);
    return false;
  }
}

/** Ferme la pop-up "Activer les notifications" qui apparait en ouvrant les DM. */
async function dismissNotNowDialog(page: Page): Promise<void> {
  try {
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const btn = buttons.find((b) => {
        const t = b.textContent?.trim().toLowerCase() || '';
        return t === 'plus tard' || t === 'not now' || t === 'pas maintenant';
      }) as HTMLElement | undefined;
      btn?.click();
    });
    await sleep(1200);
  } catch {
    // ignore
  }
}

/**
 * Regarde les stories d'un utilisateur (action a faible risque, "lecture").
 * Avance de quelques stories puis quitte.
 */
export async function viewStories(page: Page, username: string): Promise<boolean> {
  logger.info(`Visionnage des stories de @${username}`);
  await page.goto(`${IG_BASE}/stories/${username}/`, {
    waitUntil: 'networkidle2',
    timeout: 60000,
  });
  await randomWait(2000, 4000);

  try {
    // Demarre la story si un bouton "Voir la story" est present.
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button, div[role="button"]'));
      const btn = buttons.find((b) => {
        const t = b.textContent?.trim().toLowerCase() || '';
        return t.includes('voir la story') || t.includes('view story');
      }) as HTMLElement | undefined;
      btn?.click();
    });

    const segments = randomInt(2, 5);
    for (let i = 0; i < segments; i++) {
      await randomWait(2500, 5000);
      await page.keyboard.press('ArrowRight').catch(() => null);
    }
    logger.info(`${segments} segment(s) de story vus pour @${username}.`);
    return true;
  } catch (err) {
    logger.warn(`Impossible de voir les stories de @${username} : ${String(err)}`);
    return false;
  }
}

/** Delai humain standard entre deux actions, base sur la config. */
export async function humanDelay(): Promise<void> {
  await randomWait(config.delays.actionMinMs, config.delays.actionMaxMs);
}

/** Clique sur un bouton dont le texte correspond (insensible a la casse, FR + EN). */
async function clickByText(page: Page, texts: string[]): Promise<boolean> {
  return page.evaluate((labels: string[]) => {
    const els = Array.from(
      document.querySelectorAll('button, div[role="button"], a[role="link"], span')
    );
    const lower = labels.map((l) => l.toLowerCase());
    const el = els.find((e) => {
      const t = e.textContent?.trim().toLowerCase() || '';
      return lower.includes(t);
    }) as HTMLElement | undefined;
    if (el) {
      el.click();
      return true;
    }
    return false;
  }, texts);
}

/**
 * Publie un post (photo ou video) avec une legende.
 * Flow web : bouton "Creer" -> selection du fichier -> Suivant x2 -> legende -> Partager.
 *
 * @param mediaPath chemin ABSOLU vers le fichier image/video sur la machine
 * @param caption legende (peut etre vide)
 */
export async function publishPost(
  page: Page,
  mediaPath: string,
  caption: string
): Promise<boolean> {
  logger.info(`Publication d'un post : ${mediaPath}`);
  await page.goto(`${IG_BASE}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(2000, 4000);

  try {
    // Ouvre le menu de creation (icone "+"/"Creer").
    const opened =
      (await clickByText(page, ['Creer', 'Create', 'Nouvelle publication', 'New post'])) ||
      (await page.evaluate(() => {
        const svg = document.querySelector(
          'svg[aria-label="Nouvelle publication"], svg[aria-label="New post"], svg[aria-label="Creer"], svg[aria-label="Create"]'
        );
        const btn = svg?.closest('a, div[role="button"], button') as HTMLElement | null;
        if (btn) {
          btn.click();
          return true;
        }
        return false;
      }));

    if (!opened) {
      logger.warn('Bouton "Creer" introuvable.');
      return false;
    }
    await randomWait(1500, 3000);

    // Le clic sur "Selectionner depuis l'ordinateur" declenche le file chooser.
    const [fileChooser] = await Promise.all([
      page.waitForFileChooser({ timeout: 20000 }),
      clickByText(page, [
        "Selectionner depuis l'ordinateur",
        'Select from computer',
        'Selectionner sur l\u2019ordinateur',
      ]),
    ]);
    await fileChooser.accept([mediaPath]);
    logger.info('Fichier media selectionne.');
    await randomWait(3000, 5000);

    // Etape recadrage -> "Suivant".
    await clickByText(page, ['Suivant', 'Next']);
    await randomWait(2000, 4000);
    // Etape filtres/edition -> "Suivant".
    await clickByText(page, ['Suivant', 'Next']);
    await randomWait(2000, 4000);

    // Saisie de la legende.
    if (caption) {
      const captionArea = await page.$(
        'div[aria-label*="legende"], div[aria-label*="caption"], textarea[aria-label*="legende"], textarea[aria-label*="caption"], div[contenteditable="true"]'
      );
      if (captionArea) {
        await captionArea.click();
        await randomWait(500, 1200);
        for (const ch of caption) {
          await page.keyboard.type(ch, { delay: humanTypeDelay() });
        }
        await randomWait(800, 1800);
      } else {
        logger.warn('Zone de legende introuvable, publication sans legende.');
      }
    }

    // Partage final.
    const shared = await clickByText(page, ['Partager', 'Share']);
    if (!shared) {
      logger.warn('Bouton "Partager" introuvable.');
      return false;
    }

    // Attend la confirmation ("Votre publication a ete partagee").
    await randomWait(5000, 9000);
    logger.info('Post publie avec succes.');
    return true;
  } catch (err) {
    logger.error(`Erreur lors de la publication du post : ${String(err)}`);
    return false;
  }
}

/**
 * Publie une story (photo ou video).
 * Flow web : "Creer" -> "Story" -> selection du fichier -> "Ajouter a votre story".
 *
 * @param mediaPath chemin ABSOLU vers le fichier image/video
 */
export async function publishStory(page: Page, mediaPath: string): Promise<boolean> {
  logger.info(`Publication d'une story : ${mediaPath}`);
  await page.goto(`${IG_BASE}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(2000, 4000);

  try {
    await clickByText(page, ['Creer', 'Create']);
    await randomWait(1200, 2500);
    // Selectionne l'option "Story" dans le menu de creation.
    await clickByText(page, ['Story', 'Storie', 'Stories']);
    await randomWait(1200, 2500);

    const [fileChooser] = await Promise.all([
      page.waitForFileChooser({ timeout: 20000 }),
      clickByText(page, [
        "Selectionner depuis l'ordinateur",
        'Select from computer',
      ]),
    ]);
    await fileChooser.accept([mediaPath]);
    await randomWait(3000, 6000);

    const shared = await clickByText(page, [
      'Ajouter a votre story',
      'Add to your story',
      'Partager dans la story',
      'Share to story',
      'Partager',
      'Share',
    ]);
    if (!shared) {
      logger.warn('Bouton de partage de la story introuvable.');
      return false;
    }
    await randomWait(4000, 7000);
    logger.info('Story publiee avec succes.');
    return true;
  } catch (err) {
    logger.error(`Erreur lors de la publication de la story : ${String(err)}`);
    return false;
  }
}
