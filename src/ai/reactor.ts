/**
 * "Reactor" : moteur de decision local pour des reactions reflechies.
 *
 * A partir de la legende d'un post (et eventuellement de la communaute),
 * il choisit une action (like / comment / skip) en s'appuyant sur les regles
 * definies dans src/config/reactionRules.ts.
 *
 * 100% local, deterministe + un peu d'aleatoire (probability) pour rester humain.
 * Aucune API externe : facile a etendre vers une vraie IA plus tard.
 */
import {
  ReactionRule,
  ReactionAction,
  defaultRules,
  fallbackRule,
} from '../config/reactionRules';
import { randomInt } from '../utils/delays';
import logger from '../utils/logger';

export interface ReactionDecision {
  action: ReactionAction;
  comment?: string;
  rule: string; // description de la regle appliquee (pour le log)
}

/** Choisit un element aleatoire dans un tableau. */
function pickRandom<T>(arr: T[]): T | undefined {
  if (arr.length === 0) return undefined;
  return arr[randomInt(0, arr.length - 1)];
}

/** Verifie si la legende contient au moins un des mots-cles. */
function matchesKeywords(caption: string, keywords: string[]): boolean {
  if (keywords.length === 0) return false;
  const lower = caption.toLowerCase();
  return keywords.some((k) => lower.includes(k.toLowerCase()));
}

/**
 * Decide d'une reaction pour un post donne.
 * @param caption legende du post (peut etre vide)
 * @param rules regles a utiliser (defaut : defaultRules)
 */
export function decideReaction(
  caption: string,
  rules: ReactionRule[] = defaultRules
): ReactionDecision {
  const safeCaption = caption || '';

  // Trouve la premiere regle dont un mot-cle matche.
  const matched = rules.find((r) => matchesKeywords(safeCaption, r.keywords));
  const rule = matched || fallbackRule;
  const ruleDesc = matched
    ? `keywords=[${matched.keywords.slice(0, 3).join(',')}]`
    : 'fallback';

  // Tirage probabiliste : on n'agit pas systematiquement (comportement humain).
  const roll = Math.random();
  if (roll > rule.probability) {
    return { action: 'skip', rule: `${ruleDesc} (proba non atteinte ${roll.toFixed(2)})` };
  }

  let comment: string | undefined;
  if (rule.action === 'comment' || rule.action === 'like+comment') {
    comment = pickRandom(rule.commentTemplates);
    // Si pas de template, on retombe sur un simple like.
    if (!comment) {
      return { action: rule.action === 'comment' ? 'skip' : 'like', rule: `${ruleDesc} (pas de template)` };
    }
  }

  const decision: ReactionDecision = { action: rule.action, comment, rule: ruleDesc };
  logger.info(
    `[Reactor] decision=${decision.action} ${decision.comment ? `comment="${decision.comment}"` : ''} (${ruleDesc})`
  );
  return decision;
}
