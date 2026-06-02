/**
 * Lecture et validation des variables d'environnement.
 * Toutes les valeurs sensibles (login, mot de passe) viennent UNIQUEMENT du .env.
 */
import * as dotenv from 'dotenv';
import * as path from 'path';

// Charge le fichier .env situe a la racine du projet.
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

/** Recupere une variable obligatoire, leve une erreur explicite si absente. */
function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(
      `Variable d'environnement manquante : ${name}. ` +
        `Verifie ton fichier .env (copie depuis .env.example).`
    );
  }
  return value.trim();
}

/** Recupere une variable optionnelle avec valeur par defaut. */
function optional(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.trim() !== '' ? value.trim() : fallback;
}

/** Convertit une variable en entier avec valeur par defaut. */
function intVar(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw || raw.trim() === '') return fallback;
  const parsed = parseInt(raw.trim(), 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/** Convertit une variable en booleen. */
function boolVar(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  return raw.trim().toLowerCase() === 'true';
}

/** Parse une liste separee par des virgules en tableau nettoye. */
function listVar(name: string, fallback: string[]): string[] {
  const raw = process.env[name];
  if (!raw || raw.trim() === '') return fallback;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface AppConfig {
  instagram: {
    username: string;
    password: string;
    targetProfile: string;
  };
  quotas: {
    maxLikesPerRun: number;
    maxLikesPerHour: number;
    maxFollowsPerDay: number;
    maxDmsPerDay: number;
    maxCommentsPerHour: number;
  };
  browser: {
    headless: boolean;
    chromiumPath: string | undefined;
  };
  delays: {
    actionMinMs: number;
    actionMaxMs: number;
  };
  jobs: {
    enabled: string[];
    feedMaxPosts: number;
    feedMaxDurationMs: number;
    followTargets: string[];
    dmTargets: string[];
    dmScript: string;
    scraperMaxFollowers: number;
    scraperHashtag: string;
    postMediaDir: string;
  };
  logLevel: string;
}

export const config: AppConfig = {
  instagram: {
    username: required('IG_USERNAME'),
    password: required('IG_PASSWORD'),
    targetProfile: optional('IG_TARGET_PROFILE', ''),
  },
  quotas: {
    maxLikesPerRun: intVar('MAX_LIKES_PER_RUN', 5),
    maxLikesPerHour: intVar('MAX_LIKES_PER_HOUR', 15),
    maxFollowsPerDay: intVar('MAX_FOLLOWS_PER_DAY', 10),
    maxDmsPerDay: intVar('MAX_DMS_PER_DAY', 5),
    maxCommentsPerHour: intVar('MAX_COMMENTS_PER_HOUR', 5),
  },
  browser: {
    headless: boolVar('HEADLESS', false),
    chromiumPath: optional('CHROMIUM_PATH', '') || undefined,
  },
  delays: {
    actionMinMs: intVar('ACTION_DELAY_MIN_MS', 30000),
    actionMaxMs: intVar('ACTION_DELAY_MAX_MS', 120000),
  },
  jobs: {
    enabled: listVar('JOBS_ENABLED', ['like']),
    feedMaxPosts: intVar('FEED_MAX_POSTS', 10),
    feedMaxDurationMs: intVar('FEED_MAX_DURATION_MIN', 10) * 60 * 1000,
    followTargets: listVar('FOLLOW_TARGETS', []),
    dmTargets: listVar('DM_TARGETS', []),
    dmScript: optional('DM_SCRIPT', 'welcome'),
    scraperMaxFollowers: intVar('SCRAPER_MAX_FOLLOWERS', 50),
    scraperHashtag: optional('SCRAPER_HASHTAG', ''),
    postMediaDir: optional('POST_MEDIA_DIR', './media'),
  },
  logLevel: optional('LOG_LEVEL', 'info'),
};

export default config;
