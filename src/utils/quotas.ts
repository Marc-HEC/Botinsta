/**
 * Gestion des quotas anti-ban.
 * Persiste les compteurs dans logs/quotas.json pour survivre aux redemarrages.
 *
 * Logique :
 * - compteurs "par jour" reinitialises chaque nouveau jour (date du jour),
 * - compteurs "par heure" reinitialises a chaque nouvelle heure glissante,
 * - le quota "par run" est purement en memoire (reset a chaque lancement).
 */
import * as fs from 'fs';
import * as path from 'path';
import { config } from '../config/env';
import logger from './logger';

const QUOTA_FILE = path.resolve(process.cwd(), 'logs', 'quotas.json');

interface QuotaState {
  day: string; // YYYY-MM-DD
  hour: string; // YYYY-MM-DD-HH
  follows: number;
  dms: number;
  likesThisHour: number;
  commentsThisHour: number;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

function hourKey(): string {
  return new Date().toISOString().slice(0, 13); // YYYY-MM-DDTHH
}

function emptyState(): QuotaState {
  return {
    day: todayKey(),
    hour: hourKey(),
    follows: 0,
    dms: 0,
    likesThisHour: 0,
    commentsThisHour: 0,
  };
}

function loadState(): QuotaState {
  try {
    if (fs.existsSync(QUOTA_FILE)) {
      const raw = fs.readFileSync(QUOTA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as QuotaState;
      return parsed;
    }
  } catch (err) {
    logger.warn(`Impossible de lire quotas.json, reinitialisation. ${String(err)}`);
  }
  return emptyState();
}

function saveState(state: QuotaState): void {
  try {
    fs.writeFileSync(QUOTA_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    logger.error(`Impossible d'ecrire quotas.json : ${String(err)}`);
  }
}

/** Remet a zero les compteurs si le jour ou l'heure a change. */
function rollOver(state: QuotaState): QuotaState {
  const day = todayKey();
  const hour = hourKey();
  if (state.day !== day) {
    state.day = day;
    state.follows = 0;
    state.dms = 0;
  }
  if (state.hour !== hour) {
    state.hour = hour;
    state.likesThisHour = 0;
    state.commentsThisHour = 0;
  }
  return state;
}

export type QuotaAction = 'like' | 'follow' | 'dm' | 'comment';

class QuotaManager {
  private state: QuotaState;
  private likesThisRun = 0;

  constructor() {
    this.state = rollOver(loadState());
    saveState(this.state);
  }

  /** Verifie si une action est autorisee sans l'enregistrer. */
  canDo(action: QuotaAction): boolean {
    this.state = rollOver(this.state);
    switch (action) {
      case 'like':
        return (
          this.likesThisRun < config.quotas.maxLikesPerRun &&
          this.state.likesThisHour < config.quotas.maxLikesPerHour
        );
      case 'follow':
        return this.state.follows < config.quotas.maxFollowsPerDay;
      case 'dm':
        return this.state.dms < config.quotas.maxDmsPerDay;
      case 'comment':
        return this.state.commentsThisHour < config.quotas.maxCommentsPerHour;
      default:
        return false;
    }
  }

  /** Enregistre une action consommee et persiste l'etat. */
  record(action: QuotaAction): void {
    this.state = rollOver(this.state);
    switch (action) {
      case 'like':
        this.likesThisRun += 1;
        this.state.likesThisHour += 1;
        break;
      case 'follow':
        this.state.follows += 1;
        break;
      case 'dm':
        this.state.dms += 1;
        break;
      case 'comment':
        this.state.commentsThisHour += 1;
        break;
    }
    saveState(this.state);
  }

  /** Tente de consommer un quota : retourne false si la limite est atteinte. */
  consume(action: QuotaAction): boolean {
    if (!this.canDo(action)) {
      logger.warn(`Quota atteint pour l'action "${action}", action refusee.`);
      return false;
    }
    this.record(action);
    return true;
  }

  /** Resume lisible de l'etat courant. */
  summary(): string {
    this.state = rollOver(this.state);
    return (
      `[Quotas] likes(run)=${this.likesThisRun}/${config.quotas.maxLikesPerRun} ` +
      `likes(h)=${this.state.likesThisHour}/${config.quotas.maxLikesPerHour} ` +
      `follows(j)=${this.state.follows}/${config.quotas.maxFollowsPerDay} ` +
      `dms(j)=${this.state.dms}/${config.quotas.maxDmsPerDay} ` +
      `comments(h)=${this.state.commentsThisHour}/${config.quotas.maxCommentsPerHour}`
    );
  }
}

export const quotas = new QuotaManager();
export default quotas;
