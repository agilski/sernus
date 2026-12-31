import type { BookingChange, BookingStatus, CustomerNotThereRequest } from '@sernus/contracts';
import type { MemberContext } from '../../src/shared/application/access/provider-policy.js';
import { UnauthorizedError } from '../../src/shared/domain/index.js';
import type {
  LatestPositions,
  StoredPoint,
  TrackingBookings,
  TrackingClaims,
  TrackingRepository,
  TrackingSession,
  TrackingSignals,
  TrackingTokens,
  TripRunningLate,
} from '../../src/modules/tracking/application/ports/tracking.ports.js';

export class InMemoryTracking implements TrackingRepository {
  sessions = new Map<string, TrackingSession>();
  points = new Map<string, StoredPoint[]>();

  async open(session: TrackingSession) {
    if ([...this.sessions.values()].some((s) => s.bookingId === session.bookingId && s.endedAt === null)) throw new Error('one open session per booking');
    this.sessions.set(session.id, { ...session });
  }
  async get(id: string) {
    const s = this.sessions.get(id);
    return s ? { ...s } : null;
  }
  async sessionOf(bookingId: string) {
    const all = [...this.sessions.values()].filter((s) => s.bookingId === bookingId);
    const s = all.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())[0];
    return s ? { ...s } : null;
  }
  async addPoints(sessionId: string, points: readonly StoredPoint[], _receivedAt: Date) {
    const list = this.points.get(sessionId) ?? [];
    let added = 0;
    for (const p of points) {
      if (list.some((x) => x.clientPointId === p.clientPointId)) continue;
      list.push({ ...p });
      added += 1;
    }
    this.points.set(sessionId, list);
    return added;
  }
  async touch(id: string, lastPointAt: Date, receivedAt: Date) {
    const s = this.sessions.get(id)!;
    if (!s.lastPointAt || lastPointAt > s.lastPointAt) s.lastPointAt = lastPointAt;
    s.lastReceivedAt = receivedAt;
  }
  async pointsOf(id: string) {
    return [...(this.points.get(id) ?? [])].sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  }
  async lastPoint(id: string) {
    return (await this.pointsOf(id)).at(-1) ?? null;
  }
  async end(id: string, at: Date, endedAs: BookingStatus, summary: { travelledMeters: number; pointCount: number }) {
    const s = this.sessions.get(id)!;
    if (s.endedAt) return false;
    Object.assign(s, { endedAt: at, endedAs, ...summary });
    return true;
  }
  async deletePointsBefore(cutoff: Date) {
    let n = 0;
    for (const [id, list] of this.points) {
      const kept = list.filter((p) => p.recordedAt >= cutoff);
      n += list.length - kept.length;
      this.points.set(id, kept);
    }
    return n;
  }
  async silentSessions(cutoff: Date) {
    return [...this.sessions.values()].filter((s) => s.endedAt === null && (s.lastReceivedAt ?? s.startedAt) < cutoff).length;
  }
  async markArrived(id: string, at: Date) {
    const s = this.sessions.get(id)!;
    if (!s.arrivedAt || at < s.arrivedAt) s.arrivedAt = at;
  }
  async dueLate(now: Date) {
    return [...this.sessions.values()].filter((s) => s.endedAt === null && s.lateNotifiedAt === null && s.arrivedAt === null && s.lateAt <= now).map((s) => ({ ...s }));
  }
  async arrivalsOf(orgId: string) {
    const reached = [...this.sessions.values()].filter((s) => s.orgId === orgId && s.endedAs === 'on_progress');
    return { trips: reached.length, onTime: reached.filter((s) => s.lateNotifiedAt === null).length };
  }
  lateEvents: TripRunningLate[] = [];
  async markLate(id: string, at: Date, event: TripRunningLate) {
    const s = this.sessions.get(id)!;
    if (s.endedAt || s.lateNotifiedAt || s.arrivedAt) return false;
    s.lateNotifiedAt = at;
    this.lateEvents.push(event);
    return true;
  }
}

export class FakeLatestPositions implements LatestPositions {
  kept = new Map<string, StoredPoint>();
  async offer(bookingId: string, point: StoredPoint) {
    const now = this.kept.get(bookingId);
    if (now && now.recordedAt >= point.recordedAt) return false;
    this.kept.set(bookingId, point);
    return true;
  }
  async get(bookingId: string) {
    return this.kept.get(bookingId) ?? null;
  }
  async clear(bookingId: string) {
    this.kept.delete(bookingId);
  }
}

/** Tokens are readable strings: `tracking|session|booking|user`. */
export class FakeTrackingTokens implements TrackingTokens {
  constructor(private readonly now: () => Date) {}
  async issue({ sessionId, bookingId, userId }: TrackingClaims) {
    return { token: `tracking|${sessionId}|${bookingId}|${userId}`, expiresAt: new Date(this.now().getTime() + 2 * 3_600_000) };
  }
  async verify(token: string) {
    const [kind, sessionId, bookingId, userId] = token.split('|');
    if (kind !== 'tracking' || !sessionId || !bookingId || !userId) throw new UnauthorizedError('UNAUTHENTICATED', 'Log in');
    return { sessionId, bookingId, userId };
  }
}

type Open = Parameters<TrackingBookings['startTrip']>[3];

/** The booking side, set directly: what start does, each booking's status, who may watch. */
export class FakeTrackingBookings implements TrackingBookings {
  statuses = new Map<string, BookingStatus>();
  watchers = new Set<string>();
  trip = { orgId: '', customerId: '', operatorMemberId: '', destination: { lat: 0, lng: 0 }, startsAt: new Date(0) };
  notThere: { bookingId: string; body: CustomerNotThereRequest; arrivedAt: Date | null }[] = [];
  refuse: Error | null = null;
  /** `${orgId}:${userId}` → active member id; the trip's operator is added on start. */
  members = new Map<string, string>();
  started: { member: MemberContext; bookingId: string; version: number }[] = [];

  async startTrip(member: MemberContext, bookingId: string, version: number, open: Open): Promise<BookingChange> {
    if (this.refuse) throw this.refuse;
    this.started.push({ member, bookingId, version });
    this.members.set(`${member.orgId}:${member.userId}`, this.trip.operatorMemberId);
    await open({ bookingId, operatorUserId: member.userId, ...this.trip });
    this.statuses.set(bookingId, 'on_the_way');
    return { id: bookingId, status: 'on_the_way', version: version + 1, operatorMemberId: this.trip.operatorMemberId };
  }
  async customerNotThere(_member: MemberContext, bookingId: string, body: CustomerNotThereRequest, arrivedAt: Date | null): Promise<BookingChange> {
    this.notThere.push({ bookingId, body, arrivedAt });
    return { id: bookingId, status: 'cancelled', version: body.version + 1, operatorMemberId: null };
  }
  async memberIdOf(orgId: string, userId: string) {
    return this.members.get(`${orgId}:${userId}`) ?? null;
  }
  async statusOf(bookingId: string) {
    return this.statuses.get(bookingId) ?? null;
  }
  async canWatch(viewer: { user: { userId: string } }, bookingId: string) {
    return this.watchers.has(`${viewer.user.userId}:${bookingId}`);
  }
}

export class FakeTrackingSignals implements TrackingSignals {
  gaps: { sessionId: string; bookingId: string; seconds: number }[] = [];
  gap(session: { id: string; bookingId: string }, seconds: number) {
    this.gaps.push({ sessionId: session.id, bookingId: session.bookingId, seconds });
  }
  lates: string[] = [];
  late(session: { id: string }) {
    this.lates.push(session.id);
  }
}
