# Sernus architecture

Source: [Sernus Architecture Overview](https://claude.ai/artifact/QDjrLmw4n9PLtNs3K1E9Yq) (synced 2026-11-30). Product rules behind these designs are in `docs/product.md`.

## Summary

Sernus runs as one NestJS modular monolith on Railway, backed by PostgreSQL and Redis. It serves two apps, each on mobile (React Native + Expo) and web (Next.js): a customer app, and a provider app for operators, admins and owners. A platform admin area runs on web. Everything is TypeScript, so types and validation are shared through `packages/contracts`.

| Layer | Choice | Why |
| --- | --- | --- |
| Customer web | Next.js (App Router) | Server rendering for SEO on provider profiles and category pages |
| Provider web and admin | Next.js, same app as customer web at first (`/provider`, `/admin`) | One deploy while the team is one person |
| Mobile apps | Two React Native + Expo apps (customer, provider), Android first | Push and camera in both; location tracking only in the provider app |
| Backend | NestJS modular monolith | One deployable with clear module boundaries; split later only if needed |
| ORM | Prisma 7 + `@prisma/adapter-pg` | Chosen for its migration workflow and tooling (see decisions) |
| Database | PostgreSQL | Source of truth; PostGIS when distance search is needed |
| Jobs, real-time fan-out, cache | Redis | BullMQ for timed jobs (auto-cancel); Socket.IO adapter; latest locations |
| File storage | Railway Buckets (S3-compatible, private) | Booking photos, chat images, transfer receipts, served by presigned URLs |
| Push | Firebase Cloud Messaging | Android and iOS through Expo |
| Hosting | Railway | Web, API, worker, Postgres and Redis in one project |

Guiding principles:
- **Postgres is the source of truth.** Redis holds only queues, presence, and caches that can be rebuilt.
- **The server owns the booking state machine.** Clients request transitions; the server checks the role, the timing rules and the current status.
- **Modules talk through interfaces and domain events,** never by reading each other's tables.
- **One monorepo** (pnpm workspaces + Turborepo) with shared packages for types, Zod schemas, and the API client.

## System context

Every client, mobile and web, reaches one API over HTTPS and WebSocket. Timed work such as the auto-cancel and push delivery runs in a separate worker built from the same codebase (`apps/api/src/worker.ts`). Supporting services: Postgres, Redis, Railway Buckets, FCM, and later a maps provider, an email/OTP provider and a payment gateway.

## Client applications

Decision (2026-11-21): two separate mobile apps rather than one app that switches by role. Only the provider app carries location tracking and its permissions, each app stays smaller, and each ships on its own release schedule.

| App | Users | Stack | Main jobs |
| --- | --- | --- | --- |
| Customer app | Customers | Mobile: React Native + Expo (`apps/mobile-customer`, app "Sernus", `id.sernus.app`). Web: Next.js, installable as a PWA | Browse providers, Book Now or Request a Quote, chat, pay, review |
| Provider app | Operators, admins, owners; the Owner signs up and creates the business, others join by invite with a role | Mobile: React Native + Expo (`apps/mobile-provider`, app "Sernus Provider", `id.sernus.provider`), Android first. Web: Next.js route group `/provider` | Admins confirm bookings, send quotes, assign operators, edit and issue invoices, record payments and refunds. Operators see assigned jobs, update status, upload photos, share live location. Owners do both. Everyone chats. |
| Sernus admin | Zahid (one Super admin) | Next.js route group `/admin`, desktop only | Approve and suspend providers, reports and disputes, review flags, admin fee statements, account support, categories and areas, admin log |

**API docs**: Swagger UI at `/docs` (JSON at `/docs-json`, from which `packages/api-client` is generated). `apps/api/src/openapi.ts` holds the overview (authentication, errors, idempotency, rate limits, conventions, files) and a description per tag; every route has an `@ApiOperation` summary (checked by `test/openapi.e2e-spec.ts`). Response shapes in contracts carry no transforms, because one would break the whole document (checked in contracts by `api-docs.test.ts`).

The customer web app calls the API from server components for public pages (cached, SEO-friendly) and from the browser for logged-in actions. Split the provider web into its own Next.js app only if its bundle or release cadence starts to diverge. The two mobile apps share `packages/contracts`, `packages/api-client`, `packages/ui-tokens` and a suggested `packages/mobile-ui`, but each has its own Expo config, EAS build profile, store listing and push credentials. Pin React Native and Expo versions once with a pnpm catalog so both apps move together.

## Backend modules

Each bounded context owns its tables (in its own Postgres schema), exposes a small service interface, and publishes domain events.

| Module | Owns | Publishes |
| --- | --- | --- |
| Identity | Users, password hashes, sessions, phone verification codes (WhatsApp with SMS fallback), email confirmation and reset links, lockouts, push tokens, saved addresses, saved providers, `locale` | `UserRegistered`, `PhoneVerified`, `EmailConfirmationRequested`, `PasswordResetRequested`, `UserDeleted` |
| Providers | Provider organizations and their review status (submit, approve, ask for changes, reject, suspend), Owner KTP, members and roles, invites, days off and requests (`/provider/days-off`; team schedule `GET /provider/schedule`, jobs from the `MemberJobs` port, empty until Phase 6), activity log, service areas, payment methods (main and backup accounts, QRIS), working hours and closed dates; customer discovery (`GET /providers` search ordered by availability, suggestions, public profile, `GET /providers/:id/availability`, save/unsave; live providers only) | `ProviderSubmitted`, `ProviderApproved`, `ProviderChangesRequested`, `ProviderRejected`, `ProviderReopened`, `ProviderSuspended`, `MemberJoined`, `MemberRemoved`, `DayOffRequested`, `DaysOffSet`, `DayOffDeclined`, `DaysOffCancelled` |
| Catalog | Categories and their rules and areas (kept by Sernus; public `GET /categories` and `GET /areas`, cached 5 minutes; category suggestions), city boundaries (`areaAt`: the city of a map point), service listings with `service_type`, prices, pause/delete | `ListingChanged` |
| Scheduling | Availability (exported `AvailabilityService`): hourly slots from opening, working hours and closed dates, free while ≥ 1 member who takes jobs is free, 2-hour lead time, 30-day horizon, in each provider's time zone; card and profile summaries for discovery and `GET /providers/:id/availability` for the booking form. Hours, closed dates, approved days off and job takers come from providers through the `ScheduleSources` registry (providers imports scheduling); jobs through `TeamCommitments` (empty until 6.x). Member availability (5.2): one rule (`conflictsOf`) for slots and pickers: on leave, all-day job that day, overlapping hours, < 1 h travel time either side; `candidates(orgId, job)` gives dispatch everyone who takes jobs with their conflicts and other jobs that day (the busy warning). Slot holds (5.4, exported `SlotHolds`): `hold` re-checks a booking's time (on the hourly grid, lead time, horizon, open day; a long booking may run past closing) and takes it under a per-business advisory lock inside the caller's `UnitOfWork`, so a booking and its hold commit together; each unassigned hold takes one member who takes jobs for its whole span (held bookings get their people first, by start, then the new time needs someone left); `release` on decline, cancel, auto-cancel. Holds also shrink the free slots, and the booking form asks for a booking's `hours`. `AvailabilityService.strandedBy(orgId, change)` names the held bookings a team change would leave with nobody (providers refuses days off, removal, Takes jobs off and role changes that do, through its `HeldBookings` port) | `SlotHeld`, `SlotReleased` |
| Booking | Booking aggregate (standard and quote), reference number, state machine, reschedule requests, cancel and decline reasons, briefs, quotes and terms, one-ongoing-service rule. Book Now (6.2, `POST /bookings`): checks the service (catalog's `CatalogLookup`), the live business and the pin's city (providers' `ProviderBookingGate`), the saved address (identity's `CustomerDirectory`), then holds the slot (`SlotHolds`), attaches the photo (media) and creates the booking in one unit of work. Fills the shared `BOOKING_FACTS` registry (ongoing services, services in use) that providers, catalog and identity read without importing booking; registers the `booking` media rule (its customer, its business's team, Sernus admin). Reschedule (6.6): `POST /bookings/:id/reschedule` moves a Pending booking with its hold (`SlotHolds.move`) or adds a request to a Booked one (checked free with `SlotHolds.check`, nothing held); `/reschedule/withdraw` (customer) and `POST /provider/bookings/:id/reschedule/decline` (with a reason); accepting is dispatch's route through the exported `AcceptRescheduleUseCase`. Reads (6.7): My Bookings and its detail (`GET /bookings`, `/:id`), the provider's inbox and detail (`GET /provider/bookings`, `/:id`) and My jobs (`GET /provider/jobs`), paged by an opaque start-and-id cursor; names from identity, the business's name and time zone from providers' `ProviderDirectory`, operators from the shared `BOOKING_OPERATORS` registry. Timer jobs (auto-cancel, reminders, reschedule expiry) run in the worker only (`BookingWorkerModule`) | `BookingCreated`, `BookingStatusChanged`, `BookingPendingReminder`, `BookingRescheduled`, `RescheduleRequested`, `RescheduleRequestClosed`, `QuoteSent` |
| Dispatch | Operator assignment and reassignment, person in charge for quote events. Owns the confirm route: it calls booking's exported `ConfirmBookingUseCase` with a step that pins the slot hold to the operator (`SlotHolds.assign`) and writes the assignment, all in one transaction. Owns accepting a reschedule the same way (`AcceptRescheduleUseCase`, then `SlotHolds.move` to the new time with the chosen member, and a hand-over when it's someone else); the picker takes `for=reschedule` for the asked time. Fills the shared `JOB_TRANSFERS` registry (a member's jobs, moving them to a replacement) for providers and `BOOKING_OPERATORS` (who does each booking's job, a member's jobs for My jobs) for booking's reads, and ends assignments when a booking is cancelled, completed or expired | `OperatorAssigned` (reason: confirmed, reassigned, member_removed, rescheduled), `PicAssigned` |
| Messaging | The apps' socket gateway (7.1). One thread per customer and provider org, members (customer, admins, owner, assigned operator with join/leave), messages, photos, booking cards and status lines | `MessageSent` |
| Tracking | Location sessions and points during On the way | `TrackingStarted`, `LocationUpdated` |
| Billing | Final invoices, deposits and balances, payments (transfer, QRIS, cash) with two-sided confirmation, refunds with proof, admin fee entries and monthly statements | `InvoiceIssued`, `PaymentSubmitted`, `PaymentConfirmed`, `PaymentRejected`, `CashNotReceived`, `PaymentReminderDue`, `PaymentConfirmReminderDue`, `RefundRecorded`, `StatementIssued` |
| Reviews | Star rating and optional comment (after payment), one provider reply, flags and Sernus decisions | `ReviewPosted`, `ReviewFlagged` |
| Notifications | Customer flat list; provider Needs action (open until resolved) and Updates; push delivery; channel preferences; menu dots | none (listens only) |
| Support | Reports and disputes (reference, status, Sernus replies, requested refunds, Sernus-paid refunds), cash-not-received cases, warnings (Sernus admin accounts live in Identity; the admin audit log is shared platform code) | `ReportOpened`, `ReportResolved` |
| Media | Uploaded files (purpose, owner, status, attached subject): presigned uploads and downloads, the confirm check, photo cleaning in the worker, clean-up of abandoned files. Exports `MediaService` (attach, remove) and `MediaAccessRules` (who may see a subject's files) | `MediaUploaded` |

How modules interact:
- **In-process events** (`@nestjs/event-emitter`) for reactions that can be rebuilt, like refreshing a cache.
- **Transactional outbox** for events that must not be lost. Write the event row in the same transaction as the state change (`OutboxWriter`), and the worker publishes it to BullMQ (`OutboxRelay`: polls every second, `FOR UPDATE SKIP LOCKED` so several workers never take the same row). Modules subscribe with `OutboxHandlers.on(type, name, handler)`; each event gets one job per handler (`<eventId>_<handler>`, 5 attempts with exponential backoff), so a failing reaction retries alone. Delivery is at least once, so handlers are idempotent. Booking status changes and payments go through the outbox.
- **One transaction across modules: `UnitOfWork`** (`shared/application/unit-of-work.ts`, `PrismaTransactions` on Prisma). The open transaction lives in AsyncLocalStorage; repositories that take part read `PrismaTransactions.client` and join it, so booking creation and scheduling's slot hold commit or roll back together without any Prisma type crossing a module. Nested `run` calls join the outer one.
- **No cross-module table access.** It's enforced with a Postgres schema per module (`booking.*`, `billing.*`) and a lint rule on imports. The Prisma schema already declares the schemas: identity, providers, catalog, scheduling, booking, dispatch, messaging, tracking, billing, reviews, notifications, media, platform (outbox). Add a `support` schema with the Support module.
- **Clean Architecture inside each module.** Domain entities and the state machine stay free of NestJS and Prisma. Application services are the use cases. Infrastructure holds the Prisma repositories, which map Prisma types to domain entities.

## Core data model

The booking sits at the center. It links a customer, a provider organization, an assigned technician, one conversation, location sessions, and one invoice.

| Table | Key fields | Notes |
| --- | --- | --- |
| `users` | id, kind (customer/staff/admin), phone (E.164; null for admin), phone_verified_at, name, email, email_confirmed_at, pending_email, password_hash (argon2id), locale, terms_accepted_at, sign_up_token_hash, failed_log_ins, log_in_locked_until, deleted_at | Customer and staff accounts are separate, so one phone can have both (unique per kind). Active once the phone is verified; an email is reserved only once confirmed (one confirmed email per kind; partial unique index). Verify and resend need the secret token of the current sign-up attempt (only its hash is stored; a new attempt replaces it). Log in is phone + password. A new email waits in `pending_email` until its link is opened. A deleted account keeps its row and id (past bookings point at it) with phone, email, password and name cleared |
| `verification_codes` | user_id, channel (whatsapp/sms), purpose (sign_up/change_phone), phone, code_hash, expires_at, attempts, locked_until, consumed_at | 10-minute codes; 5 wrong tries → 15-minute lockout; one a minute and five an hour per account |
| `sessions` / `refresh_tokens` | user_id, kind, last_used_at, expires_at, ended_at, end_reason (log_out/log_out_all/token_reuse/password_reset/password_changed/phone_changed/account_deleted); session_id, token_hash, used_at | One session per logged-in device, 30 days after its last refresh. Every refresh token is used once; a used one coming back ends the session |
| `email_links` | user_id, purpose (confirm_email/reset_password), email, token_hash, event_id, expires_at, sent_at, used_at | Single use; only the newest link of a purpose works; confirm 7 days, reset 30 minutes. Made by the worker from an outbox event, so the token is never stored, queued or logged readable |
| `saved_addresses` / `saved_providers` | user_id, label, address, lat, lng (required), is_default; user_id, org_id, created_at | Up to 10 addresses per customer, exactly one default (partial unique index); changes take a lock on the user row. Saved providers: one row per customer and provider, newest first; providers that aren't live are left out of the list but kept; deleted with the account. Other modules read both through identity's `CustomerDirectory` |
| `push_tokens` | user_id, session_id (unique), token (unique), platform (android/ios) | One per logged-in device; removed when its session ends (log out), and moved when another account logs in on the device |
| `provider_orgs` | id, name, details, years_experience, category_id, suggested_category, address, lat, lng, links (JSON), working_hours_saved_at, time_zone, status, version, created_at, submitted_at, approved_at, suspended_reason | Status: `draft`, `in_review`, `changes_requested`, `rejected`, `live`, `suspended`. Only `live` is visible to customers (including direct links). Starts as a nameless draft (`POST /provider/business`); the setup checklist is derived from each step's data, never stored |
| `provider_reviews` | id, org_id, action, actor_id, reason, note, steps (JSON), at | Append-only review history: `submitted` (by the Owner), `approved`, `changes_requested` (flagged steps with notes), `rejected` (reason), `reopened` (support note). Written in the same transaction as the business, its outbox events (ids and codes only, never the notes) and the admin log entry. The Owner's checklist shows the latest decision while changes are requested or after a rejection |
| `owner_ids` | org_id, ktp_media_id, uploaded_at | KTP seen only by Sernus; deleted 30 days after approval (row and file) by the `providers.owner-id-clean-up` task |
| `provider_areas` / `provider_photos` | org_id, area_id; media_id, org_id, kind (cover/profile/gallery), position | Live catalog cities served; one cover and one profile photo (partial unique indexes), gallery up to 24 in order. Photos and QRIS open for the team and Sernus admin (media subject `provider`); customers and guests get a live provider's photos (`provider_photo` only) as hour-long links in the profile and cards |
| `payment_methods` | org_id, kind (bank/qris), bank, account_holder, account_number, qris_media_id, is_main | Banks from a fixed list, 10–16 digit numbers, up to 5 accounts; one main (partial unique index), one QRIS, each account once; a check keeps each kind's fields. The last method can't be removed once live |
| `working_hours` / `closed_dates` | org_id, weekday (1 = Mon), opens_minute, closes_minute; org_id, date, reason | Wall-clock times in the business's `time_zone`, on the hour or half hour; default Mon–Sat 08:00–17:00. Closed dates from today up to a year ahead |
| `provider_members` | org_id, user_id, role, status, joined_at, removed_at, takes_jobs | Roles: owner, admin, operator. Status: active, on_leave (unused: days off are dated rows). `takes_jobs` is the Owner's and Admins' Takes jobs switch (on for the Owner from the start; Operators always take jobs whatever it says); free slots count only members who take jobs. One team per staff account (partial unique index on user_id where removed_at is null) and one active Owner per business (partial unique index on org_id where role is owner). The membership lookup reads active rows on every provider request, whatever the business's status; providers registers it in the shared `MembershipRegistry` at start-up, so identity (account deletion) asks without importing providers, and providers imports identity's `AccountDirectory` for names |
| `invites` | id, org_id, role, code_hash, code_sealed, link_hash, link_sealed, created_by, created_at, expires_at, used_at, used_by, revoked_at | Single-use 6-character code (the link carries the same code), 7 days, role admin or operator. The code is never stored readable: `code_hash` (HMAC-SHA256, unique) finds it, `code_sealed` (AES-256-GCM) lets a pending invite be copied again; both keys come from `INVITE_CODE_KEY` (HKDF). At most 20 pending per business (advisory lock). The link token (128 bits, `https://sernus.com/j#<token>`) is stored the same way (`link_hash` unique, `link_sealed`) and skips the wrong-code budget, so link joins work while typed codes are paused. Codes and tokens travel in request bodies, never in URL paths. Wrong codes from all clients share one budget (100 an hour, Redis `invite-guesses:<hour>`; each try is taken atomically before the lookup and given back when the code matches). Removing or demoting an Admin revokes the pending Operator invites in the same transaction (an Admin sees those codes), under the business's invite lock; creating an invite takes that lock and checks the inviter is still an active member with that role. Once the budget is spent, preview and join answer 429 `INVITE_LOOKUPS_PAUSED` until the hour ends |
| `day_off_requests` / `day_off_dates` | id, org_id, member_id, status (pending/approved/declined/withdrawn), requested_by, requested_at, decided_by, decided_at, version; request_id, org_id, member_id, date, cancelled_at, cancelled_by | Whole days, only days with no jobs; 1–14 dates per request, decided as a whole (version-guarded). A partial unique index on (member_id, date) where cancelled_at is null keeps a date in one pending or approved request; declining or withdrawing cancels every date, cancelling an approved request only its dates from today on |
| `member_activity` | id, org_id, member_id, kind, actor_id, role, previous_role, dates, booking_id, at | Append-only. Account events (joined, role_changed, removed, days_off_set, days_off_cancelled with their dates), written in the same transaction as the change. Job events (job_assigned, job_unassigned with the booking) from dispatch's `OperatorAssigned` through the `providers.job-activity` outbox handler; trip_started and job_started from booking's `BookingStatusChanged` (`providers.job-steps`) and evidence_added from `JobEvidenceAdded` (`providers.job-evidence`), in the log of the member who did it. Each handler skips a line already written |
| `slot_holds` (`scheduling` schema) | id, org_id, booking_id, member_id, start_at, end_at, all_day, held_at, released_at, release_reason (cancelled/declined/auto_cancelled) | A booking's slot from Submit; one active hold per booking (partial unique index on booking_id where released_at is null), end after start (check). Taken under `pg_advisory_xact_lock(5400001, hashtext(org_id))`. `member_id` is null until dispatch assigns someone (6.4): an unassigned hold needs any one member free, an assigned one is that member's busy time. Assigning re-checks under the same lock that the member is free and that no other unassigned hold is left with nobody |
| `categories` (`catalog` schema) | slug, name (per language, `en` required), work_word (job/session/event), doer_title (technician/therapist/person_in_charge), evidence_photos_required, brief_fields (JSON list of `{ key, type: number/text, label per language, required, min?, max? }`, at most 10, unique keys), duration_preset (hours/full_day), service_types (≥ 1), sort_order | The launch four are seeded by the migration with fixed ids; a new one starts with the AC rules. Rules are codes the apps translate (the note title follows the doer title); brief field labels are stored like names, so Sernus admins can add questions later without an app release. Quote briefs store answers under each field's `key` |
| `areas` (`catalog` schema) | slug, name (per language), status (live/coming_soon), hidden, sort_order, boundary (`geometry(MultiPolygon, 4326)`, GiST) | Seeded: Bekasi live; Jakarta, Bogor, Depok, Tangerang coming soon. Hidden areas drop out of every list. `boundary` gives the city of a map point (within about 220 m); loaded by migration from OCHA COD-AB (BPS, CC BY 3.0 IGO), Kota Bekasi only so far (`apps/api/prisma/data/boundaries/`) |
| `service_listings` (`catalog` schema) | org_id, service_type, title, description, price, price_from, duration_kind (hours/full_day), duration_hours, max_quantity, minimum_notice_days, deposit_percent, refund_terms, status (active/paused), version, created_at, updated_at, deleted_at | `service_type`: `standard` (price per unit, 1–12 hours or full day, max quantity 1–50, 1 = no stepper) or `quote` (optional starting price, 0–90 days notice, optional default deposit 10–50 % with refund terms that each quote starts with); a check keeps each type's fields. Prices in integer Rupiah up to Rp 1 billion; a price change applies to new bookings only. Up to 50 per business and always at least one: adds and deletes take a per-business advisory lock. The category comes from the business (providers module), not stored here |
| `bookings` | id, reference_no, type, customer_id, org_id, listing_id, service_title, quantity, unit_price, total (bigint), scheduled_at, ends_at, all_day, address_text, address_details, address_lat, address_lng, notes, photo_media_id, status, admin_fee, admin_fee_waived, submitted_at, version, updated_at | `version` for optimistic locking; the service's title and price, the admin fee (Rp 5.000) and its waiver (`ADMIN_FEE_WAIVED`, on by default) are snapshotted at Submit. `reference_no` is `SRN-YYMM-NNNN`: the month on the Jakarta calendar and that month's next number from `reference_counters` (month, last), bumped in the booking's transaction, so no gaps or repeats; 5 digits past 9999. A reference is only a label: lookups always check access. Checks: quantity ≥ 1, total = unit_price × quantity, ends after it starts. The address is copied at Submit (a saved address is copied, so later edits don't move the booking), always with its pin. A partial unique index `bookings_one_ongoing_key` (customer_id, org_id) over the ongoing statuses (quote requested … finished) enforces one ongoing service per customer and provider; a lost race comes back as `ONGOING_SERVICE` with the existing booking's id |
| `reschedule_requests` | id, booking_id, starts_at, ends_at, all_day, status (pending/accepted/declined/withdrawn/expired/cancelled), requested_by, requested_at, answer_by, decided_by, decided_at, reason | The booking keeps its time until accepted; `answer_by` = current start − 1h (`rescheduleAnswerDeadline`). A partial unique index `reschedule_requests_one_pending_key` (booking_id) where status is pending keeps one waiting at a time. `decided_by` is null for the system's expiry; `reason` is the provider's when declined. Reschedule steps write no status history row: this table is their history |
| `reference_counters` | month (YYMM), last | One row per month; `INSERT … ON CONFLICT (month) DO UPDATE SET last = last + 1 RETURNING last` inside the booking's transaction |
| `booking_status_history` | booking_id, from_status (null for Submit), to_status, actor_kind (customer/member/system), actor_id, actor_role, reason, reason_code, media_id, at | Audit trail, the timeline, and the only place cancel and decline reasons are kept (events carry ids and codes). `reason_code` is the reason a customer picked when cancelling (`changed_plans`, `found_another_provider`, `wrong_details`, `other`; check constraint), with any note in `reason`. A booking with history can't be deleted (foreign key RESTRICT) |
| `job_evidence_photos` | booking_id, media_id (unique), added_by, added_at | Work evidence: up to 10 photos per booking, added and removed by the member on the job while On progress, locked from Finished. The file is a media `work_evidence` photo attached to the subject `booking_evidence`; adding one writes `JobEvidenceAdded` to the outbox in the same transaction |
| `job_notes` | booking_id (PK), note, updated_by, updated_at | The job's note for the customer (≤ 1,000 characters); same rule as the photos |
| `assignments` (`dispatch` schema) | id, org_id, booking_id, member_id, kind (operator/pic), assigned_by, assigned_at, ended_at, end_reason (reassigned/member_removed/booking_ended) | One active per booking and kind (partial unique index where ended_at is null; ended_at and end_reason set together, check). History kept. Scopes chat and tracking access; one PIC per quote event |
| `sessions` / `points` (`tracking` schema) | booking_id, org_id, customer_id, operator_member_id, operator_user_id, dest_lat, dest_lng, started_at, ended_at, ended_as, last_point_at, last_received_at, travelled_meters, point_count, starts_at, arrived_at, late_at, late_notified_at; session_id, client_point_id, lat, lng, accuracy, recorded_at, received_at | One open trip per booking (partial unique index where ended_at is null; ended_at and ended_as set together). Points keyed by session and client point id (stored once), deleted after 30 days; the session keeps the summary. `arrived_at` is when the server received the first point within 100 m of the pin with accuracy ≤ 100 m (never the phone's time); `late_at` is fixed at the start (8.3), with a partial index for the Running late sweep |
| `conversations` / `conversation_members` / `messages` (`messaging` schema) | customer_id, org_id, last_message_at; conversation_id, assignment_id, booking_id, member_id, user_id, joined_at, left_at, last_message_id; conversation_id, kind (text/photo/status/booking_card), sender_id, sender_role, body, media_id, booking_id, line (status line facts), source_key, sent_at | One thread per customer and org (unique), never locked. Members rows are operators only, one per assignment; the customer, Owner and Admins are always in. Operators read everything while joined and up to their leaving line (`last_message_id`) after. Messages ordered by their time-ordered id; automatic ones have a unique `source_key`. No read receipts |
| `location_points` | booking_id, technician_id, lat, lng, accuracy, recorded_at, client_point_id | Unique on client_point_id for idempotent uploads |
| `quotes` / `quote_lines` | booking_id, revision, total, deposit_percent (null or 10–50), cancellation_terms, terms_template, expires_at, status; description, qty, unit_price | Terms are required in every quote. The customer accepts one revision and agrees to its terms |
| `saved_terms` | org_id, body | One slot per provider; saving replaces it |
| `booking_briefs` | booking_id, location, guest_count, budget_min, budget_max, notes, photo_media_id | Service by Quote request |
| `booking_days` | booking_id, date, start_time, end_time | Schedule for multi-day Service by Quote bookings |
| `invoices` / `invoice_revisions` / `invoice_lines` | booking_id, org_id, customer_id, status (draft/issued/paid), version, revision, admin_fee, admin_fee_waived, issued_at, allows_cash; per revision subtotal, total, issued_by, issued_at; per revision line position, description, qty, unit_price | A draft (revision 0, the team only) when the job finishes, in the same transaction as Finished; Submit (Send invoice) makes revision 1, after which its lines never change (Sernus support may reopen it, 13.1); `paid` when a payment is confirmed; every change guarded by `version` |
| `payments` | invoice_id, booking_id, org_id, customer_id, method (bank_transfer/qris/cash), amount (the invoice total), proof_media_id (transfer/QRIS only), status (pending/confirmed/rejected/not_received), submitted_at, decided_at, decided_by, reject_reason, cash_not_received_reason, note | Final invoice payments (9.2; deposits and balances come with quotes). The customer's submit is their confirmation; the provider's decision is the second. Cash only where `invoices.allows_cash` (standard bookings), confirmed by the member who did the job. At most one open payment (pending or not_received) per invoice: partial unique index `payments_one_open_key`. A confirmed payment marks the invoice `paid` and completes the booking in the same transaction. |
| `refunds` | booking_id, amount, kind (full/partial/none), requested_by (customer/provider), proof_media_id, paid_by (provider/sernus), recorded_at | The provider uploads transfer proof; a Sernus-paid refund goes onto the provider's next statement |
| `admin_fee_entries` / `admin_fee_statements` | booking_id, invoice_id, org_id, amount (0 when waived), waived, completed_at (one per booking, written with the payment confirmation); org_id, month, fees_total, sernus_refunds_total, due_on, status (waived/due/proof_sent/paid/overdue), proof_media_id | Issued on the 1st, due the 15th |
| `reviews` / `review_flags` | booking_id, rating, comment, reply, replied_at, hidden_at; review_id, reason, decision | One per booking, only after payment; a hidden review no longer counts |
| `reports` | reference_no, reporter_id, subject (booking/chat/provider/other), reason, status, resolution | Statuses: sent, reviewing, waiting_on_provider, resolved |
| `admin_audit_log` (`platform` schema) | admin_id (null when made by the admin command), action, target_type, target_id, details, at | Every Sernus admin log in, failed or locked log in, password reset and admin action, including revealing contact details. Append-only: a database trigger refuses updates and deletes. Writes that go with a change use `AdminAuditWriter.append(tx, …)` in the same transaction |
| `files` (`media` schema) | owner_id, purpose (ktp/profile_photo/provider_photo/qris_code/payment_proof/work_evidence/chat_photo/brief_file), status (pending/processing/ready/rejected), content_type, size, object_key, thumbnail_key, subject_type, subject_id, confirmed_at, ready_at | One row per file; the bytes live in the bucket under ids, never a client file name. Other tables keep only the media id (`ktp_media_id`, `proof_media_id`) |
| `notifications` | user_id, type, payload, read_at | Feeds the single flat notification list |
| `outbox_events` | id, type, payload, occurred_at, request_id, published_at | Read by the worker; partial index on unpublished rows |

Use UUIDv7 ids (time-sortable) and a separate human-friendly `reference_no` for bookings. Store all money as integer Rupiah, never floats. Store all timestamps in UTC and convert in the clients.

## Booking lifecycle

Six main states plus one cancel exit: **Pending → Booked → On the way → On progress → Finished → Completed**, and **Cancelled**. Cancellation is possible from Pending or Booked, and from On the way only through the "Customer not there" no-show. Otherwise, from On the way onward the booking can only move forward. `packages/contracts/src/booking.ts` has the transition map per booking type (`BOOKING_TRANSITIONS.standard` and `.quote`, checked with `canTransition(type, from, to)`).

| Transition | Who | Rule or job |
| --- | --- | --- |
| Created → Pending | Customer | Slot is held; a delayed job auto-cancels it 1 hour before the start (`pendingDeadline`), and reminders go every 2 hours before the start (`pendingReminderTimes`: 2h, 4h, 6h … before, after submission; none when booked 2 hours or less ahead) |
| Pending → Booked | Admin or owner | Until 1 hour before the start (`CONFIRM_TOO_LATE` after). The client sends the `version` it showed (an older one gets 409, naming who changed it). The `booking.clear-timers` outbox handler removes the auto-cancel job (reminders left behind do nothing). Confirm needs an operator (`{ version, memberId }`, 6.4): `MEMBER_UNAVAILABLE`, `NOT_JOB_TAKER`, `BOOKINGS_NEED_MEMBER` leave it Pending. The booking row is saved before the slot lock is taken, the same order as decline, so the two can't deadlock |
| Booked → Booked (reassign) | Admin or owner | `POST /provider/bookings/:id/assign` until the job starts (`JOB_STARTED` from On the way); the booking's version doesn't change. Last write wins under the business's slot lock |
| Pending → Cancelled | Admin or owner (decline, reason required and shown to the customer, any time while Pending), the customer (`POST /bookings/:id/cancel`, a picked reason, until 2h before the start), or the auto-cancel job | Slot released in the same transaction; the reason stays in `booking_status_history`, events carry only the code (`declined`, `by_customer`, `auto_cancelled`) |
| Booked → Booked (reschedule request) | Customer asks, admin or owner answers | Allowed only more than 2h before the appointment. The booking keeps its time while a `reschedule_requests` row is pending; accept moves `scheduled_at` and is allowed until 1h before the current start; decline (with a reason) or no answer by then keeps the original time. One request waits at a time; the customer can withdraw it. The asked time is checked free when asked and again on accept, with an operator free then. A cancel closes a waiting request; the job starting expires it. In Pending, the requested time simply changes, with its slot hold, auto-cancel and reminders |
| Booked → Cancelled | Customer (`POST /bookings/:id/cancel`, a reason picked from the cancel sheet plus an optional note) or admin/owner (`POST /provider/bookings/:id/cancel`, their own words, shown to the customer; a Pending booking is declined instead, `USE_DECLINE`) | Blocked from 2h before the start (`BOOKING_LOCKED`) and from On the way (`INVALID_TRANSITION`). The version the screen showed; the slot is released in the same transaction; dispatch's `dispatch.end-assignments` handler ends the operator's job. Who, when and why stay in `booking_status_history` (shown with the booking reads, 6.7); events carry `by_customer` or `by_provider`. Telling the operator comes with notifications (Phase 10) |
| Booked → On the way | Assigned technician | `POST /provider/jobs/:id/start-trip` with the version and a first location point, from 2 hours before the start (`TRIP_TOO_EARLY`); requires the assignment; opens the trip in the same transaction |
| On the way → On progress | Assigned technician | `POST /provider/jobs/:id/start`; ends tracking (`tracking.end-trip`); reschedule and cancel stay locked from here; work evidence opens |
| On progress → Finished | Assigned operator (or admin/owner) | At least one work-evidence photo is required (unless the category has photos off); Finish drafts the final invoice in the same transaction (billing: the booked service, or the Owner's or an Admin's lines); the Owner or an Admin sends it to the customer; evidence locks |
| Finished → Completed | Admin or owner confirms a transfer/QRIS proof, or the operator confirms cash after the customer | Admin fee entry written; review unlocked. Cash "Not received" opens a Support case and keeps the booking in Finished |

Scheduled jobs in the worker (BullMQ, Redis-backed; queue names in `apps/api/src/shared/infrastructure/queues/queue-names.ts`):
- **Auto-cancel**: the `booking.schedule-timers` outbox handler (on `BookingCreated`) adds a delayed job per booking on the `booking-timers` queue with `jobId` `auto-cancel_<booking id>` (BullMQ refuses `:`), so confirming can remove it, and one `reminder_<booking id>_<epoch ms>` job per reminder; the ids make a repeated delivery add nothing. Each job re-checks the booking when it runs (the auto-cancel goes through the version guard and releases the slot in the same transaction; a reminder only raises `BookingPendingReminder`, with no version bump or history row). As a safety net, the `booking.pending-sweep` housekeeping task cancels any Pending booking past its deadline every 5 minutes, in case a job was lost.
- **Reminders**: push to the customer and the assigned technician before the appointment. Push to dispatch every 2 hours before the start of a still-Pending booking (one delayed job per reminder, each skipped once the booking has left Pending), and 12 hours before the first date of a quote request with no quote sent (none when it came in later).
- **Lock window**: no job needed. The 2h rule is checked at request time against `scheduled_at`.
- **Unpaid follow-up**: reminders while a booking sits in Finished.
- **Stuck-payment timers** (2026-12-07; built 2026-12-24 on the `payment-timers` queue, worker only): when the final invoice is sent (Send invoice, decided 2026-12-22) or a payment is rejected (a fresh round), delayed jobs `pay-reminder_<invoice>_<round start ms>_<n>` raise `PaymentReminderDue` for the customer at +1h, +2h, +3h while no payment waits; the provider's "Customer didn't pay" report opens at +5h (`customerDidntPayOpensAt` on the payment screen, computed, not a job). When the customer submits proof or taps "I paid in cash", jobs `confirm-reminder_<payment>_<n>` raise `PaymentConfirmReminderDue` (to the Owner and Admins for a proof, the member who did the job for cash) at +1h, +2h and unlock the customer's "Report a payment problem" at +3h. Confirming the payment removes the jobs.
- **No-show and lateness** (8.3): "Customer not there" (`POST /provider/jobs/:id/customer-not-there`, the member on the job, with a photo) unlocks 30 min after the later of arriving (server time of the first point within 100 m of the pin with accuracy ≤ 100 m) and `scheduled_at`, with a photo uploaded after arriving, kept as `media_id` on the cancel's history row and shown to both sides; "Technician didn't come" (`POST /bookings/:id/technician-didnt-come`, standard bookings) unlocks 1h after `scheduled_at` while still Booked. Both cancel with a no-show code in `reason_code` (the customer's also opens a Support report in 13.1). "Running late": a trip still On the way 30 min after the later of its first ETA and `scheduled_at` is flagged once by the `tracking.running-late` sweep (every minute), unless the technician has arrived: `tracking.running_late` to the booking room and `TripRunningLate` in the outbox for the Needs action item.
- **Reschedule request expiry**: the `booking.reschedule-expiry-timer` outbox handler (on `RescheduleRequested`) adds a delayed job `reschedule-expiry_<request id>` at `scheduled_at − 1h` (`rescheduleAnswerDeadline`) that expires it if nobody answered, keeping the original time; the `booking.reschedule-sweep` housekeeping task does the same every 5 minutes for any job that was lost. Requests are accepted only until `scheduled_at − 2h` (`rescheduleRequestDeadline`); accepting requires assigning an operator free at the new time. When a Pending booking's time changes, `booking.reschedule-timers` (on `BookingRescheduled`) replaces its auto-cancel job and adds reminders for the new start (`reminder_<booking id>_<start ms>_<epoch ms>`, each carrying the start it was for, so the old ones do nothing).
- **Quote expiry**: expires a Quote sent past its expiry date.
- **PIC reminder**: reminds the provider before an event with no person in charge.
- **Invite expiry**: invites are checked against `expires_at` at use; no job needed.
- **Admin fee statements**: a monthly job on the 1st generates statements; reminders and overdue marking after the 15th.
- **KTP deletion**: deletes the Owner's KTP 30 days after approval.
- **Photo cleaning** (outbox handler `media.process-photo` on `MediaUploaded`): turns the photo upright, removes every metadata field (GPS, device, owner), resizes it to fit 2048 px as WebP with a 400 px thumbnail (sharp), then deletes the original.
- **KTP clean-up** (every 6 hours, `providers.owner-id-clean-up`): deletes the Owner's KTP file, then its row, 30 days after the business was first approved; a failed file deletion keeps the row so the next run retries, and a business its team saved meanwhile is picked up next run.
- **Bucket layout**: `uploads/<id>` holds only files on their way in (pending, or a photo waiting to be cleaned); every kept file is under `media/<id>/` (`full.webp` + `thumb.webp`, or `file.pdf`). Keys are ids and fixed names only, never a purpose, business or user id (keys show in download URLs). The API sets the bucket's only lifecycle rule at start: anything in `uploads/` older than 7 days is deleted, a safety net for the clean-up below (a store that refuses it logs `media.uploads_expiry_not_set`).
- **Media clean-up** (hourly, `media.clean-up`): deletes uploads still pending or rejected after 1 hour and ready files no module attached within 7 days, row first, only if nobody confirmed or attached it meanwhile. Periodic tasks register with `HousekeepingTasks`; only the worker schedules them (one BullMQ job scheduler per task, so several workers don't repeat them).

Guard every transition with the `version` column (`UPDATE … WHERE id = ? AND version = ?`), so a customer cancel and a dispatcher confirm arriving at the same moment can't both succeed. Write the history row and the outbox event in the same transaction.

The table above is the **Standard Service** flow (button *Book Now*).

### Service by Quote (at launch)

A listing with `service_type = quote` (button *Request a Quote*) uses a second flow: **Quote requested → Quote sent → Deposit due (optional) → Booked → On progress → Finished → Completed**, plus Cancelled. It skips On the way and live tracking.

| Transition | Who | Rule or job |
| --- | --- | --- |
| Created → Quote requested | Customer | Brief: dates (one or several days), location, guest count, budget range, notes, optional photo. One provider per request. Auto-cancel job 6 hours before the start of the first requested date (`quoteDeadline`; reminder 12 hours before, `quoteReminderAt`); a request must come in at least 6 hours before that start; the provider can decline with a reason |
| Quote requested → Quote sent | Admin or owner | Quote with lines, total (admin fee charged once), schedule, optional deposit (10–50%, off by default), required cancellation and refund terms, expiry. Removes the auto-cancel job; schedules an expiry job |
| Quote sent → Quote sent | Admin or owner | A revision after discussion in chat; the customer accepts the latest revision |
| Quote sent → Deposit due | Customer accepts | Only when the quote has a deposit |
| Quote sent → Booked | Customer accepts | Quote without a deposit |
| Deposit due → Booked | Admin or owner | Deposit received (paid straight to the provider) |
| Quote requested / Quote sent / Deposit due → Cancelled | Customer, provider, or a job | Declined, expired, or no quote by 6 hours before the first requested date |
| Booked (assign PIC) | Admin or owner | One operator in charge of the whole event; changeable until it starts; required before the event |
| Booked → On progress → Finished | Person in charge | Starts and finishes the event; at least one evidence photo |
| Finished → Completed | Admin or owner | Balance (final invoice minus deposit) confirmed; transfer or QRIS only |
| Booked → Cancelled (after deposit) | Admin or owner only | The customer asks in chat. The provider records who asked and sets the refund (full, partial, none) under the quote's terms; full refund if the provider cancels on their own |

Lock rule: with a deposit, reschedule and cancel are blocked in the customer app once the deposit is paid (the 2h rule doesn't apply). Without a deposit, the 2h rule applies before the first day. A refunded deposit is recorded with the provider's transfer proof and shown to the customer on a refund screen.

**One ongoing service per customer and provider**: a booking from Pending to Finished, or a quote from Requested until completed, cancelled or expired. Creating another is refused while one exists.

**Concurrency, offline and safety rules** (2026-12-07):
- Slot availability is re-checked inside the booking-creation transaction; a lost race returns a conflict shown as "This time was just taken".
- A transition that loses the `version` check returns a conflict naming who changed the booking (409 `CONFLICT`, `details.changedBy.name`; no name when the system or a deleted account did it); clients show "This booking was just updated by <name>" and refresh. A transition the status doesn't allow is 422 `INVALID_TRANSITION` (`details.status`, `to`); the wrong person is 403; other refusals are 422 with a code: `BOOKING_LOCKED` (cancel from 2 hours before the start), `CONFIRM_TOO_LATE` (from 1 hour before), `USE_DECLINE` (the provider cancels a Pending booking), `REASON_REQUIRED` (1–500 characters).
- Accepting a quote sends its revision number; an older revision is refused ("A newer quote is available"). The PIC can be reassigned at any status before Finished.
- On the way requires location permission and a first location point.
- Mobile apps keep an outbox of pending writes and uploads on the device and replay them when back online, so every write endpoint accepts an idempotency key (`Idempotency-Key` header, `@Idempotent()` from `@nestjs/idempotency`, records in Redis for 24h; a retry gets the stored response, a reused key with another body gets 422).
- A daily job sets `provider_orgs.bookings_paused` 7 days after an unpaid statement's due date (search and booking creation check it) and clears it when paid; a warning banner shows from the day after the due date.
- Payment methods added after approval start as `pending_review` and can't become main until Sernus approves (holder must match the Owner or business).
- Customers can be banned by Sernus admin (`banned_at` blocks booking and chat); providers have no block list.
- Reviews are editable or deletable for 1 day after posting (`edited_at`).
- Services with pending quote or reschedule requests can't be paused or deleted; services used by any job can't be deleted.

## Chat, real-time and notifications

Chat ships first. Calls come later, through masked numbers, so customer and technician phone numbers stay private. Messages are written to Postgres first, then sent out over the socket and push, so nothing depends on a connection staying open.

**Chat**
- **One thread per customer and provider org**, named after the provider, covering questions before booking, every job and after. It never locks.
- Members: the customer and the org's admins and owner, always. The assigned operator joins at Booked (and can read earlier messages) and leaves at Completed, Cancelled or reassignment, after which they can read up to that point but not send. Join and leave are status lines.
- Messages show sender name and role ("Siti · Admin"). Content: text, photos (through Media), automatic status lines, and a card per booking; the open booking shows in a strip under the header. **No read receipts**, only times.
- Operators only see threads of customers whose job is or was assigned to them.
- Phone numbers and WhatsApp links get a soft warning (decided 2026-12-17): the server answers `CONTACT_DETAILS` and the app asks the sender to confirm; nothing is blocked. Asking to pay outside Sernus can be reported (Phase 17).
- Built in 7.2 (messaging module, `Chats` and `ChatTimeline`): `POST /chats` (Ask a question), `GET /chats`, `/chats/{id}`, `/chats/{id}/messages` (`before`, `after`), `POST /chats/{id}/messages`, and the same under `/provider/chats` for the team. Status lines and the operator's join and leave come from `BookingStatusChanged` and `OperatorAssigned` in the worker. New messages go out as `message.sent` to `user:{customer}`, `org:{id}` and the operators in the thread; `MessageSent` (outbox) is for push.

**Real-time**
- A Socket.IO gateway in the API service (`RealtimeGateway`, messaging module, at `/socket.io`), logging in with the same access token and checking its session at connect. Rooms: `user:{id}` and `session:{id}` for every socket, `org:{id}` for the Owner and Admins, `booking:{id}` on `booking.subscribe` for the booking's customer, its business's Owner and Admins, or the member assigned to the job (helpers in `packages/contracts/src/socket-events.ts`).
- The Redis adapter (`RedisIoAdapter`) lets multiple API instances share rooms; the API and the worker send through the shared `REALTIME` port (`@socket.io/redis-emitter`), so outbox handlers in the worker reach every socket. Browsers connect only from `CORS_ORIGINS`.
- Ending a session drops its sockets at once (`session:{id}`, from identity's session repository); every minute each instance re-checks its sockets' sessions, memberships and booking rooms.
- Booking status changes (`BookingUpdate`, with the history row's time-ordered id) go to the booking, business and customer rooms. Clients reconnect and fetch everything after their last id (`GET /bookings/updates`, `GET /provider/bookings/updates`; the feed looks 10 seconds back, so an update may repeat), so a dropped socket loses nothing.

**Notifications**
- The Notifications module listens to domain events and decides who gets what: an in-app row plus a push when the user isn't connected. Customers get a single flat list. Providers get **Needs action** items (stay open until the underlying work is done, then resolve automatically) and **Updates** grouped by day; the provider app opens notifications on start while anything needs action, and menu items carry red dots.
- Push goes through FCM (or Expo's push service), with high priority for new bookings, assignments and chat.
- Keep channels pluggable: web push for the provider web, and email or WhatsApp later for provider alerts.
- Technician onboarding should walk them through turning off battery optimization, since some Android brands delay pushes.

## Live technician location

Tracking runs only while a booking is On the way, so it stays cheap on battery and simple on Android permissions.

1. The technician taps "On the way". The API moves the booking, opens a tracking session, and returns a short-lived token that can only post locations for that booking.
2. The app starts a foreground service of the location type, using the while-in-use permission. This avoids `ACCESS_BACKGROUND_LOCATION` and its Play Store review. `apps/mobile-provider/app.json` already sets this up: foreground service on, background location off.
3. Points are buffered on the device and posted in batches to `POST /tracking/{bookingId}/points`. Each has a client point id and a device timestamp, so retries are idempotent (`PostLocationPointsRequest` in contracts).
4. The API stores the points, keeps the latest position in Redis, and sends it to the `booking:{id}` room. The customer page shows the marker and a rough ETA.
5. When the booking leaves On the way, the server rejects further points and pushes a stop signal to the app.

Built in 8.1 (tracking module, `Trips`): tracking tokens last 2 hours (`POST /provider/jobs/:id/tracking-token` renews them while On the way) and are signed with a key derived from the access-token secret, so neither passes as the other. Points timed more than 5 minutes before the trip or 2 minutes ahead are rejected; the newest by phone time is kept in Redis (`tracking:latest:{bookingId}`) and sent as `tracking.location_updated` with distance and ETA (straight line × 1.4 at 25 km/h, until a maps provider). The screens read `GET /bookings/:id/tracking` and `GET /provider/bookings/:id/tracking` (`stale` after 2 minutes without a point). Leaving On the way closes the trip (`tracking.end-trip`) with its travelled distance and sends `tracking.stopped`; points are refused from then on (`TRACKING_ENDED`). Gaps over 2 minutes log `tracking.gap` and count `sernus.tracking.gaps`; the worker reports `sernus.tracking.silent_trips`; `tracking.retention` deletes raw points after 30 days.

Start with `expo-location` behind the `TechnicianTracker` interface (`apps/mobile-provider/src/utils/technician-tracker.ts`), and log gaps in the data on the server. If real devices show gaps, swap in a native Kotlin module or a paid library behind the same interface. Keep raw points for a limited time (for example 30 days), and keep a summary on the booking (start, arrival, distance).

## Payments and invoices

At launch the platform never touches money. Customers pay the provider directly, and payments are confirmed by both sides.

1. The provider (admin or owner) issues the final invoice, including extras agreed on site. The booking moves to Finished.
2. The customer sees the invoice and pays outside the app: bank transfer to the provider's **main account**, QRIS, or **cash** (standard bookings only).
3. Transfer or QRIS: the customer uploads proof, and an admin or owner confirms or rejects it (with a reason).
4. Cash: the customer taps "I paid in cash", then **only the operator who did the job** confirms "Cash received" (disabled until the customer has confirmed; no manual reminder, the automatic payment reminders go out). "Not received" opens a Support case and keeps the booking in Finished.
5. On confirmation the invoice locks, the booking moves to Completed, an admin fee entry is written, and the review unlocks.

Rules for the Billing module:
- Only owners and admins can edit an invoice, and only while it is a draft. The customer can only view it (once submitted) and upload proof.
- Submitting locks it: the customer always pays the amount they saw. A wrong one is reopened only by Sernus support (13.1), once and before any payment is submitted.
- Invoices, payment summaries and quote breakdowns show Subtotal and a "Sernus admin fee" line above Total (Rp 5.000, shown struck through as "Free" while waived). The booking form, summary and confirmation never show the fee line.
- Service by Quote: an optional deposit (10–50%) is paid to the provider and recorded as a `deposit` payment. The final invoice subtracts it. Refunds are recorded with transfer proof.

Put payment behind a `PaymentMethod` port from day one. Today's implementations are manual transfer, QRIS and cash. Adding a gateway such as Midtrans or Xendit later means a new adapter plus a webhook endpoint. Once a gateway is in, its split-payment feature (such as Xendit's xenPlatform) can take the admin fee at payment time.

**Admin fee while payments are manual.** A flat Rp 5.000 per booking, paid by the customer on the invoice and collected by the provider; for a quote it is charged once in the quote total. It is waived during the early launch.
- Snapshot the fee and the waiver on each booking at creation, so later changes never affect existing bookings.
- When a booking is Completed, write an admin fee entry (Rp 0 while waived).
- On the 1st of each month, generate a statement per provider: fees on completed bookings plus any refunds Sernus paid on their behalf (owed even during launch). Due on the 15th, paid by transfer or QRIS with uploaded proof; Sernus checks within 1 working day. Nothing due → Waived.
- Overdue statements can stop the provider from receiving new bookings.
- Mitigate under-reporting: the customer confirms the amount paid, and reviews and history count only for completed on-platform bookings. Paying outside Sernus gets a recorded warning; repeats lead to suspension.
- Check the local tax rules for invoicing the fee before launch.

## Auth, roles and multi-tenancy

A person has one user account and can hold many roles. They log in once, and their memberships decide what they can do in each provider organization.

| Role | Scope | Can |
| --- | --- | --- |
| Customer | Own bookings | Book, reschedule, cancel, chat, view invoices, upload proof, review |
| Owner | Their organization | Everything an admin and an operator can do, plus members, listings, bank and QRIS details |
| Admin (dispatcher) | Their organization | Confirm or decline, send quotes, assign operators and PICs, chat, edit and issue invoices, confirm transfer/QRIS payments, refunds, invite and remove operators, settings |
| Operator (technician) | Bookings assigned to them | View the job, update status, chat, upload photos, share location, confirm cash on their jobs, request days off; business profile view only |
| Sernus admin | Everything | Approve, ask for changes, reject, suspend and reinstate providers; reports and disputes; review flags; admin fee statements; account support; categories and areas |

- **Login** (customer and provider apps): **phone number + password**. The phone is verified once at sign-up (and on phone change) with a 6-digit code sent by **WhatsApp, falling back to SMS**; codes last 10 minutes. 5 wrong codes or 5 wrong passwords → 15-minute lockout. Email is confirmed by link (non-blocking) and receives receipts. **Forgot password is by email link only** (30 minutes). Email links are made by the worker from outbox events (`UserRegistered` and `EmailConfirmationRequested` → confirmation, `PasswordResetRequested` → reset), carry the token after `#` (`WEB_APP_URL/confirm-email#token=…`, staff under `/provider`) so it never reaches a server log, and only the token's hash is stored. Forgot password answers the same whether or not an account confirmed the email; send limits (1 a minute, 5 an hour per account) are applied quietly by the worker. A reset ends every session and any log-in lockout. `EmailSender` is a logging stand-in until the email provider is chosen. Customer and staff accounts are separate, even with the same phone. **Profile** (`/user`, the logged-in account; it never takes a user id, so it can only reach your own account): changing the email, phone or password and deleting the account ask for the current password again (`PasswordCheck`, sharing log in's wrong-password count); changing the phone or password ends the account's other sessions; deleting ends all of them in the same transaction as the data removal.
- **Provider sign-up**: the **Owner** signs up and creates the business. Admins and operators join only by a single-use **invite link or 6-character code** (7 days) that carries the role. A staff account belongs to one team at a time. The provider stays hidden until **Sernus approves** it (KTP check for the Owner).
- **Sernus admin login**: admins are Identity users of kind `admin` (email, no phone), created only by the admin command (`admin:create`, run by Zahid over `railway ssh`, password typed at a hidden prompt, 12+ characters, email confirmed at creation). `POST /auth/admin/log-in` (10 a minute) and `POST /auth/admin/forgot-password` (5 a minute; reset link goes to `/admin`), same lockout and 30-day sessions as the apps. No two-factor yet (deferred to launch readiness). The auth guard denies admin tokens by default: admin routes opt in with `@AdminRoute()`, and customer and staff routes never accept an admin. Every log in, failed or locked log in, password reset and admin action goes to the admin audit log (attempts for an unknown email aren't recorded). Contact details are masked until revealed (logged).
- **Tokens**: short-lived JWT access tokens (HS256, 15 minutes: `sub` user, `kind`, `sid` session) plus rotating refresh tokens stored on the server as hashes, so a lost phone can be logged out remotely. A session lasts 30 days after its last refresh; each refresh token works once, and one used twice ends its session (someone copied it). Log out and log out of all devices take the refresh token. Verifying the phone at sign-up logs the device in. **Every request checks its session**: a global guard verifies the access token (HS256 only) and reads its session by id, so log out, log out of all devices and a copied refresh token cut access at once, not after 15 minutes. Routes are protected unless marked `@Public()`; `@AccountKind('customer' | 'staff')` keeps the two account kinds apart (403); `@CurrentUser()` gives `{ userId, kind, sessionId }`. 401 codes tell the client what to do: `ACCESS_TOKEN_EXPIRED` refresh and retry, `SESSION_ENDED` or `UNAUTHENTICATED` log in again. Anything that must cut access (ban, account deletion, password reset) ends the user's sessions.
- **Authorization**: provider routes are marked `@MemberRoute()` (or `@MemberCan(action, subject)` for actions some roles never have, such as the booking inbox for operators). A second global guard in the providers module reads the caller's membership on **every request** (`MembershipLookup`, so a removed member loses access at once) and puts `{ userId, orgId, role, policy }` on the request for `@CurrentMember()`; a staff account in no team gets 403 `NOT_A_MEMBER`. `policy` is a CASL 7 ability built from the role capability table in `product.md` (`shared/application/access/provider-policy.ts`, one unit test per row); use cases check one record with `assertCan(member.policy, 'finish', subjectOf('Job', { orgId, assigneeId }))` (403 `FORBIDDEN`). Every rule is limited to the member's org, and every provider-scoped query still filters by `org_id` from the member's context, never from the request body.
- **Rate limits**: every route is limited by a global throttler guard (`RateLimitModule`): **120 requests a minute per route** by default, tighter on the auth routes with `@Throttle` (sign-up, resend code, forgot password and resend confirmation 5; verify, log in, confirm email, reset password and log out of all devices 10; refresh and log out 30). Logged-in requests are counted **per user** (`user:<id>`), others **per client IP** (`CLIENT_IP_HEADER`, Railway `x-real-ip`). The guard runs after the auth guard so it can see the user; a request the auth guard refuses (401) isn't counted. Over the limit: 429 `RATE_LIMITED`. A route may opt out only with `@SkipThrottle()` and a comment giving the reason. Guessable secrets need more than this per-client limit: invite codes also spend a **shared wrong-code budget** across all clients (see `invites`). Counts live in the API process's memory: **before running more than one API instance, move them to Redis** (throttler `storage`), or every limit is multiplied by the instance count.
- **Defense in depth later**: Postgres row-level security on provider tables once more than one developer works on the code.
- **Audit**: who changed a booking status, an invoice or a payment is always recorded in history tables.

## Localization

Every app (customer, provider and admin, mobile and web) is translatable from day one. Only English ships at launch; Bahasa Indonesia is added later without code changes.

- **Shared keys**: `packages/i18n` holds the translation files and key types used by all apps.
- **Web**: `next-intl`. Public pages get locale URLs (`/en/...`, later `/id/...`) so search engines index each language.
- **Mobile**: `i18next` with `expo-localization`, defaulting to the phone's language on first launch.
- **Saved choice**: a `locale` field on `users`, set from a language switch in Profile once Bahasa is added.
- **Server-sent text**: push notifications, OTP emails and system messages are rendered in the recipient's saved locale.
- **Formatting**: money and dates through `Intl` with the active locale.
- **Not translated**: provider-written content (service names, quotes, invoices) and chat.

## Deployment on Railway

One Railway project with two environments, staging and production. Each runs the same five services.

| Service | Source | Notes |
| --- | --- | --- |
| `web` | `apps/web` | Next.js; public pages cached |
| `api` | `apps/api/Dockerfile` | Start `node dist/main.js`; pre-deploy `node_modules/.bin/prisma migrate deploy`; HTTP and WebSocket; health check at `/health` |
| `worker` | `apps/api/Dockerfile` | Start `node dist/worker.js`; same image, different start command; never exposed publicly |
| `postgres` | Docker image `postgis/postgis:17-3.5` with a volume (`PGDATA=/var/lib/postgresql/data/pgdata`) | Same image as CI and local; private network only; enable volume backups and test a restore before launch |
| `redis` | Railway database | Queues, socket adapter, latest locations |

- **Migrations** run as a pre-deploy command on `api` (`prisma migrate deploy`), so a failed migration blocks the release instead of breaking it.
- **Build**: both services build `apps/api/Dockerfile` from the repo root (Railway's Railpack builder is still experimental), chosen with the service variable `RAILWAY_DOCKERFILE_PATH=apps/api/Dockerfile`. Start, pre-deploy, health-check and restart settings are set in each service's dashboard settings (Railway deprecated `railway.json`); they move to Infrastructure as Code (`.railway/railway.ts`, imported with `railway config pull`) once it covers the Dockerfile path, watch paths and backups. Optional watch paths: `apps/api/**`, `packages/contracts/**`, `pnpm-lock.yaml`. `APP_ENV` and `GIT_SHA` default to Railway's `RAILWAY_ENVIRONMENT_NAME` and `RAILWAY_GIT_COMMIT_SHA`, so staging and production stay apart in logs, Sentry and metrics even though both run `NODE_ENV=production`.
- **Region**: deploy in the region closest to Indonesia that your Railway plan offers.
- **Object storage**: Railway Buckets (private, S3-compatible, run on Tigris, one bucket per environment, bucket egress free) behind a `StoragePort` interface. Clients upload directly with presigned URLs, so large files never pass through the API:
  1. `POST /media/uploads` {purpose, contentType, size} gives a presigned **POST** form valid 10 minutes whose policy pins the key (`uploads/<id>`), the Content-Type and the **exact size**, so the bucket refuses any other file. Limits: JPEG, PNG or WebP up to 10 MB for every purpose; PDF too for `payment_proof` and `brief_file`; no HEIC (the apps send JPEG). Each account kind uploads only its own purposes (customers: profile, payment proof, chat, brief; staff: also KTP, provider photos, QRIS, work evidence; admins: none yet).
  2. The client posts the file straight to the bucket.
  3. `POST /media/:id/confirm` checks the stored size and the file's first bytes against the announced type (an HTML page sent as a JPEG is deleted and answered `UPLOAD_REJECTED`), then a PDF is copied to `media/<id>/file.pdf` (the original deleted) and is ready, and a photo goes to the worker for cleaning (`MediaUploaded`).
  - `GET /media/:id` returns presigned GET URLs valid 1 hour, only for a ready file the caller may see: its uploader, or whoever the rule of the subject it is attached to allows (registered by the owning module). A **KTP opens only for Sernus admin**, and each view is written to the admin audit log (`media.ktp_viewed`); everyone else gets 404.
  - Variables: `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (as Railway references to the bucket's `ENDPOINT`, `BUCKET`, `REGION`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`) and `S3_FORCE_PATH_STYLE` (false on Railway). Without them the API starts and media routes answer 503 `STORAGE_UNAVAILABLE`. Browser uploads need a CORS rule per web origin on the bucket (Settings → Browser access); the mobile apps don't.
  - Locally and in CI: MinIO (Chainguard image, since MinIO stopped publishing images) from `pnpm infra:up`; the API creates the bucket on start outside production.
- **Mobile releases** go through Expo EAS for both apps, each with its own build profile: EAS Build for store binaries, EAS Update for JS-only fixes.
- **Observability**: see Logging and monitoring below.
- **CI**: GitHub Actions runs type checks and the test suites described under Testing below. Railway then deploys `main` to staging and tagged releases to production.

**Hosting decision (2026-12-09).** After comparing Railway, Render, Fly.io, DigitalOcean App Platform, Northflank and a Vercel split ([Sernus Hosting Comparison](https://claude.ai/artifact/M3Dgcba22QhpuFdodHAo6u)), everything stays on Railway at launch: it is the only option within the $0–50 a month budget for staging and production. Moving the Next.js web app to Vercel is a **planned later move**, once SEO traffic and page speed matter. Then: Vercel Pro ($20; Hobby is non-commercial only) with a spend limit, functions pinned to `sin1`, `sernus.com` and `www` on Vercel with `api.sernus.com` on Railway (no root-domain ALIAS needed), previews pointed at the staging API and allowed in CORS and cookies, and Sentry plus `@vercel/otel`. The API, worker, Postgres, Redis and Buckets stay on Railway. Estimated total after the move: about $40–50 a month.

## Testing

Decided 2026-12-08. TDD everywhere: write the failing test first. Vitest wherever the code runs on Node or in a browser; Jest only in the Expo apps, because `jest-expo` is Expo's supported setup.

| Where | Unit and component tests | End-to-end | Notes |
| --- | --- | --- | --- |
| `apps/api` | Vitest (installed) | `@nestjs/testing` + Supertest against real Postgres and Redis (installed, `test:e2e`) | Domain logic and the booking state machine tested without Nest |
| `apps/web` | Vitest + React Testing Library, `jsdom` environment | Playwright (Chromium plus a mobile viewport) | Key flows: sign-in, search, Book Now, Request a Quote, pay and confirm, provider confirm and assign |
| `apps/mobile-customer`, `apps/mobile-provider` | Jest + `jest-expo` + React Native Testing Library | Maestro on an Android emulator | Tests sit next to the file they test |
| `packages/contracts`, `packages/ui-tokens`, `packages/api-client` | Vitest | — | Booking transitions, schemas, `formatRupiah` |
| API mocking in client tests | MSW (`msw/node` in Vitest and Jest) | — | Handlers typed from `@sernus/contracts`, shared in one place |

- **CI** runs every unit and component suite on each pull request, the API end-to-end suite against service containers, and Playwright on the web. Maestro flows run before mobile releases (locally or in an EAS workflow) rather than on every pull request.
- **Coverage** is reported, not gated, at launch; the booking state machine, billing and permission rules aim for full branch coverage.
- **Test data** comes from small builders in each package (for example `aBooking().booked().build()`), never from shared fixtures copied between tests.

## Logging and monitoring

Decided 2026-12-08: free tiers only, logs, metrics and errors from day one, tracing added at the end of development (pre-launch checklist in `CLAUDE.md`), alerts by email. **Grafana Cloud** holds logs, traces, metrics, uptime checks and alerts; **Sentry** holds errors and mobile crashes.

| Concern | Where | How |
| --- | --- | --- |
| Logs | API, worker | `pino` via `nestjs-pino`: one JSON line per event to stdout (Railway keeps a copy) and to Grafana Loki through the OpenTelemetry logs exporter |
| Traces | API, worker, web server | Added at the end of development (pre-launch checklist). OpenTelemetry Node SDK with auto-instrumentation for HTTP, NestJS, `pg`, `ioredis`, Prisma (`@prisma/instrumentation`) and BullMQ telemetry; trace context is copied into each job. Next.js uses `instrumentation.ts`. OTLP to Grafana Tempo |
| Metrics | API, worker | OpenTelemetry metrics: request rate/latency/errors, queue depth and failed jobs, outbox lag, socket connections, booking transitions by status |
| Errors | API, worker, web, both mobile apps | `@sentry/nestjs` (errors only, tracing off; when tracing is added, switch to `enableOpenTelemetrySetup: false` so it reuses our OpenTelemetry setup), `@sentry/nextjs`, `@sentry/react-native` with its Expo plugin. Source maps uploaded from CI and EAS |
| Uptime | API `/health`, web home | Grafana Synthetic Monitoring every minute from the probe closest to Indonesia |
| Alerts | Email | Grafana alert rules (API down, 5xx rate, p95 latency, failed jobs, outbox lag) plus Sentry new-issue emails |

**Log format.** JSON, one line per event, fields: `time` (ISO 8601 UTC), `level`, `msg`, `service` (`api` / `worker` / `web`), `env` (`APP_ENV`: staging, production…), `version` (git SHA), `requestId`, `traceId`, `spanId`, and when known `userId`, `orgId`, `role`, `bookingRef` (`SRN-YYMM-NNNN`), `module`, `event` (dot-separated, e.g. `booking.confirmed`), `durationMs`, `err` (type, message, stack). `requestId` comes from `x-request-id` or is generated; request-scoped fields are added once through `AsyncLocalStorage`. Until tracing is added, `traceId` and `spanId` are empty; `requestId` is copied into every queued job's data from day one, so API and worker logs for one request still link up. Pretty output is for local development only.

**Levels.** `error`: failed and needs a look (also sent to Sentry). `warn`: handled but unusual (retries, rejected transitions, rate limits). `info`: one line per request and per business event. `debug`: off in production.

**Privacy.** Logs carry ids, never personal data. `pino` redaction removes phone numbers, emails, names, addresses, passwords, verification codes, tokens, bank and QRIS details, KTP data and chat text. Location points are never logged. Sentry collects no request data: in Sentry 11 that is `dataCollection` with user info, cookies, headers, bodies, query strings, stack-frame variables, SQL parameters and queue data all off.

**Free-tier limits.** Grafana Cloud Free: 50 GB logs and 50 GB traces a month, 10k active metric series, 14-day retention, 3 users. Sentry Developer: 1 user, 5k errors, 30-day retention, email alerts only. Never use booking or user ids as metric labels; sample traces at 100% at launch and lower it before reaching the limits.

**Dashboards (built from the start).** Four Grafana dashboards, exported as JSON to `infra/grafana/dashboards/` so they are versioned:

- **Service health**: request rate, error rate and p95 latency per route for `api` and `web`; worker job throughput; CPU and memory from OpenTelemetry host metrics; uptime results.
- **Jobs and outbox**: queue depth, job duration and failures per queue; outbox backlog and oldest event age; auto-cancel lag.
- **Bookings**: transitions per status per hour, Pending bookings by age, cancellations by reason, quote requests and replies.
- **Real-time and messaging**: socket connections, chat messages, push sends and failures, verification-code sends and failures, live-tracking sessions and location gaps.

A saved Grafana log view filters errors by service and finds every line for one `bookingRef`.

**Alerts (email).** Starting thresholds; tune after launch.

| Alert | Fires when | Why it matters |
| --- | --- | --- |
| API down | `/health` fails 2 checks in a row | Nothing works |
| Web down | Home page check fails 2 checks in a row | Customers can't book |
| Server errors | 5xx above 2% of requests for 5 minutes | Broken release or failing dependency |
| Slow API | p95 latency above 1.5 s for 10 minutes | Booking and chat feel broken |
| Pending near deadline | A booking is still Pending 2 hours before its start, or a quote request has no quote 12 hours before its first date | The provider is about to lose the booking |
| Auto-cancel late | An auto-cancel job runs more than 10 minutes late, or the safety sweep finds overdue Pending bookings | Customers wait on a booking that should be closed |
| Outbox stuck | Oldest unpublished event older than 5 minutes | Notifications and follow-up jobs stop |
| Failed jobs | More than 5 failed jobs in 15 minutes on any queue | Reminders, pushes or timers aren't running |
| Push failures | FCM failures above 5% over 30 minutes | Providers miss new bookings and chats |
| Tracking gap | A booking On the way has no location point for 2 minutes (`sernus.tracking.silent_trips` above 0 for 5 minutes) | The customer's map stops moving |
| Verification codes failing | WhatsApp or SMS code sends fail above 10% over 15 minutes | People can't sign up or change phone |
| One-sided payment | A payment confirmed by one side only, past the reminder window | Money is disputed or stuck |
| Statement job missed | The monthly admin-fee statement job hasn't run by 09:00 WIB on the 1st | Admin fees aren't billed |
| New error type | Sentry sees a new issue (API, worker, web or mobile) | Catches new bugs and crash spikes early |
| Free-tier usage | Grafana or Sentry usage passes 80% of the monthly limit | Avoids losing data mid-month |

## Scaling path

The design handles 5 providers on one small API instance. It reaches 100+ providers by adding instances and tuning, not by redesigning.

| Concern | At launch (~5 providers) | At 100+ providers |
| --- | --- | --- |
| API | One instance | Several instances behind Railway's load balancer; sockets shared through the Redis adapter; rate-limit counts moved to Redis first |
| Worker | One instance | Separate queues for notifications, tracking, and housekeeping |
| Provider search | SQL filters (category, cities served, text on name, service titles and category) and PostGIS distance from a saved address; nearest first, else A–Z (Bekasi only at launch) | Ranked by rating and response time; a search index if text search gets slow |
| Provider app distribution | Internal testing on Google Play | Public Play Store listing; iOS if technicians need it |
| Provider onboarding | Owner self-signup with Sernus approval (from launch) | More Sernus admin roles to share the review queue |
| Tracking | `expo-location` | Native module or paid library if gaps appear |
| Payments | Manual transfer and QRIS | Gateway adapter with webhooks |
| Calls | Chat only | Masked numbers per booking |
