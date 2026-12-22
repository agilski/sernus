import { DocumentBuilder, type OpenAPIObject } from '@nestjs/swagger';

/**
 * The text at the top of the Swagger page (`/docs`, JSON at `/docs-json`, which
 * `packages/api-client` is generated from). Markdown. Keep it to what a client developer needs to
 * call the API correctly; product rules live in docs/product.md.
 */
const DESCRIPTION = `
The one API behind the Sernus customer app, the Sernus Provider app (mobile and web) and Sernus admin.
Request and response shapes come from the Zod schemas in \`@sernus/contracts\`; the typed client in
\`packages/api-client\` is generated from this document.

## Authentication

- Customers and provider staff have **separate accounts** (one phone may hold one of each), with their own
  routes: \`/auth/*\` for customers, \`/auth/staff/*\` for staff, \`/auth/admin/*\` for Sernus admin.
- Log in with phone and password. A successful log in, or verifying the phone at sign-up, returns an
  **access token** (JWT, 15 minutes) and a **refresh token** (single use; the session lasts 30 days after
  its last refresh). Send the access token as \`Authorization: Bearer <token>\`.
- On 401, the error code says what to do: \`ACCESS_TOKEN_EXPIRED\` → call \`POST /auth/refresh\` and retry;
  \`SESSION_ENDED\` or \`UNAUTHENTICATED\` → log in again. Every request checks its session, so log out
  takes effect at once.
- A route for the other account kind answers 403. Provider routes also check the member's role
  (Owner, Admin, Operator); the business always comes from the signed-in member, never from the request.
- Browsing providers (\`discovery\`) is open to guests. Send the token there too when logged in: it adds
  distance from a saved address and the hearts. A bad or expired token is refused (401) even there.

## Errors

Every error has one shape, whatever the status:

\`\`\`json
{ "error": { "code": "BOOKING_LOCKED", "message": "…", "requestId": "…", "issues": [], "details": {} } }
\`\`\`

- \`code\` is stable and meant for the client to switch on; \`message\` is English for developers, not for
  display (apps show their own translated text).
- 400 \`VALIDATION_FAILED\` lists field problems in \`issues\` (\`path\` is dot-separated).
- 404 also answers for things the caller may not see, so it never reveals that they exist.
- 409 \`CONFLICT\`: someone changed it first; \`details.changedBy.name\` says who. Reload and try again.
- 422 is a business rule saying no; \`code\` names the rule.
- 429 \`RATE_LIMITED\` (or a specific code such as \`INVITE_LOOKUPS_PAUSED\`): wait and retry.
- Quote \`requestId\` when reporting a problem.

## Idempotency

Writes a phone may retry (create, status changes, uploads, payments, joining) accept an
\`Idempotency-Key\` header (a UUID per action). A retry with the same key gets the first response
again instead of acting twice; the same key with a different body answers 422 \`IDEMPOTENCY_KEY_REUSED\`.

## Rate limits

Every route is limited per route: **120 requests a minute** by default, counted per user when signed in
and per client IP otherwise. Sign-up, log in, verification and password routes are tighter (5 to 30 a
minute), and invite previews and joins allow 10 a minute. Over the limit: 429.

## Conventions

- **Money** is an integer number of Rupiah (\`150000\` = Rp 150.000), never a decimal.
- **Times** are ISO-8601 in UTC (\`2026-12-11T03:00:00.000Z\`); clients convert to the user's time zone.
  Calendar dates without a time are \`YYYY-MM-DD\`.
- **Ids** are UUIDv7 strings. Bookings also have a reference like \`SRN-2611-4821\` for people to read.
- Text written by providers (service names, quotes, invoices) and chat is returned as written, never
  translated.

## Files

Files never pass through the API:

1. \`POST /media/uploads\` with the purpose, type and exact size → a presigned form (10 minutes).
2. Post the file straight to the storage with that form.
3. \`POST /media/{id}/confirm\` → the file is checked; photos are cleaned (location and camera details
   removed) before anyone can see them.

Then pass the media id to the route that uses it (a provider photo, a payment proof, …).
\`GET /media/{id}\` gives download URLs valid for 1 hour.
`.trim();

/** Tags in the order the Swagger page shows them, each with what its routes are for. */
const TAGS: [name: string, description: string][] = [
  ['auth', 'Sign-up, phone verification, log in, tokens, password reset and log out, for customers, staff and Sernus admin.'],
  ['user', 'The signed-in person’s own account: profile, phone and email changes, sessions on other devices, deleting the account.'],
  ['provider', 'The provider app: the business, its setup checklist and profile, payment methods, the Owner’s KTP, submitting for review, the team and invites. Staff accounts only; the role decides what each member may do.'],
  ['discovery', 'What customers see of providers: search, suggestions, public profiles and saved providers. Open to guests; a customer’s token adds distance from a saved address and the hearts.'],
  ['catalog', 'Categories and cities, and the services a provider offers (standard or by quote).'],
  ['bookings', 'Bookings: a customer’s Book Now into a free slot (Pending until the provider answers; auto-cancelled 1 hour before the start if not), the provider’s answers (confirm with an operator, or decline) reassigning the operator until the job starts, and cancelling (the customer with a picked reason, the provider with theirs) until 2 hours before the start. Changes send the `version` the screen showed; an older one gets 409.'],
  ['chat', 'Chat: one thread per customer and provider business. Customers open it with Ask a question; bookings add a card and a line per status change; operators join with a job and leave when it ends or moves. New messages also come on the socket (`message.sent`).'],
  ['tracking', 'Live location during On the way: the assigned member starts the trip with a first point and gets a tracking token; the app posts points in batches; the screens read the last point, distance and ETA (also on the socket: `tracking.location_updated`, then `tracking.stopped`).'],
  ['billing', 'The final invoice: Finish (On progress → Finished) drafts it from the booked service or the Owner’s or an Admin’s lines; the Owner or an Admin edits the draft and submits it to the customer once, after which it never changes (send the `version` the screen showed; an older one gets 409). Subtotal, the Sernus admin fee row (Rp 0 charged while waived) and Total.'],
  ['reviews', 'Reviews: a customer reviews a Completed booking (stars and an optional comment, within 30 days; edit or delete within 1 day); anyone reads a live provider’s reviews with the rating breakdown; the Owner or an Admin posts one public reply (edit or delete within 1 day) and flags a review for Sernus, which stays visible until Sernus decides.'],
  ['notifications', 'In-app notifications: the customer’s one list; the provider’s Needs action (shared by the Owner and Admins, open until the work is done) and Updates; the bell count and menu dots; mark read; push channel preferences. Lines are worded in the reader’s language. New ones also come on the socket (`notification.created`).'],
  ['support', 'Reports to Sernus: a customer reports a booking, a chat, a provider or asks from Help; provider staff report a job. Each side sees only its own thread with Sernus; the other side sees a report once Sernus asks them to act. Text and up to 5 photos; Sernus resolves it with a note.'],
  ['media', 'Uploading files and getting short-lived download links. See Files above.'],
  ['admin', 'Sernus admin: reviewing providers before they go live, handling reports (refund requests, payment cases, reopening a wrong invoice), and the admin audit log. Sernus admin accounts only.'],
  ['health', 'For the platform: whether the API and its database are up (Railway’s health check).'],
];

export const openApiConfig = (): Omit<OpenAPIObject, 'paths'> => {
  const builder = new DocumentBuilder().setTitle('Sernus API').setVersion('0.1.0').setDescription(DESCRIPTION).addBearerAuth();
  for (const [name, description] of TAGS) builder.addTag(name, description);
  return builder.build();
};
