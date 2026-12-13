import { Global, Module } from '@nestjs/common';
import { MEMBERSHIP_LOOKUP } from '../../application/access/membership-lookup.port.js';
import { BOOKING_FACTS } from '../../application/access/booking-facts.port.js';
import { BookingFactsRegistry } from './booking-facts-registry.js';
import { MembershipRegistry } from './membership-registry.js';

/**
 * Who is in which provider team (the providers module fills it in) and facts about bookings (the
 * booking module fills them in), for every module.
 */
@Global()
@Module({
  providers: [MembershipRegistry, { provide: MEMBERSHIP_LOOKUP, useExisting: MembershipRegistry }, BookingFactsRegistry, { provide: BOOKING_FACTS, useExisting: BookingFactsRegistry }],
  exports: [MembershipRegistry, MEMBERSHIP_LOOKUP, BookingFactsRegistry, BOOKING_FACTS],
})
export class AccessModule {}
