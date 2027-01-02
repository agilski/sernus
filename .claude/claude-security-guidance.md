# Sernus security rules

Project rules for the security review, on top of its built-in checks. Sernus is a services
marketplace: customers, provider staff (owner, admin, operator) in provider orgs, and a Sernus admin.
Background and reasons: `docs/architecture.md` and `docs/decisions.md`.

## Access and tenancy

- Every provider-scoped query and write MUST filter by `org_id` from the member context
  (`@CurrentMember()`, resolved by the member guard from the membership). An `orgId`, `org_id`,
  `role` or `userId` taken from the request body, query or params to decide access is a finding.
- Provider routes use `@MemberRoute()` or `@MemberCan()`; a controller in a domain module that
  touches provider data without one of them is a finding. Checks on one record use
  `assertCan(member.policy, action, subjectOf(...))`, never a hand-written role comparison.
- Customer routes only return the caller's own rows (`@CurrentUser().userId`). Customer and staff
  accounts are separate: a route for one kind must be marked `@AccountKind(...)`.
- Every HTTP route is protected by the global auth guard unless marked `@Public()`. A new
  `@Public()` route that reads or changes account, booking or provider data is a finding.
- Anything that must cut access (ban, account deletion, password reset, member removal) must end
  sessions or remove the membership; access is checked on every request, not cached.
- Changing an account's email, phone or password, or deleting it, must check the current password
  with `PasswordCheck` first (it shares log in's wrong-password count). Skipping it is a finding.
- Identity lookups must skip deleted accounts (`deleted_at` set); a find that can return one is a finding.
- Every route is rate limited by the global throttler guard. `@SkipThrottle()` without a comment
  giving the reason, or a public route that sends codes or emails or checks a password without a
  tighter `@Throttle`, is a finding.
- Sernus admin routes use `@AdminRoute()`. Adding `'admin'` to `DEFAULT_ACCOUNT_KINDS` or to a
  customer or staff route's `@AccountKind(...)` is a finding. Every admin action that changes data
  writes its audit entry with `AdminAuditWriter.append(tx, …)` in the same transaction as the
  change; an admin write without one, any update or delete of `platform.admin_audit_log` rows, or
  contact details, passwords or tokens in an entry's `details` is a finding.
- Free text written by a Sernus admin (review notes, rejection or suspension notes, report
  replies) never goes into the admin log `details` or an outbox payload: those carry ids and codes
  (reason codes, step keys) only; the text lives in its own module's table. Admin views show bank
  account numbers masked to their last 4 digits; a full account number in an admin response is a
  finding.
- Live socket delivery (`Realtime.emit` to `user:{id}` rooms) re-checks that each staff recipient
  is still an active member of the business at send time; delivering from stored membership rows
  alone (chat periods, assignments) is a finding, because removal writes those rows a moment later
  from the worker.
- A reader whose access ends at a point in time (an operator who left a chat: `readUntil` /
  `readUpTo`) sees only what existed up to then; returning the customer's bookings as they are now
  (open booking strip, live card status) or anything after their cut-off is a finding.
- A token scoped to one task (the tracking token for one trip's points) is re-checked against the
  holder's live access on every use: still the task's assignee and an active member of the team.
  Trusting the token's claims alone until it expires is a finding.
- A file that is also served through `/media/:id` has a media rule (`media.rules.allow(subject, …)`)
  that lets in exactly who the screen or route showing it lets in, no more: work evidence is the
  Owner, Admins and the member on the job, not every operator in the business. A media rule wider
  than its route (any active member, any customer) is a finding, since the file link is checked
  only by that rule.

## Secrets, tokens and personal data

- Never log phone numbers, emails, names, addresses, passwords, verification codes, tokens, bank or
  QRIS details, KTP data, chat text or location points. Logs carry ids and an `event` name only.
- Secret tokens (sign-up, refresh, email links) come from `crypto.randomBytes(32)` and
  only their SHA-256 is stored. A readable token in the database, an outbox payload, a BullMQ job,
  Redis, a log line or a URL query string is a finding (email links put it after `#`).
- Invite codes are the one short secret (6 characters, typed by hand): the database keeps only an
  HMAC hash and an AES-GCM sealed copy (keys from `INVITE_CODE_KEY`), and every lookup by code goes
  through the shared wrong-code budget (`InviteGuessBudget`). A new route that finds an invite by
  code without it, or a code or link token shown to someone who may not invite that role, is a
  finding. Invite link tokens (128 bits) are stored the same way and are the only invite secret
  allowed to skip the budget; links put them after `#`, and the web page clears them from the
  address bar after reading.
- Secret codes and tokens travel in request bodies or headers, never in URL paths or query
  strings (they end up in access logs, proxies and browser history).
- Anything short enough to guess (codes, PINs) needs a limit that holds across many IPs and
  accounts, not only the per-client throttler.
- Outbox event payloads carry ids only, never contact details or secrets.
- Passwords use argon2id; codes and tokens are compared by hash, in constant time for codes.
- Responses and error `details` must not reveal whether a phone or email has an account on public
  routes (log in, forgot password): same answer, same work, same timing.
- Mobile apps keep tokens in Secure Store only, and personal data on the phone only encrypted
  (`createEncryptedStorage` / the outbox in `@sernus/mobile-core`); personal data in plain AsyncStorage
  is a finding.
- Anything a mobile app keeps on the phone for whoever uses it (AsyncStorage, files, caches outside
  TanStack Query: recent searches, remembered filters, the picked address) is forgotten when the
  account leaves the phone, through `AuthProvider`'s `onForget` (the customer app's
  `forgetAccountData()`): log out, account deletion, a session the server ended, and log in over
  another account. A new kind of stored data not cleared there is a finding.
- A file the document or image picker copies into the app's cache (payment proofs, quote brief
  files) is deleted once it has been sent, removed from the form, refused, or the screen closes,
  and the picker's cache folder is cleared in `forgetAccountData()`; a picked copy left on the phone
  after any of those is a finding.
