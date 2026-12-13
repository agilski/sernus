import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { HousekeepingTasks } from '../../shared/infrastructure/housekeeping/housekeeping-tasks.js';
import { BookingFactsRegistry } from '../../shared/infrastructure/access/booking-facts-registry.js';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { MediaModule } from '../media/media.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { BookingStore } from './application/booking-store.js';
import { AutoCancelBookingUseCase, RemindPendingBookingUseCase, ScheduleBookingTimersUseCase, SweepPendingBookingsUseCase } from './application/booking-timers.use-case.js';
import { CreateBookingUseCase } from './application/create-booking.use-case.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './application/ports/booking.repository.js';
import { BOOKING_CUSTOMERS, BOOKING_PHOTOS, BOOKING_PROVIDERS, BOOKING_SERVICES, BOOKING_SLOTS } from './application/ports/booking-sources.port.js';
import { ADMIN_FEE_POLICY, BOOKING_ACCOUNT_NAMES, REFERENCE_COUNTER } from './application/ports/booking-support.port.js';
import { BOOKING_TIMER_QUEUE } from './application/ports/booking-timers.port.js';
import type { BookingCreated } from './domain/booking.js';
import {
  BookingAccountNamesAdapter,
  BookingCustomersAdapter,
  BookingPhotosAdapter,
  BookingProvidersAdapter,
  BookingServicesAdapter,
  BookingSlotsAdapter,
  ConfiguredAdminFee,
  PrismaReferenceCounter,
} from './infrastructure/adapters.js';
import { BookingMediaRule } from './infrastructure/booking-media-rule.js';
import { BullBookingTimerQueue } from './infrastructure/booking-timers.queue.js';
import { PrismaBookingRepository } from './infrastructure/prisma-booking.repository.js';
import { BookingsController } from './presentation/bookings.controller.js';

const MINUTE = 60_000;

/**
 * Booking bounded context.
 * Owns: Booking aggregate (standard bookings so far), `SRN-YYMM-NNNN` reference numbers (a counter
 * per month, from 1), the state machine with its role and timing guards, the status history, the
 * admin fee snapshot, Book Now (6.2: slot hold, address, photo, one ongoing service per business),
 * the Pending timers (auto-cancel 1 hour before the start, reminders every 2 hours, a safety sweep);
 * next, confirm, decline, cancel and reschedule (6.3), quotes (7).
 * Publishes: BookingCreated, BookingStatusChanged (one event for every status change; ids and
 * codes only, reasons stay in the history), BookingPendingReminder (for notifications).
 * Reacts to: BookingCreated ('booking.schedule-timers': adds the timer jobs).
 * Postgres schema: booking.* (bookings, booking_status_history, reference_counters; no other module reads them).
 * Uses: CatalogLookup, ProviderBookingGate, SlotHolds and AvailabilityService, MediaService,
 * CustomerDirectory and AccountDirectory (identity).
 * Fills: BOOKING_FACTS (ongoing services, services in use) for providers, catalog and identity,
 * and the media rule for files attached to a booking.
 *
 * Every change goes through `BookingStore.save`: version-guarded update, history rows and outbox
 * events in one transaction, joining the caller's `UnitOfWork` (a booking and its slot hold commit together).
 * Timer jobs run in the worker only (BookingWorkerModule).
 */
@Module({
  imports: [IdentityModule, CatalogModule, ProvidersModule, SchedulingModule, MediaModule],
  controllers: [BookingsController],
  providers: [
    BookingStore,
    CreateBookingUseCase,
    ScheduleBookingTimersUseCase,
    AutoCancelBookingUseCase,
    RemindPendingBookingUseCase,
    SweepPendingBookingsUseCase,
    BookingMediaRule,
    { provide: CLOCK, useValue: systemClock },
    { provide: BOOKING_REPOSITORY, useClass: PrismaBookingRepository },
    { provide: ADMIN_FEE_POLICY, useClass: ConfiguredAdminFee },
    { provide: REFERENCE_COUNTER, useClass: PrismaReferenceCounter },
    { provide: BOOKING_ACCOUNT_NAMES, useClass: BookingAccountNamesAdapter },
    { provide: BOOKING_SERVICES, useClass: BookingServicesAdapter },
    { provide: BOOKING_PROVIDERS, useClass: BookingProvidersAdapter },
    { provide: BOOKING_CUSTOMERS, useClass: BookingCustomersAdapter },
    { provide: BOOKING_SLOTS, useClass: BookingSlotsAdapter },
    { provide: BOOKING_PHOTOS, useClass: BookingPhotosAdapter },
    { provide: BOOKING_TIMER_QUEUE, useClass: BullBookingTimerQueue },
  ],
  exports: [AutoCancelBookingUseCase, RemindPendingBookingUseCase],
})
export class BookingModule implements OnModuleInit {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    private readonly facts: BookingFactsRegistry,
    private readonly handlers: OutboxHandlers,
    private readonly tasks: HousekeepingTasks,
    private readonly scheduleTimers: ScheduleBookingTimersUseCase,
    private readonly sweep: SweepPendingBookingsUseCase,
  ) {}

  onModuleInit(): void {
    this.facts.use({
      ongoingWith: (customerId, orgId) => this.bookings.ongoingFor(customerId, orgId),
      hasOngoing: (customerId) => this.bookings.hasOngoing(customerId),
      serviceInUse: (serviceId) => this.bookings.serviceInUse(serviceId),
    });
    this.handlers.on<BookingCreated['payload']>('BookingCreated', 'booking.schedule-timers', ({ payload, occurredAt }) =>
      this.scheduleTimers.execute({ bookingId: payload.bookingId, startsAt: new Date(payload.startsAt), submittedAt: new Date(occurredAt) }),
    );
    this.tasks.every('booking.pending-sweep', 5 * MINUTE, () => this.sweep.execute());
  }
}
