---
name: state-transition
description: Add or change a Sernus booking status transition (Pending, Booked, On the way, On progress, Finished, Completed, Cancelled) — the transition map in contracts, actor-role and start-relative timing guards in the domain, version-guarded update, status history row, outbox event, and BullMQ timer jobs (auto-cancel, reminders). Use for confirm, decline, cancel, reschedule, start trip, arrive, finish, record payment, auto-cancel, or any change to booking lifecycle rules.
---

# Booking state transition

The booking state machine is the riskiest code in Sernus. Every transition goes through the same path. Don't skip steps even for a "small" change.

## 0. Confirm the rule

Read the transition table in `docs/architecture.md` (Booking lifecycle) and the action rules in `docs/product.md` (Booking lifecycle → Action rules, Invoice and payment rules). Those are the owner's decisions.

- If the request changes a rule (who can do it, the 2h lock, the auto-cancel and reminder timing, what reschedule does), **stop and ask** before coding. Then update the docs in the same change.
- Write down for this transition: from → to, allowed actors, timing rule, required input (e.g. cancel reason), side effects (jobs, tracking, chat, invoice, review unlock).

Current rules, for reference:

| Transition | Actor | Guard / side effect |
| --- | --- | --- |
| create → pending | customer | hold slot (`SlotHolds.hold` in the same `UnitOfWork`); auto-cancel job at `pendingDeadline(start)` (1h before; quotes `quoteDeadline`, 6h before the first date); reminder jobs at `pendingReminderTimes` (every 2h before the start) |
| pending → booked | dispatcher, owner | remove auto-cancel job; open conversation |
| pending → cancelled | customer, dispatcher, owner, system (auto-cancel) | reason required for people; release slot |
| booked → booked (reschedule request) | customer asks, dispatcher/owner answers | ask until `rescheduleRequestDeadline` (2h before); accept until `rescheduleAnswerDeadline` (1h before the current start), else it expires and the time stays; accept needs an operator free at the new time |
| booked → cancelled | customer, dispatcher, owner | reason required; blocked within 2h of `scheduled_at`; release slot |
| booked → on_the_way | assigned technician | requires active assignment; start tracking session |
| on_the_way → on_progress | assigned technician | end tracking session |
| on_progress → finished | dispatcher, owner, technician | final invoice issued by provider |
| finished → completed | dispatcher, owner | payment recorded; invoice locks; review unlocks; commission entry |

From on_the_way onward the booking only moves forward. The 2h lock is checked at request time against `scheduled_at` — no job.

## 1. Contracts

`packages/contracts/src/booking.ts`:
- `BookingStatus` and `BOOKING_TRANSITIONS` must match the table. If you change them, update both, and `canTransition` stays a pure lookup.
- Add/adjust the request schema (`CancelBookingRequest`, `RescheduleBookingRequest`, …).
- Clients use the map only to decide which buttons to show. The server never trusts it alone.
- Rebuild: `pnpm build --filter "./packages/*"`.

## 2. Domain (test first)

`apps/api/src/modules/booking/domain/`

