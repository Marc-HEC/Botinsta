/**
 * Petit scheduler en memoire pour planifier des actions :
 *  - scheduleOnce  : execute une fois apres un delai,
 *  - scheduleAt    : execute une fois a une date precise,
 *  - scheduleInterval : execute periodiquement (avec jitter optionnel anti-pattern).
 *
 * Garde un registre des taches actives (annulables). Les actions asynchrones
 * sont mises en file pour eviter deux executions simultanees (un seul navigateur).
 */
import { randomInt } from '../utils/delays';
import logger from '../utils/logger';

export type ScheduledAction = () => Promise<void>;

interface ScheduledTask {
  id: string;
  timer: NodeJS.Timeout;
  type: 'once' | 'interval';
}

class Scheduler {
  private tasks = new Map<string, ScheduledTask>();
  private running = false;
  private queue: { id: string; action: ScheduledAction }[] = [];

  /** Execute les actions en file une par une (jamais en parallele). */
  private async drainQueue(): Promise<void> {
    if (this.running) return;
    this.running = true;
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      try {
        logger.info(`[Scheduler] execution de la tache "${item.id}"`);
        await item.action();
      } catch (err) {
        logger.error(`[Scheduler] tache "${item.id}" en erreur : ${String(err)}`);
      }
    }
    this.running = false;
  }

  private enqueue(id: string, action: ScheduledAction): void {
    this.queue.push({ id, action });
    void this.drainQueue();
  }

  /** Planifie une execution unique apres `delayMs`. */
  scheduleOnce(id: string, delayMs: number, action: ScheduledAction): void {
    this.cancel(id);
    const timer = setTimeout(() => {
      this.tasks.delete(id);
      this.enqueue(id, action);
    }, Math.max(0, delayMs));
    this.tasks.set(id, { id, timer, type: 'once' });
    logger.info(`[Scheduler] tache "${id}" planifiee dans ${Math.round(delayMs / 1000)}s.`);
  }

  /** Planifie une execution unique a une date precise. */
  scheduleAt(id: string, date: Date, action: ScheduledAction): void {
    const delay = date.getTime() - Date.now();
    if (delay <= 0) {
      logger.warn(`[Scheduler] date passee pour "${id}", execution immediate.`);
      this.enqueue(id, action);
      return;
    }
    this.scheduleOnce(id, delay, action);
  }

  /**
   * Planifie une execution periodique toutes les `intervalMs`.
   * `jitterMs` ajoute un decalage aleatoire (+/-) pour eviter un pattern trop regulier.
   */
  scheduleInterval(
    id: string,
    intervalMs: number,
    action: ScheduledAction,
    jitterMs = 0
  ): void {
    this.cancel(id);
    const tick = () => {
      this.enqueue(id, action);
      // Re-arme avec un nouveau jitter a chaque tour.
      const jitter = jitterMs > 0 ? randomInt(-jitterMs, jitterMs) : 0;
      const next = Math.max(1000, intervalMs + jitter);
      const timer = setTimeout(tick, next);
      this.tasks.set(id, { id, timer, type: 'interval' });
    };
    const firstJitter = jitterMs > 0 ? randomInt(-jitterMs, jitterMs) : 0;
    const timer = setTimeout(tick, Math.max(1000, intervalMs + firstJitter));
    this.tasks.set(id, { id, timer, type: 'interval' });
    logger.info(`[Scheduler] tache periodique "${id}" toutes les ~${Math.round(intervalMs / 1000)}s.`);
  }

  /** Annule une tache planifiee. */
  cancel(id: string): void {
    const task = this.tasks.get(id);
    if (task) {
      clearTimeout(task.timer);
      this.tasks.delete(id);
      logger.info(`[Scheduler] tache "${id}" annulee.`);
    }
  }

  /** Annule toutes les taches (arret propre). */
  cancelAll(): void {
    for (const task of this.tasks.values()) {
      clearTimeout(task.timer);
    }
    this.tasks.clear();
    logger.info('[Scheduler] toutes les taches annulees.');
  }

  /** Nombre de taches actives. */
  size(): number {
    return this.tasks.size;
  }
}

export const scheduler = new Scheduler();
export default scheduler;
