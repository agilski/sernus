import { Injectable } from '@nestjs/common';

export interface HousekeepingTask {
  name: string;
  intervalMs: number;
  /** Returns a count for the log (rows removed, reminders sent), or nothing. */
  run: () => Promise<unknown>;
}

/**
 * Periodic sweeps. Modules register in `onModuleInit`: `tasks.every('media.clean-up', HOUR, () => …)`.
 * Only the worker runs them (HousekeepingWorkerModule), once per interval across all workers.
 * Names are `<module>.<what-it-does>` and are BullMQ scheduler ids: keep them stable.
 */
@Injectable()
export class HousekeepingTasks {
  readonly #tasks = new Map<string, HousekeepingTask>();

  every(name: string, intervalMs: number, run: () => Promise<unknown>): void {
    if (this.#tasks.has(name)) throw new Error(`Housekeeping task "${name}" is already registered`);
    this.#tasks.set(name, { name, intervalMs, run });
  }

  all(): HousekeepingTask[] {
    return [...this.#tasks.values()];
  }

  get(name: string): HousekeepingTask | undefined {
    return this.#tasks.get(name);
  }
}
