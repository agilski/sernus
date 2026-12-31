import { Global, Module } from '@nestjs/common';
import { MEMBERSHIP_LOOKUP } from '../../application/access/membership-lookup.port.js';
import { BOOKING_FACTS } from '../../application/access/booking-facts.port.js';
import { JOB_TRANSFERS } from '../../application/access/job-transfers.port.js';
import { BOOKING_OPERATORS } from '../../application/access/booking-operators.port.js';
import { REVIEW_FACTS } from '../../application/access/review-facts.port.js';
import { TRIP_FACTS } from '../../application/access/trip-facts.port.js';
import { BookingOperatorsRegistry } from './booking-operators-registry.js';
import { BookingFactsRegistry } from './booking-facts-registry.js';
import { ReviewFactsRegistry } from './review-facts-registry.js';
import { TripFactsRegistry } from './trip-facts-registry.js';
import { JobTransfersRegistry } from './job-transfers-registry.js';
import { MembershipRegistry } from './membership-registry.js';

/**
 * Who is in which provider team (the providers module fills it in) and facts about bookings (the
 * booking module fills them in), for every module; a member's jobs for removing them and who does each
 * booking's job (dispatch fills both in), ratings (the reviews module fills them in) and trips
 * (the tracking module fills them in).
 */
@Global()
@Module({
  providers: [
    MembershipRegistry, { provide: MEMBERSHIP_LOOKUP, useExisting: MembershipRegistry }, BookingFactsRegistry, { provide: BOOKING_FACTS, useExisting: BookingFactsRegistry },
    JobTransfersRegistry,
    { provide: JOB_TRANSFERS, useExisting: JobTransfersRegistry },
    BookingOperatorsRegistry,
    { provide: BOOKING_OPERATORS, useExisting: BookingOperatorsRegistry },
    ReviewFactsRegistry,
    { provide: REVIEW_FACTS, useExisting: ReviewFactsRegistry },
    TripFactsRegistry,
    { provide: TRIP_FACTS, useExisting: TripFactsRegistry },
  ],
  exports: [MembershipRegistry, MEMBERSHIP_LOOKUP, BookingFactsRegistry, BOOKING_FACTS, JobTransfersRegistry, JOB_TRANSFERS, BookingOperatorsRegistry, BOOKING_OPERATORS, ReviewFactsRegistry, REVIEW_FACTS, TripFactsRegistry, TRIP_FACTS],
})
export class AccessModule {}
