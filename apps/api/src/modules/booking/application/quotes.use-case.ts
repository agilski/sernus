import { Inject, Injectable } from '@nestjs/common';
import { assertCustomerNotBanned } from './customer-ban.js';
import { QUOTE_HORIZON_DAYS, quoteDeadline, type AcceptQuoteRequest, type AcceptedQuote, type QuoteTermsOptions, type SaveQuoteTermsRequest, type SendQuoteRequest, type SentQuote } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { addDays, localDate, utcAt } from '../../../shared/domain/zoned-time.js';
import { BookingStore } from './booking-store.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { depositView, quoteView } from './create-booking.use-case.js';
import { BOOKING_CUSTOMERS, BOOKING_PROVIDERS, BOOKING_SLOTS, BOOKING_TEAM_TIME, SAVED_TERMS, type BookingCustomers, type BookingProviders, type BookingSlots, type BookingTeamTime, type SavedTermsStore } from './ports/booking-sources.port.js';
import { assertNotSuspended } from './provider-suspension.js';
import { QUOTE_TERMS_TEMPLATES } from './quote-terms-templates.js';

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const isManager = (member: MemberContext) => member.role === 'owner' || member.role === 'admin';

/**
 * Send a quote, or a revision while Quote sent (P03, 12.2): the Owner or an Admin. The days are on
 * the provider's calendar, from today up to 180 days ahead; the booking takes the first day's start
 * to the last day's end. The expiry is no later than 6 hours before the first day's 00:00. The answer
 * lists the days nobody who takes jobs is free (it is still sent; accepting needs someone free).
 */
@Injectable()
export class SendQuoteUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(BOOKING_TEAM_TIME) private readonly teamTime: BookingTeamTime,
    @Inject(SAVED_TERMS) private readonly savedTerms: SavedTermsStore,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: MemberContext, bookingId: string, body: SendQuoteRequest): Promise<SentQuote> {
    const now = this.clock.now();
    const timeZone = (await this.providers.summariesOf([member.orgId])).get(member.orgId)?.timeZone ?? 'Asia/Jakarta';
    const today = localDate(now, timeZone);
    const first = body.schedule[0]!;
    const last = body.schedule.at(-1)!;
    if (first.date < today || last.date > addDays(today, QUOTE_HORIZON_DAYS)) throw new RuleViolationError('QUOTE_SCHEDULE_INVALID', 'Pick days from today up to 180 days ahead');
    const days = body.schedule.map((d) => ({ date: d.date, start: utcAt(d.date, minutes(d.start), timeZone), end: utcAt(d.date, minutes(d.end), timeZone) }));

    const booking = await this.uow.run(async () => {
      const b = await this.store.forChange(bookingId, member.orgId, body.version);
      await assertNotSuspended(this.providers, member.orgId);
      b.sendQuote({
        actor: { kind: 'member', userId: member.userId, orgId: member.orgId, role: member.role, assigned: false },
        now,
        quote: { lines: body.lines, schedule: body.schedule, deposit: body.deposit, terms: body.terms, expiresAt: new Date(body.expiresAt) },
        time: { startsAt: days[0]!.start, endsAt: days.at(-1)!.end },
        latestExpiry: quoteDeadline(utcAt(first.date, 0, timeZone)),
      });
      await this.store.save(b);
      if (body.saveTerms) await this.savedTerms.save(member.orgId, body.terms.body, member.userId, now);
      return b;
    });
    const b = booking.snapshot();
    const busyDates = await this.teamTime.busyDates(member.orgId, days);
    return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId: null, quote: quoteView(b)!, busyDates };
  }
}

/**
 * The customer accepts the latest revision and its terms (C06, 12.3). The quote's days are held
 * then, each at its times on the provider's calendar (refused with the days nobody is free:
 * `QUOTE_DAYS_TAKEN`); with a deposit it waits as Deposit due (24 hours, never past 6 hours before
 * the first day's 00:00), without one it is Booked. All in one unit of work.
 */
@Injectable()
export class AcceptQuoteUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BOOKING_CUSTOMERS) private readonly customers: BookingCustomers,
  ) {}

  async execute(user: AuthUser, bookingId: string, body: AcceptQuoteRequest): Promise<AcceptedQuote> {
    const now = this.clock.now();
    const booking = await this.uow.run(async () => {
      const b = await this.store.forCustomerChange(bookingId, user.userId, body.version);
      const { orgId, quote } = b.snapshot();
      await assertNotSuspended(this.providers, orgId);
      await assertCustomerNotBanned(this.customers, user.userId);
      const timeZone = (await this.providers.summariesOf([orgId])).get(orgId)?.timeZone ?? 'Asia/Jakarta';
      const first = quote?.schedule[0]?.date;
      b.acceptQuote({ actor: { kind: 'customer', userId: user.userId }, now, revision: body.revision, latestDeposit: quoteDeadline(utcAt(first ?? localDate(now, timeZone), 0, timeZone)) });
      const days = quote!.schedule.map((d) => ({ date: d.date, start: utcAt(d.date, minutes(d.start), timeZone), end: utcAt(d.date, minutes(d.end), timeZone) }));
      const held = await this.slots.holdDays(bookingId, orgId, days);
      if (held.result !== 'held') {
        const dates = held.result === 'taken' ? held.dates : days.map((d) => d.date);
        throw new RuleViolationError('QUOTE_DAYS_TAKEN', 'Nobody on the team is free on some of these days: ask the provider for new days', { dates });
      }
      await this.store.save(b);
      return b;
    });
    const b = booking.snapshot();
    return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId: null, deposit: depositView(b) };
  }
}

/** The terms picker (P03): Sernus templates and the business's saved text; the Owner and Admins only. */
@Injectable()
export class QuoteTermsUseCase {
  constructor(
    @Inject(SAVED_TERMS) private readonly savedTerms: SavedTermsStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async options(member: MemberContext): Promise<QuoteTermsOptions> {
    if (!isManager(member)) throw new ForbiddenError('Only the Owner or an Admin writes quotes');
    const saved = await this.savedTerms.get(member.orgId);
    return { templates: QUOTE_TERMS_TEMPLATES, saved: saved ? { body: saved.body, updatedAt: saved.updatedAt.toISOString() } : null };
  }

  async save(member: MemberContext, body: SaveQuoteTermsRequest): Promise<QuoteTermsOptions> {
    if (!isManager(member)) throw new ForbiddenError('Only the Owner or an Admin writes quotes');
    await this.savedTerms.save(member.orgId, body.body, member.userId, this.clock.now());
    return this.options(member);
  }
}
