import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';

/**
 * Reviews (roadmap 11.1, owner decided 2026-12-27). One per booking, by its customer, once the
 * booking is Completed (paid) and for 30 days after; stars and an optional comment, no photos. The
 * customer edits ("Edited") or deletes it within 1 day of posting; deleting removes it and its reply,
 * and the booking can be reviewed again while the 30 days last. The provider's Owner or an Admin
 * posts one public reply (edit or delete within 1 day of it; a deleted reply can be written again)
 * and may flag a review once; it stays visible until Sernus decides (13.3), and a kept review is
 * flagged again only after the customer edits it. Hidden reviews don't count toward the rating.
 *
 * Sernus decides a waiting flag (13.3, owner decided 2026-12-23): hide it, keep it, or ask the
 * customer, who may then edit or delete it for 7 days (past their usual day) before Sernus hides or
 * keeps it. A hidden review is locked for the customer; Sernus can show it again. Each decision may
 * carry a note for the customer and one for the business; both sides are told.
 */

export const REVIEW_WINDOW_DAYS = 30;
export const REVIEW_EDIT_HOURS = 24;
export const REVIEW_COMMENT_MAX = 1000;
export const REVIEW_REPLY_MAX = 1000;
export const REVIEW_FLAG_NOTE_MAX = 500;
export const REVIEWS_PAGE_DEFAULT = 20;
export const REVIEWS_PAGE_MAX = 50;
export const REVIEW_ASK_DAYS = 7;
export const REVIEW_SERNUS_NOTE_MAX = 500;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last moment a Completed booking can be reviewed. */
export const reviewOpenUntil = (completedAt: Date): Date => new Date(completedAt.getTime() + REVIEW_WINDOW_DAYS * DAY_MS);

/** The last moment a review (from its posting) or a reply (from its writing) can be edited or deleted. */
export const reviewEditableUntil = (writtenAt: Date): Date => new Date(writtenAt.getTime() + REVIEW_EDIT_HOURS * 60 * 60 * 1000);

/** Until when a customer Sernus asked about their review may edit or delete it. */
export const reviewAskedUntil = (askedAt: Date): Date => new Date(askedAt.getTime() + REVIEW_ASK_DAYS * DAY_MS);

/** How a reviewer is shown: first name and the initial of the last ("Tara W."); null without a name. */
export function reviewAuthorName(fullName: string | null): string | null {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0]!;
  return `${parts[0]} ${parts[parts.length - 1]!.charAt(0).toUpperCase()}.`;
}

const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((s) => (s?.trim() ? s.trim() : null));

const Stars = z.number().int().min(1).max(5);

/** Stars plus an optional comment; no photos. */
export const PostReviewRequest = z.strictObject({ rating: Stars, comment: optionalText(REVIEW_COMMENT_MAX) });
export type PostReviewRequest = z.infer<typeof PostReviewRequest>;

/** The whole review again (within 1 day of posting). */
export const EditReviewRequest = PostReviewRequest;
export type EditReviewRequest = z.infer<typeof EditReviewRequest>;

export const ReviewReplyRequest = z.strictObject({ text: z.string().trim().min(1).max(REVIEW_REPLY_MAX) });
export type ReviewReplyRequest = z.infer<typeof ReviewReplyRequest>;

export const ReviewFlagReason = z.enum(['rude_or_threatening', 'not_a_real_booking', 'personal_details', 'other']);
export type ReviewFlagReason = z.infer<typeof ReviewFlagReason>;

export const FlagReviewRequest = z.strictObject({ reason: ReviewFlagReason, note: optionalText(REVIEW_FLAG_NOTE_MAX) });
export type FlagReviewRequest = z.infer<typeof FlagReviewRequest>;

/** See all reviews: All, 5, 4, 3 and below; newest first. */
export const ReviewStarsFilter = z.enum(['all', '5', '4', '3_and_below']);
export type ReviewStarsFilter = z.infer<typeof ReviewStarsFilter>;

