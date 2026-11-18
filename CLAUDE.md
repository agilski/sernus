# CLAUDE.md — Sernus

Sernus (Service Nusantara) is a services marketplace for Indonesia. Customers book a date and time slot with a provider business. The provider's dispatch staff confirm the booking and assign a technician. The technician shares live location on the way, does the job, and the provider issues a final invoice. The customer pays the provider directly by bank transfer or QRIS. Solo project by Zahid.

## Read these first

| File | What it holds |
| --- | --- |
| `docs/architecture.md` | System design: apps, NestJS modules, data model, booking state machine, jobs, real-time, tracking, payments, auth, deployment |
| `docs/product.md` | Business context, product rules (booking lifecycle, 2h/24h rules, invoices, reviews), screens, UI and brand |
| `docs/decisions.md` | Decision log, open decisions, and known mismatches to resolve |
| `README.md` | Setup, first run, scripts |

If the code disagrees with these docs, ask before changing either. Product rules in `docs/product.md` are decisions the owner made. Don't change them without asking.

## Repo map

```
apps/api       NestJS 12 modular monolith (ESM). main.ts = HTTP + WebSocket, worker.ts = BullMQ worker
apps/web       Next.js 16 App Router: (customer) pages, /provider dispatch dashboard, /admin
apps/mobile    Expo SDK 58 technician app (expo-router), Android first
packages/contracts   Zod schemas + shared types (booking states/transitions, requests, socket events)
packages/api-client  openapi-fetch client generated from the API's /docs-json
packages/ui-tokens   Brand colors, Figtree type scale, spacing, formatRupiah
packages/tsconfig    Shared tsconfig for packages
```

## Commands

```bash
pnpm install                 # Node 24, pnpm 12 (corepack enable). Runs prisma generate.
pnpm infra:up                # Postgres (PostGIS) + Redis in Docker
pnpm build --filter "./packages/*"   # build shared packages before typechecking apps
pnpm dev | build | typecheck | lint | test   # Turborepo across the workspace
pnpm --filter @sernus/api test             # Vitest unit tests
pnpm --filter @sernus/api test:e2e         # needs infra:up and apps/api/.env
pnpm --filter @sernus/api dev:worker       # run the worker
pnpm db:migrate              # prisma migrate dev (apps/api)
pnpm --filter @sernus/api-client generate  # regenerate the API client from a running API
cd apps/mobile && npx expo install <pkg>   # always use this for mobile deps (SDK-matched versions)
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
- Put external services behind ports: `PaymentMethod` (manual today, gateway later), `StoragePort` (Railway Buckets, S3-compatible), push, and `TechnicianTracker` on mobile.

**Code**
- The API is ESM only. Relative imports end in `.js`. Use `import.meta.dirname`, not `__dirname`. Tests use Vitest (`vi.fn()`).
- Validate requests and socket payloads with the Zod schemas from `@sernus/contracts`. Add new shared shapes there first.
- Store money as integer Rupiah, never floats. Format it with `formatRupiah` from `@sernus/ui-tokens`.
- Brand teal is `#0E7C7B`. Take colors from `@sernus/ui-tokens` (web: the Tailwind theme in `globals.css`), never hard-coded hex values.
- Store timestamps in UTC and convert in the clients (Indonesia spans three time zones).
- Ids are UUIDv7 (`uuid` v7). Bookings also get a human-friendly `reference_no` in the format `SRN-YYMM-NNNN` (e.g. `SRN-2611-4821`; `BookingReference` in contracts).
- Every provider-scoped query filters by `org_id` from the member's auth context, never from the request body.
- Prisma 7 uses the `prisma-client` generator with `@prisma/adapter-pg`. The generated client lives in `apps/api/src/generated/prisma` and is gitignored. Version-guarded updates and PostGIS queries use `$executeRaw` and `$queryRaw`.
- TypeScript is pinned to `~6.0.3` because the NestJS tooling doesn't support TS 7 yet.
- User-facing copy is Indonesian (Bahasa Indonesia) by default. Code, comments and docs are in English.

## Current state (as of 2026-11-17)

- The scaffold is in place: all 12 API modules exist as empty layer folders, plus config validation, Prisma (no models yet), BullMQ queues, the Socket.IO Redis adapter, `/health` and Swagger at `/docs`.
- The web app has placeholder pages for the customer tabs, `/provider` and `/admin`. The mobile app has sign-in, Jobs, job detail and Profile placeholders, plus the `TechnicianTracker` interface.
- Nothing is implemented in any domain module yet. A sensible first slice is Identity (email OTP), then Providers and Catalog, then Booking with its state machine.
- Not installed yet: a maps provider, a transactional email service, Sentry, masked calls, a payment gateway. See `docs/decisions.md`.

## Project skills (`.claude/skills/`)

- `new-module-slice`: build one use case through all four layers of an API module, test first, with outbox wiring.
- `state-transition`: add or change a booking status transition (contracts, guards, version lock, history, outbox, BullMQ timers).
- `figma-screen`: implement a Figma screen in web or mobile using Sernus tokens, copy and contracts.

## Design sources

- Architecture doc (source of `docs/architecture.md`): https://claude.ai/artifact/QDjrLmw4n9PLtNs3K1E9Yq
- Figma UI mockups: https://www.figma.com/design/BvlJckdXtEHu1h1Oeg6QQi
- Brand canvas (logo, palette, app icon): https://claude.ai/artifact/2ZQdN8V8H8D64nYLQtnTL5
