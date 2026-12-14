import { Body, Controller, createParamDecorator, Get, HttpCode, Inject, Injectable, Param, Post, UseGuards, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { BookingChange, CustomerNotThereRequest, Id, PostLocationPointsRequest, PostLocationPointsResult, StartTripRequest, StartTripResult, TrackingToken, TrackingView } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import { AccountKind, CurrentUser, Public } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { TRACKING_TOKENS, type TrackingClaims, type TrackingTokens } from '../application/ports/tracking.ports.js';
import { Trips } from '../application/trips.js';

const CHANGED = 'Changed meanwhile (details.changedBy.name when known); reload';

/** Checks the `Authorization: Bearer` tracking token and puts its claims on the request. */
@Injectable()
export class TrackingTokenGuard implements CanActivate {
  constructor(@Inject(TRACKING_TOKENS) private readonly tokens: TrackingTokens) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; tracking?: TrackingClaims }>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedError('UNAUTHENTICATED', 'Send the tracking token');
    req.tracking = await this.tokens.verify(token);
    return true;
  }
}

const CurrentTrip = createParamDecorator((_: unknown, ctx: ExecutionContext): TrackingClaims => ctx.switchToHttp().getRequest<{ tracking: TrackingClaims }>().tracking);

/** The operator's side of the trip (P02): On the way, a fresh tracking token, and the points. */
@ApiTags('tracking')
@Controller()
export class TrackingController {
  constructor(private readonly trips: Trips) {}

  @ApiOperation({
    summary: 'On the way: start the trip with a first location point (the assigned member)',
    description: 'Booked → On the way from 2 hours before the start. Answers with a token that can only post this trip’s points.',
  })
  @ApiBearerAuth()
  @Post('provider/jobs/:id/start-trip')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'On the way; the customer sees the position', standardSchema: StartTripResult })
  @ApiResponse({ status: 403, description: 'Only the member assigned to the job starts the trip' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'TRIP_TOO_EARLY (details.opensAt), INVALID_POINT (not from the last few minutes), INVALID_TRANSITION (details.status)' })
  start(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: StartTripRequest }) body: StartTripRequest): Promise<StartTripResult> {
    return this.trips.start(member, id, body);
  }

  @ApiOperation({
    summary: 'Customer not there: cancel after waiting at the address (the member on the job)',
    description:
      'On the way → Cancelled (no-show), from 30 minutes after the later of arriving (the first location point within 100 m of the pin) and the start. ' +
      '`mediaId`: a photo taken at the address, uploaded as `work_evidence`. The trip ends; no charge in the app.',
  })
  @ApiBearerAuth()
  @Post('provider/jobs/:id/customer-not-there')
  @MemberRoute()
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Cancelled', standardSchema: BookingChange })
  @ApiResponse({ status: 403, description: 'Only the member assigned to the job' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'NOT_ARRIVED, NO_SHOW_TOO_EARLY (details.opensAt), INVALID_PHOTO, INVALID_TRANSITION (details.status)' })
  customerNotThere(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: CustomerNotThereRequest }) body: CustomerNotThereRequest): Promise<BookingChange> {
    return this.trips.customerNotThere(member, id, body);
  }

  @ApiOperation({ summary: 'A new tracking token while On the way (the member on the trip)', description: 'Tokens last 2 hours; ask before `expiresAt`.' })
  @ApiBearerAuth()
  @Post('provider/jobs/:id/tracking-token')
  @MemberRoute()
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'A fresh token for the same trip', standardSchema: TrackingToken })
  @ApiResponse({ status: 404, description: 'No trip of yours for this booking' })
  @ApiResponse({ status: 422, description: 'TRACKING_ENDED: the booking left On the way' })
  renew(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<TrackingToken> {
    return this.trips.renewToken(member, id);
  }

  @ApiOperation({
    summary: 'Location points of the trip, in batches (tracking token)',
    description: 'Authorization: Bearer <tracking token>. Up to 200 points; a point sent again (same clientPointId) is stored once, so retry freely.',
  })
  @ApiBearerAuth()
  @Post('tracking/:bookingId/points')
  @Public()
  @UseGuards(TrackingTokenGuard)
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'Stored; `rejected` points were timed outside the trip (don’t resend)', standardSchema: PostLocationPointsResult })
  @ApiResponse({ status: 401, description: 'UNAUTHENTICATED or TRACKING_TOKEN_EXPIRED (ask for a new token)' })
  @ApiResponse({ status: 403, description: 'The token is for another trip' })
  @ApiResponse({ status: 422, description: 'TRACKING_ENDED: stop sending' })
  points(@CurrentTrip() trip: TrackingClaims, @Param('bookingId', { schema: Id }) bookingId: string, @Body({ schema: PostLocationPointsRequest }) body: PostLocationPointsRequest): Promise<PostLocationPointsResult> {
    return this.trips.record(trip, bookingId, body);
  }

  @ApiOperation({ summary: 'The trip of my booking: last point, distance and ETA (customers)', description: '`stale` when no point came for 2 minutes ("Location unavailable"). Live updates come on `booking:{id}`.' })
  @ApiBearerAuth()
  @Get('bookings/:id/tracking')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'The trip', standardSchema: TrackingView })
  @ApiResponse({ status: 404, description: 'No such booking, or no trip yet' })
  customerView(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<TrackingView> {
    return this.trips.view({ user, member: null }, id);
  }

  @ApiOperation({ summary: 'A booking’s trip (Owner, Admins, or the member on the job)' })
  @ApiBearerAuth()
  @Get('provider/bookings/:id/tracking')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'The trip', standardSchema: TrackingView })
  @ApiResponse({ status: 404, description: 'No such booking in this business, or no trip yet' })
  providerView(@CurrentUser() user: AuthUser, @CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<TrackingView> {
    return this.trips.view({ user, member: { userId: member.userId, orgId: member.orgId, role: member.role } }, id);
  }
}