export const ProviderReviewsQuery = z.strictObject({
  stars: ReviewStarsFilter.default('all'),
  limit: z.coerce.number().int().min(1).max(REVIEWS_PAGE_MAX).default(REVIEWS_PAGE_DEFAULT),
  cursor: z.string().min(1).max(200).optional(),
});
export type ProviderReviewsQuery = z.infer<typeof ProviderReviewsQuery>;

const Count = z.number().int().nonnegative();

/** Reviews per star (hidden ones left out). */
export const RatingBreakdown = z.object({ 5: Count, 4: Count, 3: Count, 2: Count, 1: Count });
export type RatingBreakdown = z.infer<typeof RatingBreakdown>;

/** The average (one decimal; null until the first review), the count and the breakdown. */
export const ReviewSummary = z.object({ average: z.number().min(1).max(5).nullable(), count: Count, breakdown: RatingBreakdown });
export type ReviewSummary = z.infer<typeof ReviewSummary>;

export const ReviewReplyView = z.object({ text: z.string(), at: UtcTimestamp, editedAt: UtcTimestamp.nullable() });
export type ReviewReplyView = z.infer<typeof ReviewReplyView>;

/** A review as anyone sees it on the provider's profile. */
export const PublicReview = z.object({
  id: Id,
  rating: Stars,
  comment: z.string().nullable(),
  /** "Tara W."; null when the account has no name (the app shows "A customer"). */
  authorName: z.string().nullable(),
  /** As it was booked (a deleted service keeps its name). */
  serviceTitle: z.string(),
  postedAt: UtcTimestamp,
  /** Shows "Edited". */
  edited: z.boolean(),
  reply: ReviewReplyView.nullable(),
});
export type PublicReview = z.infer<typeof PublicReview>;

export const PublicReviewPage = z.object({ summary: ReviewSummary, items: z.array(PublicReview), nextCursor: z.string().nullable() });
export type PublicReviewPage = z.infer<typeof PublicReviewPage>;

/** What customers say on Home: this many reviews, or none at all (owner decided 2027-02-16). */
export const REVIEW_HIGHLIGHTS = 3;
/** Only reviews with at least these stars and a comment are picked. */
export const REVIEW_HIGHLIGHT_MIN_STARS = 4;

/** One real review on Home's carousel: stars, comment and "Tara W.", newest of its business. */
export const ReviewHighlight = z.object({ id: Id, rating: Stars, comment: z.string(), authorName: z.string().nullable() });
export type ReviewHighlight = z.infer<typeof ReviewHighlight>;

/** Three reviews from three live businesses, or an empty list while there are fewer (Home hides the section). */
export const ReviewHighlights = z.object({ items: z.array(ReviewHighlight) });
export type ReviewHighlights = z.infer<typeof ReviewHighlights>;

/** Waiting for Sernus, waiting while the customer was asked to look at it, or Sernus's decision (13.3). */
export const ReviewFlagStatus = z.enum(['waiting', 'asked', 'kept', 'hidden']);
export type ReviewFlagStatus = z.infer<typeof ReviewFlagStatus>;

/** A review as the provider's team sees it (P11): with the flag and what the Owner or an Admin may still do. */
export const ProviderReview = PublicReview.extend({
  bookingId: Id,
  /** Hidden by Sernus: no longer on the profile or in the rating. */
  hidden: z.boolean(),
  reply: ReviewReplyView.extend({ editableUntil: UtcTimestamp }).nullable(),
  /** The latest flag; the customer never sees it. `askedUntil` while the customer was asked; `sernusNote` from Sernus's latest decision. */
  flag: z.object({ reason: ReviewFlagReason, at: UtcTimestamp, status: ReviewFlagStatus, askedUntil: UtcTimestamp.nullable(), sernusNote: z.string().nullable() }).nullable(),
  /** For the Owner and Admins: no reply yet. */
  canReply: z.boolean(),
  /** For the Owner and Admins: not flagged, or kept by Sernus and edited by the customer since. */
  canFlag: z.boolean(),
});
export type ProviderReview = z.infer<typeof ProviderReview>;

export const ProviderReviewPage = z.object({ summary: ReviewSummary, items: z.array(ProviderReview), nextCursor: z.string().nullable() });
export type ProviderReviewPage = z.infer<typeof ProviderReviewPage>;

