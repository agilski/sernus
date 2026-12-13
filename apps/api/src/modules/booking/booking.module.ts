import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { BookingStore } from './application/booking-store.js';
import { BOOKING_REPOSITORY } from './application/ports/booking.repository.js';
import { ADMIN_FEE_POLICY, BOOKING_ACCOUNT_NAMES, REFERENCE_COUNTER } from './application/ports/booking-support.port.js';
import { BookingAccountNamesAdapter, ConfiguredAdminFee, PrismaReferenceCounter } from './infrastructure/adapters.js';
import { PrismaBookingRepository } from './infrastructure/prisma-booking.repository.js';

/**
 * Booking bounded context.
 * Owns: Booking aggregate (6.1: standard bookings), `SRN-YYMM-NNNN` reference numbers (a counter per month, from 1), the state
 * machine with its role and timing guards, the status history, the admin fee snapshot; next,
 * reschedule and cancel rules, briefs, quotes and terms, the one-ongoing-service rule.
 * Publishes: BookingCreated, BookingStatusChanged (one event for every status change; ids and
 * codes only, reasons stay in the history).
 * Postgres schema: booking.* (bookings, booking_status_history, reference_counters; no other module reads them).
 * Uses: AccountDirectory (identity: who changed a booking first, for 409s).
 *
 * Every change goes through `BookingStore.save`: version-guarded update, history rows and outbox
 * events in one transaction, joining the caller's `UnitOfWork` (so 6.2 commits a booking and its
 * slot hold together).
 */
@Module({
  imports: [IdentityModule],
  controllers: [],
  providers: [
    BookingStore,
    { provide: BOOKING_REPOSITORY, useClass: PrismaBookingRepository },
    { provide: ADMIN_FEE_POLICY, useClass: ConfiguredAdminFee },
    { provide: REFERENCE_COUNTER, useClass: PrismaReferenceCounter },
    { provide: BOOKING_ACCOUNT_NAMES, useClass: BookingAccountNamesAdapter },
  ],
  exports: [],
})
export class BookingModule {}
