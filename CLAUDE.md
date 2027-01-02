# CLAUDE.md — Sernus

Sernus (Service Nusantara) is a services marketplace for Indonesia, launching in **Bekasi**. Customers book a provider business in one of two ways: a **Standard Service** (Book Now, straight into an hourly slot) or a **Service by Quote** (Request a Quote, price and terms agreed first, optional 10–50% deposit, can span several days). Provider staff are operators (technicians), admins (dispatchers) or owners (both); the Owner signs up and others join by invite. Sernus approves every provider before it goes live. An admin confirms the booking and assigns an operator (or a person in charge, PIC, for quote jobs), who shares live location on the way (Standard only), does the job and uploads evidence; the provider issues the final invoice. The customer pays the provider directly by bank transfer, QRIS or cash, and both sides confirm. Sernus earns a flat Rp 5.000 admin fee per booking (waived at launch), billed to providers monthly. There are two apps, customer and provider, each on mobile (separate Expo apps) and web (Next.js), plus a Sernus admin on desktop web. Solo project by Zahid.

## Read these first

| File | What it holds |
| --- | --- |
| `docs/architecture.md` | System design: apps, NestJS modules, data model, booking state machine, jobs, real-time, tracking, payments, auth, deployment |
| `docs/product.md` | Business, roles and permissions, accounts, onboarding and go-live, category rules (work word per category), team and scheduling, booking and quote flows and rules, payments and cash, admin fee, chat, notifications, reviews, reports, Sernus admin |
| `docs/use-cases.md` | Every designed flow as positive, negative and edge cases with IDs (use as acceptance tests), plus the gaps not designed yet |
| `docs/design.md` | Figma pages (C/P/S), frame naming, status names, components, notification icons, brand and colours |
| `docs/decisions.md` | Decision log, open decisions, and known mismatches to resolve |
| `docs/handoff.md` | Open handoffs between the design chat and the development chat |
| `docs/roadmap.md` | Build order as one checklist (API first, clients later): work top to bottom, one feature at a time, tick boxes as work lands |
| `README.md` | Setup, first run, scripts |

If the code disagrees with these docs, ask before changing either. Product rules in `docs/product.md` are decisions the owner made. Don't change them without asking.

## Repo map

```
apps/api       NestJS 12 modular monolith (ESM). main.ts = HTTP + WebSocket, worker.ts = BullMQ worker
apps/web       Next.js 16 App Router: [locale]/(customer) pages (/en/...), /provider provider web, /admin; next-intl
apps/mobile-customer   Expo SDK 58 customer app "Sernus" (id.sernus.app, expo-router), Android first
apps/mobile-provider   Expo SDK 58 provider app "Sernus Provider" (id.sernus.provider) for operators, admins, owners, Android first
packages/contracts   Zod schemas + shared types (booking states/transitions, requests, socket events)
packages/api-client  openapi-fetch client generated from the API's /docs-json; /realtime: socket client (reconnect, catch-up)
packages/api-mocks   MSW handlers for client tests (mockApi keyed by the API's routes, apiError, createApiServer)
packages/mobile-ui   React Native components shared by both Expo apps (Text, Button, TextField, CodeInput, FormBanner, TopBar, StatusBadge, ButtonBar, page transitions); Jest inside
packages/mobile-core Session and offline outbox for both Expo apps (token store in Secure Store, encrypted outbox, AuthProvider/useAuth)
packages/ui-tokens   Brand colors, Figtree type scale, spacing, formatRupiah
packages/i18n        ICU translation messages (TypeScript, typed from en), locales, pickLocale for every app
packages/tsconfig    Shared tsconfig for packages
brand/               Logo mark SVG + brand/_source/generate-app-icons.py (regenerates both mobile apps' icons and splash)
```

## Commands

