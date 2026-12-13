import { Inject, Injectable } from '@nestjs/common';
import { Id, type BookingUpdate, type BookingUpdatesPage, type BookingUpdatesQuery } from '@sernus/contracts';
import { BOOKING_OPERATORS, type BookingOperators } from '../../../shared/application/access/booking-operators.port.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { BOOKING_REPOSITORY, type BookingChangeRow, type BookingChangesQuery, type BookingRepository } from './ports/booking.repository.js';
import { BOOKING_TEAM, type BookingTeam } from './ports/booking-sources.port.js';

/** The feed looks this far back from the last change seen: a change saved a moment late still shows (it may come twice). */
export const UPDATES_LOOKBACK_MS = 10_000;
/** Older than this, the app reloads its screens instead. */
export const UPDATES_MAX_AGE_MS = 7 * 86_400_000;
const NIL = '00000000-0000-0000-0000-000000000000';

type Scope = Pick<BookingChangesQuery, 'customerId' | 'orgId' | 'bookingIds'>;
type Seen = { bookingId: string; customerId: string; orgId: string };

const unavailable = () => new RuleViolationError('UPDATES_UNAVAILABLE', 'Too long ago to catch up; reload instead');
const badCursor = () => new RuleViolationError('INVALID_CURSOR', 'This page link is not valid; load the updates again');

const encodeCursor = (r: { at: Date; id: string }) => Buffer.from(`${r.at.toISOString()}|${r.id}`).toString('base64url');
const decodeCursor = (cursor: string) => {
  const [iso, id, ...rest] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const at = new Date(iso ?? '');
  if (rest.length > 0 || Number.isNaN(at.getTime()) || at.toISOString() !== iso || !Id.safeParse(id).success) throw badCursor();
  return { at, id: id! };
};

const view = (r: BookingChangeRow): BookingUpdate => ({ id: r.id, bookingId: r.bookingId, from: r.from, to: r.to, at: r.at.toISOString() });

/**
 * Catching up after a dropped socket (roadmap 7.1): the status changes the caller may see, after the
 * last one the app saw. Customers see their bookings; the Owner and Admins the business's; anyone
 * else in the team the jobs they have or had (dispatch's assignments).
 */
@Injectable()
export class BookingUpdates {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_TEAM) private readonly team: BookingTeam,
    @Inject(BOOKING_OPERATORS) private readonly operators: BookingOperators,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  forCustomer(user: AuthUser, q: BookingUpdatesQuery): Promise<BookingUpdatesPage> {
    return this.page(q, async () => ({ scope: { customerId: user.userId }, sees: (c: Seen) => c.customerId === user.userId }));
  }

  forMember(member: MemberContext, q: BookingUpdatesQuery): Promise<BookingUpdatesPage> {
    return this.page(q, async (since) => {
      if (member.role === 'owner' || member.role === 'admin') return { scope: { orgId: member.orgId }, sees: (c: Seen) => c.orgId === member.orgId };
      const memberId = await this.team.memberIdOf(member.orgId, member.userId);
      const jobs = memberId ? await this.operators.jobsOf(member.orgId, memberId, since) : [];
      return { scope: { orgId: member.orgId, bookingIds: jobs }, sees: (c: Seen) => c.orgId === member.orgId && jobs.includes(c.bookingId) };
    });
  }

  private async page(q: BookingUpdatesQuery, scopeOf: (since: Date) => Promise<{ scope: Scope; sees: (c: Seen) => boolean }>): Promise<BookingUpdatesPage> {
    const oldest = new Date(this.clock.now().getTime() - UPDATES_MAX_AGE_MS);
    let after: { at: Date; id: string };
    let seen: Seen | null = null;
    if (q.cursor !== undefined) {
      after = decodeCursor(q.cursor);
      if (after.at < oldest) throw unavailable();
    } else {
      const change = await this.bookings.changeOf(q.after!);
      if (!change || change.at < oldest) throw unavailable();
      seen = change;
      after = { at: new Date(change.at.getTime() - UPDATES_LOOKBACK_MS), id: NIL };
    }
    const { scope, sees } = await scopeOf(after.at);
    // A change the caller can't see tells them nothing, not even that it exists.
    if (seen && !sees(seen)) throw unavailable();
    // The change the app named is left out (it has it); fetch one more to make up for it.
    const found = (await this.bookings.changesAfter({ ...scope, after, limit: q.limit + 2 })).filter((r) => r.id !== q.after).slice(0, q.limit + 1);
    const rows = found.slice(0, q.limit);
    return { items: rows.map(view), nextCursor: found.length > q.limit ? encodeCursor(rows.at(-1)!) : null };
  }
}
