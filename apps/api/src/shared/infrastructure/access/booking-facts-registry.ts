import { Injectable } from '@nestjs/common';
import type { BookingFacts } from '../../application/access/booking-facts.port.js';

/**
 * `BOOKING_FACTS` for every module; the booking module registers its source at start-up. Fails
 * closed until then, so an account deletion or a service delete is never allowed by mistake.
 */
@Injectable()
export class BookingFactsRegistry implements BookingFacts {
  #source: BookingFacts | null = null;

  use(source: BookingFacts): void {
    if (this.#source) throw new Error('A booking facts source is already registered');
    this.#source = source;
  }

  ongoingWith(customerId: string, orgId: string) {
    return this.source().ongoingWith(customerId, orgId);
  }

  hasOngoing(customerId: string) {
    return this.source().hasOngoing(customerId);
  }

  serviceInUse(serviceId: string) {
    return this.source().serviceInUse(serviceId);
  }

  awaitingAnswer(serviceId: string) {
    return this.source().awaitingAnswer(serviceId);
  }

  completedCount(orgId: string) {
    return this.source().completedCount(orgId);
  }

  private source(): BookingFacts {
    if (!this.#source) throw new Error('No booking facts source registered');
    return this.#source;
  }
}