```bash
pnpm install                 # Node 24, pnpm 12 (corepack enable). Runs prisma generate.
pnpm infra:up                # Postgres (PostGIS) + Redis in Docker
pnpm build --filter "./packages/*"   # build shared packages before typechecking apps
pnpm dev | build | typecheck | lint | test   # Turborepo across the workspace
pnpm --filter @sernus/api test             # Vitest unit tests
pnpm --filter @sernus/api test:e2e         # needs infra:up and apps/api/.env
pnpm --filter @sernus/web test:e2e         # Playwright: builds the web app and tests it on port 3101 (first time: pnpm --filter @sernus/web exec playwright install chromium)
pnpm --filter @sernus/api dev:worker       # run the worker
pnpm db:migrate              # prisma migrate dev (apps/api)
pnpm --filter @sernus/api-client generate  # regenerate the API client from a running API
cd apps/mobile-customer && npx expo install <pkg>   # always use this for mobile deps (SDK-matched versions); same in apps/mobile-provider. Dev deps: add `-- -D` (pnpm rejects `--dev`)
```

## Conventions

**Architecture**
- DDD + Clean Architecture + TDD. Each module in `apps/api/src/modules/<name>/` has these layers:
  - `domain/`: entities, value objects, domain events. Plain TypeScript, no NestJS or Prisma imports.
  - `application/`: use cases, plus the ports (interfaces) they need.
  - `infrastructure/`: Prisma repositories and adapters that implement those ports.
  - `presentation/`: controllers and gateways.
