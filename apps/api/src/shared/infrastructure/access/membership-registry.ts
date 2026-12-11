import { Injectable } from '@nestjs/common';
import type { MembershipLookup } from '../../application/access/membership-lookup.port.js';

/**
 * `MEMBERSHIP_LOOKUP` for every module. The providers module, which owns memberships, registers
 * its lookup at start-up, so identity (account deletion) can ask without importing providers, and
 * providers can import identity's exported account directory without a cycle. Fails closed until
 * a source is registered.
 */
@Injectable()
export class MembershipRegistry implements MembershipLookup {
  #source: MembershipLookup | null = null;

  use(source: MembershipLookup): void {
    if (this.#source) throw new Error('A membership source is already registered');
    this.#source = source;
  }

  findActive(userId: string) {
    if (!this.#source) return Promise.reject(new Error('No membership source registered'));
    return this.#source.findActive(userId);
  }
}
