# Sernus development roadmap

The build order for Sernus, as one checklist. Decided 2026-12-08: **API first, clients later**. Build the whole backend, feature by feature, then the apps on top of a working API.

## How to use this checklist

- Work **top to bottom**. Finish one feature (every box ticked, its **Done when** true) before starting the next.
- Tick a box in the same commit as the work it describes.
- ⚠ marks a step that depends on an open decision in `docs/decisions.md`. Build it behind its port with a fake adapter, and swap in the real provider once decided.
- Use-case IDs come from `docs/use-cases.md`. A feature's e2e specs should cover the positive, negative and edge cases of the sections it names.
- Skills: `new-module-slice` for each API use case, `state-transition` for booking status changes, `figma-screen` and `sernus-mobile` in the client phases.

### Standard steps for every API feature

Each API feature below lists only what's specific to it. Every one also goes through these steps, in order:

1. Shapes in `packages/contracts` (Zod schemas, types, socket events).
2. Domain test first, then the domain code (no NestJS or Prisma imports).
3. Application use case and the ports it needs.
4. Prisma models in the module's own schema, then a migration.
5. Repository and adapters in `infrastructure/`.
6. Controller with Zod validation, auth guard and role policy; `org_id` from the member context.
7. Outbox events for anything that must not be lost; BullMQ jobs for timers.
8. Supertest e2e spec covering the use cases; Swagger at `/docs` shows the endpoints.
9. Structured log events (`event` name, ids only).

---

## Phase 0: Foundations

### 0.1 Contracts match the product
- [x] `ProviderMemberRole` = `owner`, `admin`, `operator` (drop dispatcher/technician everywhere)
- [x] `ProviderOrgStatus` = `draft`, `in_review`, `changes_requested`, `rejected`, `live`, `suspended`
- [x] Quote states in `BookingStatus` (`quote_requested`, `quote_sent`, `deposit_due`, `expired`)
- [x] Launch categories `ac`, `stove`, `massage`, `event_organizer`; `ServiceType` / `BookingType`
- [x] `ui-tokens` status colours for the quote states (owner confirmed)
- [x] `cash` in the payment method enum
- [x] Remove `booked → pending` from `BOOKING_TRANSITIONS`; add the quote transitions
- [x] Vitest in `packages/contracts` and `packages/ui-tokens`; tests for the transition map and `formatRupiah`
- [x] Clear the contracts and roles items under Mismatches in `docs/decisions.md`

**Done when:** contracts match `docs/architecture.md` → Booking lifecycle, and the package tests pass.

### 0.2 API platform plumbing
- [x] `nestjs-pino`: JSON logs, fixed field set, redaction list, `requestId` through `AsyncLocalStorage`, pretty output in development only
- [x] `requestId` copied into every BullMQ job's data (`withJobContext` / `runInJobContext`; first used by the outbox publisher in 0.3)
- [x] Sentry (`@sentry/nestjs`, errors only, all `dataCollection` off) in API and worker
- [x] Global Zod validation pipe using `@sernus/contracts` (`StandardSchemaValidationPipe`, 400 `VALIDATION_FAILED` with issues)
- [x] One error response shape (`ApiError` in contracts), including `409` conflicts that name who changed the record
- [x] Idempotency keys for write endpoints (`@nestjs/idempotency` with a Redis store)
- [x] UUIDv7 id helper (`newId()`); the test-data builder pattern moves to 1.1, with the first entity
- [x] OpenTelemetry metrics exporter (request rate, latency, errors as `http.server.request.duration` by route template) — tracing waits for Phase 19

### 0.3 Transactional outbox
- [x] `platform.outbox_events` model and migration (partial index on unpublished rows)
- [x] `OutboxWriter` that writes inside the caller's Prisma transaction
- [x] Worker publisher: polls unpublished rows, publishes to BullMQ (one job per handler), sets `published_at`, retries with backoff
- [x] Outbox lag measure (`OutboxRelay.oldestUnpublishedAgeMs()`); exported as `sernus.outbox.oldest_unpublished_age` by the worker
- [x] e2e: an event written in a transaction reaches a worker handler; a rolled-back transaction writes nothing

### 0.4 CI
- [x] GitHub Actions on pull requests: install, build packages, typecheck, lint, unit tests (`.github/workflows/ci.yml`, also on pushes to `main` and `staging`)
- [x] API e2e job with Postgres (PostGIS) and Redis service containers
- [x] Test coverage report (not gated): API unit coverage in the run summary and as an artifact
- [x] First green run on GitHub (run 1, 2026-12-09)

**Done when:** CI is green, and an outbox event round-trips through the worker in e2e.

---

## Phase 1: Identity and access

### 1.1 Customer sign-up and phone verification
- [x] Test-data builder pattern (`aUser().build()`), starting with the user (`apps/api/test/builders/`, fakes in `apps/api/test/fakes/`)
- [x] `users` (kind customer/staff, phone, name, email, password hash, `locale`); customer and staff accounts separate for the same phone
- [x] `verification_codes`: 6 digits, hashed, 10 minutes, 5 wrong tries → 15-minute lockout
- [x] `VerificationSender` port: WhatsApp first, SMS fallback, "Send by SMS" option; fake adapter that logs nothing sensitive (`VERIFICATION_DEV_CODE` for development and staging) ⚠ WhatsApp/SMS provider
- [x] Sign up → verify phone → account active; `UserRegistered`, `PhoneVerified` events (`POST /auth/customer/sign-up`, `/auth/phone-verification/verify`, `/resend`)
- [x] Rate limit code sends (throttler): 5 a minute per IP on sending routes, plus 1 a minute and 5 an hour per account
- [x] Per-IP rate limits behind Railway: key on `X-Real-IP` (`CLIENT_IP_HEADER`), then check on staging that 6 quick sign-ups get a 429 and a forged `X-Real-IP` doesn't reset the count
- [x] Rate limit every route: global throttler guard after the auth guard, 120 a minute per route by default, counted per user when logged in and per IP otherwise

