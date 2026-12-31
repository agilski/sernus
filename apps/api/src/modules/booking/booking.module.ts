import { ReviewableBookings } from './application/reviewable-bookings.js';
import { ReportableBookings } from './application/reportable-bookings.js';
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
import { BookingJobs } from './application/booking-jobs.js';
import { BookingCards } from './application/booking-cards.js';
import { BookingLive } from './application/booking-live.js';
import { BookingReads } from './application/booking-reads.js';
import { BookingUpdates } from './application/booking-updates.js';
import { BookingStore } from './application/booking-store.js';
import { ConfirmBookingUseCase, DeclineBookingUseCase } from './application/answer-booking.use-case.js';
import { PicTimersUseCase, RemindPicUseCase, AppointmentTimersUseCase, AutoCancelBookingUseCase, ClearBookingTimersUseCase, DepositTimersUseCase, ExpireDepositUseCase, ExpireQuoteUseCase, RemindDepositUseCase, SweepDepositsUseCase, QuoteBriefTimersUseCase, QuoteTimersUseCase, SweepExpiredQuotesUseCase, RemindAppointmentUseCase, RemindPendingBookingUseCase, ScheduleBookingTimersUseCase, SweepPendingBookingsUseCase } from './application/booking-timers.use-case.js';
import { CustomerCancelBookingUseCase, ProviderCancelBookingUseCase } from './application/cancel-booking.use-case.js';
import { CustomerNotThereUseCase, NO_SHOW_PHOTOS, TechnicianDidntComeUseCase } from './application/no-show.use-case.js';
import { CreateBookingUseCase } from './application/create-booking.use-case.js';
import { EditQuoteBriefUseCase, RequestQuoteUseCase } from './application/request-quote.use-case.js';
import { AcceptQuoteUseCase, QuoteTermsUseCase, SendQuoteUseCase } from './application/quotes.use-case.js';
import { BookingDeposits } from './application/booking-deposits.js';
import { QuoteRequestsController } from './presentation/quote-requests.controller.js';
import { ProviderQuotesController } from './presentation/provider-quotes.controller.js';
import { StartTripUseCase } from './application/start-trip.use-case.js';
import { JobMembers } from './application/job-members.js';
import { CompleteJobUseCase, FinishJobUseCase, JobEvidenceUseCase, StartJobUseCase } from './application/job-work.js';
import { EVIDENCE_SOURCES, JOB_EVIDENCE_REPOSITORY } from './application/ports/job-evidence.port.js';
import { PrismaJobEvidenceRepository } from './infrastructure/prisma-job-evidence.repository.js';
import { JobsController } from './presentation/jobs.controller.js';
import {
  AcceptRescheduleUseCase,
  DeclineRescheduleUseCase,
  ExpireRescheduleUseCase,
  RescheduleBookingUseCase,
  RescheduleTimersUseCase,
  SweepReschedulesUseCase,
  WithdrawRescheduleUseCase,
} from './application/reschedule-booking.use-case.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './application/ports/booking.repository.js';
import { BOOKING_BRIEF_FILES, BOOKING_CUSTOMERS, BOOKING_PHOTOS, BOOKING_PROVIDERS, BOOKING_SERVICES, BOOKING_SLOTS, BOOKING_TEAM, BOOKING_TEAM_TIME, SAVED_TERMS } from './application/ports/booking-sources.port.js';
import { ADMIN_FEE_POLICY, BOOKING_ACCOUNT_NAMES, REFERENCE_COUNTER } from './application/ports/booking-support.port.js';
import { BOOKING_TIMER_QUEUE } from './application/ports/booking-timers.port.js';
import type { BookingCreated, BookingRescheduled, BookingStatusChanged, DepositDue, QuoteBriefEdited, QuoteSent, RescheduleRequested } from './domain/booking.js';
import {
  BookingAccountNamesAdapter,
  BookingCustomersAdapter,
  BookingBriefFilesAdapter,
  BookingPhotosAdapter,
  BookingProvidersAdapter,
  BookingServicesAdapter,
  BookingSlotsAdapter,
  BookingTeamAdapter,
  BookingTeamTimeAdapter,
  PrismaSavedTerms,
  ConfiguredAdminFee,
  EvidenceSourcesAdapter,
  NoShowPhotosAdapter,
  PrismaReferenceCounter,
} from './infrastructure/adapters.js';
import { BookingMediaRule } from './infrastructure/booking-media-rule.js';
import { BullBookingTimerQueue } from './infrastructure/booking-timers.queue.js';
import { PrismaBookingRepository } from './infrastructure/prisma-booking.repository.js';
import { CustomerBookingReadsController, MyJobsController, ProviderBookingReadsController } from './presentation/booking-reads.controller.js';
import { BookingsController } from './presentation/bookings.controller.js';
import { CancelForSuspensionUseCase } from './application/provider-suspension.js';
import { CancelForBanUseCase } from './application/customer-ban.js';
import { ProviderBookingsController } from './presentation/provider-bookings.controller.js';

