import { describe, expect, it } from 'vitest';
import {
  AdminReviewDecisionRequest,
  AdminReviewFilter,
  REVIEW_ASK_DAYS,
  reviewAskedUntil,
  EditReviewRequest,
  FlagReviewRequest,
  MyReviewState,
  PostReviewRequest,
  ProviderReviewPage,
  ProviderReviewsQuery,
  PublicReviewPage,
  REVIEW_COMMENT_MAX,
  REVIEW_EDIT_HOURS,
  REVIEW_WINDOW_DAYS,
  ReviewFlagReason,
  ReviewReplyRequest,
  RatingBreakdown,
  reviewAuthorName,
  reviewEditableUntil,
  reviewOpenUntil,
} from './review.js';

const ID = '0190a000-0000-7000-8000-0000000000b1';
const AT = '2026-12-22T03:00:00.000Z';

describe('review windows', () => {
  it('opens for 30 days after the booking completed', () => {
    expect(REVIEW_WINDOW_DAYS).toBe(30);
    expect(reviewOpenUntil(new Date(AT)).toISOString()).toBe('2027-01-21T03:00:00.000Z');
  });

  it('lets the customer (or the provider, for a reply) change it for 1 day', () => {
    expect(REVIEW_EDIT_HOURS).toBe(24);
    expect(reviewEditableUntil(new Date(AT)).toISOString()).toBe('2026-12-23T03:00:00.000Z');
  });
});

describe('reviewAuthorName', () => {
  it('shows the first name and the initial of the last', () => {
    expect(reviewAuthorName('Tara Wijaya')).toBe('Tara W.');
    expect(reviewAuthorName('  tara   dewi wijaya ')).toBe('tara W.');
  });

  it('shows a single name as it is, and nothing for no name', () => {
    expect(reviewAuthorName('Tara')).toBe('Tara');
    expect(reviewAuthorName('   ')).toBeNull();
    expect(reviewAuthorName(null)).toBeNull();
  });
});

describe('PostReviewRequest', () => {
  it('takes 1 to 5 whole stars and an optional comment, trimmed (blank = none)', () => {
    expect(PostReviewRequest.parse({ rating: 5 })).toEqual({ rating: 5, comment: null });
    expect(PostReviewRequest.parse({ rating: 4, comment: '  Great job  ' })).toEqual({ rating: 4, comment: 'Great job' });
    expect(PostReviewRequest.parse({ rating: 3, comment: '   ' })).toEqual({ rating: 3, comment: null });
    expect(PostReviewRequest.safeParse({ rating: 0 }).success).toBe(false);
    expect(PostReviewRequest.safeParse({ rating: 6 }).success).toBe(false);
    expect(PostReviewRequest.safeParse({ rating: 4.5 }).success).toBe(false);
    expect(PostReviewRequest.safeParse({ rating: 5, photos: [] }).success).toBe(false);
  });

  it('caps the comment at 1000 characters', () => {
    expect(REVIEW_COMMENT_MAX).toBe(1000);
    expect(PostReviewRequest.safeParse({ rating: 5, comment: 'a'.repeat(1000) }).success).toBe(true);
    expect(PostReviewRequest.safeParse({ rating: 5, comment: 'a'.repeat(1001) }).success).toBe(false);
  });

  it('edits with the same fields', () => {
    expect(EditReviewRequest.parse({ rating: 2, comment: 'Late' })).toEqual({ rating: 2, comment: 'Late' });
  });
});

describe('replies and flags', () => {
  it('needs reply text', () => {
    expect(ReviewReplyRequest.parse({ text: ' Thank you! ' })).toEqual({ text: 'Thank you!' });
    expect(ReviewReplyRequest.safeParse({ text: '  ' }).success).toBe(false);
    expect(ReviewReplyRequest.safeParse({ text: 'a'.repeat(1001) }).success).toBe(false);
  });

  it('flags with one of the four reasons and an optional note', () => {
    expect(ReviewFlagReason.options).toEqual(['rude_or_threatening', 'not_a_real_booking', 'personal_details', 'other']);
    expect(FlagReviewRequest.parse({ reason: 'other', note: ' Not our customer ' })).toEqual({ reason: 'other', note: 'Not our customer' });
    expect(FlagReviewRequest.parse({ reason: 'personal_details' })).toEqual({ reason: 'personal_details', note: null });
    expect(FlagReviewRequest.safeParse({ reason: 'spam' }).success).toBe(false);
  });
});