### 1.2 Log in, tokens and lockout
- [x] Phone + password log in; 5 wrong passwords → 15-minute lockout
- [x] Short-lived JWT access tokens and rotating refresh tokens stored on the server (reuse detection)
- [x] Log out, log out of all devices

### 1.3 Auth guards and policies
- [x] JWT guard and `@CurrentUser()`; customer vs staff separation; the session is checked on every request, so log out is instant
- [x] CASL policy layer; member context resolves `org_id` and role from the membership, never from the request body (`MembershipLookup` reads `provider_members` since 3.2)
- [x] Unit tests for the role capability table in `docs/product.md`

### 1.4 Email confirmation and forgot password
- [x] `EmailSender` port with a fake adapter ⚠ email provider (logging stand-in; provider still open)
- [x] Confirmation link after sign-up (non-blocking; Profile reminder flag); refuse an email another account of the kind already confirmed (`EMAIL_TAKEN`, index `users_confirmed_email_key`)
- [x] Forgot password by email link only, to confirmed emails, valid 30 minutes; resets end other sessions
- [x] Emails rendered in the user's `locale`

### 1.5 Profile
- [x] Edit name and email (new email confirmed by link)
- [x] Change phone with a code to the new number; change password
- [x] Saved addresses with lat/lng and exactly one default
- [x] Push tokens (register, remove on log out)
- [x] Delete account with password (ongoing-service block wired in 6.2)

### 1.6 Sernus admin auth
- [x] Admin accounts: email + password, same lockout, forgot password by email link (created by `admin:create`)
- [x] `admin_audit_log` written for every log in and admin action (helper reused later)
- [x] Admin guard separate from customer and staff guards

**Done when:** use cases §1 pass as e2e specs.

---

## Phase 2: Media

### 2.1 Presigned uploads
- [x] `StoragePort` with a Railway Buckets (S3) adapter and a local/minio setup for development
- [x] Presigned upload and download URLs; uploads go straight to the bucket
- [x] Media record: owner, purpose (KTP, provider photo, payment proof, work evidence, chat photo, brief file), size and type limits, confirmed-upload check
- [x] Access rules per purpose (KTP only for Sernus admin)
- [x] `MediaUploaded` event
- [x] Photo cleaning in the worker (metadata removed, 2048 px WebP + thumbnail) and hourly clean-up of abandoned files

**Done when:** a client can upload a photo and read it back only if allowed.

---

## Phase 3: Catalog basics and provider onboarding

### 3.1 Categories and areas
- [x] Categories with their Category rules: work word, doer title, note title, evidence photos required, brief field, duration preset, allowed service types
- [x] Areas: Bekasi live; Jakarta, Bogor, Depok, Tangerang "Coming soon"; hidden flag
- [x] Seed AC, Stove, Massage, Event Organizer; a new category copies the AC values
- [x] Public read endpoints

### 3.2 Owner sign-up and draft business
- [x] Staff account sign-up for the Owner (reuses 1.1): `/auth/staff/sign-up`, `/log-in`, `/forgot-password`
- [x] `provider_orgs` in `draft`, Owner membership (`POST /provider/business`, one active team per account); Prisma `MembershipLookup` (active members only, any business status, so suspended teams keep access)
- [x] Setup checklist state: 9 steps, 1–5 required, derived from each step's data (`GET /provider/setup`); each step is wired as it's built in 3.3, 3.4 and 3.6

### 3.3 Setup steps
- [x] Business basics: name, details, experience, one category (locked after approval), suggest a category under Other (`other` category seeded)
- [x] Location (lat/lng) and service area coverage (live catalog cities)
- [x] Payment methods: bank accounts (one main, backups) and QRIS; last method can't be removed after go-live
- [x] Owner KTP upload (through Media)
- [x] Working hours (default Mon–Sat 08:00–17:00) and closed dates with optional reason
- [x] Photos (profile photo and gallery; the cover was dropped 2027-02-13), specialties and online links
- [x] Setup checklist wired to each step's data (services wait for 3.4); edits locked while in review

### 3.4 Service listings
- [x] Standard service: price (integer Rupiah), duration, quantity on/off with a maximum
- [x] Quote service: description, optional starting price, minimum notice, default deposit and refund terms for its quotes
- [x] Pause, resume and delete; a business always keeps one service (during setup too); the rules that need bookings move to 6.2
- [x] Price change applies to new bookings only (snapshot on booking); `ListingChanged` event

### 3.5 Submit for review and Sernus decision
- [x] Submit for review (required steps complete) → `in_review`
- [x] Sernus approves, asks for changes (note per flagged step; Owner resubmits) or rejects; support reopens a rejected business
- [x] Hidden until `live`, including direct profile links (404): done with 4.1
- [x] KTP deletion job 30 days after approval
- [x] `ProviderSubmitted`, `ProviderApproved` events (plus changes requested, rejected, reopened); audit log entries

### 3.6 Team and invites
- [x] Invites: single-use link or 6-character code, 7 days, role set by the inviter; pending, expired, revoked; copy, revoke, resend
- [x] Join by invite: staff account, phone verified, membership; one team per staff account
- [x] Wrong-code budget shared by all clients (100 an hour in Redis), then preview and join pause (429)
- [x] Invite link token (128 bits, `https://sernus.com/j#<token>`) that skips the budget; web `/j` page and Android App Links come with the clients
- [x] Role rules: Admin manages Operators only; Owner any role; only an Owner changes or removes an Admin; Owner can't leave (one Owner per business)
- [x] Remove member (immediate access loss; replacement for open jobs finished in 6.4)
- [x] Member activity log (account events now, job events from Phase 6)
- [x] `MemberJoined`, `MemberRemoved` events

**Done when:** use cases §12–§15 pass; an approved org is visible and a draft one returns 404 even by direct link.

---

## Phase 4: Discovery

