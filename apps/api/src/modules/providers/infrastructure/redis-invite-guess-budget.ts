import { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Clock } from '../../../shared/application/clock.js';
import type { GuessTicket, InviteGuessBudget } from '../application/ports/invite-guess-budget.port.js';

export interface GuessBudgetOptions {
  /** Wrong codes allowed per window, from all clients together. */
  limit: number;
  windowSeconds: number;
  prefix: string;
}

/**
 * At 100 misses an hour, a month of guessing is about 72,000 tries; with 1,000 pending invites
 * out of ~1.07 billion codes that finds one about 7% of months, and joining also needs a staff
 * account. Real people mistype far less than that. Tune if pending invites grow a lot.
 */
export const INVITE_GUESS_DEFAULTS: GuessBudgetOptions = { limit: 100, windowSeconds: 3600, prefix: 'invite-guesses:' };

/** A fixed-window counter in Redis, shared by every API instance. */
export class RedisInviteGuessBudget implements InviteGuessBudget {
  readonly #logger = new Logger(RedisInviteGuessBudget.name);

  constructor(
    private readonly redis: Redis,
    private readonly clock: Clock,
    private readonly options: GuessBudgetOptions = INVITE_GUESS_DEFAULTS,
  ) {}

  /** INCR hands each caller its own count, so exactly `limit` tries get through per window. */
  async take(): Promise<GuessTicket | null> {
    const key = this.#key();
    const [[, count] = []] = (await this.redis.multi().incr(key).expire(key, this.options.windowSeconds * 2).exec()) ?? [];
    if (count === this.options.limit + 1) {
      this.#logger.warn({ event: 'providers.invite_lookups_paused', limit: this.options.limit }, 'Too many wrong invite codes; preview and join pause until the hour ends');
    }
    return typeof count === 'number' && count <= this.options.limit ? key : null;
  }

  /**
   * Only after a right code, to the window the try came from (the ticket is its key), so a try
   * taken just before the hour changed can't add budget to the new hour. Floored at 0.
   */
  async giveBack(ticket: GuessTicket): Promise<void> {
    if (!ticket.startsWith(this.options.prefix)) return;
    await this.redis.eval("if tonumber(redis.call('GET', KEYS[1]) or '0') > 0 then return redis.call('DECR', KEYS[1]) end return 0", 1, ticket);
  }

  #key(): string {
    const windowMs = this.options.windowSeconds * 1000;
    return `${this.options.prefix}${Math.floor(this.clock.now().getTime() / windowMs)}`;
  }
}