describe('lists', () => {
  it('filters by All, 5, 4, and 3 and below', () => {
    expect(ProviderReviewsQuery.parse({})).toEqual({ stars: 'all', limit: 20 });
    expect(ProviderReviewsQuery.parse({ stars: '3_and_below', limit: '5' })).toEqual({ stars: '3_and_below', limit: 5 });
    expect(ProviderReviewsQuery.safeParse({ stars: '2' }).success).toBe(false);
  });

  const summary = { average: 4.5, count: 2, breakdown: { 5: 1, 4: 1, 3: 0, 2: 0, 1: 0 } };
  const review = { id: ID, rating: 5, comment: null, authorName: 'Tara W.', serviceTitle: 'AC cleaning', postedAt: AT, edited: false, reply: null };

  it('gives the summary with a count per star', () => {
    expect(RatingBreakdown.parse(summary.breakdown)).toEqual(summary.breakdown);
    expect(PublicReviewPage.parse({ summary, items: [review], nextCursor: null }).items).toHaveLength(1);
  });

  it('shows the provider the flag and what it may still do', () => {
    const item = {
      ...review,
      bookingId: ID,
      hidden: false,
      reply: { text: 'Thanks', at: AT, editedAt: null, editableUntil: AT },
      flag: { reason: 'other', at: AT, status: 'waiting', askedUntil: null, sernusNote: null },
      canReply: false,
      canFlag: false,
    };
    expect(ProviderReviewPage.parse({ summary, items: [item], nextCursor: null }).items[0]!.flag!.status).toBe('waiting');
  });

  it('gives the customer the review of a booking and until when it can be posted or changed', () => {
    expect(MyReviewState.parse({ openUntil: AT, review: null }).review).toBeNull();
    const mine = { id: ID, bookingId: ID, rating: 4, comment: 'Ok', postedAt: AT, editedAt: AT, editableUntil: AT, hidden: false, reply: null, sernus: null };
    expect(MyReviewState.parse({ openUntil: null, review: mine }).review!.rating).toBe(4);
  });
});

describe('Sernus decisions on flags (13.3)', () => {
  it('asking the customer gives them 7 days', () => {
    expect(REVIEW_ASK_DAYS).toBe(7);
    expect(reviewAskedUntil(new Date(AT)).toISOString()).toBe('2026-12-29T03:00:00.000Z');
  });

  it('takes the version seen and an optional note of up to 500 characters for each side', () => {
    expect(AdminReviewDecisionRequest.parse({ version: 3 })).toEqual({ version: 3, customerNote: null, providerNote: null });
    expect(AdminReviewDecisionRequest.parse({ version: 3, customerNote: '  Please remove the phone number ', providerNote: '   ' })).toEqual({ version: 3, customerNote: 'Please remove the phone number', providerNote: null });
    expect(AdminReviewDecisionRequest.safeParse({ version: 3, customerNote: 'x'.repeat(501) }).success).toBe(false);
    expect(AdminReviewDecisionRequest.safeParse({ customerNote: 'hi' }).success).toBe(false);
    expect(AdminReviewDecisionRequest.safeParse({ version: 3, reason: 'other' }).success).toBe(false);
  });

  it('the queue shows waiting flags unless asked for decided ones', () => {
    expect(AdminReviewFilter.parse({})).toEqual({ status: 'waiting' });
    expect(AdminReviewFilter.parse({ status: 'decided' })).toEqual({ status: 'decided' });
    expect(AdminReviewFilter.safeParse({ status: 'kept' }).success).toBe(false);
  });
});
