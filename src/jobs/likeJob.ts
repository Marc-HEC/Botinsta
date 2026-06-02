/**
 * Job V1 : liker les derniers posts d'un profil cible.
 *
 * Comportement :
 * - recupere les N derniers posts du profil,
 * - pour chaque post : verifie la memoire (pas de re-like) + le quota,
 * - like avec un delai humain entre chaque action.
 */
import type { Page } from 'puppeteer';
import { getPostsFromProfile, likePost, humanDelay } from '../instagram/actions';
import { config } from '../config/env';
import quotas from '../utils/quotas';
import memory from '../memory/store';
import logger from '../utils/logger';

export async function runLikeJob(page: Page, targetProfile?: string): Promise<void> {
  const profile = targetProfile || config.instagram.targetProfile;
  if (!profile) {
    logger.warn('Aucun profil cible defini (IG_TARGET_PROFILE), job like ignore.');
    return;
  }

  logger.info(`=== Demarrage likeJob sur @${profile} ===`);
  logger.info(quotas.summary());

  const maxLikes = config.quotas.maxLikesPerRun;
  const posts = await getPostsFromProfile(page, profile, maxLikes * 2);

  let done = 0;
  for (const postUrl of posts) {
    if (done >= maxLikes) {
      logger.info(`Limite de ${maxLikes} likes atteinte pour ce run.`);
      break;
    }
    if (!quotas.canDo('like')) {
      logger.warn('Quota de likes atteint, arret du job.');
      break;
    }
    if (memory.hasDone('like', postUrl)) {
      logger.info(`Post deja like par le passe, on saute : ${postUrl}`);
      continue;
    }

    const liked = await likePost(page, postUrl);
    if (liked) {
      memory.remember({ type: 'like', target: postUrl });
      done += 1;
    }
    await humanDelay();
  }

  logger.info(`=== likeJob termine : ${done} like(s) effectue(s) ===`);
  logger.info(memory.stats());
}

export default runLikeJob;
