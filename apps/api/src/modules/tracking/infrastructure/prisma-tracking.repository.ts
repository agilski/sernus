import { Injectable } from '@nestjs/common';
import type { BookingStatus } from '@sernus/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { StoredPoint, TrackingRepository, TrackingSession } from '../application/ports/tracking.ports.js';

type SessionRow = Prisma.TrackingSessionGetPayload<object>;
type PointRow = Prisma.TrackingPointGetPayload<object>;

const toSession = (r: SessionRow): TrackingSession => ({
  id: r.id,
  bookingId: r.bookingId,
  orgId: r.orgId,
  customerId: r.customerId,
  operatorMemberId: r.operatorMemberId,
  operatorUserId: r.operatorUserId,
  destination: { lat: r.destLat, lng: r.destLng },
  startedAt: r.startedAt,
  endedAt: r.endedAt,
  endedAs: r.endedAs as BookingStatus | null,
  lastPointAt: r.lastPointAt,
  lastReceivedAt: r.lastReceivedAt,
  travelledMeters: r.travelledMeters,
  pointCount: r.pointCount,
});

const toPoint = (r: PointRow): StoredPoint => ({ clientPointId: r.clientPointId, lat: r.lat, lng: r.lng, accuracy: r.accuracy, recordedAt: r.recordedAt });

/** The tracking schema. Writes join the caller's unit of work; points are stored with ON CONFLICT DO NOTHING. */
@Injectable()
export class PrismaTrackingRepository implements TrackingRepository {
  constructor(private readonly tx: PrismaTransactions) {}

  async open(s: TrackingSession) {
    await this.tx.client.trackingSession.create({
      data: {
        id: s.id,
        bookingId: s.bookingId,
        orgId: s.orgId,
        customerId: s.customerId,
        operatorMemberId: s.operatorMemberId,
        operatorUserId: s.operatorUserId,
        destLat: s.destination.lat,
        destLng: s.destination.lng,
        startedAt: s.startedAt,
        lastPointAt: s.lastPointAt,
        lastReceivedAt: s.lastReceivedAt,
      },
    });
  }

  async get(id: string) {
    const row = await this.tx.client.trackingSession.findUnique({ where: { id } });
    return row ? toSession(row) : null;
  }

  async sessionOf(bookingId: string) {
    const row = await this.tx.client.trackingSession.findFirst({ where: { bookingId }, orderBy: { startedAt: 'desc' } });
    return row ? toSession(row) : null;
  }

  async addPoints(sessionId: string, points: readonly StoredPoint[], receivedAt: Date) {
    const { count } = await this.tx.client.trackingPoint.createMany({
      data: points.map((p) => ({ sessionId, clientPointId: p.clientPointId, lat: p.lat, lng: p.lng, accuracy: p.accuracy, recordedAt: p.recordedAt, receivedAt })),
      skipDuplicates: true,
    });
    return count;
  }

  async touch(sessionId: string, lastPointAt: Date, receivedAt: Date) {
    await this.tx.client.$executeRaw`
      UPDATE tracking.sessions
      SET last_point_at = GREATEST(COALESCE(last_point_at, ${lastPointAt}), ${lastPointAt}), last_received_at = ${receivedAt}
      WHERE id = ${sessionId}::uuid`;
  }

  async pointsOf(sessionId: string) {
    return (await this.tx.client.trackingPoint.findMany({ where: { sessionId }, orderBy: [{ recordedAt: 'asc' }, { clientPointId: 'asc' }] })).map(toPoint);
  }

  async lastPoint(sessionId: string) {
    const row = await this.tx.client.trackingPoint.findFirst({ where: { sessionId }, orderBy: [{ recordedAt: 'desc' }, { clientPointId: 'desc' }] });
    return row ? toPoint(row) : null;
  }

  async end(sessionId: string, at: Date, endedAs: BookingStatus, summary: { travelledMeters: number; pointCount: number }) {
    const { count } = await this.tx.client.trackingSession.updateMany({ where: { id: sessionId, endedAt: null }, data: { endedAt: at, endedAs, ...summary } });
    return count === 1;
  }

  async deletePointsBefore(cutoff: Date) {
    return (await this.tx.client.trackingPoint.deleteMany({ where: { recordedAt: { lt: cutoff } } })).count;
  }

  async silentSessions(cutoff: Date) {
    return this.tx.client.trackingSession.count({ where: { endedAt: null, OR: [{ lastReceivedAt: { lt: cutoff } }, { lastReceivedAt: null, startedAt: { lt: cutoff } }] } });
  }
}