const MINUTE = 60_000;

/**
 * Booking bounded context.
 * Owns: Booking aggregate (standard bookings so far), `SRN-YYMM-NNNN` reference numbers (a counter
 * per month, from 1), the state machine with its role and timing guards, the status history, the
 * admin fee snapshot, Book Now (6.2: slot hold, address, photo, one ongoing service per business),
 * the Pending timers (auto-cancel 1 hour before the start, reminders every 2 hours, a safety sweep),
 * confirm and decline by the Owner or an Admin (6.3; confirm is called by dispatch, which pins the
 * operator in the same transaction, 6.4), cancel by the customer (a picked reason) or the Owner or an
 * Admin (Booked only), locked 2 hours before the start (6.5), reschedule (6.6: a Pending booking's
 * time moves with its hold; a Booked booking's request is withdrawn, declined with a reason, accepted
 * through dispatch with an operator free then, or expires 1 hour before the current start), and the
 * reads (6.7: My Bookings and its detail, the provider's inbox and detail, My jobs), and live
 * updates (7.1: status changes to the booking, business and customer rooms; the updates feed to catch up),
 * and the job's work (8.2: On the way → On progress by the member on the job; work evidence photos, up
 * to 10 and none where the category has them off, and a note, changed while On progress under the
 * booking row's lock; the customer sees them from Finished on), and Finish (9.1: On progress → Finished
 * by the member on the job, the Owner or an Admin, with a photo where the category requires them; billing
 * drafts the invoice in the same transaction).
 * Publishes: BookingCreated, BookingStatusChanged (one event for every status change; ids and
 * codes only, reasons stay in the history), BookingPendingReminder (for notifications),
 * BookingRescheduled, RescheduleRequested and RescheduleRequestClosed (with its outcome), JobEvidenceAdded (ids),
 * QuoteBriefEdited (12.1: a quote request's brief changed; `datesChanged`), QuoteSent (12.2: a quote or a
 * revision sent; revision, expiry, total), DepositDue and DepositReminderDue (12.3: an accepted quote's
 * deposit to pay by `dueBy`; on accepting and after a rejected proof).
 * Reacts to: BookingCreated ('booking.schedule-timers': adds the timer jobs), BookingStatusChanged
 * ('booking.clear-timers': drops the auto-cancel job once a booking leaves Pending or Quote requested; 'booking.live-status':
 * sends it to the apps' sockets), RescheduleRequested
 * ('booking.reschedule-expiry-timer'), BookingRescheduled ('booking.reschedule-timers': a Pending
 * booking's auto-cancel and reminders follow its new time), QuoteBriefEdited ('booking.brief-timers': new
 * dates move a quote request's auto-cancel and add its reminder), QuoteSent ('booking.quote-expiry-timer': the
 * quote's expiry job; a 5-minute sweep catches any missed), DepositDue ('booking.deposit-timers': the deposit
 * deadline job and the customer's reminders; a 5-minute sweep catches missed deadlines), ProviderSuspended
 * ('booking.cancel-on-suspension') and CustomerBanned ('booking.cancel-on-ban', 13.3): unconfirmed work cancelled.
 * Postgres schema: booking.* (bookings, booking_status_history with the customer's cancel reason_code,
 * reschedule_requests, reference_counters, job_evidence_photos, job_notes, quotes (every revision) and
 * saved_terms (one per business); no other module reads them).
 * Uses: CatalogLookup, ProviderBookingGate, ProviderDirectory and TeamRoster, SlotHolds and
 * AvailabilityService, MediaService, CustomerDirectory and AccountDirectory (identity), and
 * BOOKING_OPERATORS (filled by dispatch) for who does each job.
 * Exports: BookingDeposits (12.3: a quote's deposit for billing's payments), BookingLive (who may follow a booking live) for the socket gateway and tracking, StartTripUseCase
 * (Booked → On the way by the assigned member from 2 hours before the start, 8.1) for tracking, ConfirmBookingUseCase, AcceptRescheduleUseCase and BookingJobs (read only) for dispatch,
 * FinishJobUseCase, CompleteJobUseCase (also bySernus, 13.1) and JobMembers for billing, ReviewableBookings (read only) for reviews,
 * ReportableBookings (read only) for support.
 * Fills: BOOKING_FACTS (ongoing services, services in use, completed counts) for providers, catalog and identity,
 * and the media rule for files attached to a booking.
 *
 * Every change goes through `BookingStore.save`: version-guarded update, history rows and outbox
 * events in one transaction, joining the caller's `UnitOfWork` (a booking and its slot hold commit together).
 * Timer jobs run in the worker only (BookingWorkerModule).
 */