- A write that waits for a connection (the offline outbox, a paused mutation) stores exactly what
  the person confirmed and is dropped when they change their choice before it goes out; a queued
  write that sends values the person didn't confirm, or survives a changed choice, is a finding.
- A confirm sheet (accept, pay, cancel) sends the values it showed when the person confirmed, taken
  when it opened (version, revision, amount, terms); one that sends data reloaded while it was open
  is a finding.
- What a phone holds for one account on the device side (push tokens, shown notifications) is also
  cleared on the device in `onForget`, not only on the server: a log out that never reaches the server
  (offline) must not leave the next person that account's pushes. A step that needs the network (the
  customer app's `startPushDrop`) is marked, started without blocking log out, and retried until it goes
  through; the next log in waits for it (`pushDropSettled`) so it can't delete the new account's token.
  Relying on the server log out alone, a one-shot device clean-up that can fail silently, or a log out
  that waits on the network before clearing the session, is a finding.
- Errors go to Sentry only through the shared privacy settings (API `sentry-options.ts`, web
  `src/lib/sentry-options.ts`, mobile-core `sentryOptions`): `Sentry.setUser`, personal data in an
  error's extras, tags, contexts or breadcrumbs, turning on replay, screenshots or the view hierarchy,
  or a `Sentry.init` that skips those settings, is a finding.
- Anything a phone sends later (the offline outbox, a retry after a token refresh) is tied to the
  session it was made in and dropped if that session changed: a request resent, a write replayed or
  a sign-out triggered under another account's tokens, or a refresh result saved after sign-out or
  sign-in, is a finding. Writing tokens around `signIn`/`signOut` by hand skips this.
- A mobile request that sends a password, a sign-up `verificationToken`, a phone or email code, or
  a password-reset token spreads `authMutationOptions` (`networkMode: 'always'`, `gcTime: 0`): it
  fails at once offline and is never paused. A mutation like that which can pause, and so be saved
  by the offline outbox and replayed later, or which keeps its variables cached after the screen
  closes, is a finding.
