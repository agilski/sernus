import { Injectable } from '@nestjs/common';

/** An event as a handler receives it. `payload` is the domain event's payload, as stored (JSON). */
export interface OutboxEventMessage<TPayload = unknown> {
  eventId: string;
  type: string;
  payload: TPayload;
  occurredAt: string;
}

export type OutboxHandler<TPayload = unknown> = (event: OutboxEventMessage<TPayload>) => Promise<void> | void;

/**
 * Who reacts to which outbox event. Modules register in `onModuleInit`:
 * `handlers.on('BookingStatusChanged', 'notifications.booking-status', (e) => …)`.
 * Handler names are `<module>.<what-it-does>` and part of each job id, so keep them stable.
 * Delivery is at least once: a handler must be safe to run twice for the same event.
 */
@Injectable()
export class OutboxHandlers {
  readonly #byType = new Map<string, Map<string, OutboxHandler>>();

  on<TPayload>(type: string, name: string, handler: OutboxHandler<TPayload>): void {
    const handlers = this.#byType.get(type) ?? new Map<string, OutboxHandler>();
    if (handlers.has(name)) throw new Error(`Outbox handler "${name}" is already registered for ${type}`);
    handlers.set(name, handler as OutboxHandler);
    this.#byType.set(type, handlers);
  }

  namesFor(type: string): string[] {
    return [...(this.#byType.get(type)?.keys() ?? [])];
  }

  get(type: string, name: string): OutboxHandler | undefined {
    return this.#byType.get(type)?.get(name);
  }
}
