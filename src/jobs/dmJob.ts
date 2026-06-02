/**
 * Job DM avance : conversations multi-etapes ("multi-reply").
 *
 * Deux modes :
 *  1) runDmJob(page, targets)            -> envoi initial a de nouvelles cibles
 *  2) runDmFollowUpJob(page)             -> relance/repond aux conversations en cours
 *                                           (lit l'inbox, repond si l'autre a repondu)
 *
 * IMPORTANT : le DM automatise est l'action la PLUS risquee (spam = ban rapide).
 * Quota tres bas (MAX_DMS_PER_DAY), pas de doublon, delais humains genereux,
 * et on n'avance dans le script QUE si l'utilisateur a repondu (anti-spam).
 */
import type { Page } from 'puppeteer';
import { sendDM, replyInThread, readInbox, humanDelay } from '../instagram/actions';
import { dmScripts, renderMessage } from '../config/dmScripts';
import quotas from '../utils/quotas';
import memory from '../memory/store';
import logger from '../utils/logger';

export interface DmTarget {
  username: string;
  /** Cle de script dans dmScripts (defaut: "welcome"). */
  script?: string;
  /** Variables de personnalisation (ex: { topic: 'la photo' }). */
  vars?: Record<string, string>;
}

/** Construit le message d'une etape de script, avec placeholders resolus. */
function buildMessage(scriptKey: string, step: number, username: string, vars?: Record<string, string>): string | null {
  const script = dmScripts[scriptKey];
  if (!script || step >= script.steps.length) return null;
  const merged = { username, ...(script.vars || {}), ...(vars || {}) };
  return renderMessage(script.steps[step], merged);
}

/**
 * Mode 1 : premier contact avec de nouvelles cibles.
 * Envoie l'etape 0 du script et enregistre la conversation.
 */
export async function runDmJob(page: Page, targets: DmTarget[]): Promise<void> {
  if (!targets || targets.length === 0) {
    logger.warn('Aucune cible fournie au dmJob.');
    return;
  }

  logger.info(`=== Demarrage dmJob - premier contact (${targets.length} cible(s)) ===`);
  logger.info(quotas.summary());

  let done = 0;
  for (const target of targets) {
    const clean = target.username.replace(/^@/, '').trim();
    if (!clean) continue;

    if (!quotas.canDo('dm')) {
      logger.warn('Quota de DM journalier atteint, arret du job.');
      break;
    }
    if (memory.hasDone('dm', clean) || memory.getConversation(clean)) {
      logger.info(`@${clean} deja contacte, on saute (anti-spam).`);
      continue;
    }

    const scriptKey = target.script || 'welcome';
    const message = buildMessage(scriptKey, 0, clean, target.vars);
    if (!message) {
      logger.warn(`Script "${scriptKey}" invalide pour @${clean}.`);
      continue;
    }

    const sent = await sendDM(page, clean, message);
    if (sent) {
      memory.remember({ type: 'dm', target: clean, note: message.slice(0, 50) });
      memory.setConversation({
        username: clean,
        script: scriptKey,
        step: 1, // prochaine etape a envoyer si l'utilisateur repond
        lastBotMessageAt: new Date().toISOString(),
      });
      done += 1;
    }
    await humanDelay();
  }

  logger.info(`=== dmJob (premier contact) termine : ${done} DM(s) envoye(s) ===`);
  logger.info(memory.stats());
}

/**
 * Mode 2 : suivi des conversations.
 * Lit l'inbox ; pour chaque conversation en cours ou l'utilisateur a (vraisemblablement)
 * repondu, envoie l'etape suivante du script.
 */
export async function runDmFollowUpJob(page: Page): Promise<void> {
  const convos = memory.allConversations().filter((c) => {
    const script = dmScripts[c.script];
    return script && c.step < script.steps.length;
  });

  if (convos.length === 0) {
    logger.info('Aucune conversation en cours a relancer.');
    return;
  }

  logger.info(`=== Demarrage dmFollowUpJob (${convos.length} conversation(s)) ===`);
  const inbox = await readInbox(page);

  let done = 0;
  for (const convo of convos) {
    if (!quotas.canDo('dm')) {
      logger.warn('Quota de DM atteint, arret du suivi.');
      break;
    }

    // On n'avance que si l'utilisateur a repondu (heuristique : thread marque non lu,
    // ou simplement present dans l'inbox - le bot reste prudent).
    const thread = inbox.find((t) => t.username.toLowerCase().includes(convo.username.toLowerCase()));
    if (!thread) {
      logger.info(`Pas de thread visible pour @${convo.username}, on attend.`);
      continue;
    }
    if (!thread.unread) {
      logger.info(`@${convo.username} n'a pas (encore) repondu, pas de relance.`);
      continue;
    }

    const message = buildMessage(convo.script, convo.step, convo.username);
    if (!message) {
      logger.info(`Script termine pour @${convo.username}.`);
      continue;
    }

    const replied = await replyInThread(page, convo.username, message);
    if (replied) {
      memory.remember({ type: 'dm', target: convo.username, note: message.slice(0, 50) });
      memory.setConversation({
        ...convo,
        step: convo.step + 1,
        lastBotMessageAt: new Date().toISOString(),
      });
      done += 1;
    }
    await humanDelay();
  }

  logger.info(`=== dmFollowUpJob termine : ${done} reponse(s) envoyee(s) ===`);
}

export default runDmJob;
