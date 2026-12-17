import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CustomerNotificationPage,
  MarkNotificationsReadRequest,
  NotificationListQuery,
  NotificationPreferences,
  NotificationSummary,
  NotificationTab,
  ProviderNotificationPage,
  UpdateNotificationPreferencesRequest,
} from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { NotificationsUseCase, type Asker } from '../application/notifications.js';

const customer = (user: AuthUser): Asker => ({ kind: 'customer', userId: user.userId });
const reading = (member: Member) => ({ userId: member.userId, orgId: member.orgId, role: member.role });
const staff = (member: Member): Asker => ({ kind: 'staff', member: reading(member) });

/** C05: the customer's notifications. */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class CustomerNotificationsController {
  constructor(private readonly notifications: NotificationsUseCase) {}

  @ApiOperation({ summary: 'My notifications, newest first (customers)', description: 'One flat list, worded in my language. Page with `nextCursor`.' })
  @Get()
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'A page of notifications', standardSchema: CustomerNotificationPage })
  @ApiResponse({ status: 422, description: 'INVALID_CURSOR' })
  list(@CurrentUser() user: AuthUser, @Query({ schema: NotificationListQuery }) query: NotificationListQuery): Promise<CustomerNotificationPage> {
    return this.notifications.customerPage(user.userId, query);
  }

  @ApiOperation({ summary: 'My bell count and menu dots (customers)' })
  @Get('summary')
  @AccountKind('customer')
  @ApiResponse({ status: 200, description: 'Unread count and a dot per tab (bookings, chat)', standardSchema: NotificationSummary })
  summary(@CurrentUser() user: AuthUser): Promise<NotificationSummary> {
    return this.notifications.summary(customer(user));
  }

  @ApiOperation({ summary: 'Mark some or all of my notifications read (customers)' })
  @Post('read')
  @AccountKind('customer')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'The bell and dots after reading', standardSchema: NotificationSummary })
  read(@CurrentUser() user: AuthUser, @Body({ schema: MarkNotificationsReadRequest }) body: MarkNotificationsReadRequest): Promise<NotificationSummary> {
    return this.notifications.markRead(customer(user), body);
  }

  @ApiOperation({ summary: 'I opened a tab: clear its red dot (customers)' })
  @Post('tabs/:tab/seen')
  @AccountKind('customer')
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'The bell and dots now', standardSchema: NotificationSummary })
  @ApiResponse({ status: 422, description: 'UNKNOWN_TAB (a provider app tab)' })
  seen(@CurrentUser() user: AuthUser, @Param('tab', { schema: NotificationTab }) tab: NotificationTab): Promise<NotificationSummary> {
    return this.notifications.visitTab(customer(user), tab);
  }

  @ApiOperation({ summary: 'My push channels (customers and staff)', description: 'Bookings and quotes, payments, chat, team and news. News starts off. The in-app list always gets everything.' })
  @Get('preferences')
  @AccountKind('customer', 'staff')
  @ApiResponse({ status: 200, description: 'Each channel on or off', standardSchema: NotificationPreferences })
  preferences(@CurrentUser() user: AuthUser): Promise<NotificationPreferences> {
    return this.notifications.preferences(user.userId);
  }

  @ApiOperation({ summary: 'Switch push channels on or off (customers and staff)' })
  @Put('preferences')
  @AccountKind('customer', 'staff')
  @ApiResponse({ status: 200, description: 'Each channel on or off', standardSchema: NotificationPreferences })
  setPreferences(@CurrentUser() user: AuthUser, @Body({ schema: UpdateNotificationPreferencesRequest }) body: UpdateNotificationPreferencesRequest): Promise<NotificationPreferences> {
    return this.notifications.setPreferences(user.userId, body);
  }
}

/** P09: the provider app's notifications (opens on app start while anything needs action). */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('provider/notifications')
export class ProviderNotificationsController {
  constructor(private readonly notifications: NotificationsUseCase) {}

  @ApiOperation({
    summary: 'Needs action and Updates (staff)',
    description: 'Needs action: every open item, oldest first, on the first page only; empty = All caught up. Updates: newest first, paged with `nextCursor`.',
  })
  @Get()
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'Needs action and a page of Updates', standardSchema: ProviderNotificationPage })
  @ApiResponse({ status: 422, description: 'INVALID_CURSOR' })
  list(@CurrentMember() member: Member, @Query({ schema: NotificationListQuery }) query: NotificationListQuery): Promise<ProviderNotificationPage> {
    return this.notifications.providerPage(reading(member), query);
  }

  @ApiOperation({ summary: 'My bell count and menu dots (staff)', description: 'Bell: open Needs action plus unread Updates. Dots: bookings, jobs, quotes, chat, team.' })
  @Get('summary')
  @MemberRoute()
  @ApiResponse({ status: 200, description: 'Bell count and a dot per tab', standardSchema: NotificationSummary })
  summary(@CurrentMember() member: Member): Promise<NotificationSummary> {
    return this.notifications.summary(staff(member));
  }

  @ApiOperation({ summary: 'Mark some or all of my notifications read (staff)', description: 'Read is per person, also for lines the Owner and Admins share. Needs action stays until the work is done.' })
  @Post('read')
  @MemberRoute()
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'The bell and dots after reading', standardSchema: NotificationSummary })
  read(@CurrentMember() member: Member, @Body({ schema: MarkNotificationsReadRequest }) body: MarkNotificationsReadRequest): Promise<NotificationSummary> {
    return this.notifications.markRead(staff(member), body);
  }

  @ApiOperation({ summary: 'I opened a tab: clear its red dot (staff)' })
  @Post('tabs/:tab/seen')
  @MemberRoute()
  @HttpCode(200)
  @ApiResponse({ status: 200, description: 'The bell and dots now', standardSchema: NotificationSummary })
  @ApiResponse({ status: 422, description: 'UNKNOWN_TAB (a customer app tab)' })
  seen(@CurrentMember() member: Member, @Param('tab', { schema: NotificationTab }) tab: NotificationTab): Promise<NotificationSummary> {
    return this.notifications.visitTab(staff(member), tab);
  }
}
