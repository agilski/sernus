import { Injectable } from '@nestjs/common';
import type { BookingOperators } from '../../application/access/booking-operators.port.js';

/** `BOOKING_OPERATORS` for booking; dispatch registers its source at start-up. Fails closed until then. */
@Injectable()
export class BookingOperatorsRegistry implements BookingOperators {
  #source: BookingOperators | null = null;

  use(source: BookingOperators): void {
    if (this.#source) throw new Error('A booking operators source is already registered');
    this.#source = source;
  }

  async operatorsOf(bookingIds: readonly string[]) {
    return this.source().operatorsOf(bookingIds);
  }

  async jobsOf(orgId: string, memberId: string, since: Date) {
    return this.source().jobsOf(orgId, memberId, since);
  }

  private source(): BookingOperators {
    if (!this.#source) throw new Error('No booking operators source registered');
    return this.#source;
  }
}
