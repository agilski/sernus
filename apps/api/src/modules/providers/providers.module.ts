import { AvailabilityService } from '../scheduling/application/availability.service.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { ScheduleSource } from './infrastructure/schedule-source.js';
import { CancelDaysOffUseCase, DecideDaysOffUseCase, ListDaysOffUseCase, RequestDaysOffUseCase, TeamScheduleUseCase } from './application/days-off.use-case.js';
import { DAY_OFF_REPOSITORY } from './application/ports/day-off.repository.js';
import { MEMBER_JOBS } from './application/ports/member-jobs.port.js';
import { HELD_BOOKINGS } from './application/ports/held-bookings.port.js';
import { ProviderDirectory } from './application/provider-directory.js';
import { ProviderPaymentDetails } from './application/payment-details.js';
import { TeamRoster } from './application/team-roster.js';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaDayOffRepository } from './infrastructure/prisma-day-off.repository.js';
import { DaysOffController, TeamScheduleController } from './presentation/days-off.controller.js';
import { Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.js';
import { APP_GUARD } from '@nestjs/core';
import type { Redis } from 'ioredis';
import { CLOCK, systemClock, type Clock } from '../../shared/application/clock.js';
import { REDIS } from '../../shared/infrastructure/redis/redis.module.js';
import { MembershipRegistry } from '../../shared/infrastructure/access/membership-registry.js';
import { HousekeepingTasks } from '../../shared/infrastructure/housekeeping/housekeeping-tasks.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ProviderBookingGate } from './application/provider-booking-gate.js';
import { ProviderBookingsPause } from './application/provider-bookings-pause.js';
import { BOOKINGS_PAUSE_STORE } from './application/ports/bookings-pause.port.js';
import { PrismaBookingsPauseStore } from './infrastructure/prisma-bookings-pause.store.js';
import { MediaModule } from '../media/media.module.js';
import { GetBusinessUseCase, GetSetupChecklistUseCase, StartBusinessUseCase } from './application/business.use-case.js';
import { OrgSetupFacts } from './application/org-setup-facts.js';
import { GetOwnerIdUseCase, SetOwnerIdUseCase } from './application/owner-id.use-case.js';
import {
  AddBankAccountUseCase,
  ListPaymentMethodsUseCase,
  MakeMainAccountUseCase,
  RemovePaymentMethodUseCase,
  SetQrisUseCase,
} from './application/payment-methods.use-case.js';
import { AVAILABILITY } from './application/ports/availability.port.js';
import { CATALOG } from './application/ports/catalog.port.js';
import { CLOSED_DATES_REPOSITORY } from './application/ports/closed-dates.repository.js';
import { PROVIDER_MEDIA } from './application/ports/provider-media.port.js';
import { PROVIDER_ORG_REPOSITORY } from './application/ports/provider-org.repository.js';
import { REVIEW_HISTORY } from './application/ports/review-history.port.js';
import { ACCOUNT_NAMES } from './application/ports/account-names.port.js';
import { INVITE_CODES } from './application/ports/invite-codes.port.js';
import { INVITE_GUESS_BUDGET } from './application/ports/invite-guess-budget.port.js';
import { INVITE_REPOSITORY } from './application/ports/invite.repository.js';
import { TEAM_REPOSITORY } from './application/ports/team.repository.js';
import {
  ChangeRoleUseCase,
  SetTakesJobsUseCase,
  CreateInviteUseCase,
  JoinTeamUseCase,
  ListInvitesUseCase,
  ListTeamUseCase,
  MemberActivityUseCase,
  RecordJobActivityUseCase,
  RecordJobStepUseCase,
  PreviewInviteUseCase,
  RemoveMemberUseCase,
  ResendInviteUseCase,
  RevokeInviteUseCase,
} from './application/team.use-case.js';
import { SETUP_FACTS } from './application/ports/setup-facts.port.js';
import {
  ApproveProviderUseCase,
  ForgetOwnerIdsUseCase,
  GetProviderReviewUseCase,
  ListProvidersUseCase,
  RejectProviderUseCase,
  ReopenProviderUseCase,
  SuspendProviderUseCase,
  ReinstateProviderUseCase,
  RequestChangesUseCase,
  SubmitForReviewUseCase,
} from './application/review.use-case.js';
import {
  ApprovePaymentMethodUseCase,
  ForgetPaymentRejectionsUseCase,
  RecentPaymentRejectionsUseCase,
  RejectPaymentMethodUseCase,
} from './application/payment-review.js';
import {
  AddClosedDateUseCase,
  GetProfileUseCase,
  RemoveClosedDateUseCase,
  SetLinksUseCase,
  SetLocationUseCase,
  SetPhotosUseCase,
  SetWorkingHoursUseCase,
  UpdateBasicsUseCase,
} from './application/setup.use-case.js';
import { AccountNamesAdapter, CatalogAdapter, CustomersAdapter, MediaAdapter } from './infrastructure/adapters.js';
import { PrismaProviderSearch } from './infrastructure/prisma-provider-search.js';
import { DiscoveryController } from './presentation/discovery.controller.js';
import {
  GetAvailabilityUseCase,
  GetPublicProfileUseCase,
  ListSavedProvidersUseCase,
  SaveProviderUseCase,
  SearchProvidersUseCase,
  SuggestProvidersUseCase,
} from './application/discovery.use-case.js';
import { CUSTOMERS } from './application/ports/customers.port.js';
import { PROVIDER_SEARCH } from './application/ports/provider-search.port.js';
import { CryptoInviteCodes } from './infrastructure/crypto-invite-codes.js';
import { RedisInviteGuessBudget } from './infrastructure/redis-invite-guess-budget.js';
import { PrismaInviteRepository, PrismaTeamRepository } from './infrastructure/prisma-team.repository.js';
import { ListingOwnerSource } from './infrastructure/listing-owner-source.js';
import { CatalogUserSource } from './infrastructure/catalog-user-source.js';
import { PrismaClosedDatesRepository } from './infrastructure/prisma-closed-dates.repository.js';
import { PrismaMembershipLookup, PrismaProviderOrgRepository, PrismaReviewHistory } from './infrastructure/prisma-provider-org.repository.js';
import { ProviderMediaRule } from './infrastructure/provider-media-rule.js';
import { AdminProvidersController } from './presentation/admin-providers.controller.js';
import { AdminCategorySuggestionsController } from './presentation/admin-category-suggestions.controller.js';
import { CategorySuggestionsUseCase } from './application/category-suggestions.js';
import { BusinessController } from './presentation/business.controller.js';
import { MemberGuard } from './presentation/member.guard.js';
import { OwnerIdController, PaymentMethodsController, BusinessProfileController } from './presentation/setup.controller.js';
import { InvitesController, TeamController } from './presentation/team.controller.js';

/**
 * Providers bounded context.
 * Owns: provider businesses (provider_orgs) and their members (provider_members, one active team
 *   per staff account); setup data: served areas, photos, working hours, closed dates, payment
 *   methods (bank accounts, one main; one QRIS; once live a new one is `pending` until Sernus
 *   approves it, 13.3) and recent rejections (payment_method_rejections, 30 days), the Owner's KTP (owner_ids); the review history
 *   (provider_reviews, append-only); invites (code sealed and hashed, never stored readable) and
 *   each member's activity log (member_activity, append-only); days off (day_off_requests and
 *   day_off_dates: a date is held by one request per member at most). One active Owner per business.
 * Routes: POST/GET /provider/business (start a draft business as its Owner, read it),
 *   GET /provider/setup (the 9-step checklist, derived from each step's data),
 *   /provider/profile (steps 1, 2, 6, 7, 8 and closed dates), /provider/payment-methods (step 4),
 *   /provider/owner-id (step 5), POST /provider/setup/submit (Owner: submit for review).
 *   /provider/team (members, invites, role change, Takes jobs, removal, activity: Admins and the Owner),
 *   /provider/days-off (ask, set, approve, decline, cancel; Operators see their own),
 *   GET /provider/schedule (one day for the team: Admins and the Owner),
 *   POST /invites/preview (public) and /invites/join (a staff account in no team); wrong codes from
 *   all clients share one hourly budget in Redis (invite-guesses:*), then both pause (429).
 *   Sernus admin: /admin/providers (tabs incl. payment_review, review detail, approve / request-changes /
 *   reject / reopen / suspend / reinstate, approve or reject a payment method a live business added);
 *   /admin/category-suggestions (13.3: businesses in Other with a suggestion; merge into a listed
 *   category or decline with a reason code).
 *   Customers (open to guests): GET /providers (search: live only; nearest first from a saved
 *   address, else A–Z; ordered free, quote-only, full by availability), /providers/suggestions,
 *   /providers/:id (public profile, 404 unless live), /providers/:id/availability (free slots by day),
 *   PUT/DELETE /providers/:id/saved and GET /providers/saved (the heart, customers).
 * Uses: AccountDirectory (identity: display names), CustomerDirectory (identity: a customer's saved
 *   address, saved providers), CatalogLookup (categories, live areas, whether it has services, the
 *   city of a map point, active services for customers; it registers as the catalog's ListingOwners
 *   source), MediaService (attach and delete files, public photo links for live businesses; the
 *   `provider` media subject rule: team and Sernus admin), AvailabilityService (scheduling: free
 *   slots; it registers as scheduling's ScheduleSources source: time zone, hours, closed dates,
 *   approved days off and the members who take jobs). MemberJobs (jobs on a day; empty until
 *   bookings, Phase 6) blocks days off on days with jobs and fills the team schedule.
 * Exports: ProviderBookingGate (booking's Book Now: live, taking bookings, and whether it serves a map point);
 * ProviderBookingsPause (billing, 13.2: `bookings_paused` while an admin fee statement is unpaid 7 days past its due date).
 * Publishes (outbox): ProviderSubmitted, ProviderApproved, ProviderChangesRequested, ProviderRejected,
 *   ProviderReopened, ProviderSuspended, ProviderReinstated, PaymentMethodApproved, PaymentMethodRejected,
 *   CategorySuggestionMerged, CategorySuggestionDeclined,
 *   MemberJoined, MemberRemoved, DayOffRequested, DaysOffSet, DayOffDeclined, DaysOffCancelled.
 * Housekeeping (worker): providers.owner-id-clean-up deletes the KTP 30 days after approval;
 *   providers.payment-rejections-clean-up deletes payment method rejections after 30 days.
 * Provides: the member guard (org and role from the membership on every provider request, for
 *   `@MemberRoute()` / `@MemberCan()` routes); registers its membership lookup as the source of
 *   the shared MEMBERSHIP_LOOKUP (so identity needn't import providers).
 * Postgres schema: providers.* (no other module reads these tables).
 *
 * Layers:
 *   domain/          entities, value objects, domain events — no NestJS imports
 *   application/     use cases and ports (interfaces) the domain needs
 *   infrastructure/  Prisma repositories and adapters implementing those ports
 *   presentation/    HTTP controllers and WebSocket gateways
 */
@Module({
  imports: [CatalogModule, MediaModule, IdentityModule, SchedulingModule],
  controllers: [DiscoveryController, BusinessController, BusinessProfileController, PaymentMethodsController, OwnerIdController, AdminProvidersController, AdminCategorySuggestionsController, TeamController, InvitesController, DaysOffController, TeamScheduleController],
  providers: [
    ProviderDirectory,
    { provide: CLOCK, useValue: systemClock },
    PrismaMembershipLookup,
    { provide: PROVIDER_ORG_REPOSITORY, useClass: PrismaProviderOrgRepository },
    ProviderBookingsPause,
    { provide: BOOKINGS_PAUSE_STORE, useClass: PrismaBookingsPauseStore },
    { provide: CLOSED_DATES_REPOSITORY, useClass: PrismaClosedDatesRepository },
    { provide: SETUP_FACTS, useClass: OrgSetupFacts },
    { provide: REVIEW_HISTORY, useClass: PrismaReviewHistory },
    { provide: INVITE_REPOSITORY, useClass: PrismaInviteRepository },
    { provide: TEAM_REPOSITORY, useClass: PrismaTeamRepository },
    { provide: DAY_OFF_REPOSITORY, useClass: PrismaDayOffRepository },
    { provide: MEMBER_JOBS, useExisting: AvailabilityService },
    { provide: HELD_BOOKINGS, useExisting: AvailabilityService },
    { provide: ACCOUNT_NAMES, useClass: AccountNamesAdapter },
    {
      provide: INVITE_CODES,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => new CryptoInviteCodes(config.get('INVITE_CODE_KEY', { infer: true })),
    },
    { provide: INVITE_GUESS_BUDGET, inject: [REDIS, CLOCK], useFactory: (redis: Redis, clock: Clock) => new RedisInviteGuessBudget(redis, clock) },
    { provide: CATALOG, useClass: CatalogAdapter },
    { provide: PROVIDER_MEDIA, useClass: MediaAdapter },
    { provide: CUSTOMERS, useClass: CustomersAdapter },
    { provide: PROVIDER_SEARCH, useClass: PrismaProviderSearch },
    SearchProvidersUseCase,
    SuggestProvidersUseCase,
    GetPublicProfileUseCase,
    GetAvailabilityUseCase,
    { provide: AVAILABILITY, useExisting: AvailabilityService },
    SaveProviderUseCase,
    ListSavedProvidersUseCase,
    ProviderMediaRule,
    ListingOwnerSource,
    CatalogUserSource,
    StartBusinessUseCase,
    GetBusinessUseCase,
    GetSetupChecklistUseCase,
    GetProfileUseCase,
    UpdateBasicsUseCase,
    SetLocationUseCase,
    SetPhotosUseCase,
    SetWorkingHoursUseCase,
    SetLinksUseCase,
    AddClosedDateUseCase,
    RemoveClosedDateUseCase,
    ListPaymentMethodsUseCase,
    AddBankAccountUseCase,
    SetQrisUseCase,
    MakeMainAccountUseCase,
    RemovePaymentMethodUseCase,
    GetOwnerIdUseCase,
    SetOwnerIdUseCase,
    SubmitForReviewUseCase,
    ListProvidersUseCase,
    GetProviderReviewUseCase,
    ApproveProviderUseCase,
    RequestChangesUseCase,
    RejectProviderUseCase,
    ReopenProviderUseCase,
    SuspendProviderUseCase,
    ReinstateProviderUseCase,
    ForgetOwnerIdsUseCase,
    ApprovePaymentMethodUseCase,
    CategorySuggestionsUseCase,
    RejectPaymentMethodUseCase,
    RecentPaymentRejectionsUseCase,
    ForgetPaymentRejectionsUseCase,
    CreateInviteUseCase,
    ListInvitesUseCase,
    RevokeInviteUseCase,
    ResendInviteUseCase,
    PreviewInviteUseCase,
    JoinTeamUseCase,
    ListTeamUseCase,
    ChangeRoleUseCase,
    SetTakesJobsUseCase,
    RemoveMemberUseCase,
    MemberActivityUseCase,
    RecordJobActivityUseCase,
  RecordJobStepUseCase,
    TeamRoster,
    RequestDaysOffUseCase,
    DecideDaysOffUseCase,
    CancelDaysOffUseCase,
    ListDaysOffUseCase,
    TeamScheduleUseCase,
    // Runs after the identity module's auth guard (DOMAIN_MODULES order); fails closed if not.
    ScheduleSource,
    { provide: APP_GUARD, useClass: MemberGuard },
    ProviderBookingGate,
    ProviderPaymentDetails,
  ],
  exports: [ProviderBookingGate, TeamRoster, ProviderDirectory, ProviderPaymentDetails, ProviderBookingsPause],
})
export class ProvidersModule implements OnModuleInit {
  constructor(
    private readonly tasks: HousekeepingTasks,
    private readonly forgetOwnerIds: ForgetOwnerIdsUseCase,
    private readonly forgetPaymentRejections: ForgetPaymentRejectionsUseCase,
    private readonly memberships: MembershipRegistry,
    private readonly membershipSource: PrismaMembershipLookup,
    private readonly handlers: OutboxHandlers,
    private readonly jobActivity: RecordJobActivityUseCase,
    private readonly jobSteps: RecordJobStepUseCase,
  ) {}

  onModuleInit(): void {
    this.memberships.use(this.membershipSource);
    // Dispatch's event, by name: providers doesn't import dispatch (dispatch imports providers).
    this.handlers.on<{ orgId: string; bookingId: string; memberId: string; previousMemberId: string | null; assignedBy: string }>(
      'OperatorAssigned',
      'providers.job-activity',
      ({ payload, occurredAt }) => this.jobActivity.execute(payload, new Date(occurredAt)),
    );
    // A quote job's person in charge (12.4): the same job lines.
    this.handlers.on<{ orgId: string; bookingId: string; memberId: string; previousMemberId: string | null; assignedBy: string }>(
      'PicAssigned',
      'providers.pic-activity',
      ({ payload, occurredAt }) => this.jobActivity.execute(payload, new Date(occurredAt)),
    );
    // Booking's events, by name too (booking imports providers): a member's steps on the job.
    this.handlers.on<{ orgId: string; bookingId: string; to: string; actorKind: string; actorId: string | null }>(
      'BookingStatusChanged',
      'providers.job-steps',
      async ({ payload, occurredAt }) => {
        const kind = RecordJobStepUseCase.stepOf(payload);
        if (kind && payload.actorId) await this.jobSteps.execute({ ...payload, actorId: payload.actorId, kind }, new Date(occurredAt));
      },
    );
    this.handlers.on<{ orgId: string; bookingId: string; actorId: string }>('JobEvidenceAdded', 'providers.job-evidence', ({ payload, occurredAt }) =>
      this.jobSteps.execute({ ...payload, kind: 'evidence_added' }, new Date(occurredAt)),
    );
    this.tasks.every('providers.owner-id-clean-up', 6 * 60 * 60 * 1000, () => this.forgetOwnerIds.execute());
    // Payment methods → Recently rejected keeps 30 days (13.3).
    this.tasks.every('providers.payment-rejections-clean-up', 6 * 60 * 60 * 1000, () => this.forgetPaymentRejections.execute());
  }
}
