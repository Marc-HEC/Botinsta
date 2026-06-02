/**
 * Utilitaires de temporisation pour simuler un comportement humain.
 * Le jitter (randomisation) evite les patterns trop reguliers detectables.
 */

/** Pause simple de `ms` millisecondes. */
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Pause aleatoire entre `minMs` et `maxMs` (inclus).
 * A utiliser entre chaque action pour imiter un humain.
 */
export const randomWait = async (minMs: number, maxMs: number): Promise<void> => {
  const low = Math.min(minMs, maxMs);
  const high = Math.max(minMs, maxMs);
  const ms = Math.floor(Math.random() * (high - low + 1)) + low;
  await sleep(ms);
};

/**
 * Retourne un entier aleatoire entre `min` et `max` (inclus).
 * Pratique pour randomiser des compteurs (ex : nombre de scrolls).
 */
export const randomInt = (min: number, max: number): number => {
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  return Math.floor(Math.random() * (high - low + 1)) + low;
};

/**
 * Simule une frappe "humaine" : retourne un delai aleatoire par caractere.
 * Utilise avec page.type(selector, text, { delay }) ou caractere par caractere.
 */
export const humanTypeDelay = (): number => randomInt(60, 180);
