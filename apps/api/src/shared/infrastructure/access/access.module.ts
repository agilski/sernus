import { Global, Module } from '@nestjs/common';
import { MEMBERSHIP_LOOKUP } from '../../application/access/membership-lookup.port.js';
import { BOOKING_FACTS } from '../../application/access/booking-facts.port.js';
import { JOB_TRANSFERS } from '../../application/access/job-transfers.port.js';
import { BookingFactsRegistry } from './booking-facts-registry.js';
import { JobTransfersRegistry } from './job-transfers-registry.js';
import { MembershipRegistry } from './membership-registry.js';

/**
 * Who is in which provider team (the providers module fills it in) and facts about bookings (the
 * booking module fills them in), for every module; a member's jobs for removing them (dispatch fills it in).
 */
@Global()
@Module({
  providers: [
    MembershipRegistry, { provide: MEMBERSHIP_LOOKUP, useExisting: MembershipRegistry }, BookingFactsRegistry, { provide: BOOKING_FACTS, useExisting: BookingFactsRegistry },
    JobTransfersRegistry,
    { provide: JOB_TRANSFERS, useExisting: JobTransfersRegistry },
  ],
  exports: [MembershipRegistry, MEMBERSHIP_LOOKUP, BookingFactsRegistry, BOOKING_FACTS, JobTransfersRegistry, JOB_TRANSFERS],
})
export class AccessModule {}
