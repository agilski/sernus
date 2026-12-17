import { Inject, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, WebSocketServer, type OnGatewayConnection, type OnGatewayDisconnect, type OnGatewayInit } from '@nestjs/websockets';
import { BookingSubscribeRequest, rooms, SocketCommand, type SocketAck } from '@sernus/contracts';
import type { Server, Socket } from 'socket.io';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { PRESENCE, type Presence } from '../../../shared/application/presence.port.js';
import { DomainError } from '../../../shared/domain/errors.js';
import { BookingLive, type Viewer } from '../../booking/application/booking-live.js';
import { AuthenticateUseCase } from '../../identity/application/authenticate.use-case.js';
import { SessionStatus } from '../../identity/application/session-status.js';

/** How often each instance re-checks its sockets: sessions past expiry, team changes, jobs moved away. */
export const SOCKET_SWEEP_MS = 60_000;
const BEARER = /^Bearer ([^\s]+)$/;

const refused = (code: string) => Object.assign(new Error(code), { data: { code } });
const isRefusal = (e: unknown): e is Error => e instanceof Error && 'data' in e;
const ok: SocketAck = { ok: true };
const failed = (code: string): SocketAck => ({ ok: false, error: { code } });
const viewerOf = (socket: Socket) => socket.data as Viewer;
const isManager = (v: Viewer) => v.member?.role === 'owner' || v.member?.role === 'admin';
const bookingRooms = (socket: Socket) => [...socket.rooms].filter((r) => r.startsWith('booking:'));

/**
 * The apps' socket (roadmap 7.1), on the API's HTTP port at /socket.io. A connection logs in with the
 * access token (`auth.token`, or an `Authorization: Bearer` header) and its session, like every HTTP
 * request; Sernus admin accounts have no socket. Each socket joins `user:{id}` and `session:{id}`, the
 * Owner and Admins also `org:{id}`, and a booking's room on `booking.subscribe` after an access check.
 * Ending a session drops its sockets at once (identity's session repository); every minute each
 * instance re-checks its sockets against sessions, memberships and jobs, and keeps them marked
 * connected in presence (no push to a connected app, 10.2).
 */
// CORS comes from RedisIoAdapter (the HTTP origins).
@WebSocketGateway()
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
  @WebSocketServer() server!: Server;
  readonly #logger = new Logger(RealtimeGateway.name);
  #sweep?: NodeJS.Timeout;

  constructor(
    private readonly authenticate: AuthenticateUseCase,
    private readonly sessions: SessionStatus,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
    private readonly bookings: BookingLive,
    @Inject(PRESENCE) private readonly presence: Presence,
  ) {}

  afterInit(server: Server): void {
    server.use((socket, next) => {
      this.admit(socket).then(
        () => next(),
        (e: unknown) => next(e instanceof DomainError ? refused(e.code) : isRefusal(e) ? e : refused('UNAUTHENTICATED')),
      );
    });
    this.#sweep = setInterval(() => void this.sweep().catch((e: unknown) => this.#logger.error({ event: 'socket.sweep_failed', err: e })), SOCKET_SWEEP_MS);
    this.#sweep.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.#sweep);
  }

  async handleConnection(socket: Socket): Promise<void> {
    const v = viewerOf(socket);
    await socket.join([rooms.user(v.user.userId), rooms.session(v.user.sessionId), ...(v.member && isManager(v) ? [rooms.org(v.member.orgId)] : [])]);
    // A connected app gets no push (10.2); a failed write only means a push it didn't need.
    await this.presence.online(v.user.sessionId, socket.id).catch((e: unknown) => this.#logger.warn({ event: 'socket.presence_failed', err: e }));
  }

  async handleDisconnect(socket: Socket): Promise<void> {
    const v = socket.data as Viewer | undefined;
    if (v?.user) await this.presence.offline(v.user.sessionId, socket.id).catch((e: unknown) => this.#logger.warn({ event: 'socket.presence_failed', err: e }));
  }

  @SubscribeMessage(SocketCommand.SubscribeBooking)
  async subscribe(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown): Promise<SocketAck> {
    const parsed = BookingSubscribeRequest.safeParse(body);
    if (!parsed.success) return failed('VALIDATION_FAILED');
    // Another account's booking and a missing one answer the same, so ids reveal nothing.
    if (!(await this.bookings.canWatch(viewerOf(socket), parsed.data.bookingId))) return failed('NOT_FOUND');
    await socket.join(rooms.booking(parsed.data.bookingId));
    return ok;
  }

  @SubscribeMessage(SocketCommand.UnsubscribeBooking)
  async unsubscribe(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown): Promise<SocketAck> {
    const parsed = BookingSubscribeRequest.safeParse(body);
    if (!parsed.success) return failed('VALIDATION_FAILED');
    await socket.leave(rooms.booking(parsed.data.bookingId));
    return ok;
  }

  /**
   * Drops this instance's sockets whose session ended or expired, or whose team membership changed
   * (they connect again with the right rooms); leaves booking rooms the viewer may no longer follow.
   */
  async sweep(): Promise<void> {
    const sockets = await this.server.local.fetchSockets();
    if (sockets.length === 0) return;
    await this.presence.refresh(sockets.map((s) => ({ sessionId: viewerOf(s as unknown as Socket).user.sessionId, socketId: s.id })));
    const active = await this.sessions.activeOf(sockets.map((s) => viewerOf(s as unknown as Socket).user.sessionId));
    for (const s of sockets) {
      const socket = s as unknown as Socket;
      const v = viewerOf(socket);
      if (!active.has(v.user.sessionId)) {
        socket.disconnect(true);
        continue;
      }
      if (v.user.kind === 'staff') {
        const now = await this.memberships.findActive(v.user.userId);
        if (now?.orgId !== v.member?.orgId || now?.role !== v.member?.role) {
          socket.disconnect(true);
          continue;
        }
      }
      for (const room of bookingRooms(socket)) {
        if (!(await this.bookings.canWatch(v, room.slice('booking:'.length)))) await socket.leave(room);
      }
    }
  }

  private async admit(socket: Socket): Promise<void> {
    const auth = socket.handshake.auth as { token?: unknown } | undefined;
    const token = typeof auth?.token === 'string' ? auth.token : BEARER.exec(socket.handshake.headers.authorization ?? '')?.[1];
    if (!token) throw refused('UNAUTHENTICATED');
    const user = await this.authenticate.execute(token);
    if (user.kind !== 'customer' && user.kind !== 'staff') throw refused('FORBIDDEN');
    const membership = user.kind === 'staff' ? await this.memberships.findActive(user.userId) : null;
    const viewer: Viewer = { user, member: membership ? { userId: user.userId, orgId: membership.orgId, role: membership.role } : null };
    socket.data = viewer;
  }
}
