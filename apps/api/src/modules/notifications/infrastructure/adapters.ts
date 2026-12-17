import { Inject, Injectable } from '@nestjs/common';
import { rooms, SocketEvent, type Locale, type NotificationSignalPayload } from '@sernus/contracts';
import { BOOKING_OPERATORS, type BookingOperators } from '../../../shared/application/access/booking-operators.port.js';
import { REALTIME, type Realtime } from '../../../shared/application/realtime.port.js';
import { BookingCards } from '../../booking/application/booking-cards.js';
import { AccountDirectory } from '../../identity/application/account-directory.js';
import { ProviderDirectory } from '../../providers/application/provider-directory.js';
import { TeamRoster } from '../../providers/application/team-roster.js';
import type { BookingFacts } from '../domain/notification-rules.js';
import type { NotificationFacts, NotificationRow, NotificationSignal } from '../application/ports/notification.ports.js';

/** What the lines mention, through booking's, providers', identity's and dispatch's exported services. */
@Injectable()
export class NotificationFactsAdapter implements NotificationFacts {
  constructor(
    private readonly cards: BookingCards,
    private readonly providers: ProviderDirectory,
    private readonly team: TeamRoster,
    private readonly accounts: AccountDirectory,
    @Inject(BOOKING_OPERATORS) private readonly operators: BookingOperators,
  ) {}

  async booking(bookingId: string): Promise<BookingFacts | null> {
    const found = (await this.cards.cardsOf([bookingId])).get(bookingId);
    if (!found) return null;
    const [business, names] = await Promise.all([this.providers.summariesOf([found.orgId]), this.accounts.namesOf([found.customerId])]);
    const summary = business.get(found.orgId);
    return {
      bookingId,
      orgId: found.orgId,
      customerId: found.customerId,
      referenceNo: found.card.referenceNo,
      serviceTitle: found.card.serviceTitle,
      startsAt: found.card.startsAt,
      allDay: found.card.allDay,
      timeZone: summary?.timeZone ?? 'Asia/Jakarta',
      businessName: summary?.name ?? null,
      customerName: names.get(found.customerId) ?? null,
    };
  }

  names(userIds: readonly string[]) {
    return this.accounts.namesOf(userIds);
  }

  async operatorOf(bookingId: string, orgId: string) {
    const memberId = (await this.operators.operatorsOf([bookingId])).get(bookingId);
    const userId = memberId ? await this.team.userIdOf(orgId, memberId) : null;
    if (!userId) return null;
    return { userId, name: (await this.accounts.namesOf([userId])).get(userId) ?? null };
  }

  memberUserId(orgId: string, memberId: string) {
    return this.team.userIdOf(orgId, memberId);
  }

  async businessName(orgId: string) {
    return (await this.providers.summariesOf([orgId])).get(orgId)?.name ?? null;
  }

  async localeOf(userId: string): Promise<Locale> {
    return (await this.accounts.localesOf([userId])).get(userId) ?? 'en';
  }
}

/** `notification.created` to the person's room, or the business's Owner and Admin room: apps refresh the bell. */
@Injectable()
export class RealtimeNotificationSignal implements NotificationSignal {
  constructor(@Inject(REALTIME) private readonly realtime: Realtime) {}

  created(rows: readonly NotificationRow[]) {
    for (const r of rows) {
      const room = r.recipientKey.startsWith('u:') ? rooms.user(r.recipientKey.slice(2)) : rooms.org(r.recipientKey.slice(2));
      const payload: NotificationSignalPayload = { id: r.id, kind: r.kind, category: r.category };
      this.realtime.emit([room], SocketEvent.NotificationCreated, payload);
    }
  }
}