/** The customer's own review of a booking. */
export const MyReview = z.object({
  id: Id,
  bookingId: Id,
  rating: Stars,
  comment: z.string().nullable(),
  postedAt: UtcTimestamp,
  editedAt: UtcTimestamp.nullable(),
  /** Edit and Delete show until then (a day after posting, or the end of Sernus's ask while it waits). Hidden: locked. */
  editableUntil: UtcTimestamp,
  hidden: z.boolean(),
  reply: ReviewReplyView.nullable(),
  /** What Sernus last did about it (13.3); null before Sernus acts (a waiting flag stays unseen). */
  sernus: z.object({ action: z.enum(['asked', 'hidden', 'kept', 'unhidden']), reason: ReviewFlagReason, note: z.string().nullable(), at: UtcTimestamp, askedUntil: UtcTimestamp.nullable() }).nullable(),
});
export type MyReview = z.infer<typeof MyReview>;

/** A booking's review for its customer: theirs, or until when Leave a review shows (null: not open). */
export const MyReviewState = z.object({ openUntil: UtcTimestamp.nullable(), review: MyReview.nullable() });
export type MyReviewState = z.infer<typeof MyReviewState>;

/** On a My Bookings card and the detail (Completed only): the stars given, or until when Leave a review shows. */
export const BookingCardReview = z.object({ rating: Stars.nullable(), openUntil: UtcTimestamp.nullable() });
export type BookingCardReview = z.infer<typeof BookingCardReview>;

// Sernus admin (S01 Reviews, 13.3)

export const ReviewFlagAction = z.enum(['asked', 'hidden', 'kept', 'unhidden']);
export type ReviewFlagAction = z.infer<typeof ReviewFlagAction>;

/** A decision at the review version seen, with an optional note for each side. */
export const AdminReviewDecisionRequest = z.strictObject({
  version: z.number().int().nonnegative(),
  customerNote: optionalText(REVIEW_SERNUS_NOTE_MAX),
  providerNote: optionalText(REVIEW_SERNUS_NOTE_MAX),
});
export type AdminReviewDecisionRequest = z.infer<typeof AdminReviewDecisionRequest>;

/** Waiting (oldest flag first, asked ones included) or decided (newest decision first). */
export const AdminReviewFilter = z.strictObject({ status: z.enum(['waiting', 'decided']).default('waiting') });
export type AdminReviewFilter = z.infer<typeof AdminReviewFilter>;

export const AdminReviewActionView = z.object({
  action: ReviewFlagAction,
  adminId: Id,
  customerNote: z.string().nullable(),
  providerNote: z.string().nullable(),
  at: UtcTimestamp,
});
export type AdminReviewActionView = z.infer<typeof AdminReviewActionView>;

/** A flagged review in the queue: the review, who wrote and flagged it, and where Sernus is. */
export const AdminFlaggedReview = z.object({
  reviewId: Id,
  version: z.number().int(),
  bookingId: Id,
  orgId: Id,
  businessName: z.string().nullable(),
  customerId: Id,
  customerName: z.string().nullable(),
  rating: Stars,
  comment: z.string().nullable(),
  serviceTitle: z.string(),
  postedAt: UtcTimestamp,
  editedAt: UtcTimestamp.nullable(),
  hidden: z.boolean(),
  reply: ReviewReplyView.nullable(),
  flag: z.object({
    id: Id,
    reason: ReviewFlagReason,
    /** The business's note for Sernus; never shown to the customer. */
    note: z.string().nullable(),
    flaggedBy: Id,
    at: UtcTimestamp,
    status: ReviewFlagStatus,
    askedUntil: UtcTimestamp.nullable(),
    /** The customer edited it after Sernus asked. */
    editedSinceAsked: z.boolean(),
    decidedAt: UtcTimestamp.nullable(),
  }),
  /** What Sernus did about this flag, oldest first. */
  actions: z.array(AdminReviewActionView),
});
export type AdminFlaggedReview = z.infer<typeof AdminFlaggedReview>;

