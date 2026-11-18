import type { DomainEvent } from './domain-event.js';

/** Collects domain events raised during a use case; the repository saves them to the outbox. */
export abstract class AggregateRoot {
  #events: DomainEvent[] = [];

  protected raise(event: DomainEvent): void {
    this.#events.push(event);
  }

  pullEvents(): DomainEvent[] {
    const events = this.#events;
    this.#events = [];
    return events;
  }
}
