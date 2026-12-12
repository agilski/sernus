---
name: new-module-slice
description: Build one feature (use case) end to end inside a Sernus API bounded-context module (apps/api/src/modules/<name>) — domain entity and test first, application use case and port, Prisma repository in the module's own Postgres schema, Zod-validated controller, Nest wiring, and outbox events. Use when implementing or extending any backend feature in identity, providers, catalog, scheduling, booking, dispatch, messaging, tracking, billing, reviews, notifications or media. For booking status transitions, use the state-transition skill instead.
---

# New module slice

One slice = one use case, built through all four layers of one module, test-first. Keep slices small (one endpoint or one job handler).

## 0. Before writing code

1. Read the module's section in `docs/architecture.md` (Backend modules, Core data model) and any product rules in `docs/product.md` that touch it. If what you're asked to build conflicts with them, stop and ask.
2. Read `apps/api/src/modules/<module>/<module>.module.ts` (its header comment lists what it owns and publishes) and whatever already exists in its layer folders. Reuse existing entities, ports and repositories.
3. Check `packages/contracts/src/` for the request/response shapes. If a shape the client will see is missing, add it there first (see step 5).
4. Write a short plan: use case name, entity changes, port(s), tables, endpoint, events. Proceed unless something is ambiguous.

## 1. Domain (test first)

Path: `apps/api/src/modules/<module>/domain/`

- Write `<entity>.spec.ts` first with Vitest (`import { describe, it, expect } from 'vitest'`). Cover the invariants and every rule from the docs. Run it and watch it fail: `pnpm --filter @sernus/api test -- <entity>`.
- Then write the entity / value objects. Rules:
  - **Plain TypeScript only.** No imports from `@nestjs/*`, `@prisma/*`, or `src/generated/prisma`. Importing types and enums from `@sernus/contracts` is fine.
  - Aggregates extend `AggregateRoot` from `src/shared/domain/index.js` and call `this.raise(event)`; events implement `DomainEvent<'EventName', Payload>`. Event names match the "Publishes" column in the architecture doc (e.g. `UserRegistered`, `BookingStatusChanged`).
  - Construct with a static factory (`create(...)` for new, `restore(...)` for rehydration from persistence). `create` validates; `restore` doesn't raise events.
  - Ids: UUIDv7 via `newId()` from `src/shared/domain/index.js`, generated in the factory or passed in (prefer passed in from the use case so tests stay deterministic).
  - Money is integer Rupiah (`number`, validated as integer ≥ 0). Times are `Date` in UTC. Pass "now" in as a parameter instead of calling `new Date()` inside rules.
  - Throw the shared domain errors from `src/shared/domain/errors.ts`: `NotFoundError`, `ForbiddenError`, `ConflictError` (lost a `version` check; pass `{ name }` of who changed it) or `RuleViolationError('<RULE_CODE>', message)` (e.g. `BOOKING_LOCKED`). The global `ApiExceptionFilter` maps them to 404 / 403 / 409 / 422 and the `ApiError` body; controllers never catch them.

## 2. Application

Path: `apps/api/src/modules/<module>/application/`

- **Ports** (`ports/<name>.port.ts`): interfaces the use case needs — the repository, plus any external service (email sender, `StoragePort`, `PaymentMethod`, push, clock). Export an injection token alongside each: `export const USER_REPOSITORY = Symbol('UserRepository');`.
- **Use case** (`<verb-noun>.use-case.ts`): one class, one `execute(input)` method. It loads aggregates via ports, calls domain methods, saves, and returns a plain result. Decorate with `@Injectable()` and inject ports with `@Inject(TOKEN)` — that's the only Nest the application layer may use.
- Write `<verb-noun>.use-case.spec.ts` with in-memory fakes or `vi.fn()` for ports. Test authorization-relevant branches here (who may do what).
- Cross-module needs: depend on the other module's **exported service interface**, never its repository or tables. If the other module doesn't export what you need, add a small exported service there.

## 3. Infrastructure

Path: `apps/api/src/modules/<module>/infrastructure/`

**Prisma models** (`apps/api/prisma/schema.prisma`):
- Every model gets `@@schema("<module>")` and `@@map("<snake_case_plural>")`; columns use `@map("snake_case")`.
- Ids: `id String @id @db.Uuid` (UUIDv7 generated in app code, no DB default).
- Money: `Int` (or `BigInt` if a total could exceed ~2.1 billion Rupiah). Timestamps: `DateTime @db.Timestamptz(3)`.
- **No `@relation` to a model in another schema.** Store the foreign id as a plain `String @db.Uuid` column and index it. Relations within the same module are fine.
- Run `pnpm db:migrate` (needs `pnpm infra:up`) with a descriptive name, then confirm the generated SQL in `apps/api/prisma/migrations/` only touches this module's schema.

**Repository** (`prisma-<entity>.repository.ts`): implements the port, injects `PrismaService` (global, from `src/shared/infrastructure/prisma/prisma.service.js`), and maps Prisma rows ↔ domain entities with `Entity.restore(...)`. Prisma types never leave this folder.