Write the spec first. One `describe` per transition, covering at minimum:
- the happy path (status changes, `version` increments, event raised with from/to/actor/reason),
- each disallowed **from** status,
- each disallowed **actor** role (including a technician who isn't the assigned one),
- timing edges: exactly 2h before, 2h minus 1ms, and after `scheduled_at` (use an injected `now`, never `new Date()` in the domain),
- missing reason where one is required.

Then implement on the `Booking` aggregate:
- One method per intent (`confirm`, `cancel`, `reschedule`, `startTrip`, `arrive`, `finish`, `complete`, `autoCancel`), each taking `{ actor, now, ... }`.
- Each method: check `canTransition(from, to)` from contracts, then the actor rule, then the timing rule; throw a specific domain error on failure (`InvalidTransitionError`, `NotAllowedError`, `LockedWindowError`); then set status, bump `version`, and `raise` a `BookingStatusChanged` event `{ bookingId, referenceNo, from, to, actorId, actorRole, reason, at }`.
- Keep `BookingStatusChanged` as the single event for every status change; consumers switch on `to`. Add an extra event only if the architecture doc names one.
- No Nest or Prisma imports here.

## 3. Use case

`apps/api/src/modules/booking/application/<intent>-booking.use-case.ts`:
- Load the booking (with its current `version`), resolve the actor's role from the auth context (provider roles come from the member's org; check the booking's `org_id` matches), call the domain method, save.
- Cross-module checks go through exported services, e.g. Dispatch for "is this the assigned technician", Billing for "is an invoice issued / payment recorded". Never query their tables.
- Test with fakes: wrong org, wrong technician, stale version → conflict.

## 4. Persistence: one transaction

In the Prisma booking repository, inside a single `prisma.$transaction`:

1. **Version-guarded update** with raw SQL:
   ```ts
   const updated = await tx.$executeRaw`
     UPDATE booking.bookings
     SET status = ${to}::booking.booking_status, version = version + 1, updated_at = now() /* + changed fields */
     WHERE id = ${id}::uuid AND version = ${expectedVersion}`;
   if (updated !== 1) throw new StaleBookingError(id);
   ```
   (Match the actual table, column and enum names in `schema.prisma`.) Zero rows means someone else moved it first — surface as HTTP 409, never retry silently.
2. **History row** in `booking.booking_status_history`: booking_id, from, to, actor_id (null for system), reason, at.
3. **Outbox row(s)** for every event from `booking.pullEvents()`: `await this.outbox.append(tx, booking.pullEvents())` with the global `OutboxWriter` (see the new-module-slice skill).

If any of the three fails, nothing is written.

## 5. Timer jobs (BullMQ)

Queue: `QueueName.BookingTimers` in `apps/api/src/shared/infrastructure/queues/queue-names.ts`. Do job changes **after** the transaction commits (or from the outbox consumer), never inside it.

- Entering `pending` (create or reschedule): add the auto-cancel job, `delay` until `pendingDeadline(startsAt)` (contracts; quotes `quoteDeadline`), `jobId: \`auto-cancel_${bookingId}\`` (BullMQ refuses `:` in custom job ids). Replace any existing one.
- Entering `pending`: also add one reminder job per time in `pendingReminderTimes(submittedAt, startsAt)`; each does nothing once the booking has left `pending`.
- Leaving `pending` to `booked` or `cancelled`: remove that job. A missing job is fine.
- A reschedule request: add an expiry job at `rescheduleAnswerDeadline(startsAt)` that expires it if still waiting.
- Entering `booked`: schedule appointment reminders (customer and assigned technician). Remove/reschedule them on cancel or reschedule.
- Entering `finished`: schedule unpaid follow-up reminders; remove on `completed`.
- The auto-cancel processor (worker) must call the same `autoCancel` use case with a system actor — so it goes through the version guard and does nothing if the booking already left `pending`.
- Keep the safety-net sweep (housekeeping queue / `@nestjs/schedule`) that cancels any `pending` booking past its deadline.

## 6. Presentation

- Endpoint per intent: `POST /bookings/:id/confirm`, `/cancel`, `/reschedule`, `/start-trip`, `/arrive`, `/finish`, `/complete`. No generic "set status" endpoint.
- Require the client to send the `version` it saw (or `If-Match`), so stale screens get a 409.
- Map errors: invalid transition → 409, not allowed → 403, locked window → 422 with a clear Indonesian-friendly error code the client can translate.

## 7. Downstream reactions

List which modules react to the new/changed event and confirm each one is handled or explicitly deferred: Scheduling (hold/release slot), Messaging (open/close conversation), Tracking (start/stop session), Billing (invoice lock, commission entry), Reviews (unlock), Notifications (in-app + push to the right people). Say what you deferred.

## 8. Verify

```bash
pnpm --filter @sernus/api test -- booking
pnpm --filter @sernus/api typecheck && pnpm --filter @sernus/api lint
pnpm --filter @sernus/api test:e2e   # needs infra:up
```

Include an e2e or integration test for the race: two concurrent transitions on the same booking and version → exactly one succeeds, the other gets 409.

## Checklist

- [ ] Rule matches `docs/product.md` / `docs/architecture.md` (or the owner approved the change and docs were updated)
- [ ] `BOOKING_TRANSITIONS` in contracts matches the domain
- [ ] Actor, status and timing guards in the domain, tested at the 2h edge
- [ ] Version-guarded update + history row + outbox event in one transaction
- [ ] Auto-cancel / reminder jobs added or removed after commit
- [ ] Endpoint per intent, version required, errors mapped
- [ ] Downstream reactions handled or listed as deferred