- Write domain logic test-first. The booking state machine must be unit-testable without Nest.
- Modules never read another module's tables. Each one owns a Postgres schema (`@@schema("booking")` and so on). Modules talk only through exported services and domain events.
- Events that must not be lost go through the transactional outbox: write the `outbox_events` row in the same transaction as the state change, and the worker publishes it. In-process `@nestjs/event-emitter` is only for reactions that can be rebuilt.
- The server owns the booking state machine. Clients request transitions, and the server checks the actor's role, the current status and the timing rules. Every transition is guarded by the `version` column (optimistic locking). It also writes a `booking_status_history` row and an outbox event in the same transaction.
- Put external services behind ports: `PaymentMethod` (added with the payment gateway; manual payment rules live in billing's `Payment` aggregate, decided 2026-12-23), `StoragePort` (Railway Buckets, S3-compatible), push, and `TechnicianTracker` on mobile.

**Code**
- The API is ESM only. Relative imports end in `.js`. Use `import.meta.dirname`, not `__dirname`. Tests use Vitest (`vi.fn()`).
- Validate requests and socket payloads with the Zod schemas from `@sernus/contracts`. Add new shared shapes there first.
- Store money as integer Rupiah, never floats. Format it with `formatRupiah` from `@sernus/ui-tokens` ("Rp 250.000" in every language). Format dates and times with the helpers in `@sernus/i18n` (`formatDate`, `formatTime`, `formatDateTime`, `formatTimeRange`, `formatMonth`), passing the locale and the clock's time zone.
- Brand colour is Very Peri `#6667AA` with Eggshell Blue `#9CC9C6` (teal `#0E7C7B` retired Dec 2026). Take colors from `@sernus/ui-tokens` (`colors.brand.primary` and friends, `colors.neutral.ink` / `muted` / `line` / `bg` / `white`, `colors.grey.*`, the hues, and by meaning `colors.tone.<info|action|problem|done>`, `colors.availability`, `colors.action.delete`) (web: the Tailwind theme in `globals.css`), never hard-coded hex values. Tokens are the Figma colour variables only (owner, 2026-12-25), exported to `packages/ui-tokens/figma/sernus-colour-variables.json` and checked by tests; a colour Figma only draws is asked for through `docs/handoff.md`.
- Store timestamps in UTC and convert in the clients (Indonesia spans three time zones).
- Ids are UUIDv7 (`uuid` v7). Bookings also get a human-friendly `reference_no` in the format `SRN-YYMM-NNNN` (e.g. `SRN-2611-0042`: a per-month counter from 1, 5 digits past 9999; `BookingReference` in contracts).
- Every provider-scoped query filters by `org_id` from the member's auth context, never from the request body.
- Prisma 7 uses the `prisma-client` generator with `@prisma/adapter-pg`. The generated client lives in `apps/api/src/generated/prisma` and is gitignored. Version-guarded updates and PostGIS queries use `$executeRaw` and `$queryRaw`.
- TypeScript is pinned to `~6.0.3` because the NestJS tooling doesn't support TS 7 yet.
- User-facing copy is English for now (Bahasa Indonesia later). Code, comments and docs are in English.
- Never hard-code user-facing text, in any app (customer, provider, admin; web and mobile). Use translation keys from `packages/i18n`: `next-intl` on web, `i18next` + `expo-localization` on mobile. Only `en` ships at launch; adding `id` later must need no code changes.
- Server-sent text (push, OTP email, system messages) is rendered in the recipient's saved `users.locale`. Format money and dates with `Intl` and the active locale.
- Provider-written content (service names, quotes, invoices) and chat are not translated.
- Provider roles are `owner`, `admin`, `operator` (not dispatcher or technician). A service's `service_type` is `standard` or `quote`.
- The work is always `job` in code, whatever the category. The word users see (job, session, event) and the doer's title (technician, therapist, person in charge) come from the provider's category (Business & Workflow → Category rules).
- Booking status names in code match Figma exactly (`pending` … `finished` … `cancelled`); "Payment due" is only a display label for `finished`.
- Accounts: phone + password log in; WhatsApp code (SMS fallback) only at sign-up and phone change; email links for confirmation and password reset. Customer and staff accounts are separate.
- Money rules: the Rp 5.000 admin fee and its launch waiver are snapshotted per booking; booking form, summary and confirmation never show the fee line. Cash is standard bookings only and confirmed by the customer, then the operator who did the job.
- A customer has at most one ongoing service per provider; chat is one thread per customer and provider.

**Testing**
- TDD: failing test first. Vitest for the API, web and packages; Jest + `jest-expo` + React Native Testing Library in the two Expo apps and `packages/mobile-ui` (only there).
- E2E: Supertest for the API, Playwright for the web, Maestro for mobile. Mock the API in client tests with MSW handlers typed from `@sernus/contracts`.
- Tests sit next to the file they test (`*.test.ts(x)`); API e2e specs stay in `apps/api/test/`. Build test data with builders, not copied fixtures.
- Full detail: `docs/architecture.md` → Testing.

**Logging**
- Errors go to Sentry with the shared privacy settings only (API `sentry-options.ts`, web `src/lib/sentry-options.ts`, mobile-core `sentryOptions`): never `Sentry.setUser`, and never attach personal data to an error, tag or breadcrumb.
- Log with the Nest logger backed by `nestjs-pino`: JSON, one line per event, with an `event` name (e.g. `booking.confirmed`) and ids only. Never log phone numbers, emails, names, addresses, passwords, codes, tokens, bank/QRIS/KTP data, chat text or location points.
- Never use booking, user or org ids as metric labels. Field list, levels and tools: `docs/architecture.md` → Logging and monitoring.

## Pre-launch checklist

Raise these with the owner when preparing a release candidate, a store submission or the production launch, and tick them off here once done.

- [ ] **Add tracing to the API, worker and web** (decided 2026-12-08 to defer it to the end of development): OpenTelemetry SDK with auto-instrumentation, trace context copied into BullMQ jobs and outbox events, export to Grafana Tempo, switch Sentry to `enableOpenTelemetrySetup: false`, fill `traceId`/`spanId` in logs. Details: `docs/architecture.md` → Logging and monitoring.
- [ ] **Mobile performance pass** (both apps): install Callstack's `react-native-best-practices` skill (`/plugin marketplace add callstackincubator/agent-skills`, then `/plugin install react-native-best-practices@callstack-agent-skills`), profile on the cheapest Android phone you target, and check startup time, list scrolling FPS, bundle and app size, R8 and 16 KB page-size alignment.

## Current state (as of 2026-11-30)

- Code is still the 2026-11-17 scaffold: all 12 API modules exist as empty layer folders, plus config validation, Prisma (no models yet), BullMQ queues, the Socket.IO Redis adapter, `/health` and Swagger at `/docs`.
- The web app has placeholder pages for the customer tabs, `/provider` and `/admin`. `apps/mobile-provider` has sign-in, Jobs, job detail and Profile placeholders, plus the `TechnicianTracker` interface. `apps/mobile-customer` (added 2026-12-08) has sign-in and Home, Providers, Bookings, Chat tab placeholders.
- Nothing is implemented in any domain module yet. What to build next is the first unticked item in `docs/roadmap.md` (starts with Phase 0: contracts, API plumbing, outbox, CI; then Identity).
- The product is designed far ahead of the code (customer app C01–C09, provider app P01–P12, Sernus admin S01 in Figma). Decisions from 2026-11-21 to 2026-11-29 aren't in code yet: see `docs/decisions.md` → Mismatches, especially the outdated enums in `packages/contracts`.
- Mobile test and lint tooling is installed in both Expo apps (Jest + jest-expo, RNTL, MSW through `@sernus/api-mocks` started in `src/utils/jest-setup.ts`, ESLint with eslint-config-expo; `pnpm test` and `pnpm lint` cover them).
- Session handling and the offline outbox are wired in both Expo apps (`@sernus/mobile-core`; `useSession()` in each app, `Stack.Protected` guards, token refresh in `@sernus/api-client`).
- `packages/mobile-ui` has `Text`, `Button`, `TextField`, `CodeInput`, `FormBanner`, `TopBar`, `StatusBadge`, `ButtonBar` (button order rule), `usePageTransitions` (one page transition in both apps) and `Skeleton` with `useShowSkeleton` (loading placeholders shown after 300 ms instead of spinners); the type scale and corners follow Figma (2027-01-27). Text follows the phone's text size up to 150%: use `useTextScale()` on any raw `TextInput`, because React Native ignores `maxFontSizeMultiplier` on Android (2027-02-16). Customer app sheets use `@/components/bottom-sheet` (React Native content in `RNHostView`, or taps inside never arrive on Android); both apps polyfill `Intl.PluralRules` for Hermes (2027-02-16). Customer screens with text fields scroll with `KeyboardAwareScrollView` from `react-native-keyboard-controller` (the keyboard covers edge-to-edge Android screens otherwise; dev builds from 31 Dec on include it). Cards come from Figma with their screens.
- Customer app: browsing is open (tabs for guests); log in, sign up, phone code, forgot password, Profile (from the Home avatar), Account details (name, email, Change phone with a code, Change password), Log out, Delete account, Settings and Saved addresses (list, add, edit, delete, the 10-address limit and Location off; Google Maps via `expo-maps`) are built (roadmap 15.1); the Providers tab (search, results, filter sheet, Choose location, save heart with the log in gate), Search, the provider profile (photo carousel, Share, four stats, Specialties, opening hours sheet, Provider details, Warranty, ongoing service, out of area), Provider Gallery, Provider Reviews, Saved providers (from Profile) and Home (greeting, categories, active booking, featured providers, How it works) are built (roadmap 15.2); the Book Now form (1–5 services, calendar and start times, saved address, notes, photo), the summary sheet, Booking sent (Lottie, submit motion) and the booking detail (status banner, timeline, doer card, reschedule, cancel, Technician didn’t come; opened from Home's active booking card, the profile's View booking and My Bookings) are built (roadmap 15.3); My Bookings (Active, Payment due with its dot, Past by month with the filter chips and counts, Leave a review / Book again / Request again, empty states; guests get Log in to see your bookings with Log in and Create an account) is built (roadmap 15.4); the On the way live location card (map, distance, arrival time, Location unavailable, Running late with Chat) is built over the app's socket, open while logged in and in the foreground (roadmap 15.5), and the card opens the full-screen live map (`/live-map/[id]`: pan and zoom, re-centre, Message, and its running late, location unavailable, waiting, job started and cancelled states; the desktop window waits for the web); Chat (the Chats list with unread counts, the guest tab, the thread with its booking strip, automatic lines, photos, Not sent and retry, the contact-details warning, read marks, the Chat tab dot and live messages; opened from Ask a question, the profile's Chat and the booking's Message / Chat) is built (roadmap 15.6); Notifications (the bell's list with unread lines, opening a line marks it read; the Bookings tab dot; push registration after log in or sign up, a tapped push opens its booking or chat) is built, with push waiting for `google-services.json` in the EAS file variable `GOOGLE_SERVICES_JSON` and the API's `FIREBASE_SERVICE_ACCOUNT_B64` (roadmap 15.7); the Finished booking detail (evidence, note, final invoice, payment states) and the Payment screen (Bank transfer with Copy, QRIS with Save QR code, Cash, a PNG/JPG/PDF proof, Waiting for connection) and reviews (Leave a review with the chips, Edit and Delete, the Completed Receipt and Your review cards) are built (roadmap 15.8; `expo-clipboard`, `expo-document-picker` and `expo-media-library` load when tapped and need a dev build made after they were added); Request a Quote (named or custom, start date sheet, days, saved address, the category's questions and budget, up to 5 files), Edit request, the quote detail in Requested (banner, Step 1 of 7, Your request, Withdraw request) and Quote received (the quote with its days, deposit and terms; Accept with the terms checkbox and its refusals; Request changes as a chat message; Decline), Expired, No response and Declined (part 2), and Deposit due (Pay deposit, Cancel booking, rejected, under review), Booked (person in charge, Payment with the balance from the API, the terms, Cancel or change via chat), On progress, Finished (balance due, the Pay balance screen) and Completed (Receipt, nothing to pay, Leave a review) (part 3), and the cancelled states with the refund (pending, partial, none, sent with Download proof; Deposit not paid, cancelled by either side or by Sernus) (part 4) are built (roadmap 15.9); every quote opens its quote detail; a notification also reloads the booking screens; the reset link opens the app via Android App Links once sernus.com serves `assetlinks.json`.
- Web test tooling is installed (Vitest + React Testing Library + jsdom with the shared MSW server, Playwright end-to-end in its own CI job).
- Error reporting: Sentry in the API, worker, web and both Expo apps (no DSN = off; source maps from deploy builds with `SENTRY_AUTH_TOKEN`). Logs (`nestjs-pino`) and OpenTelemetry metrics in the API and worker.
- EAS build profiles in both apps (`eas.json`: development dev client APK, preview APK on staging, production app bundle; `expo-dev-client` installed); not yet linked to EAS projects (`eas init` needs the owner's login). README → Running the mobile apps.
- Not installed yet: Maestro for mobile (decided, see architecture.md → Testing), address search and server geocoding (in-app maps are Google via `expo-maps`, key in the EAS variable `GOOGLE_MAPS_ANDROID_API_KEY`), WhatsApp/SMS and email providers, tracing (pre-launch checklist), masked calls, a payment gateway.

## Project skills (`.claude/skills/`)

- `new-module-slice`: build one use case through all four layers of an API module, test first, with outbox wiring.
- `state-transition`: add or change a booking status transition (contracts, guards, version lock, history, outbox, BullMQ timers).
- `figma-screen`: implement a Figma screen in web or mobile using Sernus tokens, copy and contracts.
- `sernus-mobile`: conventions for both Expo apps (structure, Expo Router, TanStack Query, styling, TDD). Use together with the official Expo skills.

## Design sources

- Architecture doc (source of `docs/architecture.md`): https://claude.ai/artifact/QDjrLmw4n9PLtNs3K1E9Yq
- Business and workflow doc (roles, flows, rules): https://claude.ai/artifact/UPcxcpVgR65Yg9vnpxTv2N
- Figma organisation guide (pages, frame naming, components): https://claude.ai/artifact/TNL88J6HvQdegsPrTGVRbe
- Figma UI mockups: https://www.figma.com/design/BvlJckdXtEHu1h1Oeg6QQi
- Brand canvas (logo, palette, app icon): https://claude.ai/artifact/2ZQdN8V8H8D64nYLQtnTL5

Keep the docs in sync: record every new decision in `docs/decisions.md` and the doc it affects, then apply the same change to the matching online doc above (Business & Workflow, Architecture, Figma guide). Say which online docs you changed.

## Design ↔ development handoff

The design chat can't message this chat. Changes pass through `docs/handoff.md`:
- Before UI work, or when the owner says "check design", read `docs/handoff.md` → For development and `git log --oneline -10 -- docs/design.md`. Build what's open, then tick it with the commit.
- When code or a decision changes what a screen should show, record it in `docs/decisions.md` as usual and add a line to `docs/handoff.md` → For design.
- The design chat commits only `docs/design.md` and `docs/handoff.md` (`docs(design): …`). Don't edit design.md's screen and colour sections; ask the owner instead.
