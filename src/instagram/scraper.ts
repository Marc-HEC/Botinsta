/**
 * Scraping "deep" mais a faible risque (lecture seule, pas d'action d'ecriture).
 *
 * IMPORTANT : reste raisonnable. Le scraping massif est detectable et contraire
 * aux CGU. Limite toujours les volumes (maxCount) et applique des delais humains.
 */
import type { Page } from 'puppeteer';
import { IG_BASE } from './client';
import { randomWait, sleep } from '../utils/delays';
import logger from '../utils/logger';
import memory, { ProfileSnapshot } from '../memory/store';

/** Convertit "1,2 k" / "1.2k" / "3 M" en nombre approximatif. */
function parseCount(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/\s/g, '').replace(/,/g, '.').toLowerCase();
  const match = cleaned.match(/([\d.]+)([km]?)/);
  if (!match) return undefined;
  const num = parseFloat(match[1]);
  if (Number.isNaN(num)) return undefined;
  if (match[2] === 'k') return Math.round(num * 1000);
  if (match[2] === 'm') return Math.round(num * 1000000);
  return Math.round(num);
}

/**
 * Scrape les infos publiques d'un profil et les persiste en memoire.
 */
export async function scrapeProfile(
  page: Page,
  username: string
): Promise<ProfileSnapshot | null> {
  const clean = username.replace(/^@/, '').trim();
  logger.info(`Scraping du profil @${clean}`);
  await page.goto(`${IG_BASE}/${clean}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(2000, 4000);

  try {
    const data = await page.evaluate(() => {
      const text = (sel: string) =>
        document.querySelector(sel)?.textContent?.trim() || '';

      // Les compteurs sont generalement dans des <li> ou via meta description.
      const metaDesc =
        document.querySelector('meta[property="og:description"]')?.getAttribute('content') ||
        document.querySelector('meta[name="description"]')?.getAttribute('content') ||
        '';

      // Header stats (Posts / Followers / Following) via les <span title>.
      const headerNums = Array.from(document.querySelectorAll('header li span, header span[title]'))
        .map((e) => e.getAttribute('title') || e.textContent || '')
        .filter(Boolean);

      const isPrivate = /compte priv|account is private|this account is private/i.test(
        document.body.textContent || ''
      );
      const isVerified = Boolean(
        document.querySelector('svg[aria-label="Verifie"], svg[aria-label="Verified"]')
      );

      const bio =
        text('header section div._aa_c') ||
        text('div.-vDIg span') ||
        '';

      return { metaDesc, headerNums, isPrivate, isVerified, bio };
    });

    // metaDesc ressemble souvent a : "123 Followers, 45 Following, 67 Posts - ..."
    const m = data.metaDesc.match(
      /([\d.,kKmM\s]+)\s*Followers?,\s*([\d.,kKmM\s]+)\s*Following,\s*([\d.,kKmM\s]+)\s*Posts?/i
    );

    const snapshot: ProfileSnapshot = {
      username: clean,
      bio: data.bio || undefined,
      followers: m ? parseCount(m[1]) : parseCount(data.headerNums[1]),
      following: m ? parseCount(m[2]) : parseCount(data.headerNums[2]),
      postsCount: m ? parseCount(m[3]) : parseCount(data.headerNums[0]),
      isPrivate: data.isPrivate,
      isVerified: data.isVerified,
      scrapedAt: new Date().toISOString(),
    };

    memory.rememberProfile(snapshot);
    logger.info(
      `Profil @${clean} : followers=${snapshot.followers ?? '?'} ` +
        `following=${snapshot.following ?? '?'} posts=${snapshot.postsCount ?? '?'} ` +
        `prive=${snapshot.isPrivate}`
    );
    return snapshot;
  } catch (err) {
    logger.error(`Erreur scraping profil @${clean} : ${String(err)}`);
    return null;
  }
}

/**
 * Scrape la liste des abonnes d'un profil (limite a maxCount).
 * Ouvre la modale "abonnes" et scrolle pour charger les usernames.
 */
export async function scrapeFollowers(
  page: Page,
  username: string,
  maxCount: number
): Promise<string[]> {
  const clean = username.replace(/^@/, '').trim();
  logger.info(`Scraping de ${maxCount} abonne(s) de @${clean}`);
  await page.goto(`${IG_BASE}/${clean}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(2000, 4000);

  try {
    // Ouvre la modale des abonnes.
    const opened = await page.evaluate(() => {
      const link = document.querySelector(
        `a[href$="/followers/"], a[href*="/followers"]`
      ) as HTMLElement | null;
      if (link) {
        link.click();
        return true;
      }
      return false;
    });
    if (!opened) {
      logger.warn('Lien "abonnes" introuvable (profil prive ?).');
      return [];
    }
    await randomWait(2000, 3500);

    const collected = new Set<string>();
    let stagnation = 0;

    // Scrolle la modale jusqu'a atteindre maxCount ou stagnation.
    while (collected.size < maxCount && stagnation < 6) {
      const before = collected.size;
      const batch = await page.evaluate(() => {
        const dialog = document.querySelector('div[role="dialog"]');
        if (!dialog) return [];
        const links = Array.from(dialog.querySelectorAll('a[href^="/"]'));
        return links
          .map((a) => (a as HTMLAnchorElement).getAttribute('href') || '')
          .map((h) => h.replace(/\//g, ''))
          .filter((h) => h && !h.includes('explore') && !h.includes('?'));
      });
      batch.forEach((u) => collected.add(u));

      // Scrolle dans la modale.
      await page.evaluate(() => {
        const dialog = document.querySelector('div[role="dialog"]');
        const scroller = dialog?.querySelector('div[style*="overflow"]') || dialog;
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });
      await randomWait(1200, 2500);

      stagnation = collected.size === before ? stagnation + 1 : 0;
    }

    const result = Array.from(collected).slice(0, maxCount);
    logger.info(`${result.length} abonne(s) recupere(s) pour @${clean}.`);
    return result;
  } catch (err) {
    logger.error(`Erreur scraping abonnes @${clean} : ${String(err)}`);
    return [];
  }
}

/**
 * Scrape les URLs de posts d'un hashtag (limite a maxPosts).
 */
export async function scrapeHashtag(
  page: Page,
  hashtag: string,
  maxPosts: number
): Promise<string[]> {
  const clean = hashtag.replace(/^#/, '').trim();
  logger.info(`Scraping du hashtag #${clean} (${maxPosts} post(s))`);
  await page.goto(`${IG_BASE}/explore/tags/${clean}/`, {
    waitUntil: 'networkidle2',
    timeout: 60000,
  });
  await randomWait(2000, 4000);

  try {
    const collected = new Set<string>();
    let stagnation = 0;

    while (collected.size < maxPosts && stagnation < 6) {
      const before = collected.size;
      const batch = await page.evaluate(() => {
        const anchors = Array.from(document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]'));
        return anchors
          .map((a) => (a as HTMLAnchorElement).href)
          .filter((h) => /\/(p|reel)\//.test(h));
      });
      batch.forEach((u) => collected.add(u));

      await page.evaluate(() => window.scrollBy(0, window.innerHeight));
      await randomWait(1200, 2500);

      stagnation = collected.size === before ? stagnation + 1 : 0;
    }

    const result = Array.from(collected).slice(0, maxPosts);
    logger.info(`${result.length} post(s) recupere(s) pour #${clean}.`);
    return result;
  } catch (err) {
    logger.error(`Erreur scraping hashtag #${clean} : ${String(err)}`);
    return [];
  }
}

export interface PostMeta {
  url: string;
  author?: string;
  caption?: string;
  likes?: number;
  date?: string;
}

/**
 * Scrape les metadonnees d'un post (legende, auteur, date).
 * Sert notamment au "reactor" pour decider d'une reaction.
 */
export async function scrapePostMeta(page: Page, postUrl: string): Promise<PostMeta | null> {
  logger.info(`Scraping meta du post : ${postUrl}`);
  await page.goto(postUrl, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(1500, 3500);

  try {
    const meta = await page.evaluate(() => {
      const author =
        (document.querySelector('header a[role="link"]') as HTMLElement | null)?.textContent?.trim() ||
        (document.querySelector('header a') as HTMLElement | null)?.textContent?.trim() ||
        '';
      // La legende est souvent dans le premier h1 ou un span dans l'article.
      const caption =
        (document.querySelector('article h1') as HTMLElement | null)?.textContent?.trim() ||
        document
          .querySelector('meta[property="og:description"]')
          ?.getAttribute('content')
          ?.trim() ||
        '';
      const time = document.querySelector('time')?.getAttribute('datetime') || '';
      return { author, caption, time };
    });

    const result: PostMeta = {
      url: postUrl,
      author: meta.author || undefined,
      caption: meta.caption || undefined,
      date: meta.time || undefined,
    };
    return result;
  } catch (err) {
    logger.error(`Erreur scraping meta du post : ${String(err)}`);
    return null;
  }
}

/** Petite pause de courtoisie entre deux operations de scraping. */
export async function scrapeDelay(): Promise<void> {
  await sleep(1500);
}
