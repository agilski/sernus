import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  BookingUpdatesPage,
  BookingUpdatesQuery,
  CustomerBookingCounts,
  CustomerBookingDetail,
  CustomerBookingPage,
  CustomerBookingsQuery,
  Id,
  OperatorJobCard,
  OperatorJobsQuery,
  ProviderBookingDetail,
  ProviderBookingPage,
  ProviderBookingsQuery,
} from '@sernus/contracts';
import { z } from 'zod';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberCan, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { BookingReads } from '../application/booking-reads.js';
import { BookingUpdates } from '../application/booking-updates.js';

const BAD_CURSOR = 'INVALID_CURSOR: the page link is not one this list made; load it again';
const FEED = 'Status changes after `after` (the last update id the app saw; a few may repeat, keep each id once), then `cursor` until `nextCursor` is null.';
const UNAVAILABLE = 'UPDATES_UNAVAILABLE (unknown, not theirs, or over a week old: reload the screens instead) or INVALID_CURSOR';

/** My Bookings and a booking's detail (C03, C04). */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class CustomerBookingReadsController {
  constructor(
    private readonly reads: BookingReads,
    private readonly feed: BookingUpdates,
  ) {}

  @ApiOperation({ summary: 'Catch up on my bookings’ status changes after a dropped socket (customers)', description: FEED })
  @Get('updates')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'Changes, oldest first', standardSchema: BookingUpdatesPage })
  @ApiResponse({ status: 422, description: UNAVAILABLE })
  updates(@CurrentUser() user: AuthUser, @Query({ schema: BookingUpdatesQuery }) query: BookingUpdatesQuery): Promise<BookingUpdatesPage> {
    return this.feed.forCustomer(user, query);
  }

  @ApiOperation({
    summary: 'My Bookings: Active, Payment due or Past, a page at a time (customers)',
    description: 'Active and Payment due are soonest first; Past (Completed and Cancelled) newest first, filtered. Pass the `nextCursor` back as `cursor` for the next page.',
  })
  @Get()
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'One page of cards; `nextCursor` is null on the last', standardSchema: CustomerBookingPage })
  @ApiResponse({ status: 422, description: BAD_CURSOR })
  list(@CurrentUser() user: AuthUser, @Query({ schema: CustomerBookingsQuery }) query: CustomerBookingsQuery): Promise<CustomerBookingPage> {
    return this.reads.customerList(user, query);
  }

  @ApiOperation({
    summary: 'My Bookings counts: each tab, and Past by filter (customers)',
    description: 'For the Past chips ("Completed · 3") and the Payment due dot (shown while `paymentDue` > 0). Past’s Cancelled includes expired quotes.',
  })
  @Get('counts')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'The counts', standardSchema: CustomerBookingCounts })
  counts(@CurrentUser() user: AuthUser): Promise<CustomerBookingCounts> {
    return this.reads.customerCounts(user);
  }

  @ApiOperation({ summary: 'A booking of mine with its steps, request and cancellation (customers)', description: 'Never shows the admin fee. The operator is named once Booked.' })
  @Get(':id')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'The booking', standardSchema: CustomerBookingDetail })
  @ApiResponse({ status: 404, description: 'No such booking of theirs' })
  detail(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string): Promise<CustomerBookingDetail> {
    return this.reads.customerDetail(user, id);
  }
}

/** The booking inbox and a booking's detail (P01): the Owner and Admins. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('provider/bookings')
export class ProviderBookingReadsController {
  constructor(
    private readonly reads: BookingReads,
    private readonly feed: BookingUpdates,
  ) {}

  @ApiOperation({
    summary: 'Catch up on status changes after a dropped socket (any team member)',
    description: `The Owner and Admins get the business's bookings; others their own jobs. ${FEED}`,
  })
  @Get('updates')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'Changes, oldest first', standardSchema: BookingUpdatesPage })
  @ApiResponse({ status: 422, description: UNAVAILABLE })
  updates(@CurrentMember() member: Member, @Query({ schema: BookingUpdatesQuery }) query: BookingUpdatesQuery): Promise<BookingUpdatesPage> {
    return this.feed.forMember(member, query);
  }

  @ApiOperation({
    summary: 'The booking inbox by tab, a page at a time (Owner or Admin)',
    description:
      'New: Pending, and Booked with a reschedule request waiting (its `reschedule` is set). Scheduled: the other Booked. Active: On the way and On progress. ' +
      'Payment: Finished. Past: Completed and Cancelled, newest first; the others soonest first.',
  })
  @Get()
  @MemberCan('read', 'Booking')
  @ApiResponse({ status: 200, description: 'One page of cards; `nextCursor` is null on the last', standardSchema: ProviderBookingPage })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin sees the inbox' })
  @ApiResponse({ status: 422, description: BAD_CURSOR })
  list(@CurrentMember() member: Member, @Query({ schema: ProviderBookingsQuery }) query: ProviderBookingsQuery): Promise<ProviderBookingPage> {
    return this.reads.providerList(member, query);
  }

  @ApiOperation({ summary: 'A booking: who did each step and when, and why it was cancelled (Owner or Admin)' })
  @Get(':id')
  @MemberCan('read', 'Booking')
  @ApiResponse({ status: 200, description: 'The booking, with the admin fee snapshot', standardSchema: ProviderBookingDetail })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  detail(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<ProviderBookingDetail> {
    return this.reads.providerDetail(member, id);
  }
}

/** My jobs (P02): whoever does jobs sees their own. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('provider/jobs')
export class MyJobsController {
  constructor(private readonly reads: BookingReads) {}

  @ApiOperation({
    summary: 'My jobs: Today, Upcoming or Done (any team member)',
    description:
      'Their own jobs. Today: On the way, On progress, and Booked on the business’s today (or earlier). Upcoming: Booked later, soonest first. ' +
      'Done: the last 30 days’ Finished, Completed and Cancelled, newest first, with how each ended.',
  })
  @Get()
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'Their jobs in the tab (not paged)', standardSchema: z.array(OperatorJobCard) })
  list(@CurrentMember() member: Member, @Query({ schema: OperatorJobsQuery }) query: OperatorJobsQuery): Promise<OperatorJobCard[]> {
    return this.reads.operatorJobs(member, query);
  }
}