- A log in that starts from a link (password reset, invite) shows whose account it is before it
  completes and warns when another account is signed in on the device; one that can silently sign
  a person into an account they didn't choose is a finding. Signing in over an existing session goes
  through `signIn` (mobile-core), which ends that session on the server and clears its cached data;
  writing tokens around it, or a sign-in that keeps the previous account's data, is a finding.

## Concurrency and money

- A read-then-write on a row that other requests also change (booking status, counters, attempts,
  single-use tokens, payments) must be a conditional update (`updateMany` with the read value or
  the `version` column in `where`, count 0 → 409 or a domain error). Saving a whole aggregate to
  record a side effect (an event, one field) can overwrite a concurrent change: write only what
  changed.
- "At most one per account" rules (one active team per staff account, one ongoing booking per
  customer and provider, one default address) must be enforced by a database constraint (a unique
  or partial unique index), not only by an in-app check before the insert: two requests can both
  pass the check. The repository maps the unique violation (P2002) to the domain error.
- "At least one" rules (the last service, the last payment method) and per-business limits (at
  most 50 services) must be checked and changed in one transaction under a per-business lock
  (`pg_advisory_xact_lock`) or the business's `version` guard. A plain count followed by a separate
  insert or delete lets two requests both pass.
- Anything that takes booking capacity (creating a booking, moving it to a new time, adding days to
  a quote job) goes through `SlotHolds.hold` from the scheduling module, called inside the caller's
  `UnitOfWork` so the hold commits with the booking; it re-checks the time under the per-business
  advisory lock (`pg_advisory_xact_lock(5400001, hashtext(org_id))`). Reading free slots
  (`AvailabilityService`) and then writing a booking or a `slot_holds` row separately, or writing
  `scheduling.slot_holds` from anywhere but `PrismaSlotHoldRepository`, is a finding: two customers
  can both book the last free person.
- A booking reference (`SRN-YYMM-NNNN`) is a per-month counter, so neighbouring ones are easy to
  guess: it is a label, never a key. Any lookup by reference (support search, a deep link, a
  "find booking" route) must still check the caller may see that booking (its customer, a member of
  its business, or a Sernus admin); returning a booking, or saying whether one exists, by reference
  alone is a finding.
- Booking status changes go through the server's state machine with the `version` guard, a
  `booking_status_history` row and an outbox event in one transaction; a client-supplied status
  or amount that is trusted without that check is a finding.
- Money is integer Rupiah; amounts come from the server's own records (services, quotes,
  invoices), never from the request body when charging or recording a payment.

## Uploads and external calls

- Files are uploaded only through `POST /media/uploads` presigned forms (exact size and type in the
  policy); bucket keys come from the media id, never from a client file name or key. A module that
  takes a media id from a client must call `MediaService.attach` with the caller's user id and the
  purposes it accepts. Files are served only through `GetMediaUseCase` and `MediaAccessRules`, or
  as public links from `MediaService.publicPhotos`, which a module calls only for files it has made
  public (a live provider's `provider_photo`s), naming the subject and purposes; presigning a URL
  outside the media module, or serving a KTP or QRIS image to anyone but its rule's viewers, is a finding.
- URLs fetched by the server must not come from the client (SSRF).

## Queries

- Text a user types that goes into `LIKE` / `ILIKE` or Prisma's `contains`, `startsWith` or
  `endsWith` goes through `escapeLike` / `containsPattern` (`src/shared/infrastructure/prisma/like.ts`):
  Prisma doesn't escape `%`, `_` or `\`, so unescaped text widens a search past what the caller
  may match.
- Raw SQL uses the tagged `$queryRaw` / `$executeRaw` (or `Prisma.sql`, `Prisma.join`) with values as
  parameters; `$queryRawUnsafe`, `$executeRawUnsafe` or SQL built by string concatenation with
  request data is a finding.
- Customer-facing reads of providers (search, profile, suggestions, saved providers) return live
  providers only (`status = 'live'`); a query or use case that can return a draft, in-review,
  rejected or suspended business to a customer or guest is a finding.
