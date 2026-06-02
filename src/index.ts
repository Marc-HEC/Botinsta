/**
 * Point d'entree du bot Instagram (V2 - orchestration complete).
 *
 * Le bot peut tout faire : like, follow, commenter, DM multi-reply, surveiller
 * le feed et reagir (reactor), scraper des profils/hashtags, publier posts/stories.
 *
 * Les jobs actifs sont definis par JOBS_ENABLED dans le .env, par ex :
 *   JOBS_ENABLED=like,follow,feed,dm,scrape
 *
 * Modes (arguments CLI) :
 *   (aucun)      -> une seule passe puis arret
 *   --loop       -> boucle 24/7 avec longues pauses entre cycles (pm2 / systemd)
 *   --schedule   -> planifie les jobs via le scheduler (intervalles + jitter)
 *   --post=CHEMIN[::legende]   -> publie un post puis s'arrete
 *   --story=CHEMIN             -> publie une story puis s'arrete
 *
 * AVERTISSEMENT : usage experimental, compte dedie, quotas conservateurs.
 * L'automatisation non officielle viole les CGU Instagram. Pas de spam.
 */
import { loginInstagram, closeBrowser, IgSession } from './instagram/client';
import { runLikeJob } from './jobs/likeJob';
import { runFollowJob } from './jobs/followJob';
import { runDmJob, runDmFollowUpJob } from './jobs/dmJob';
import { runFeedJob } from './jobs/feedJob';
import { publishPost, publishStory } from './instagram/actions';
import { scrapeProfile, scrapeHashtag } from './instagram/scraper';
import { config } from './config/env';
import { sleep, randomWait } from './utils/delays';
import scheduler from './scheduler/timer';
import quotas from './utils/quotas';
import memory from './memory/store';
import logger from './utils/logger';
import * as path from 'path';

const args = process.argv.slice(2);
const LOOP_MODE = args.includes('--loop');
const SCHEDULE_MODE = args.includes('--schedule');
const postArg = args.find((a) => a.startsWith('--post='));
const storyArg = args.find((a) => a.startsWith('--story='));

const CYCLE_MIN_MS = 90 * 60 * 1000; // 1h30
const CYCLE_MAX_MS = 180 * 60 * 1000; // 3h

/** Execute tous les jobs actives (selon JOBS_ENABLED) sur une session ouverte. */
async function runEnabledJobs(session: IgSession): Promise<void> {
  const enabled = config.jobs.enabled;
  logger.info(`Jobs actifs : ${enabled.join(', ') || '(aucun)'}`);

  if (enabled.includes('like')) {
    await runLikeJob(session.page);
  }
  if (enabled.includes('feed')) {
    await runFeedJob(session.page, {
      maxPosts: config.jobs.feedMaxPosts,
      maxDurationMs: config.jobs.feedMaxDurationMs,
    });
  }
  if (enabled.includes('follow') && config.jobs.followTargets.length > 0) {
    await runFollowJob(session.page, config.jobs.followTargets);
  }
  if (enabled.includes('dm') && config.jobs.dmTargets.length > 0) {
    const targets = config.jobs.dmTargets.map((u) => ({ username: u, script: config.jobs.dmScript }));
    await runDmJob(session.page, targets);
  }
  if (enabled.includes('dm')) {
    // Suivi des conversations en cours (repond si l'autre a repondu).
    await runDmFollowUpJob(session.page);
  }
  if (enabled.includes('scrape')) {
    if (config.instagram.targetProfile) {
      await scrapeProfile(session.page, config.instagram.targetProfile);
    }
    if (config.jobs.scraperHashtag) {
      await scrapeHashtag(session.page, config.jobs.scraperHashtag, config.jobs.feedMaxPosts);
    }
  }
}

async function runOneCycle(): Promise<void> {
  logger.info('--- Nouveau cycle ---');
  logger.info(quotas.summary());
  logger.info(memory.stats());

  const session = await loginInstagram();
  try {
    await runEnabledJobs(session);
  } finally {
    await closeBrowser(session.browser);
  }
}

/** Mode publication ponctuelle (post ou story) puis arret. */
async function runPublishMode(): Promise<void> {
  const session = await loginInstagram();
  try {
    if (postArg) {
      const value = postArg.slice('--post='.length);
      const [rawPath, caption = ''] = value.split('::');
      const mediaPath = path.resolve(rawPath);
      await publishPost(session.page, mediaPath, caption);
    }
    if (storyArg) {
      const rawPath = storyArg.slice('--story='.length);
      const mediaPath = path.resolve(rawPath);
      await publishStory(session.page, mediaPath);
    }
  } finally {
    await closeBrowser(session.browser);
  }
}

/** Mode planifie : enregistre les jobs dans le scheduler avec intervalles + jitter. */
async function runScheduleMode(): Promise<void> {
  logger.info('Mode --schedule : planification des jobs.');

  // Cycle principal toutes les ~2h (+/- 30 min de jitter).
  scheduler.scheduleInterval(
    'main-cycle',
    2 * 60 * 60 * 1000,
    async () => {
      await runOneCycle();
    },
    30 * 60 * 1000
  );

  // Premier cycle immediat.
  await runOneCycle();

  // Garde le process vivant (le scheduler tient les timers).
  logger.info(`Scheduler actif (${scheduler.size()} tache(s)). Le bot reste en veille.`);
  // eslint-disable-next-line no-constant-condition
  while (true) {
    await sleep(60 * 60 * 1000); // check horaire passif
  }
}

async function main(): Promise<void> {
  logger.info('==================================================');
  logger.info(' Bot Instagram V2 - demarrage');
  logger.info(` Compte : @${config.instagram.username}`);
  logger.info(` Mode navigateur : ${config.browser.headless ? 'headless' : 'headful (visible)'}`);
  logger.info(` Jobs actifs : ${config.jobs.enabled.join(', ')}`);
  const mode = postArg || storyArg ? 'publication' : SCHEDULE_MODE ? 'schedule' : LOOP_MODE ? 'loop 24/7' : 'passe unique';
  logger.info(` Mode : ${mode}`);
  logger.info('==================================================');

  if (postArg || storyArg) {
    await runPublishMode();
    logger.info('Publication terminee.');
    return;
  }

  if (SCHEDULE_MODE) {
    await runScheduleMode();
    return;
  }

  if (!LOOP_MODE) {
    await runOneCycle();
    logger.info('Execution unique terminee.');
    return;
  }

  // Mode boucle : tourne indefiniment avec pauses humaines entre les cycles.
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await runOneCycle();
    } catch (err) {
      logger.error(`Cycle en erreur : ${String(err)}`);
      await sleep(10 * 60 * 1000); // 10 min avant retry
    }
    logger.info('Cycle termine. Pause avant le prochain cycle...');
    await randomWait(CYCLE_MIN_MS, CYCLE_MAX_MS);
  }
}

// Arret propre (Ctrl+C, pm2/systemd).
process.on('SIGINT', () => {
  logger.info('SIGINT recu, arret du bot.');
  scheduler.cancelAll();
  process.exit(0);
});
process.on('SIGTERM', () => {
  logger.info('SIGTERM recu, arret du bot.');
  scheduler.cancelAll();
  process.exit(0);
});

main().catch((err) => {
  logger.error(`Erreur fatale : ${String(err)}`);
  process.exit(1);
});
