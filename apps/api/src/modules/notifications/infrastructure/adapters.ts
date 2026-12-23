import { Inject, Injectable } from '@nestjs/common';
import type { Counter, Meter } from '@opentelemetry/api';
import { rooms, SocketEvent, type Locale, type NotificationSignalPayload } from '@sernus/contracts';
import { BOOKING_OPERATORS, type BookingOperators } from '../../../shared/application/access/booking-operators.port.js';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { PRESENCE, type Presence } from '../../../shared/application/presence.port.js';
import { REALTIME, type Realtime } from '../../../shared/application/realtime.port.js';
import { METER } from '../../../shared/infrastructure/metrics/metrics.module.js';
import { BookingCards } from '../../booking/application/booking-cards.js';
import { AccountDirectory } from '../../identity/application/account-directory.js';
import { PushDevices } from '../../identity/application/push-devices.js';
import { ProviderDirectory } from '../../providers/application/provider-directory.js';
import { TeamRoster } from '../../providers/application/team-roster.js';
import type { BookingFacts } from '../domain/notification-rules.js';
import type { NotificationFacts, NotificationRow, NotificationSignal } from '../application/ports/notification.ports.js';
import type { PushAudience, PushMetrics, PushOutcome } from '../application/ports/push.ports.js';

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

  suspensionReason(orgId: string) {
    return this.providers.suspensionReason(orgId);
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

/** Who a push reaches: identity's devices, providers' teams and time zones, the gateway's presence. */
@Injectable()
export class PushAudienceAdapter implements PushAudience {
  constructor(
    private readonly devices: PushDevices,
    private readonly team: TeamRoster,
    private readonly providers: ProviderDirectory,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
    @Inject(PRESENCE) private readonly presence: Presence,
  ) {}

  async devicesOf(userIds: readonly string[]) {
    return (await this.devices.devicesOf(userIds)).map(({ userId, sessionId, token, staff }) => ({ userId, sessionId, token, staff }));
  }

  forget(tokens: readonly string[]) {
    return this.devices.forget(tokens);
  }

  managersOf(orgId: string) {
    return this.team.managerUserIds(orgId);
  }

  async teamOf(userId: string) {
    return (await this.memberships.findActive(userId))?.orgId ?? null;
  }

  connected(sessionIds: readonly string[]) {
    return this.presence.connected(sessionIds);
  }

  async timeZoneOf(orgId: string) {
    return (await this.providers.summariesOf([orgId])).get(orgId)?.timeZone ?? 'Asia/Jakarta';
  }
}

/** `sernus.push.sends` by outcome (sent, invalid_token, failed): the Push failures alert (> 5% over 30 minutes). */
@Injectable()
export class OtelPushMetrics implements PushMetrics {
  readonly #sends: Counter;

  constructor(@Inject(METER) meter: Meter) {
    this.#sends = meter.createCounter('sernus.push.sends', { description: 'Push messages handed to FCM, by outcome' });
  }

  record(outcome: PushOutcome, count: number) {
    this.#sends.add(count, { outcome });
  }
}
