import { Injectable } from '@nestjs/common';
import type { TripFacts } from '../../application/access/trip-facts.port.js';

/** `TRIP_FACTS` for every module; the tracking module registers its source at start-up. */
@Injectable()
export class TripFactsRegistry implements TripFacts {
  #source: TripFacts | null = null;

  use(source: TripFacts): void {
    if (this.#source) throw new Error('A trip facts source is already registered');
    this.#source = source;
  }

  arrivalsOf(orgId: string) {
    return this.source().arrivalsOf(orgId);
  }

  private source(): TripFacts {
    if (!this.#source) throw new Error('No trip facts source registered');
    return this.#source;
  }
}