### 4.1 Provider search and profile
- [x] Provider list: category, city filter, text search (names, service titles, categories), 20 a page; saved filters left to the client
- [x] Distance from a saved address (by id), nearest first, else A–Z; "Distance unknown" when there is none (geocoding typed addresses still waits for a maps provider)
- [x] City boundaries in PostGIS (OCHA COD-AB, CC BY 3.0 IGO; Kota Bekasi only) and `areaAt` for an address's city
- [x] Out-of-area rule: `servesAddress` on the profile (Book now blocked, Ask a question allowed)
- [x] Public provider profile: active services, photos (hour-long links), turned-on links, rating summary placeholder
- [x] Search suggestions endpoint (recent searches stay on the device)
- [x] Saved providers (heart) for customers
- [x] Hide suspended and not-live providers, including direct profile links (404; from 3.5), and paused services
- [x] Hide providers whose bookings are paused for an unpaid statement: `bookings_paused` (13.2); search, suggestions, booking creation and quote requests check it, and the profile says it isn't taking bookings

**Done when:** use cases §2 pass (availability labels added in 5.1).

---

## Phase 5: Scheduling

### 5.1 Availability
- [x] Hourly slots = working hours − closed dates − booked slots − days the whole team is off; free while ≥ 1 member who takes jobs is free; 2-hour lead time, 30-day horizon (jobs plug into `TeamCommitments` in 6.x; days off come with the schedule since 5.3)
- [x] Takes jobs switch for the Owner and Admins (Operators always)
- [x] Card data for the labels: `available`, `nextFreeSlot`, `freeInWindow`; "Quote only" from service types (the clients write the words)
- [x] Filters When and Time of day; "Earliest available" sort; full providers demoted, never hidden; "Open now" data on the profile
- [x] Free slots by day for the booking form (`GET /providers/:id/availability`)
- [x] Timezone handling: store UTC, compute in each provider's zone (Asia/Jakarta for Bekasi)

### 5.2 Member availability
- [x] Overlap check, ≥ 1 hour travel gap, all-day jobs block the day, leave (one rule for slots and pickers; the gap reduces customer slots too)
- [x] Reasons for pickers (overlapping hours, < 1 hour travel, all-day job, on leave); busy warning (`AvailabilityService.candidates`; the HTTP pickers come with dispatch in 6.x, jobs fill `TeamCommitments` in Phase 6; days off since 5.3)

### 5.3 Days off
- [x] Operators request whole days with no jobs; Admin/Owner approve or decline; direct set; Owner's own apply straight away (an Admin's own go to the Owner; 1–14 dates per request; cancel withdraws or removes upcoming dates; `/provider/days-off`; approved days feed `ScheduleSource.daysOff`)
- [x] Team schedule read model (one day, per person, jobs by status, travel shading) (`GET /provider/schedule`: hours, closed, leave; jobs come from `MemberJobs`, empty until Phase 6; the client shades travel time)

