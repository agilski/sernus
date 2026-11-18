# Sernus architecture

Source: [Sernus Architecture Overview](https://claude.ai/artifact/QDjrLmw4n9PLtNs3K1E9Yq) (snapshot 2026-11-17). ORM decision updated to Prisma.

## Summary

Sernus runs as one NestJS modular monolith on Railway, backed by PostgreSQL and Redis. It serves three clients: a Next.js customer web app, a Next.js dispatch dashboard for provider staff, and a React Native (Expo) technician app. Everything is TypeScript, so types and validation are shared through `packages/contracts`.

| Layer | Choice | Why |
| --- | --- | --- |
| Customer web | Next.js (App Router) | Server rendering for SEO on provider profiles and category pages |
| Dispatch dashboard and admin | Next.js, same app as customer web at first (`/provider`, `/admin`) | Desktop-heavy work; one deploy while the team is one person |
| Technician app | React Native + Expo, Android first | Push, camera, and location while on the way |
| Backend | NestJS modular monolith | One deployable with clear module boundaries; split later only if needed |
| ORM | Prisma 7 + `@prisma/adapter-pg` | Chosen for its migration workflow and tooling (see decisions) |
| Database | PostgreSQL | Source of truth; PostGIS when distance search is needed |
| Jobs, real-time fan-out, cache | Redis | BullMQ for timed jobs (24h auto-cancel); Socket.IO adapter; latest locations |
| File storage | Railway Buckets (S3-compatible, private) | Booking photos, chat images, transfer receipts, served by presigned URLs |
| Push | Firebase Cloud Messaging | Android and iOS through Expo |
| Hosting | Railway | Web, API, worker, Postgres and Redis in one project |

Guiding principles:
- **Postgres is the source of truth.** Redis holds only queues, presence, and caches that can be rebuilt.
- **The server owns the booking state machine.** Clients request transitions; the server checks the role, the timing rules and the current status.
- **Modules talk through interfaces and domain events,** never by reading each other's tables.
- **One monorepo** (pnpm workspaces + Turborepo) with shared packages for types, Zod schemas, and the API client.

## System context

All three apps reach one API over HTTPS and WebSocket. Timed work such as the 24h auto-cancel and push delivery runs in a separate worker built from the same codebase (`apps/api/src/worker.ts`). Supporting services: Postgres, Redis, Railway Buckets, FCM, and later a maps provider, an email/OTP provider and a payment gateway.

## Client applications

| App | Users | Stack | Main jobs |
| --- | --- | --- | --- |
| Customer web | Customers | Next.js, installable as a PWA | Browse providers, book a slot, chat, pay, review |
| Dispatch dashboard | Provider owners, dispatch staff | Next.js route group `/provider` | Confirm Pending bookings, assign technicians, chat, edit and issue invoices, record payments |
| Technician app | Technicians, mostly Android | React Native + Expo | Assigned jobs, status updates, chat, photos, live location |
| Platform admin | Zahid | Next.js route group `/admin` | Onboard providers, manage categories, support, audit trail |

The customer web app calls the API from server components for public pages (cached, SEO-friendly) and from the browser for logged-in actions. Split the dispatch dashboard into its own Next.js app only if its bundle or release cadence starts to diverge.

## Backend modules

Each bounded context owns its tables (in its own Postgres schema), exposes a small service interface, and publishes domain events.

| Module | Owns | Publishes |
| --- | --- | --- |
| Identity | Users, sessions, OTP login, `user_identities`, push tokens | `UserRegistered` |
| Providers | Provider organizations, members and roles, service areas, bank and QRIS details | `ProviderApproved`, `MemberAdded` |
| Catalog | Categories (AC, Architect, CCTV, Promotion), service listings, price ranges | `ListingChanged` |
| Scheduling | Working hours, slot capacity, temporary slot holds | `SlotHeld`, `SlotReleased` |
| Booking | Booking aggregate, reference number, state machine, reschedule and cancel rules | `BookingCreated`, `BookingStatusChanged` |
| Dispatch | Technician assignment and reassignment | `TechnicianAssigned` |
| Messaging | One conversation per booking, messages, attachments, read state | `MessageSent` |
| Tracking | Location sessions and points during On the way | `TrackingStarted`, `LocationUpdated` |
| Billing | Final invoices, line items, payment records, proof of transfer, commission ledger and monthly statements | `InvoiceIssued`, `PaymentRecorded` |
| Reviews | Star rating and optional comment, unlocked after payment | `ReviewPosted` |
| Notifications | In-app notification list, push delivery, channel preferences | none (listens only) |
| Media | Uploads through presigned URLs, image processing | `MediaUploaded` |

How modules interact:
- **In-process events** (`@nestjs/event-emitter`) for reactions that can be rebuilt, like refreshing a cache.
- **Transactional outbox** for events that must not be lost. Write the event row in the same transaction as the state change, and the worker publishes it to BullMQ. Booking status changes and payments go through the outbox.
- **No cross-module table access.** It's enforced with a Postgres schema per module (`booking.*`, `billing.*`) and a lint rule on imports. The Prisma schema already declares the schemas: identity, providers, catalog, scheduling, booking, dispatch, messaging, tracking, billing, reviews, notifications, media, platform (outbox).
- **Clean Architecture inside each module.** Domain entities and the state machine stay free of NestJS and Prisma. Application services are the use cases. Infrastructure holds the Prisma repositories, which map Prisma types to domain entities.

## Core data model

The booking sits at the center. It links a customer, a provider organization, an assigned technician, one conversation, location sessions, and one invoice.

| Table | Key fields | Notes |
| --- | --- | --- |
| `users` | id, phone, name, email | One person can be a customer and a provider member |
| `user_identities` | user_id, kind (email/phone), value | So email and phone point to one account |
| `provider_orgs` | id, name, status, bank details, QRIS image | Status gates visibility: draft, approved, suspended |
| `provider_members` | org_id, user_id, role | Roles: owner, dispatcher, technician |
| `service_listings` | org_id, category_id, title, price_from, price_to | Prices in integer Rupiah |
| `bookings` | id, reference_no, customer_id, org_id, listing_id, scheduled_at, status, version, commission_rate | `version` for optimistic locking; commission rate snapshotted at creation |
| `booking_status_history` | booking_id, from, to, actor_id, reason, at | Audit trail and the source for cancellation reasons |
| `assignments` | booking_id, technician_id, assigned_by, active | Scopes chat and tracking access |
| `conversations` / `messages` | booking_id; sender_id, body, attachment_id, sent_at | Cursor pagination by message id |
| `location_points` | booking_id, technician_id, lat, lng, accuracy, recorded_at, client_point_id | Unique on client_point_id for idempotent uploads |
| `invoices` / `invoice_lines` | booking_id, status, total, revision; description, qty, unit_price | Immutable once paid |
| `payments` | invoice_id, method, amount, proof_media_id, recorded_by | Method: bank transfer or QRIS for now |
| `commission_entries` / `commission_statements` | booking_id, amount; org_id, month, total, status | Billed to providers monthly while payments are manual |
| `reviews` | booking_id, rating, comment | One per booking, only after payment |
| `notifications` | user_id, type, payload, read_at | Feeds the single flat notification list |
| `outbox_events` | id, type, payload, published_at | Read by the worker |

Use UUIDv7 ids (time-sortable) and a separate human-friendly `reference_no` for bookings. Store all money as integer Rupiah, never floats. Store all timestamps in UTC and convert in the clients.

## Booking lifecycle

Six main states plus one cancel exit: **Pending → Booked → On the way → On progress → Finished → Completed**, and **Cancelled**. Cancellation is possible only from Pending or Booked. From On the way onward, the booking can only move forward. `packages/contracts/src/booking.ts` has the transition map (`BOOKING_TRANSITIONS`).

| Transition | Who | Rule or job |
| --- | --- | --- |
| Created → Pending | Customer | Slot is held; a delayed job is scheduled for +24h |
| Pending → Booked | Dispatch staff | Removes the auto-cancel job |
| Pending → Cancelled | Dispatch, the customer, or the auto-cancel job | Declined, cancelled, or no confirmation within 24h; slot released |
| Booked → Pending | Customer reschedules | Allowed only more than 2h before the appointment; the provider must re-confirm |
| Booked → Cancelled | Customer or dispatch | Reason required; blocked within 2h of the appointment |
| Booked → On the way | Assigned technician | Requires an assignment; starts a tracking session |
| On the way → On progress | Assigned technician | Ends tracking; reschedule and cancel stay locked from here |
| On progress → Finished | Dispatch or technician | Final invoice issued by the provider |
| Finished → Completed | Dispatch staff | Payment recorded; review unlocked |

Scheduled jobs in the worker (BullMQ, Redis-backed; queue names in `apps/api/src/shared/infrastructure/queues/queue-names.ts`):
- **Auto-cancel**: a delayed job per booking with `jobId = booking id`, so confirming can remove it. As a safety net, a sweep every few minutes cancels any Pending booking past its deadline, in case a job was lost.
- **Reminders**: push to the customer and the assigned technician before the appointment. Push to dispatch when a Pending booking nears its 24h deadline.
- **Lock window**: no job needed. The 2h rule is checked at request time against `scheduled_at`.
- **Unpaid follow-up**: reminders while a booking sits in Finished.

Guard every transition with the `version` column (`UPDATE … WHERE id = ? AND version = ?`), so a customer cancel and a dispatcher confirm arriving at the same moment can't both succeed. Write the history row and the outbox event in the same transaction.

## Chat, real-time and notifications

Chat ships first. Calls come later, through masked numbers, so customer and technician phone numbers stay private. Messages are written to Postgres first, then sent out over the socket and push, so nothing depends on a connection staying open.

**Chat**
- One conversation per booking, opened when the booking becomes Booked. Participants: the customer, the provider's dispatch staff, and the assigned technician.
- Becomes read-only once the booking is Completed or Cancelled, after a short grace period.
- Supports text, photos (through Media), quick replies for technicians, and read state. Voice notes and a "call me" request are good next additions.
- Optional: detect phone numbers or WhatsApp links in messages and show a soft warning, to keep contact on the platform.

**Real-time**
- A Socket.IO gateway in the API service, authenticated with the same JWT. Rooms: `booking:{id}`, `user:{id}`, `org:{id}` (helpers in `packages/contracts/src/socket-events.ts`).
- The Redis adapter (`RedisIoAdapter`) lets multiple API instances share rooms.
- Clients reconnect and fetch everything after their last message id, so a dropped socket loses nothing.

**Notifications**
- The Notifications module listens to domain events and decides who gets what: an in-app row (the single flat list), plus a push when the user isn't connected.
- Push goes through FCM (or Expo's push service), with high priority for new bookings, assignments and chat.
- Keep channels pluggable: web push for the dispatch dashboard, and email or WhatsApp later for provider alerts.
- Technician onboarding should walk them through turning off battery optimization, since some Android brands delay pushes.

## Live technician location

Tracking runs only while a booking is On the way, so it stays cheap on battery and simple on Android permissions.

1. The technician taps "On the way". The API moves the booking, opens a tracking session, and returns a short-lived token that can only post locations for that booking.
2. The app starts a foreground service of the location type, using the while-in-use permission. This avoids `ACCESS_BACKGROUND_LOCATION` and its Play Store review. `apps/mobile/app.json` already sets this up: foreground service on, background location off.
3. Points are buffered on the device and posted in batches to `POST /tracking/{bookingId}/points`. Each has a client point id and a device timestamp, so retries are idempotent (`PostLocationPointsRequest` in contracts).
4. The API stores the points, keeps the latest position in Redis, and sends it to the `booking:{id}` room. The customer page shows the marker and a rough ETA.
5. When the booking leaves On the way, the server rejects further points and pushes a stop signal to the app.

Start with `expo-location` behind the `TechnicianTracker` interface (`apps/mobile/src/features/tracking/technician-tracker.ts`), and log gaps in the data on the server. If real devices show gaps, swap in a native Kotlin module or a paid library behind the same interface. Keep raw points for a limited time (for example 30 days), and keep a summary on the booking (start, arrival, distance).

## Payments and invoices

At launch the platform never touches money. Customers pay the provider directly by bank transfer or QRIS, and the provider records the payment.

1. Dispatch staff draft the final invoice, including extras agreed on site, and issue it. The booking moves to Finished.
2. The customer sees the invoice with the provider's bank details and QRIS image, and pays outside the app.
3. The customer can upload a transfer receipt as proof (optional).
4. Dispatch staff record the payment. The invoice locks, the booking moves to Completed, and the review unlocks.

Rules for the Billing module:
- Only provider members with the owner or dispatcher role can edit an invoice. The customer can only view it and upload proof.
- Each edit before payment creates a new invoice revision, so the customer always sees what changed.
- No edits after payment. A correction, if ever needed, becomes a separate adjustment record.

Put payment behind a `PaymentMethod` port from day one. Today's implementation is "manual". Adding a gateway such as Midtrans or Xendit later means a new adapter plus a webhook endpoint that records the payment automatically. Once a gateway is in, its marketplace split-payment feature (such as Xendit's xenPlatform) can take the commission at payment time.

**Commission per booking while payments are manual.** The platform never holds the money, so the commission is billed to providers afterward:
- Snapshot the commission rate on each booking when it's created, so later rate changes never affect existing bookings.
- When a booking is Completed, write a commission entry to a ledger in Billing, based on the recorded invoice total.
- Each month, generate a commission statement per provider. The provider pays it by transfer or QRIS, and the dashboard shows what's outstanding.
- Overdue statements can stop the provider from receiving new bookings.
- Commission gives providers a reason to under-report invoice totals and to take repeat customers off the platform. To counter that, have the customer confirm the amount paid, and keep reviews and booking history tied to completed on-platform bookings.
- Check the local tax rules for invoicing commission before launch.

## Auth, roles and multi-tenancy

A person has one user account and can hold many roles. They log in once, and their memberships decide what they can do in each provider organization.

| Role | Scope | Can |
| --- | --- | --- |
| Customer | Own bookings | Book, reschedule, cancel, chat, view invoices, upload proof, review |
| Provider owner | Their organization | Everything a dispatcher can, plus members, listings, bank and QRIS details |
| Dispatcher | Their organization | Confirm or decline, assign technicians, chat, edit and issue invoices, record payments |
| Technician | Bookings assigned to them | View the job, update status, chat, upload photos, share location |
| Platform admin | Everything | Approve providers, manage categories, support, view audits |

- **Login**: email OTP at launch, sent through a transactional email service. Add phone OTP over WhatsApp or SMS later. Login methods live in `user_identities`, so email and phone point to one account. Still collect a phone number at booking time, so the technician can reach the customer.
- **Tokens**: short-lived JWT access tokens plus rotating refresh tokens stored on the server, so a lost phone can be logged out remotely.
- **Authorization**: a NestJS guard plus a policy layer (CASL is installed). Every provider-scoped query filters by `org_id` from the member's context, never from the request body.
- **Defense in depth later**: Postgres row-level security on provider tables once more than one developer works on the code.
- **Audit**: who changed a booking status, an invoice or a payment is always recorded in history tables.

## Deployment on Railway

One Railway project with two environments, staging and production. Each runs the same five services.

| Service | Source | Notes |
| --- | --- | --- |
| `web` | `apps/web` | Next.js; public pages cached |
| `api` | `apps/api`, start `node dist/main.js` | HTTP and WebSocket; health check at `/health` |
| `worker` | `apps/api`, start `node dist/worker.js` | Same image, different start command; never exposed publicly |
| `postgres` | Railway database | Enable backups and test a restore before launch |
| `redis` | Railway database | Queues, socket adapter, latest locations |

- **Migrations** run as a pre-deploy command on `api` (`prisma migrate deploy`), so a failed migration blocks the release instead of breaking it.
- **Region**: deploy in the region closest to Indonesia that your Railway plan offers.
- **Object storage**: Railway Buckets (private, S3-compatible, one bucket per environment) behind a `StoragePort` interface. Clients upload directly with presigned URLs, so large files never pass through the API.
- **Mobile releases** go through Expo EAS: EAS Build for store binaries, EAS Update for JS-only fixes.
- **Observability**: Sentry on web, API, worker and mobile; structured logs that include booking reference numbers; an uptime check on `/health`.
- **CI**: GitHub Actions runs type checks, unit tests, and integration tests against a Postgres container. Railway then deploys `main` to staging and tagged releases to production.

## Scaling path

The design handles 5 providers on one small API instance. It reaches 100+ providers by adding instances and tuning, not by redesigning.

| Concern | At launch (~5 providers) | At 100+ providers |
| --- | --- | --- |
| API | One instance | Several instances behind Railway's load balancer; sockets shared through the Redis adapter |
| Worker | One instance | Separate queues for notifications, tracking, and housekeeping |
| Provider search | Simple SQL filters by category and city | PostGIS distance search, ranked by rating and response time |
| Technician app distribution | Internal testing on Google Play | Public Play Store listing; iOS if technicians need it |
| Provider onboarding | Done manually by the admin | Self-serve signup with admin approval |
| Tracking | `expo-location` | Native module or paid library if gaps appear |
| Payments | Manual transfer and QRIS | Gateway adapter with webhooks |
| Calls | Chat only | Masked numbers per booking |
