import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import type { BookingStatus } from '@sernus/contracts';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../shared/application/access/membership-lookup.port.js';
import { CLOCK, systemClock, type Clock } from '../../shared/application/clock.js';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import { BookingModule } from '../booking/booking.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { MediaModule } from '../media/media.module.js';
import { MediaService } from '../media/application/media.service.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { ChatDelivery } from './application/chat-delivery.js';
import { ChatTimeline, type OperatorGiven, type StatusChange } from './application/chat-timeline.js';
import { ChatViews } from './application/chat-views.js';
import { Chats } from './application/chats.js';
import { CHAT_BOOKINGS, CHAT_PEOPLE, CHAT_PHOTOS, CHAT_REPOSITORY } from './application/ports/chat.ports.js';
import { CHAT_PHOTO_SUBJECT, ChatBookingsAdapter, ChatPeopleAdapter, ChatPhotosAdapter } from './infrastructure/adapters.js';
import { PrismaChatRepository } from './infrastructure/prisma-chat.repository.js';
import { CustomerChatsController, ProviderChatsController } from './presentation/chats.controller.js';
import { RealtimeGateway } from './presentation/realtime.gateway.js';
import { ReportableChats } from './application/reportable-chats.js';

/**
 * Messaging bounded context.
 * Owns: the apps' socket (7.1, RealtimeGateway: log in with the access token, rooms user, session,
 * org for the Owner and Admins, booking after BookingLive's access check; a minute's re-check of
 * sessions, memberships and jobs) and chat (7.2): one thread per customer and provider business,
 * never locked; the customer, Owner and Admins always in it, an operator from being given a job
 * until it ends or moves (then reading up to their leaving line); text and photos (media, attached
 * to the message), a card per booking and a line per status change, joining and leaving; a warning
 * (not a block) for phone numbers and WhatsApp links. Messages are saved first, then sent on the
 * socket (`message.sent`); push comes from MessageSent in 10.2.
 * Reports (13.1): ReportableChats (exported, read only) checks a reported thread and gives Sernus its transcript inside a report.
 * Publishes: MessageSent (outbox; ids only).
 * Reacts to: BookingStatusChanged ('messaging.booking-lines'), OperatorAssigned ('messaging.operator-joins'), PicAssigned ('messaging.pic-joins').
 * Uses: identity's AuthenticateUseCase, SessionStatus and AccountDirectory; booking's BookingLive and
 * BookingCards; providers' ProviderDirectory and TeamRoster; media's MediaService; MEMBERSHIP_LOOKUP.
 * Postgres schema: messaging.* (no other module reads these tables).
 */
@Module({
  imports: [IdentityModule, BookingModule, ProvidersModule, MediaModule],
  controllers: [CustomerChatsController, ProviderChatsController],
  providers: [
    RealtimeGateway,
    Chats,
    ChatViews,
    ChatDelivery,
    ChatTimeline,
    ReportableChats,
    { provide: CLOCK, useValue: systemClock },
    { provide: CHAT_REPOSITORY, useClass: PrismaChatRepository },
    { provide: CHAT_BOOKINGS, useClass: ChatBookingsAdapter },
    { provide: CHAT_PEOPLE, useClass: ChatPeopleAdapter },
    { provide: CHAT_PHOTOS, useClass: ChatPhotosAdapter },
  ],
  exports: [ReportableChats],
})
export class MessagingModule implements OnModuleInit {
  constructor(
    private readonly handlers: OutboxHandlers,
    private readonly timeline: ChatTimeline,
    private readonly chats: Chats,
    private readonly media: MediaService,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.handlers.on<StatusChange & { to: BookingStatus }>('BookingStatusChanged', 'messaging.booking-lines', ({ payload }) => this.timeline.bookingStatus(payload, this.clock.now()));
    // Dispatch's event, by name: messaging doesn't import dispatch.
    this.handlers.on<OperatorGiven>('OperatorAssigned', 'messaging.operator-joins', ({ payload }) => this.timeline.operatorAssigned(payload, this.clock.now()));
    // A quote job's person in charge (12.4) joins the same way; whoever had it leaves.
    this.handlers.on<OperatorGiven>('PicAssigned', 'messaging.pic-joins', ({ payload }) => this.timeline.operatorAssigned(payload, this.clock.now()));
    this.media.rules.allow(CHAT_PHOTO_SUBJECT, async (viewer, messageId) => {
      if (viewer.kind !== 'customer' && viewer.kind !== 'staff') return false;
      const member = viewer.kind === 'staff' ? await this.memberships.findActive(viewer.userId) : null;
      return this.chats.canSeeMessage({ userId: viewer.userId, member }, messageId);
    });
  }
}