**Outbox**: when saving an aggregate whose events must not be lost (booking status changes, payments, invoice issued, anything another module reacts to), write the aggregate and its events in one `prisma.$transaction`, using the global `OutboxWriter` (`src/shared/infrastructure/outbox/`):

```ts
await this.prisma.$transaction(async (tx) => {
  await tx.booking.update({ … });
  await this.outbox.append(tx, booking.pullEvents());
});
```

The worker's `OutboxRelay` publishes committed events. **Reacting to an event** (in the reacting module): inject `OutboxHandlers` and register in `onModuleInit`: `handlers.on('BookingStatusChanged', '<module>.<what-it-does>', (event) => …)`. Each handler gets its own BullMQ job (`<eventId>_<handler>`, 5 attempts with backoff), so one failing reaction retries alone. Delivery is at least once: handlers must be idempotent (check before acting, or use upserts). Keep handler names stable; they are part of job ids. Events that only refresh rebuildable state may use `EventEmitter2` from `@nestjs/event-emitter` instead.

**Adapters** for external ports (email, storage, push) go here too. If the provider isn't chosen yet (see "Open decisions" in `docs/decisions.md`), write a logging/fake adapter and say so — don't pick a vendor.

## 4. Presentation

Path: `apps/api/src/modules/<module>/presentation/`

- Controller per resource. Validate bodies and params with the Zod schema from `@sernus/contracts` via Nest's Standard Schema support: `@Body({ schema: CreateBookingRequest })` (see `apps/api/AGENTS.md`; check https://docs.nestjs.com/application/validation.md if unsure of the exact API).
- Provider-scoped endpoints take `org_id` from the authenticated member context, **never** from the body or query. Customers only see their own rows.
- Don't map errors in controllers: the global `ApiExceptionFilter` (`src/shared/presentation/`) turns domain errors into 404 / 403 / 409 / 422 and every error into the `ApiError` body from contracts. Validation failures come back as 400 `VALIDATION_FAILED` with `issues`.
- Mark every write a mobile app may retry offline (create, transitions, uploads, payments) with `@Idempotent()` from `@nestjs/idempotency`: clients send an `Idempotency-Key` header, and a retry gets the stored response (records in Redis). A key reused with another body gets 422 `IDEMPOTENCY_KEY_REUSED`.
- When enqueuing a BullMQ job, wrap its data in `withJobContext(data)`; processors run inside `runInJobContext(job, fn)` so logs keep the request id (`src/shared/infrastructure/queues/job-context.ts`).
- Add `@nestjs/swagger` decorators so `/docs-json` stays accurate for `packages/api-client`: `@ApiTags` on the controller (a tag described in `src/openapi.ts`; add one there for a new area), `@ApiOperation({ summary })` on every route (≤ 80 characters, plus a short `description` when the behaviour isn't obvious), and `@ApiResponse` with `standardSchema` per status. `test/openapi.e2e-spec.ts` fails without them.
- Response shapes in `@sernus/contracts` must not contain `.transform()`: the docs describe responses in their output form, and one transform breaks the whole document (`/docs-json` answers 500). Keep transforms in request schemas (names ending in `Request` or `Query`); `src/api-docs.test.ts` in contracts guards this. A route open to guests that also reads a logged-in user uses `@PublicWithUser()` with `@OptionalUser()`.
- Return ids and timestamps as strings (ISO-8601 UTC); money as integers.

## 5. Contracts (if shapes changed)

- Add/modify Zod schemas in `packages/contracts/src/<area>.ts`, export from `index.ts`.
- `pnpm build --filter "./packages/*"` before typechecking the API.
- After the endpoint works, remind the user to regenerate the client: `pnpm --filter @sernus/api-client generate` (needs the API running).

## 6. Wire up

In `<module>.module.ts`: register the use case, the controller, and bind ports to implementations: `{ provide: USER_REPOSITORY, useClass: PrismaUserRepository }`. Export only the service(s) other modules are allowed to call. Keep the header comment accurate if owned tables or published events changed. Worker-only processors go in the module too (both `AppModule` and `WorkerModule` import `DOMAIN_MODULES`).

## 7. Verify

```bash
pnpm --filter @sernus/api test          # unit tests
pnpm --filter @sernus/api typecheck
pnpm --filter @sernus/api lint
pnpm --filter @sernus/api test:e2e      # if an endpoint was added; needs infra:up and apps/api/.env
```

Add an e2e test in `apps/api/test/` for each new endpoint (happy path + one authorization failure). Report results honestly, including anything skipped because infra wasn't running.

## Checklist before finishing

- [ ] Domain has no Nest/Prisma imports; spec written first and passing
- [ ] Relative imports end in `.js`; no `__dirname`
- [ ] Models in the module's own `@@schema`; no cross-schema `@relation`
- [ ] Provider-scoped queries filter by `org_id` from auth context
- [ ] Money integer Rupiah; timestamps UTC; ids UUIDv7
- [ ] Must-not-lose events written to the outbox in the same transaction
- [ ] Shared shapes live in `@sernus/contracts`
- [ ] Unpicked vendors stubbed behind a port, not chosen silently
