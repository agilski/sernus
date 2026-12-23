import { Module, type OnModuleInit } from '@nestjs/common';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import type { CashNotReceived } from '../billing/domain/payment.js';
import { BillingModule } from '../billing/billing.module.js';
import { SernusRefunds } from '../billing/application/statements.js';
import { BookingModule } from '../booking/booking.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { MediaModule } from '../media/media.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { AdminReportsUseCase, AutomaticReportsUseCase, RefundRequestTimersUseCase, RunSupportTimerUseCase } from './application/admin-reports.js';
import {
  REFUND_REQUEST_REPOSITORY,
  REPORT_FILES,
  REPORT_REFERENCES,
  REPORT_REPOSITORY,
  SUPPORT_BILLING,
  SUPPORT_BOOKINGS,
  SUPPORT_CHATS,
  SUPPORT_PROVIDERS,
  SUPPORT_TIMER_QUEUE,
} from './application/ports/support.ports.js';
import { ReportsUseCase } from './application/reports.js';
import type { RefundRequested, RefundRequestPaid } from './domain/refund-request.js';

/** The fields of booking's BookingStatusChanged read here. */
type BookingCancelled = { bookingId: string; orgId: string; customerId: string; to: string; cancellation: string | null };
import { ReportFilesAdapter, SupportBillingAdapter, SupportBookingsAdapter, SupportChatsAdapter, SupportProvidersAdapter } from './infrastructure/adapters.js';
import { PrismaRefundRequestRepository, PrismaReportReferences, PrismaReportRepository } from './infrastructure/prisma-report.repository.js';
import { SernusPaidRefundsSource } from './infrastructure/sernus-paid-refunds.js';
import { SupportMediaRule } from './infrastructure/support-media-rule.js';
import { BullSupportTimerQueue } from './infrastructure/support-timers.queue.js';
import { AdminReportsController } from './presentation/admin-reports.controller.js';
import { CustomerReportsController, ProviderReportsController } from './presentation/reports.controller.js';

/**
 * Support: reports and disputes (13.1). A customer reports a booking, a chat, a provider or asks
 * from Help; provider staff report a job; billing's cash "Not received" opens a case by itself.
 * Each side has its own thread with Sernus; Sernus asks the other side to act, asks a provider to
 * refund by a date (reminders, then back to Sernus, which may pay itself), acts on payment cases,
 * reopens a wrong invoice and resolves with a note. Every Sernus action is in the admin log.
 *
 * Postgres schema: support.* (reports, report_messages, report_refunds, report_counters).
 * Publishes: ReportOpened, ReportMessageSent, ReportResolved, ReportPaymentAction, RefundRequested,
 * RefundRequestReminderDue, RefundRequestMissed, RefundRequestPaid.
 * Listens to: billing's CashNotReceived and booking's BookingStatusChanged (Technician didn't come) to open reports by themselves.
 * Gives billing's SernusRefunds (13.2 statements) the refunds Sernus paid for a business in a month.
 * Uses: booking's ReportableBookings, messaging's ReportableChats, billing's BillingSupport and SernusRefunds,
 * providers' ProviderDirectory, identity's AccountDirectory, MediaService (the media rules for
 * subjects `report`, `report_message`, `report_refund`). Support imports them, never the other way.
 * Timer jobs run in the worker only (SupportWorkerModule).
 */
@Module({
  imports: [IdentityModule, ProvidersModule, BookingModule, MessagingModule, BillingModule, MediaModule],
  controllers: [CustomerReportsController, ProviderReportsController, AdminReportsController],
  providers: [
    ReportsUseCase,
    AdminReportsUseCase,
    AutomaticReportsUseCase,
    RefundRequestTimersUseCase,
    RunSupportTimerUseCase,
    SupportMediaRule,
    SernusPaidRefundsSource,
    PrismaReportRepository,
    { provide: CLOCK, useValue: systemClock },
    { provide: REPORT_REPOSITORY, useExisting: PrismaReportRepository },
    { provide: REFUND_REQUEST_REPOSITORY, useClass: PrismaRefundRequestRepository },
    { provide: REPORT_REFERENCES, useClass: PrismaReportReferences },
    { provide: SUPPORT_BOOKINGS, useClass: SupportBookingsAdapter },
    { provide: SUPPORT_CHATS, useClass: SupportChatsAdapter },
    { provide: SUPPORT_PROVIDERS, useClass: SupportProvidersAdapter },
    { provide: SUPPORT_BILLING, useClass: SupportBillingAdapter },
    { provide: REPORT_FILES, useClass: ReportFilesAdapter },
    { provide: SUPPORT_TIMER_QUEUE, useClass: BullSupportTimerQueue },
  ],
  exports: [RunSupportTimerUseCase],
})
export class SupportModule implements OnModuleInit {
  constructor(
    private readonly handlers: OutboxHandlers,
    private readonly automatic: AutomaticReportsUseCase,
    private readonly timers: RefundRequestTimersUseCase,
    private readonly sernusRefunds: SernusRefunds,
    private readonly sernusPaid: SernusPaidRefundsSource,
  ) {}

  onModuleInit(): void {
    // Admin fee statements (13.2) add the refunds Sernus paid for a business in the month.
    this.sernusRefunds.register(this.sernusPaid);
    // Cash "Not received" (9.3): a payment case for Sernus, reported by the member who did the job.
    this.handlers.on<CashNotReceived['payload']>('CashNotReceived', 'support.cash-case', async ({ payload, occurredAt }) => {
      await this.automatic.cashNotReceived({ paymentId: payload.paymentId, bookingId: payload.bookingId, orgId: payload.orgId, customerId: payload.customerId, by: payload.by }, new Date(occurredAt));
    });
    // Technician didn't come (8.3): the customer's no-show report on the booking.
    this.handlers.on<BookingCancelled>('BookingStatusChanged', 'support.technician-didnt-come', async ({ payload, occurredAt }) => {
      if (payload.to !== 'cancelled' || payload.cancellation !== 'technician_didnt_come') return;
      await this.automatic.technicianDidntCome({ bookingId: payload.bookingId, orgId: payload.orgId, customerId: payload.customerId }, new Date(occurredAt));
    });
    this.handlers.on<RefundRequested['payload']>('RefundRequested', 'support.refund-request-timers', ({ payload }) => this.timers.requested(payload));
    this.handlers.on<RefundRequestPaid['payload']>('RefundRequestPaid', 'support.clear-refund-request-timers', ({ payload }) => this.timers.paid(payload));
  }
}