### 5.4 Slot holds
- [x] Slot check and hold inside the booking-creation transaction (`SlotHolds.hold` under a per-business advisory lock, joining the caller's `UnitOfWork`; `scheduling.slot_holds`; each unassigned hold takes one member for its whole span; the form's availability takes the booking's `hours`)
- [x] Release on cancel, decline and auto-cancel; `SlotHeld`, `SlotReleased` (`SlotHolds.release(bookingId, reason)`; the booking transitions call it from 6.2–6.5, and assigning an operator in 6.x turns the hold into that person's job)

**Done when:** availability and pickers return the right slots and reasons for the cases in use cases §3 and §13.

---

## Phase 6: Standard booking core

### 6.1 Booking aggregate and state machine
- [x] Pure domain state machine with role and timing guards, full branch coverage (`Booking`: confirm, decline, cancel, autoCancel, startTrip, startWork, finish, complete; no-shows come with Phase 8)
- [x] `version` optimistic locking (`UPDATE … WHERE id AND version`), conflict naming who changed it
- [x] `booking_status_history` and outbox event in the same transaction
- [x] `SRN-YYMM-NNNN` reference generator (unique, retry on collision)
- [x] Admin fee (Rp 5.000) and waiver snapshotted at creation

### 6.2 Create booking (Book Now)
- [x] Service, quantity (price and hours multiply), date and slot, address (saved or new, "save for next time"), notes, one photo (`POST /bookings`; a typed address carries the confirmed pin; a full-day service starts at that day's opening; the photo is a `booking_photo` upload attached in the same transaction)
- [x] Slot re-checked in the transaction → "This time was just taken" (`SlotHolds.hold` in the booking's unit of work: `SLOT_TAKEN`, `SLOT_NOT_OFFERED`)
- [x] One ongoing service per customer and provider (partial unique index `bookings_one_ongoing_key`, plus a check first for the friendly error with the booking id); profile shows View booking instead (`ongoingBookingId`)
- [x] Paused or suspended providers refused (only live businesses serving the pin's city; `OUT_OF_AREA`)
- [x] Banned customers refused (`BookingCustomers.isBanned`, live since customer bans in 13.3: Book Now and quote requests answer `CUSTOMER_BANNED`)
- [x] Service rules that need bookings (from 3.4): a paused service takes no new bookings while its existing ones go ahead; a service with bookings not finished can't be deleted (`SERVICE_IN_USE`, the app offers pause); bookings snapshot the service's name and price
- [x] Pausing a service waits until its pending requests are answered: done in 6.3 for Pending bookings; reschedule and quote requests join in 6.6 and 12.1
- [x] → Pending; auto-cancel job 1 hour before the start (`pendingDeadline`, `jobId` `auto-cancel_<id>`), reminders every 2 hours before the start (`pendingReminderTimes`, `BookingPendingReminder` for notifications) and a safety sweep every 5 minutes (`booking.pending-sweep`)
- [x] Wire the delete-account block from 1.5: `ModuleAccountDeletionChecks` (identity) returns `ongoing_service` while the customer has a booking or quote going (through the shared `BOOKING_FACTS`)

### 6.3 Confirm or decline
- [x] Admin/Owner confirm → Booked; removes the auto-cancel job (`POST /provider/bookings/:id/confirm` with the `version` the screen showed; refused from 1 hour before the start; the `booking.clear-timers` outbox handler removes the job). Since 6.4 confirm needs an operator (`memberId`) and dispatch owns the route
- [x] Decline with a required reason shown to the customer → Cancelled; slot released in the same transaction (`POST /provider/bookings/:id/decline`)
- [x] Pausing a service waits until its Pending bookings are answered (owner decided: 422 `SERVICE_HAS_PENDING` with `details.bookingIds`; confirmed bookings go ahead). Reschedule and quote requests join the same check in 6.6 and 12.1

### 6.4 Assign operator (Dispatch)
- [x] Assign at confirm (owner decided: no confirm without an operator free then; `POST /provider/bookings/:id/confirm` with `{ version, memberId }`, one transaction with the slot hold, now carrying `member_id`, and the `dispatch.assignments` row). The Owner, and Admins with Takes jobs on, can assign themselves; the picker (`GET /provider/bookings/:id/candidates`) uses 5.2 with names, roles and who has it now
- [x] Reassign a Booked job until it starts (`POST /provider/bookings/:id/assign`; `JOB_STARTED`, `SAME_OPERATOR`); `OperatorAssigned` event; job_assigned and job_unassigned lines in the member activity log (Jobs filter); assignments end with a cancelled, completed or expired booking
- [x] Finish 3.6: removing a member moves all their upcoming jobs to one replacement in the same transaction (`?replacementMemberId=`; `REPLACEMENT_NEEDED`, `REPLACEMENT_UNAVAILABLE`), and is blocked while they are on a job (`MEMBER_ON_JOB`). Someone with jobs can't stop taking jobs until they're reassigned. The team schedule and days-off check now see assigned jobs (`MEMBER_JOBS`)

### 6.5 Cancel
- [x] Customer from Pending or Booked with a reason picked from the cancel sheet (`POST /bookings/:id/cancel`; `changed_plans`, `found_another_provider`, `wrong_details`, `other`, optional note); Admin/Owner from Booked with their own reason (`POST /provider/bookings/:id/cancel`; Pending is declined, `USE_DECLINE`). Slot released in the same transaction; the operator's assignment ends
- [x] Blocked within 2 hours of the appointment (`BOOKING_LOCKED`) and from On the way onward (`INVALID_TRANSITION`)
- [x] Who, when and why are kept in the status history (`reason_code` for the customer's pick) for the provider's booking detail and the customer's Cancelled by provider screen; showing them comes with the reads (6.7), telling the operator with notifications (Phase 10)

### 6.6 Reschedule
- [x] Pending: requested time simply changes (`POST /bookings/:id/reschedule`), with its slot hold; auto-cancel and reminders follow the new start
- [x] Booked: `reschedule_requests`, booking keeps its time; one waits at a time, the customer can withdraw it (`/reschedule/withdraw`); accept with an operator free at the new time (dispatch, `POST /provider/bookings/:id/reschedule/accept`, picker `?for=reschedule`) or decline with a reason (`/reschedule/decline`). Owner decided: no hold for the asked time, decline reason required, withdraw only
- [x] Pausing or deleting a service waits until its pending reschedule requests are answered (from 6.3)
- [x] Requests until `scheduled_at − 2h` (`rescheduleRequestDeadline`); expiry job at `scheduled_at − 1h` (`rescheduleAnswerDeadline`) plus a sweep, accept refused after it (`RESCHEDULE_EXPIRED`); telling both sides comes with notifications (Phase 10) from `RescheduleRequested` / `RescheduleRequestClosed`

### 6.7 Booking reads
- [x] Customer My Bookings: Active, Payment due, Past (All / Completed / Cancelled; the app groups by month), `GET /bookings`, paged by cursor
- [x] Customer booking detail with "Step N of 6" timeline (date, time, who per step), the latest reschedule request and who cancelled, when and why (`GET /bookings/:id`)
- [x] Provider inbox: New (with Booked bookings waiting for a reschedule answer, tagged), Scheduled, Active, Payment, plus Past (owner decided); detail with the admin fee snapshot (`GET /provider/bookings`, `/:id`)
- [x] Operator My jobs: Today, Upcoming, Done (30 days, how each ended; Finished shows as Waiting for payment, owner decided) (`GET /provider/jobs`); paid in cash or by transfer joins with billing (Phase 9)

**Done when:** use cases §3, §5 and §8 pass, and §4 up to Booked.

---

## Phase 7: Real-time and chat

### 7.1 Socket gateway
- [x] Socket.IO gateway with JWT auth (check the session at connect, and disconnect a session's sockets when it ends, so log out is instant there too); rooms `booking:{id}`, `user:{id}`, `org:{id}` (Owner and Admins only, owner decided), `session:{id}` with access checks; a minute's re-check of sessions, memberships and jobs
- [x] Booking status changes broadcast to the booking, org and customer rooms (`BookingUpdate`, from the worker through Redis)
- [x] Reconnect: clients fetch everything after their last id (`GET /bookings/updates`, `GET /provider/bookings/updates`; owner decided the feed)

### 7.2 Messaging
- [x] One thread per customer and provider org, created on Ask a question or first booking
- [x] Members: customer, Admins, Owner always; operator joins when given the job (at Booked), leaves at Completed, Cancelled or reassignment (status lines)
- [x] Operators read the whole thread, send only while joined, and see only threads of their customers
- [x] Message kinds: text, photo (Media), status line (every status change, owner decided), booking card; sender name and role; no read receipts
- [x] Open booking strip data; written to Postgres first, then socket (push from `MessageSent` in 10.2)
- [x] Soft warning for phone numbers and WhatsApp links (owner decided: the sender confirms, `CONTACT_DETAILS`)
- [x] `MessageSent` event

**Done when:** use cases §10 pass.

---

## Phase 8: Doing the job and live tracking

### 8.1 On the way and tracking
- [x] Booked → On the way by the assigned operator; requires an assignment and a first location point; from 2 hours before the start (owner decided)
- [x] Tracking session with a short-lived token scoped to the booking
- [x] `POST /tracking/{bookingId}/points` in batches, idempotent on `client_point_id`
- [x] Latest point in Redis, broadcast to `booking:{id}`, rough ETA (straight line × 1.4 at 25 km/h until a maps provider; owner decided)
- [x] Points refused once the booking leaves On the way; stop signal sent on the socket (push with 10.2)
- [x] Gap logging and the tracking-gap metric; raw points kept 30 days, summary on the booking

### 8.2 On progress and Finished
- [x] On the way → On progress (ends tracking)
- [x] Work evidence photos per the category rule (≥ 1, or off for Massage) and a note: up to 10 photos, locked from Finished
- [x] On progress → Finished by the operator or Admin/Owner: moved to 9.1 with the final invoice (decided 2026-12-19; done in 9.1)

### 8.3 No-shows and lateness
- [x] "Customer not there" unlocks 30 minutes after arrival, needs a photo → Cancelled (no-show)
- [x] "Technician didn't come" unlocks 1 hour after `scheduled_at` when not On the way → Cancelled, report opened in 13.1 (the event is there; the report comes with 13.1)
- [x] "Running late" job when On the way passes its ETA by 30 minutes (the Needs action item comes with 10.x)

**Done when:** use cases §16 pass, and the rest of §4.

---

## Phase 9: Billing for standard bookings

### 9.1 Final invoice
- [x] Invoice lines, Subtotal, Sernus admin fee line (struck through, "Free" while waived), Total
- [x] Only Admin/Owner edit, and only the draft; Submit locks it for good (decided 2026-12-22, replacing revisions after sending)
- [x] Immutable once paid; `InvoiceIssued` event
- [x] On progress → Finished (moved from 8.2): by the member on the job or the Owner/an Admin, with ≥ 1 evidence photo unless the category has photos off; issuing the invoice finishes the job; `finished` line in the activity log
- [x] Finish drafts the invoice (the team only); the Owner or an Admin sends it to the customer (decided 2026-12-22)

### 9.2 Payments
- [x] Manual transfer, QRIS and cash as rules of the `Payment` aggregate (decided 2026-12-23: the `PaymentMethod` port comes with a gateway)
- [x] Payment details from the provider's main account or QR code
- [x] Transfer/QRIS: customer uploads proof; Admin/Owner confirms or rejects with a reason; customer can pay again
- [x] Cash (standard only): customer "I paid in cash", then only the operator who did the job confirms "Cash received" or "Not received"; no manual reminder button (decided 2026-12-23: the automatic reminders in 9.3 only)
- [x] "Not received" keeps the booking Finished and sends `CashNotReceived` for the case in 13.1; no new payment until Sernus acts
- [x] Finished → Completed on confirmation, invoice `paid`, `PaymentConfirmed` event (moved from 9.3, decided 2026-12-23)

### 9.3 Completion and stuck payments
- [x] Admin fee entry written on Completed (Rp 0 while waived), in the confirming transaction
- [x] Customer reminders at +1h, +2h, +3h after the invoice is sent or a rejection (decided 2026-12-24); provider's "Customer didn't pay" opens at +5h (unlock time on the payment screen; the report itself in 13.1)
- [x] Provider reminders at +1h, +2h after proof or cash tap (whoever can confirm); customer's "Report a payment problem" opens at +3h (unlock time; the report in 13.1)
- [x] Confirming removes the timers; reminders are `PaymentReminderDue` / `PaymentConfirmReminderDue` events, sent as push in Phase 10 (decided 2026-12-24)

**Done when:** use cases §6 pass: a full standard booking runs from Book Now to Completed through the API. Done 2026-12-17: `apps/api/test/standard-journey.e2e-spec.ts` runs sign-up, setup, approval, invites, Book Now, confirm, trip, job, evidence, invoice, payment and Completed through the HTTP API only.

---

## Phase 10: Notifications

### 10.1 In-app notifications
- [x] Listeners on domain events decide who gets what (`notifications.notify` on 20 events; pure rules in `notification-rules`; decided 2026-12-25)
- [x] Customer flat list
- [x] Provider Needs action (stays until the work is done, resolves itself; shared by the Owner and Admins) and Updates (newest first; the app groups them by day in the reader's time zone)
- [x] Menu red dots and bell count; mark read (per person)
- [x] Text rendered in the recipient's `locale` (server-side catalogs in the notifications module, worded when read)
- [x] Channel preferences (bookings and quotes, payments, chat, team, news; push only, news starts off)
- Not yet: quotes due (12.x); job starting soon came with 10.2, review lines with 11.1

### 10.2 Push and reminders
- [x] FCM via `firebase-admin` (log-only until `FIREBASE_SERVICE_ACCOUNT_B64` is set); high priority for new bookings, assignments and chat; skipped for a device whose app is connected (presence); every line except the office's job updates; quiet hours 19:00–06:00 hold all but a new booking (decided 2026-12-26)
- [x] Reminders before the appointment (customer and operator, 2 hours before); still-Pending booking every 2 hours before its start (pushes the open item again); quote request with no quote 12 hours before its first date: with quote requests (12.1)
- [x] Push failure metric (`sernus.push.sends` by outcome); invalid tokens removed

**Done when:** use cases §11 pass.

---

## Phase 11: Reviews

### 11.1 Reviews
- [x] One review per booking after payment: stars and optional comment, within 30 days of completion (decided 2026-12-27)
- [x] Edit or delete within 1 day ("Edited"); provider reply stays (the provider gets a line); a deleted review can be written again
- [x] One public provider reply (Owner or Admin; edit or delete within 1 day, then a new one can be written)
- [x] Flags with reasons; flagged review stays visible until Sernus decides (13.3); a kept review is flagged again only after the customer edits it
- [x] Rating summary and breakdown excluding hidden reviews; See all reviews with star filters; ratings on search, profile and the customer's booking cards
- [x] `ReviewPosted`, `ReviewEdited`, `ReviewDeleted`, `ReviewReplied`, `ReviewFlagged` events; notification lines (Leave a review at Completed with no push, reply to the customer, new and edited reviews to the Owner and Admins)

**Done when:** use cases §7 pass.

### 11.2 Provider warranties (designed 2026-12-18)
- [x] Settings → Warranty: title, what's covered, length (days, months or years, up to 10 years), the services it covers; at most 20; Owner and Admins change them, Operators read (decided 2026-12-28)
- [x] Profile: Warranty row with each warranty's active services
- [x] Final invoice: a copy of the warranties covering the booked service, kept when it's sent, each ending the length after the day the job was marked Finished

**Done when:** use cases WR-01 to WR-06 pass.

---

## Phase 12: Service by Quote

### 12.1 Quote request
- [x] Brief: one or several days, location, budget range, notes, answers to the category's brief fields (checked against their definitions; stored by key), optional files (owner decided: start date + 1–14 days in a row, within 180 days; budget min and/or max; up to 5 `brief_file`s; `POST /quote-requests`, `booking.quote_briefs`)
- [x] Custom request (no service) under the customer's project name; minimum notice for named quote services
- [x] → Quote requested; auto-cancel 6 hours before the first date (reminder 12 hours before; requests at least 6 hours ahead); editable while Quote requested (`PUT /bookings/:id/brief`; new dates restart both jobs through `QuoteBriefEdited`); provider declines with a reason; the customer withdraws until a quote is accepted (`POST /bookings/:id/cancel`); the safety sweep covers requests too
- [x] Pausing or deleting a service waits until its pending quote requests are answered (from 6.3)

### 12.2 Quotes and terms
- [x] Quote lines, total including the admin fee once, schedule, expiry (owner decided: invoice line limits; the provider's own 1–14 days with start and end times, within 180 days; expiry 3 days by default, at most 6 hours before the first day; `POST /provider/bookings/:id/quote`; lines and schedule as jsonb in `booking.quotes` instead of `booking_days`)
- [x] Deposit off by default, 10–50% in steps of 10 (of the total, rounded up to Rp 1.000)
- [x] Terms required: Flexible, Standard, Strict templates, editable; one saved slot per provider (`GET /provider/quote-terms`, `PUT /provider/quote-terms/saved`; template text is a placeholder until the owner sends the wording)
- [x] Revisions (each with its own expiry; the customer sees the latest); expiry job per revision → Expired, plus a 5-minute sweep; days nobody is free come back as `busyDates` (a warning). Accepting an older revision is refused with accept in 12.3
- [x] `QuoteSent` event (customer lines Quote received / Quote updated; Quote expired to both sides)

### 12.3 Accept and deposit
- [x] Accept with terms agreed → Deposit due or Booked (latest revision only; holds every quoted day, refused with the taken days when nobody is free)
- [x] Deposit payment (transfer/QRIS) confirmed by Admin/Owner → Booked (24 h to pay, never past 6 h before the first day; reminders 12 h and 2 h before; expiry job + 5-minute sweep; rejection gives a fresh 6 h; a waiting proof is never auto-cancelled and reminds the provider)
- [x] Lock rules: locked after the deposit; 2h rule before the first day without one (cancel while Deposit due until a proof is sent; no in-app reschedule for quotes)

### 12.4 Person in charge
- [x] Assign PIC after Booked; change any time before Finished (customer told); Owner can assign themselves (anyone who takes jobs can be PIC; free on every remaining day)
- [x] PIC reminder job before the start when nobody is assigned (24 h and 2 h before the first day)
- [x] PIC starts (On progress, from 2 h before) and finishes with evidence (not before the last day); multi-day jobs; `PicAssigned` event

### 12.5 Balance and refunds
- [x] Balance = final invoice − deposit, transfer or QRIS only → Completed
- [x] Cancel after deposit by the provider only: records who asked, refund full, partial or none under the terms; full when the provider cancels on their own
- [x] Refund with transfer proof; refund screen data; `RefundRecorded` event

**Done when:** use cases §9 pass.

---

## Phase 13: Support and Sernus admin backend

### 13.1 Reports and disputes
- [x] Support module with its own `support` schema
- [x] Reports from bookings, quotes, chats, provider profiles, jobs and Help; reference and statuses (sent, reviewing, waiting, resolved); one open per subject, 3 from Help, 30 days after a booking ends (decided 2026-12-22)
- [x] Sernus replies (a thread per side; the other side sees it once asked); My reports for customers, Reports for staff
- [x] Cash-not-received and payment-problem cases with both confirmations, times and chat: ask to pay by transfer or QRIS, mark received; Technician didn't come opens the customer's report
- [x] Refund requests with amount and pay-by date (reminders the day before and on the day); Sernus-paid refund when the deadline is missed (the statement line comes with 13.2)
- [x] Reopen a wrong final invoice: Sernus support, once, before any payment is submitted; back to a draft, the customer is told (decided 2026-12-22)
- [x] `ReportOpened`, `ReportResolved` events (plus `ReportMessageSent`, `ReportPaymentAction`, the refund request events) and their notifications

### 13.2 Admin fee statements
- [x] Monthly statements for the month before (WIB), businesses with activity only: fees on completed bookings plus Sernus-paid refunds (support registers its source with billing's `SernusRefunds`); due the 15th; Waived when nothing is due; `ADM-YYMM-NNNN` (decided 2026-12-23). Runs as an idempotent housekeeping task every 15 minutes, so a missed 1st catches up
- [x] Proof upload (Owner and Admins), Sernus marks paid or rejects with a reason, reminders at 09:00 WIB on the 12th and 15th plus by hand from S01
- [x] Overdue on the 16th; `bookings_paused` on the 22nd, cleared by a proof or payment
- [x] "Statement job missed" gauge (`sernus.billing.statements_missing`); `StatementIssued` and the other statement events, with their notifications

### 13.3 Admin operations
- [x] Suspend and reinstate a provider with a reason; banners data (`POST /admin/providers/:id/suspend|reinstate`; `ProviderBusiness.suspension`; Pending work cancelled by `booking.cancel-on-suspension`; confirm, send and accept quote refused with `PROVIDER_SUSPENDED`; decided 2026-12-23)
- [x] Review flag decisions: hide, keep, ask the customer; both sides told (`/admin/reviews`; ask = 7 days to edit or delete; show again; a note for each side, never in a line; `ReviewFlagDecided`; decided 2026-12-23)
- [x] Account support: find, unlock, change email, resend links, delete (blocked during an ongoing service) (`/admin/accounts`; contacts masked; a check code on every action, staff email changes need the Owner or an ID; the email applies at once and the old confirmed address is told by `EmailChangedBySupport`; decided 2026-12-23)
- [x] Ban customers; payment-method re-review after approval (warnings and bans: `/admin/accounts/:id/warn|ban|unban`, read only while banned, Pending work cancelled by `booking.cancel-on-ban`; re-review: new methods `pending` once live, `POST /admin/providers/:id/payment-methods/:methodId/approve|reject`, Recently rejected for 30 days; decided 2026-12-23/24)
- [x] Masked contacts with logged reveal; chats visible only inside a report (`POST /admin/accounts/:id/reveal`: one field, a reason code, `account.contact_revealed` in the admin log, the holder not told; report chats from 13.1; decided 2026-12-24)
- [x] Categories and areas management, including each category's rules and its brief fields (add, edit, reorder, remove questions); "Other" suggestions (add, merge, decline) (categories done: `/admin/categories`, hide, delete unused, reorder, briefs keep their questions, jobs keep their photo rule; suggestions done: `/admin/category-suggestions` merge or decline with a reason code; areas done: `/admin/areas` rename, reorder, hide and show (no new picks, existing coverage keeps serving), go live once the boundary is loaded; decided 2026-12-24)

**Done when:** use cases §17, §18 and §19 pass, and every GAP-01 to GAP-24 case is covered by a test.

---

## Phase 14: Client foundations

### 14.1 Translations
- [x] `packages/i18n` with `en` files and typed keys (`@sernus/i18n`: ICU messages in TypeScript, namespaces `common`, `customer`, `provider`, `admin`; `locales`, `pickLocale`; tests check every locale has the English keys and arguments and every message parses; decided 2027-01-13)
- [x] `next-intl` in `apps/web` with locale URLs (customer pages under `/[locale]`, `/` → `/en`; `/provider` and `/admin` without a prefix; locale from `next/root-params` (Cache Components); each app's browser gets only `common` plus its namespace; translated 404; decided 2027-01-14)
- [x] `i18next` + `expo-localization` in both Expo apps (`src/utils/i18n.ts`: the phone's language via `pickLocale`, `common` plus the app's namespace, ICU via `i18next-icu`; placeholder copy and tab titles moved to keys, `copy.ts` files gone; decided 2027-01-15)
- [x] `formatRupiah` and date helpers take a locale; move placeholder copy to keys (money reads "Rp 250.000" in every language, so `formatRupiah` takes none (owner decided 2026-12-24); date helpers in `@sernus/i18n` take the locale and a time zone; placeholder copy moved in the web and mobile parts; decided 2027-01-16)

### 14.2 API client and mocks
- [x] Regenerate `@sernus/api-client` from `/docs-json` (215 paths; duplicate operation id fixed, `BusinessProfileController`; the openapi e2e checks ids are unique; regenerate whenever routes change, no CI freshness check yet; decided 2027-01-17)
- [x] Shared MSW handlers typed from `@sernus/contracts` (`@sernus/api-mocks`: `mockApi` keyed by the generated routes, `apiError` in the contracts error shape, `networkError`; `createApiServer` fails unhandled requests; started in both Expo apps' Jest setup; the client looks `fetch` up per request; decided 2027-01-18)
- [x] Socket client helper with reconnect and fetch-since-last-id (`createRealtime` in `@sernus/api-client/realtime`: token at each connect, refresh on refusal (3 at most), re-watch bookings, catch up from the newest update id through the feed, each update once, `onResync` when the gap can't be filled, payloads checked against contracts; decided 2027-01-19)

### 14.3 Shared UI and tooling
- [x] Align neutrals and status colours with the Figma variables; leaf-green placeholder resolved (tokens from Figma variables only, `figma/sernus-colour-variables.json` checked by tests; status badge 24 px chip; button bar gap 12 px; decided 2027-01-24)
- [x] `packages/mobile-ui` for components shared by both Expo apps (`Text`, `StatusBadge`, `ButtonBar` with the button order rule; Jest in the package; Button, Header and cards come from Figma with their screens; decided 2027-01-22)
- [x] Web test tooling: Vitest + React Testing Library + jsdom, Playwright (MSW through `@sernus/api-mocks`, `renderWithIntl`; Playwright against a production build, desktop and Pixel 7; new CI job; decided 2027-01-20)
- [x] Mobile offline outbox (TanStack Query paused mutations) and session handling (`useSession`, Secure Store) (`@sernus/mobile-core`, token refresh in `@sernus/api-client`, outbox encrypted on the device, warn then discard at sign-out; decided 2027-01-21)

### 14.4 Error reporting in clients
- [x] `@sentry/nextjs` in web; `@sentry/react-native` with the Expo plugin in both apps; source maps from CI and EAS (one project per app, no user on errors, same privacy as the API; uploads only from deploy builds with `SENTRY_AUTH_TOKEN`, set in Phase 18; decided 2027-01-23)

**Done when:** a sample screen in each app renders translated text and loads data through the generated client, with MSW in tests.

---

## Phase 15: Customer mobile app (C01–C09)

For each item: build from Figma with `figma-screen`, test first, MSW in tests, then against the real API.

- [x] 15.1 Log in, sign up, phone code, forgot password, profile, addresses (C08) — log in, sign up and phone code done (decided 2027-01-27); forgot password done (decided 2027-01-28); profile, log out, delete account and settings done (decided 2027-01-29); account details, change phone and change password done (decided 2027-01-30); saved addresses list and add done with Google Maps (decided 2027-01-31); edit and delete address, the 10-address limit and Location off done (decided 2027-02-07)
- [x] 15.2 Home, search, providers list and filters, provider profile, saved providers (C01, C02) — API for card price, rating and price sorts, distance filter and count done (decided 2027-02-01); Providers tab, Search, filter sheet and Choose location built (decided 2027-02-02); provider profile, Provider Gallery and Provider Reviews built (decided 2027-02-03; Book now and chat open Coming soon); Saved providers built (decided 2027-02-04); Home built (decided 2027-02-05; the bell and the active booking open Coming soon until notifications and booking detail are built)
- [x] 15.3 Book Now form, summary, confirmation, booking detail with timeline, reschedule and cancel (C03)
- [x] 15.4 My Bookings tabs (C04)
- [x] 15.5 Live tracking card on On the way
- [x] 15.6 Chat (C07) — API: own unread counts, current operators and last sender names (decided 2027-02-14); app: Chats list (unread counts, "Rudi: …" / "You: …"), Empty, guest tab, the thread (header, booking strip, day rows, bubbles, booking cards, automatic lines, the new thread's tip), sending with Not sent and retry, the contact-details warning, photos (attach sheet, sending, viewer), read marks, the Chat tab dot, live messages over the socket, and chat from the provider profile and booking detail (decided 2027-02-15)
- [x] 15.7 Notifications and push (C05)
- [x] 15.8 Payment screen, invoice, review — Finished detail, the payment screen (Bank transfer, QRIS, Cash, proof upload, Waiting for connection; Copy, PDF proofs and Save QR code need a new dev build) and reviews (Leave a review, Edit, Delete, the Completed Receipt and Your review cards) built (decided 2027-02-16); receipt numbers and Download receipt deferred
- [ ] 15.9 Request a Quote, quote review, deposit, refund screen (C06). In four parts (owner, 2027-02-16): [x] 1. request form, Edit request, Requested detail, Withdraw (the API's 7 quote steps); [x] 2. quote received: review, accept sheet and terms, Request changes (a chat message), newer quote, expired and declined; [x] 3. deposit and balance payment, deposit review and rejected, Booked, On progress and the person in charge, Finished, Completed; [ ] 4. cancelled and refund states
- [ ] 15.10 Help, terms, report a problem, My reports (C09)
- [ ] 15.11 Edge-case screens (GAP frames) and offline "Waiting for connection"

**Done when:** a customer can do every customer step of a standard and a quote booking on an Android device.

## Phase 16: Provider mobile app (P01–P12)

- [ ] 16.1 Log in, Owner sign-up, join by invite
- [ ] 16.2 Setup checklist, submit for review, status banners (P07)
- [ ] 16.3 Settings: profile, services, payment methods, hours, closed dates (P05)
- [ ] 16.4 Bookings inbox, confirm, decline, assign operator, reschedule answers (P01)
- [ ] 16.5 My jobs, On the way with `TechnicianTracker` (foreground service), evidence, finish (P02)
- [ ] 16.6 Quotes, quote builder, terms, PIC (P03)
- [ ] 16.7 Invoice editing, payment confirmation, cash flow, refunds
- [ ] 16.8 Chat (P08)
- [ ] 16.9 Notifications on start, Needs action, red dots, push (P09)
- [ ] 16.10 Team, invites, days off, schedule, activity log (P06, P10)
- [ ] 16.11 Reviews and replies, reports, admin fee statements (P11, P12)
- [ ] 16.12 Category wording (job / session / event) across the app

**Done when:** an Owner, an Admin and an Operator can each do their part of a standard and a quote booking on Android.

## Phase 17: Sernus admin web (S01)

- [ ] 17.1 Log in, audit log view
- [ ] 17.2 Provider review queue, approve, ask for changes, reject, suspend
- [ ] 17.3 Reports and disputes
- [ ] 17.4 Admin fee statements
- [ ] 17.5 Accounts, review flags, categories and areas, overview

## Phase 18: Customer web and provider web

- [ ] 18.1 Customer web: SEO provider and category pages (server components, cached), PWA, the flows from Phase 15, including the `/reset-password` and `/confirm-email` pages for email links and `/.well-known/assetlinks.json` for Android App Links (customer app `/reset-password`, provider app `/j`; SHA-256 of each app's EAS signing certificate)
- [ ] 18.2 Provider web `/provider`: left rail with Team and Settings, the flows from Phase 16
- [ ] 18.3 Playwright key flows: sign-in, search, Book Now, Request a Quote, pay and confirm, provider confirm and assign

---

## Phase 19: Launch readiness

- [ ] Resolve open decisions and swap fake adapters: WhatsApp/SMS, email, maps ⚠
- [ ] Tax treatment of the admin fee ⚠
- [ ] Decide on two-factor for Sernus admin log in (deferred 2026-12-10)
- [ ] Production bucket: create it, set the `S3_*` references on api and worker, and add a CORS rule for each web origin (architecture.md → Deployment on Railway → Object storage)
- [ ] Create the production Sernus admin with the admin command (README → Scripts)
- [ ] Only if the API will run more than one instance: move the rate-limit counts to Redis first (architecture.md → Auth, roles and multi-tenancy → Rate limits)
- [ ] Sentry: create the `sernus-web`, `sernus-customer` and `sernus-provider` projects; set `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_APP_ENV`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` on the web service and `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_APP_ENV`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` in each app's EAS environments (decisions 2027-01-23)
- [ ] Railway staging and production: five services, pre-deploy migrations, backups and a tested restore (api/worker image ready: `apps/api/Dockerfile`; service settings in architecture.md → Deployment on Railway)
- [ ] Move the Railway setup into Infrastructure as Code (`railway config pull` → `.railway/railway.ts`) once it covers Dockerfile path, watch paths and backups
- [ ] Grafana dashboards (JSON in `infra/grafana/dashboards/`), the 15 email alerts, uptime checks
- [ ] Tracing (CLAUDE.md pre-launch checklist)
- [ ] Mobile performance pass (CLAUDE.md pre-launch checklist)
- [ ] Maestro flows for both apps
- [x] EAS build profiles for both apps: development (dev client APK), preview (internal APK), production (app bundle); decided 2027-01-26
- [ ] Link both apps to EAS projects (`eas init`) and set `EXPO_PUBLIC_API_URL` in each EAS environment
- [ ] Play internal testing for both apps, store listings
- [ ] Terms of use and privacy policy content
- [ ] Indonesian trademark filing for Sernus (classes 9, 35, 37, 42)
- [ ] Onboard the first Bekasi providers