@Module({
  imports: [IdentityModule, CatalogModule, ProvidersModule, SchedulingModule, MediaModule],
  controllers: [BookingsController, QuoteRequestsController, ProviderQuotesController, ProviderBookingsController, JobsController, CustomerBookingReadsController, ProviderBookingReadsController, MyJobsController],
  providers: [
    BookingCards,
    ReviewableBookings,
    ReportableBookings,
    BookingStore,
    BookingJobs,
    BookingReads,
    BookingUpdates,
    BookingLive,
    CreateBookingUseCase,
    RequestQuoteUseCase,
    EditQuoteBriefUseCase,
    SendQuoteUseCase,
    QuoteTermsUseCase,
    QuoteTimersUseCase,
    ExpireQuoteUseCase,
    SweepExpiredQuotesUseCase,
    AcceptQuoteUseCase,
    BookingDeposits,
    DepositTimersUseCase,
    ExpireDepositUseCase,
    RemindDepositUseCase,
    SweepDepositsUseCase,
    CancelForSuspensionUseCase,
    CancelForBanUseCase,
    ConfirmBookingUseCase,
    DeclineBookingUseCase,
    CustomerCancelBookingUseCase,
    CustomerNotThereUseCase,
    TechnicianDidntComeUseCase,
    { provide: NO_SHOW_PHOTOS, useClass: NoShowPhotosAdapter },
    ProviderCancelBookingUseCase,
    StartTripUseCase,
    JobMembers,
    StartJobUseCase,
    JobEvidenceUseCase,
    FinishJobUseCase,
    CompleteJobUseCase,
    ClearBookingTimersUseCase,
    ScheduleBookingTimersUseCase,
    QuoteBriefTimersUseCase,
    AppointmentTimersUseCase,
    PicTimersUseCase,
    RemindPicUseCase,
    AutoCancelBookingUseCase,
    RemindPendingBookingUseCase,
    RemindAppointmentUseCase,
    SweepPendingBookingsUseCase,
    RescheduleBookingUseCase,
    WithdrawRescheduleUseCase,
    DeclineRescheduleUseCase,
    AcceptRescheduleUseCase,
    ExpireRescheduleUseCase,
    SweepReschedulesUseCase,
    RescheduleTimersUseCase,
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
    { provide: BOOKING_BRIEF_FILES, useClass: BookingBriefFilesAdapter },
    { provide: BOOKING_TEAM, useClass: BookingTeamAdapter },
    { provide: BOOKING_TEAM_TIME, useClass: BookingTeamTimeAdapter },
    { provide: SAVED_TERMS, useClass: PrismaSavedTerms },
    { provide: JOB_EVIDENCE_REPOSITORY, useClass: PrismaJobEvidenceRepository },
    { provide: EVIDENCE_SOURCES, useClass: EvidenceSourcesAdapter },
    { provide: BOOKING_TIMER_QUEUE, useClass: BullBookingTimerQueue },
  ],
  exports: [BookingLive, BookingCards, AutoCancelBookingUseCase, RemindPendingBookingUseCase, RemindAppointmentUseCase, RemindPicUseCase, ExpireRescheduleUseCase, ExpireQuoteUseCase, ExpireDepositUseCase, RemindDepositUseCase, BookingDeposits, ConfirmBookingUseCase, AcceptRescheduleUseCase, BookingJobs, StartTripUseCase, CustomerNotThereUseCase, FinishJobUseCase, CompleteJobUseCase, JobMembers, ReviewableBookings, ReportableBookings],
})
export class BookingModule implements OnModuleInit {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    private readonly facts: BookingFactsRegistry,
    private readonly cards: BookingCards,
    private readonly handlers: OutboxHandlers,
    private readonly tasks: HousekeepingTasks,
    private readonly scheduleTimers: ScheduleBookingTimersUseCase,
    private readonly briefTimers: QuoteBriefTimersUseCase,
    private readonly clearTimers: ClearBookingTimersUseCase,
    private readonly sweep: SweepPendingBookingsUseCase,
    private readonly rescheduleTimers: RescheduleTimersUseCase,
    private readonly sweepReschedules: SweepReschedulesUseCase,
    private readonly live: BookingLive,
    private readonly appointmentTimers: AppointmentTimersUseCase,
    private readonly picTimers: PicTimersUseCase,
    private readonly quoteTimers: QuoteTimersUseCase,
    private readonly sweepQuotes: SweepExpiredQuotesUseCase,
    private readonly depositTimers: DepositTimersUseCase,
    private readonly sweepDeposits: SweepDepositsUseCase,
    private readonly cancelForSuspension: CancelForSuspensionUseCase,
    private readonly cancelForBan: CancelForBanUseCase,
  ) {}

  onModuleInit(): void {
    this.facts.use({
      ongoingWith: (customerId, orgId) => this.cards.ongoingService(customerId, orgId),
      hasOngoing: (customerId) => this.bookings.hasOngoing(customerId),
      serviceInUse: (serviceId) => this.bookings.serviceInUse(serviceId),
      awaitingAnswer: (serviceId) => this.bookings.awaitingAnswer(serviceId, 20),
      completedCount: (orgId) => this.bookings.completedCountOf(orgId),
    });
    this.handlers.on<BookingCreated['payload']>('BookingCreated', 'booking.schedule-timers', ({ payload, occurredAt }) =>
      this.scheduleTimers.execute({ bookingId: payload.bookingId, type: payload.type, startsAt: new Date(payload.startsAt), submittedAt: new Date(occurredAt) }),
    );
    // Sernus suspended a business (13.3): its unconfirmed work is cancelled, customers told.
    this.handlers.on<{ orgId: string }>('ProviderSuspended', 'booking.cancel-on-suspension', async ({ payload }) => {
      await this.cancelForSuspension.execute(payload.orgId);
    });
    // Sernus banned a customer (13.3): their unconfirmed work is cancelled, providers told it was a ban.
    this.handlers.on<{ userId: string }>('CustomerBanned', 'booking.cancel-on-ban', async ({ payload }) => {
      await this.cancelForBan.execute(payload.userId);
    });
    this.handlers.on<QuoteBriefEdited['payload']>('QuoteBriefEdited', 'booking.brief-timers', ({ payload, occurredAt }) => this.briefTimers.onEdited(payload, new Date(occurredAt)));
    this.handlers.on<BookingStatusChanged['payload']>('BookingStatusChanged', 'booking.clear-timers', ({ payload }) => this.clearTimers.execute(payload));
    this.handlers.on<BookingStatusChanged['payload']>('BookingStatusChanged', 'booking.live-status', async ({ payload, occurredAt }) => this.live.statusChanged(payload, new Date(occurredAt)));
    this.handlers.on<RescheduleRequested['payload']>('RescheduleRequested', 'booking.reschedule-expiry-timer', ({ payload }) => this.rescheduleTimers.onRequested(payload));
    this.handlers.on<BookingRescheduled['payload']>('BookingRescheduled', 'booking.reschedule-timers', ({ payload, occurredAt }) =>
      this.rescheduleTimers.onRescheduled(payload, new Date(occurredAt)),
    );
    this.handlers.on<BookingStatusChanged['payload']>('BookingStatusChanged', 'booking.appointment-timer', ({ payload }) => this.appointmentTimers.onStatusChanged(payload));
    this.handlers.on<BookingRescheduled['payload']>('BookingRescheduled', 'booking.appointment-timer', ({ payload }) => this.appointmentTimers.onRescheduled(payload));
    this.handlers.on<BookingStatusChanged['payload']>('BookingStatusChanged', 'booking.pic-timer', ({ payload }) => this.picTimers.onStatusChanged(payload));
    this.tasks.every('booking.pending-sweep', 5 * MINUTE, () => this.sweep.execute());
    this.tasks.every('booking.reschedule-sweep', 5 * MINUTE, () => this.sweepReschedules.execute());
    this.handlers.on<QuoteSent['payload']>('QuoteSent', 'booking.quote-expiry-timer', ({ payload }) => this.quoteTimers.onSent(payload));
    this.tasks.every('booking.quote-sweep', 5 * MINUTE, () => this.sweepQuotes.execute());
    this.handlers.on<DepositDue['payload']>('DepositDue', 'booking.deposit-timers', ({ payload }) => this.depositTimers.onDue(payload));
    this.tasks.every('booking.deposit-sweep', 5 * MINUTE, () => this.sweepDeposits.execute());
  }
}
