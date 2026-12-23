import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';
import { ProviderListing } from './listings.js';
import { Bank, FlaggedStep, PAYMENT_REJECT_NOTE_MAX, PaymentMethodRejectReason, PaymentMethodReview, ProviderProfile, RejectionReason } from './providers.js';
import { ProviderOrgStatus } from './roles.js';

/**
 * Sernus reviews a submitted business (roadmap 3.5, S01 Providers): approve, ask for changes or
 * reject. Support can reopen a rejected one.
 */

const note = (max: number) => z.string().trim().min(1).max(max);

/** S01 Ask for changes: the steps to fix, each with a note, and an optional note to the Owner. */
export const ChangesRequest = z.object({
  steps: z
    .array(FlaggedStep)
    .min(1)
    .max(9)
    .refine((steps) => new Set(steps.map((s) => s.step)).size === steps.length, 'Flag each step once'),
  note: note(1000).nullish().transform((value) => value ?? null),
});
export type ChangesRequest = z.infer<typeof ChangesRequest>;

/** S01 Reject: a reason, and a note (needed when the reason is Other). */
export const RejectRequest = z
  .object({ reason: RejectionReason, note: note(1000).nullish().transform((value) => value ?? null) })
  .refine((body) => body.reason !== 'other' || body.note !== null, { message: 'Say why', path: ['note'] });
export type RejectRequest = z.infer<typeof RejectRequest>;

/** Support reopens a rejected business: it goes back to Changes requested with this note. */
export const ReopenRequest = z.object({ note: note(1000) });
export type ReopenRequest = z.infer<typeof ReopenRequest>;

/** Suspend a live business (13.3): the reason the Owner and Admins see on their banner. */
export const SuspendRequest = z.strictObject({ reason: z.string().trim().min(1).max(500) });
export type SuspendRequest = z.infer<typeof SuspendRequest>;

/** Turn down a payment method a live business added (13.3): it is removed; the note shows only in the app. */
export const RejectPaymentMethodRequest = z.strictObject({
  reason: PaymentMethodRejectReason,
  note: z
    .string()
    .trim()
    .max(PAYMENT_REJECT_NOTE_MAX)
    .nullish()
    .transform((value) => (value ? value : null)),
});
export type RejectPaymentMethodRequest = z.infer<typeof RejectPaymentMethodRequest>;

/** S01 Providers tabs. `payment_review`: live or suspended businesses with a payment method waiting (13.3). */
export const AdminProviderTab = z.enum(['to_review', 'live', 'suspended', 'payment_review', 'all']);
export type AdminProviderTab = z.infer<typeof AdminProviderTab>;
export const AdminProviderFilter = z.object({ status: AdminProviderTab.default('to_review') });
export type AdminProviderFilter = z.infer<typeof AdminProviderFilter>;

/** A row of S01 Providers. */
export const AdminProviderSummary = z.object({
  id: Id,
  name: z.string().nullable(),
  categoryId: Id.nullable(),
  areaIds: z.array(Id),
  status: ProviderOrgStatus,
  submittedAt: UtcTimestamp.nullable(),
  /** Payment methods waiting for Sernus (13.3). */
  pendingPaymentMethods: z.number().int().nonnegative(),
});
export type AdminProviderSummary = z.infer<typeof AdminProviderSummary>;

/** A payment method as Sernus checks it: the holder in full, the account number masked to its last 4 digits. */
export const AdminPaymentMethod = z.discriminatedUnion('kind', [
  z.object({ id: Id, kind: z.literal('bank'), bank: Bank, accountNumberLast4: z.string(), accountHolder: z.string(), isMain: z.boolean(), review: PaymentMethodReview }),
  z.object({ id: Id, kind: z.literal('qris'), mediaId: Id, review: PaymentMethodReview }),
]);
export type AdminPaymentMethod = z.infer<typeof AdminPaymentMethod>;

export const ReviewAction = z.enum(['submitted', 'approved', 'changes_requested', 'rejected', 'reopened', 'suspended', 'reinstated']);
export type ReviewAction = z.infer<typeof ReviewAction>;

/** One line of the review history: the Owner submitted, or a Sernus admin decided. */
export const ReviewHistoryEntry = z.object({
  action: ReviewAction,
  /** The Owner's user id (submitted) or the admin's. */
  actorId: Id,
  reason: RejectionReason.nullable(),
  note: z.string().nullable(),
  steps: z.array(FlaggedStep),
  at: UtcTimestamp,
});
export type ReviewHistoryEntry = z.infer<typeof ReviewHistoryEntry>;

/** S01 Provider Review / Detail: what Sernus checks before deciding. */
export const AdminProviderReview = z.object({
  profile: ProviderProfile.omit({ closedDates: true }),
  /** The Owner's account and name, to compare with the KTP and the bank account holder. */
  ownerUserId: Id.nullable(),
  ownerName: z.string().nullable(),
  services: z.array(ProviderListing),
  paymentMethods: z.array(AdminPaymentMethod),
  /** The KTP (Sernus only); null once deleted, 30 days after approval. */
  ownerId: z.object({ mediaId: Id, uploadedAt: UtcTimestamp }).nullable(),
  submittedAt: UtcTimestamp.nullable(),
  approvedAt: UtcTimestamp.nullable(),
  /** Oldest first. */
  history: z.array(ReviewHistoryEntry),
});
export type AdminProviderReview = z.infer<typeof AdminProviderReview>;
