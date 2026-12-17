import { Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { HousekeepingTasks } from '../../shared/infrastructure/housekeeping/housekeeping-tasks.js';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import { BookingModule } from '../booking/booking.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { NotificationsUseCase, PurgeNotificationsUseCase } from './application/notifications.js';
import { NOTIFY_EVENTS, NotifyUseCase } from './application/notify.js';
import { NOTIFICATION_FACTS, NOTIFICATION_SIGNAL, NOTIFICATION_STORE } from './application/ports/notification.ports.js';
import { PUSH_AUDIENCE, PUSH_METRICS, PUSH_QUEUE, PUSH_SENDER } from './application/ports/push.ports.js';
import { Pushes } from './application/pushes.js';
import { NotificationFactsAdapter, OtelPushMetrics, PushAudienceAdapter, RealtimeNotificationSignal } from './infrastructure/adapters.js';
import { PrismaPushQueue } from './infrastructure/prisma-push-queue.js';
import { createPushSender } from './infrastructure/push-senders.js';
import { PrismaNotificationStore } from './infrastructure/prisma-notification.store.js';
import { CustomerNotificationsController, ProviderNotificationsController } from './presentation/notifications.controller.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/**
 * Notifications bounded context (roadmap 10.1).
 * Owns: the in-app lists (the customer's one list; the provider's Needs action, shared by the Owner
 * and Admins and open until the work is done, and Updates), per-person reads, menu tab visits and
 * push channel preferences. Lines store a type and facts and are worded in the reader's language
 * when read (domain/messages). Push (10.2): each new line, and reminders about open items, push
 * through FCM to the reader's devices unless their app is connected or the channel is off; quiet
 * hours 19:00–06:00 on the business's clock hold everything but a new booking (push-rules).
 * Publishes: none (listens only). Tells open apps through the socket (`notification.created`).
 * Listens (outbox, handler 'notifications.notify' on each): booking (BookingCreated, BookingStatusChanged,
 * JobEvidenceAdded, RescheduleRequested, RescheduleRequestClosed, BookingRescheduled), dispatch
 * (OperatorAssigned), tracking (TripRunningLate), billing (InvoiceIssued, PaymentReminderDue,
 * PaymentSubmitted, PaymentConfirmed, PaymentRejected, CashNotReceived), messaging (MessageSent),
 * providers (MemberJoined, DayOffRequested, DaysOffSet, DayOffDeclined, DaysOffCancelled), and the
 * reminders AppointmentReminderDue and BookingPendingReminder (booking), PaymentConfirmReminderDue (billing).
 * Housekeeping: 'notifications.purge' (daily) deletes updates and resolved items after 90 days and
 * pushes after 7; 'notifications.push' (every minute) sends pushes that are due (held ones at 06:00).
 * Uses: BookingCards, ProviderDirectory and TeamRoster, AccountDirectory and PushDevices, BOOKING_OPERATORS
 * (dispatch), MEMBERSHIP_LOOKUP, PRESENCE (the socket gateway).
 * Postgres schema: notifications.* (notifications, notification_reads, notification_deliveries,
 * resolved_keys, tab_visits, preferences, push_queue; no other module reads them).
 */
@Module({
  imports: [BookingModule, ProvidersModule, IdentityModule],
  controllers: [CustomerNotificationsController, ProviderNotificationsController],
  providers: [
    NotifyUseCase,
    NotificationsUseCase,
    PurgeNotificationsUseCase,
    { provide: CLOCK, useValue: systemClock },
    { provide: NOTIFICATION_STORE, useClass: PrismaNotificationStore },
    { provide: NOTIFICATION_FACTS, useClass: NotificationFactsAdapter },
    { provide: NOTIFICATION_SIGNAL, useClass: RealtimeNotificationSignal },
    Pushes,
    { provide: PUSH_QUEUE, useClass: PrismaPushQueue },
    { provide: PUSH_AUDIENCE, useClass: PushAudienceAdapter },
    { provide: PUSH_METRICS, useClass: OtelPushMetrics },
    { provide: PUSH_SENDER, inject: [ConfigService], useFactory: createPushSender },
  ],
  exports: [],
})
export class NotificationsModule implements OnModuleInit {
  constructor(
    private readonly handlers: OutboxHandlers,
    private readonly tasks: HousekeepingTasks,
    private readonly notify: NotifyUseCase,
    private readonly purge: PurgeNotificationsUseCase,
    private readonly pushes: Pushes,
  ) {}

  onModuleInit() {
    for (const type of NOTIFY_EVENTS) {
      this.handlers.on(type, 'notifications.notify', ({ eventId, payload, occurredAt }) => this.notify.handle({ eventId, type, payload, occurredAt }));
    }
    this.tasks.every('notifications.purge', DAY, () => this.purge.execute());
    this.tasks.every('notifications.push', MINUTE, () => this.pushes.deliver());
  }
}
