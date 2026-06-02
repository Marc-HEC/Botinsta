/**
 * Job : suivre une liste d'utilisateurs cibles, dans la limite du quota journalier.
 *
 * Tres conservateur : verifie la memoire (pas de refollow), respecte
 * MAX_FOLLOWS_PER_DAY, applique un delai humain entre chaque follow.
 */
import type { Page } from 'puppeteer';
import { followUser, humanDelay } from '../instagram/actions';
import quotas from '../utils/quotas';
import memory from '../memory/store';
import logger from '../utils/logger';

export async function runFollowJob(page: Page, usernames: string[]): Promise<void> {
  if (!usernames || usernames.length === 0) {
    logger.warn('Aucun utilisateur fourni au followJob.');
    return;
  }

  logger.info(`=== Demarrage followJob (${usernames.length} cible(s)) ===`);
  logger.info(quotas.summary());

  let done = 0;
  for (const username of usernames) {
    const clean = username.replace(/^@/, '').trim();
    if (!clean) continue;

    if (!quotas.canDo('follow')) {
      logger.warn('Quota de follows journalier atteint, arret du job.');
      break;
    }
    if (memory.hasDone('follow', clean)) {
      logger.info(`@${clean} deja suivi par le passe, on saute.`);
      continue;
    }

    const followed = await followUser(page, clean);
    if (followed) {
      memory.remember({ type: 'follow', target: clean });
      done += 1;
    }
    await humanDelay();
  }

  logger.info(`=== followJob termine : ${done} follow(s) effectue(s) ===`);
  logger.info(memory.stats());
}

export default runFollowJob;
