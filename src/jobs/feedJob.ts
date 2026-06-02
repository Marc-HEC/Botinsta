/**
 * Job de surveillance du feed "home" + reaction automatique reflechie.
 *
 * Flow :
 *  - va sur le feed (page d'accueil connectee),
 *  - collecte les posts visibles (URLs /p/ ou /reel/) non encore vus (memoire),
 *  - pour chaque nouveau post : scrape la legende, demande une decision au reactor,
 *    puis like / commente / passe selon la decision et les quotas,
 *  - scrolle pour charger d'autres posts, jusqu'a maxPosts ou maxDurationMs.
 *
 * "Reaction en live" : appele en boucle, il reagit au fil du feed.
 * "Reaction reflechie" : la decision vient du reactor (regles communautaires).
 */
import type { Page } from 'puppeteer';
import { likePost, commentPost, humanDelay, humanScroll } from '../instagram/actions';
import { scrapePostMeta } from '../instagram/scraper';
import { decideReaction } from '../ai/reactor';
import { IG_BASE } from '../instagram/client';
import { randomWait } from '../utils/delays';
import quotas from '../utils/quotas';
import memory from '../memory/store';
import logger from '../utils/logger';

export interface FeedJobOptions {
  /** Nombre max de posts a traiter dans ce passage. */
  maxPosts?: number;
  /** Duree max du passage (ms). */
  maxDurationMs?: number;
}

/** Collecte les URLs de posts actuellement visibles dans le feed. */
async function collectVisiblePosts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('article a[href*="/p/"], article a[href*="/reel/"]'));
    const hrefs = anchors
      .map((a) => (a as HTMLAnchorElement).href)
      .filter((h) => /\/(p|reel)\//.test(h));
    return Array.from(new Set(hrefs));
  });
}

export async function runFeedJob(page: Page, options: FeedJobOptions = {}): Promise<void> {
  const maxPosts = options.maxPosts ?? 10;
  const maxDurationMs = options.maxDurationMs ?? 10 * 60 * 1000; // 10 min
  const startedAt = Date.now();

  logger.info(`=== Demarrage feedJob (max ${maxPosts} posts, ${Math.round(maxDurationMs / 60000)} min) ===`);
  logger.info(quotas.summary());

  await page.goto(`${IG_BASE}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await randomWait(2000, 4000);

  let processed = 0;
  let stagnation = 0;

  while (processed < maxPosts && Date.now() - startedAt < maxDurationMs && stagnation < 5) {
    const posts = await collectVisiblePosts(page);
    const fresh = posts.filter((url) => !memory.hasDone('like', url));

    if (fresh.length === 0) {
      // Rien de nouveau : on scrolle pour charger la suite.
      await humanScroll(page, 1);
      stagnation += 1;
      continue;
    }
    stagnation = 0;

    for (const postUrl of fresh) {
      if (processed >= maxPosts) break;

      // Scrape la legende pour decider de la reaction.
      const meta = await scrapePostMeta(page, postUrl);
      const caption = meta?.caption || '';
      const decision = decideReaction(caption);

      if (decision.action === 'skip') {
        logger.info(`Post passe (${decision.rule}) : ${postUrl}`);
        // On marque comme "vu" via un like-non-fait ? Non : on ne pollue pas la memoire like.
      } else {
        if (decision.action === 'like' || decision.action === 'like+comment') {
          if (quotas.canDo('like')) {
            const liked = await likePost(page, postUrl);
            if (liked) memory.remember({ type: 'like', target: postUrl, note: decision.rule });
          }
        }
        if ((decision.action === 'comment' || decision.action === 'like+comment') && decision.comment) {
          if (quotas.canDo('comment')) {
            const commented = await commentPost(page, postUrl, decision.comment);
            if (commented) memory.remember({ type: 'comment', target: postUrl, note: decision.comment });
          }
        }
      }

      processed += 1;
      await humanDelay();
    }

    // Retour au feed et scroll pour la suite.
    await page.goto(`${IG_BASE}/`, { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => null);
    await humanScroll(page, 2);
  }

  logger.info(`=== feedJob termine : ${processed} post(s) traite(s) ===`);
  logger.info(memory.stats());
}

export default runFeedJob;
