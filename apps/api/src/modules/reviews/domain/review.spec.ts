import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../shared/domain/errors.js';
import { Review, type ReviewableBooking } from './review.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const completedAt = new Date('2026-12-20T03:00:00.000Z');
const at = (ms: number) => new Date(completedAt.getTime() + ms);

const booking = (over: Partial<ReviewableBooking> = {}): ReviewableBooking => ({
  id: 'b1',
  orgId: 'org1',
  customerId: 'c1',
  status: 'completed',
  serviceTitle: 'AC cleaning',
  completedAt,
  ...over,
});
const owner = { userId: 'u-owner', orgId: 'org1', role: 'owner' as const };
const admin = { userId: 'u-admin', orgId: 'org1', role: 'admin' as const };
const operator = { userId: 'u-op', orgId: 'org1', role: 'operator' as const };

const post = (over: Partial<Parameters<typeof Review.post>[0]> = {}) =>
  Review.post({ id: 'r1', booking: booking(), by: 'c1', rating: 4, comment: 'Good', now: at(HOUR), ...over });

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return `${e.kind}:${e.code}`;
    throw e;
  }
  return 'ok';
};

describe('Review.post', () => {
  it('posts stars and a comment on a Completed booking of the customer', () => {
    const review = post();
    expect(review.snapshot()).toMatchObject({ id: 'r1', bookingId: 'b1', orgId: 'org1', customerId: 'c1', serviceTitle: 'AC cleaning', rating: 4, comment: 'Good', postedAt: at(HOUR), editedAt: null, reply: null, flag: null, hiddenAt: null });
    expect(review.pullEvents()).toEqual([
      expect.objectContaining({ type: 'ReviewPosted', payload: { reviewId: 'r1', bookingId: 'b1', orgId: 'org1', customerId: 'c1', rating: 4 } }),
    ]);
  });

  it('is only for the booking’s customer', () => {
    expect(code(() => post({ by: 'c2' }))).toBe('forbidden:FORBIDDEN');
  });

  it('waits until the booking is paid (Completed)', () => {
    for (const status of ['pending', 'booked', 'on_the_way', 'on_progress', 'finished', 'cancelled'] as const) {
      expect(code(() => post({ booking: booking({ status, completedAt: null }) }))).toBe('rule_violation:REVIEW_NOT_OPEN');
    }
  });

  it('stays open for 30 days after completion', () => {
    expect(code(() => post({ now: at(30 * DAY) }))).toBe('ok');
    expect(code(() => post({ now: at(30 * DAY + 1) }))).toBe('rule_violation:REVIEW_WINDOW_CLOSED');
  });
});

describe('the customer’s edit and delete (1 day)', () => {
  it('edits within 1 day of posting and marks it Edited', () => {
    const review = post();
    review.pullEvents();
    review.edit({ by: 'c1', rating: 2, comment: null, now: at(HOUR + DAY) });
    expect(review.snapshot()).toMatchObject({ rating: 2, comment: null, editedAt: at(HOUR + DAY) });
    expect(review.pullEvents()).toEqual([expect.objectContaining({ type: 'ReviewEdited', payload: expect.objectContaining({ reviewId: 'r1', rating: 2, replied: false }) })]);
  });

  it('counts the day from posting, not from the last edit', () => {
    const review = post();
    review.edit({ by: 'c1', rating: 3, comment: null, now: at(HOUR + 20 * HOUR) });
    expect(code(() => review.edit({ by: 'c1', rating: 5, comment: null, now: at(HOUR + DAY + 1) }))).toBe('rule_violation:REVIEW_LOCKED');
    expect(code(() => review.delete({ by: 'c1', now: at(HOUR + DAY + 1) }))).toBe('rule_violation:REVIEW_LOCKED');
  });

  it('keeps the provider’s reply and says so (the provider checks it still fits)', () => {
    const review = post();
    review.reply({ member: owner, text: 'Thanks', now: at(2 * HOUR) });
    review.pullEvents();
    review.edit({ by: 'c1', rating: 1, comment: 'Changed my mind', now: at(3 * HOUR) });
    expect(review.snapshot().reply?.text).toBe('Thanks');
    expect(review.pullEvents()[0]!.payload).toMatchObject({ replied: true });
  });

  it('changes nothing when nothing changed', () => {
    const review = post();
    review.pullEvents();
    review.edit({ by: 'c1', rating: 4, comment: 'Good', now: at(2 * HOUR) });
    expect(review.snapshot().editedAt).toBeNull();
    expect(review.pullEvents()).toEqual([]);
  });

  it('deletes within 1 day', () => {
    const review = post();
    review.pullEvents();
    review.delete({ by: 'c1', now: at(HOUR + DAY) });
    expect(review.pullEvents()).toEqual([expect.objectContaining({ type: 'ReviewDeleted', payload: { reviewId: 'r1', bookingId: 'b1', orgId: 'org1', customerId: 'c1' } })]);
  });

  it('is only the customer’s to change', () => {
    const review = post();
    expect(code(() => review.edit({ by: 'c2', rating: 1, comment: null, now: at(2 * HOUR) }))).toBe('forbidden:FORBIDDEN');
    expect(code(() => review.delete({ by: 'c2', now: at(2 * HOUR) }))).toBe('forbidden:FORBIDDEN');
  });

  it('can’t be changed once Sernus hid it', () => {
    const review = Review.restore({ ...post().snapshot(), hiddenAt: at(2 * HOUR) });
    expect(code(() => review.edit({ by: 'c1', rating: 1, comment: null, now: at(3 * HOUR) }))).toBe('rule_violation:REVIEW_HIDDEN');
  });
});

describe('the provider’s reply', () => {
  it('is one public reply by the Owner or an Admin', () => {
    const review = post();
    review.pullEvents();
    review.reply({ member: admin, text: 'Thank you!', now: at(2 * HOUR) });
    expect(review.snapshot().reply).toEqual({ text: 'Thank you!', by: 'u-admin', at: at(2 * HOUR), editedAt: null });
    expect(review.pullEvents()).toEqual([
      expect.objectContaining({ type: 'ReviewReplied', payload: { reviewId: 'r1', bookingId: 'b1', orgId: 'org1', customerId: 'c1', by: 'u-admin' } }),
    ]);
    expect(code(() => review.reply({ member: owner, text: 'Again', now: at(3 * HOUR) }))).toBe('rule_violation:REPLY_EXISTS');
  });

  it('is not for operators nor another business', () => {
    expect(code(() => post().reply({ member: operator, text: 'Hi', now: at(2 * HOUR) }))).toBe('forbidden:FORBIDDEN');
    expect(code(() => post().reply({ member: { ...owner, orgId: 'org2' }, text: 'Hi', now: at(2 * HOUR) }))).toBe('forbidden:FORBIDDEN');
  });

  it('is edited or deleted within 1 day of writing it, and written again after a delete', () => {
    const review = post();
    review.reply({ member: owner, text: 'Thanks', now: at(2 * HOUR) });
    review.editReply({ member: admin, text: 'Thank you', now: at(2 * HOUR + DAY) });
    expect(review.snapshot().reply).toMatchObject({ text: 'Thank you', editedAt: at(2 * HOUR + DAY) });
    expect(code(() => review.editReply({ member: owner, text: 'Late', now: at(2 * HOUR + DAY + 1) }))).toBe('rule_violation:REPLY_LOCKED');
    expect(code(() => review.deleteReply({ member: owner, now: at(2 * HOUR + DAY + 1) }))).toBe('rule_violation:REPLY_LOCKED');

    const other = post();
    other.reply({ member: owner, text: 'Thanks', now: at(2 * HOUR) });
    other.deleteReply({ member: owner, now: at(3 * HOUR) });
    expect(other.snapshot().reply).toBeNull();
    other.reply({ member: owner, text: 'Sorry', now: at(4 * DAY) });
    expect(other.snapshot().reply).toMatchObject({ text: 'Sorry', at: at(4 * DAY) });
    expect(code(() => other.editReply({ member: owner, text: 'Sorry again', now: at(4 * DAY + HOUR) }))).toBe('ok');
  });

  it('needs a reply to edit or delete', () => {
    expect(code(() => post().editReply({ member: owner, text: 'x', now: at(2 * HOUR) }))).toBe('rule_violation:NO_REPLY');
    expect(code(() => post().deleteReply({ member: owner, now: at(2 * HOUR) }))).toBe('rule_violation:NO_REPLY');
  });
});

describe('flags', () => {
  it('the Owner or an Admin flags a review with a reason; it stays visible, waiting for Sernus', () => {
    const review = post();
    review.pullEvents();
    review.flag({ id: 'f1', member: owner, reason: 'rude_or_threatening', note: null, now: at(2 * HOUR) });
    expect(review.snapshot().flag).toEqual({ id: 'f1', reason: 'rude_or_threatening', note: null, by: 'u-owner', at: at(2 * HOUR), decision: null, decidedAt: null });
    expect(review.snapshot().hiddenAt).toBeNull();
    expect(review.pullEvents()).toEqual([
      expect.objectContaining({ type: 'ReviewFlagged', payload: { reviewId: 'r1', flagId: 'f1', bookingId: 'b1', orgId: 'org1', reason: 'rude_or_threatening' } }),
    ]);
    expect(review.canFlag()).toBe(false);
    expect(code(() => review.flag({ id: 'f2', member: admin, reason: 'other', note: null, now: at(3 * HOUR) }))).toBe('rule_violation:FLAG_WAITING');
  });

  it('is not for operators', () => {
    expect(code(() => post().flag({ id: 'f1', member: operator, reason: 'other', note: null, now: at(2 * HOUR) }))).toBe('forbidden:FORBIDDEN');
  });

  it('once Sernus kept it, flags again only after the customer edits it', () => {
    const kept = { id: 'f1', reason: 'other' as const, note: null, by: 'u-owner', at: at(2 * HOUR), decision: 'kept' as const, decidedAt: at(5 * HOUR) };
    const review = Review.restore({ ...post().snapshot(), flag: kept });
    expect(review.canFlag()).toBe(false);
    expect(code(() => review.flag({ id: 'f2', member: owner, reason: 'other', note: null, now: at(6 * HOUR) }))).toBe('rule_violation:REVIEW_KEPT');

    const editedBefore = Review.restore({ ...post().snapshot(), editedAt: at(4 * HOUR), flag: kept });
    expect(editedBefore.canFlag()).toBe(false);

    const editedAfter = Review.restore({ ...post().snapshot(), editedAt: at(6 * HOUR), flag: kept });
    expect(editedAfter.canFlag()).toBe(true);
    editedAfter.flag({ id: 'f2', member: owner, reason: 'personal_details', note: 'Phone number', now: at(7 * HOUR) });
    expect(editedAfter.snapshot().flag).toMatchObject({ id: 'f2', decision: null });
  });

  it('a hidden review needs no flag', () => {
    const review = Review.restore({ ...post().snapshot(), hiddenAt: at(2 * HOUR) });
    expect(review.canFlag()).toBe(false);
    expect(code(() => review.flag({ id: 'f1', member: owner, reason: 'other', note: null, now: at(3 * HOUR) }))).toBe('rule_violation:REVIEW_HIDDEN');
    expect(code(() => review.reply({ member: owner, text: 'x', now: at(3 * HOUR) }))).toBe('rule_violation:REVIEW_HIDDEN');
  });
});
