import { reviewEditableUntil, reviewOpenUntil, type BookingStatus, type ProviderMemberRole, type ReviewFlagReason } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';

/** A booking as reviews needs it (booking's ReviewableBookings). */
export interface ReviewableBooking {
  id: string;
  orgId: string;
  customerId: string;
  status: BookingStatus;
  serviceTitle: string;
  /** When it became Completed (paid); null before. */
  completedAt: Date | null;
}

/** A member of a business, as the reply and flag rules need them. */
export interface ReviewMember {
  userId: string;
  orgId: string;
  role: ProviderMemberRole;
}

export interface ReviewReply {
  text: string;
  by: string;
  at: Date;
  editedAt: Date | null;
}

/** The latest flag; Sernus's decision comes in 13.3. */
export interface ReviewFlag {
  id: string;
  reason: ReviewFlagReason;
  note: string | null;
  by: string;
  at: Date;
  decision: 'kept' | 'hidden' | null;
  decidedAt: Date | null;
}

export interface ReviewProps {
  id: string;
  bookingId: string;
  orgId: string;
  customerId: string;
  /** As booked: a deleted service keeps its name. */
  serviceTitle: string;
  rating: number;
  comment: string | null;
  postedAt: Date;
  editedAt: Date | null;
  reply: ReviewReply | null;
  flag: ReviewFlag | null;
  /** Hidden by Sernus (13.3): off the profile and out of the rating. */
  hiddenAt: Date | null;
  /** The version loaded; the repository saves only if it is still this, then adds one. */
  version: number;
}

type Ids = { reviewId: string; bookingId: string; orgId: string; customerId: string };
export type ReviewPosted = DomainEvent<'ReviewPosted', Ids & { rating: number }>;
/** `replied`: the provider already answered, so they're told it changed. */
export type ReviewEdited = DomainEvent<'ReviewEdited', Ids & { rating: number; replied: boolean }>;
export type ReviewDeleted = DomainEvent<'ReviewDeleted', Ids>;
export type ReviewReplied = DomainEvent<'ReviewReplied', Ids & { by: string }>;
export type ReviewFlagged = DomainEvent<'ReviewFlagged', { reviewId: string; flagId: string; bookingId: string; orgId: string; reason: ReviewFlagReason }>;

const MANAGERS: ReadonlySet<ProviderMemberRole> = new Set(['owner', 'admin']);

/**
 * A customer's review of a booking (11.1): stars and an optional comment, once the booking is
 * Completed and for 30 days after. The customer edits or deletes it within 1 day of posting. The
 * business's Owner or an Admin writes one public reply (edit or delete within 1 day of writing it)
 * and flags it for Sernus; it stays visible meanwhile.
 */
export class Review extends AggregateRoot {
  private constructor(private props: ReviewProps) {
    super();
  }

  static post(input: { id: string; booking: ReviewableBooking; by: string; rating: number; comment: string | null; now: Date }): Review {
    const { booking, now } = input;
    if (input.by !== booking.customerId) throw new ForbiddenError('Only the booking’s customer reviews it');
    if (booking.status !== 'completed' || !booking.completedAt) throw new RuleViolationError('REVIEW_NOT_OPEN', 'Reviews open once the booking is paid');
    if (now > reviewOpenUntil(booking.completedAt)) throw new RuleViolationError('REVIEW_WINDOW_CLOSED', 'Reviews close 30 days after the booking');
    const review = new Review({
      id: input.id,
      bookingId: booking.id,
      orgId: booking.orgId,
      customerId: booking.customerId,
      serviceTitle: booking.serviceTitle,
      rating: input.rating,
      comment: input.comment,
      postedAt: now,
      editedAt: null,
      reply: null,
      flag: null,
      hiddenAt: null,
      version: 1,
    });
    review.raise({ type: 'ReviewPosted', occurredAt: now, payload: { ...review.ids(), rating: input.rating } } satisfies ReviewPosted);
    return review;
  }

  static restore(props: ReviewProps): Review {
    return new Review({ ...props, reply: props.reply ? { ...props.reply } : null, flag: props.flag ? { ...props.flag } : null });
  }

  snapshot(): Readonly<ReviewProps> {
    return { ...this.props, reply: this.props.reply ? { ...this.props.reply } : null, flag: this.props.flag ? { ...this.props.flag } : null };
  }

  /** The last moment the customer can edit or delete it. */
  editableUntil(): Date {
    return reviewEditableUntil(this.props.postedAt);
  }

  edit(input: { by: string; rating: number; comment: string | null; now: Date }): void {
    this.customerChange(input.by, input.now);
    if (input.rating === this.props.rating && input.comment === this.props.comment) return;
    this.props.rating = input.rating;
    this.props.comment = input.comment;
    this.props.editedAt = input.now;
    this.raise({ type: 'ReviewEdited', occurredAt: input.now, payload: { ...this.ids(), rating: input.rating, replied: this.props.reply !== null } } satisfies ReviewEdited);
  }

  /** Removes it with its reply and flags; the booking can be reviewed again while its 30 days last. */
  delete(input: { by: string; now: Date }): void {
    this.customerChange(input.by, input.now);
    this.raise({ type: 'ReviewDeleted', occurredAt: input.now, payload: this.ids() } satisfies ReviewDeleted);
  }

  reply(input: { member: ReviewMember; text: string; now: Date }): void {
    this.manager(input.member);
    this.visible();
    if (this.props.reply) throw new RuleViolationError('REPLY_EXISTS', 'This review already has a reply');
    this.props.reply = { text: input.text, by: input.member.userId, at: input.now, editedAt: null };
    this.raise({ type: 'ReviewReplied', occurredAt: input.now, payload: { ...this.ids(), by: input.member.userId } } satisfies ReviewReplied);
  }

  editReply(input: { member: ReviewMember; text: string; now: Date }): void {
    const reply = this.replyChange(input.member, input.now);
    if (reply.text === input.text) return;
    reply.text = input.text;
    reply.editedAt = input.now;
  }

  /** A new reply can be written after. */
  deleteReply(input: { member: ReviewMember; now: Date }): void {
    this.replyChange(input.member, input.now);
    this.props.reply = null;
  }

  /** Not hidden, and not flagged, or kept by Sernus and edited by the customer since. */
  canFlag(): boolean {
    const { flag, editedAt, hiddenAt } = this.props;
    if (hiddenAt) return false;
    if (!flag) return true;
    return flag.decision === 'kept' && flag.decidedAt !== null && editedAt !== null && editedAt > flag.decidedAt;
  }

  flag(input: { id: string; member: ReviewMember; reason: ReviewFlagReason; note: string | null; now: Date }): void {
    this.manager(input.member);
    this.visible();
    if (!this.canFlag()) {
      if (this.props.flag?.decision === null) throw new RuleViolationError('FLAG_WAITING', 'Sernus is already looking at this review');
      throw new RuleViolationError('REVIEW_KEPT', 'Sernus kept this review; it can be flagged again if the customer edits it');
    }
    this.props.flag = { id: input.id, reason: input.reason, note: input.note, by: input.member.userId, at: input.now, decision: null, decidedAt: null };
    const { id: reviewId, bookingId, orgId } = this.props;
    this.raise({ type: 'ReviewFlagged', occurredAt: input.now, payload: { reviewId, flagId: input.id, bookingId, orgId, reason: input.reason } } satisfies ReviewFlagged);
  }

  private ids(): Ids {
    const { id: reviewId, bookingId, orgId, customerId } = this.props;
    return { reviewId, bookingId, orgId, customerId };
  }

  private customerChange(by: string, now: Date): void {
    if (by !== this.props.customerId) throw new ForbiddenError('Only the customer who wrote it changes it');
    this.visible();
    if (now > this.editableUntil()) throw new RuleViolationError('REVIEW_LOCKED', 'A review can be changed for 1 day after posting');
  }

  private manager(member: ReviewMember): void {
    if (member.orgId !== this.props.orgId || !MANAGERS.has(member.role)) throw new ForbiddenError('Only the Owner or an Admin answers reviews');
  }

  private visible(): void {
    if (this.props.hiddenAt) throw new RuleViolationError('REVIEW_HIDDEN', 'Sernus hid this review');
  }

  private replyChange(member: ReviewMember, now: Date): ReviewReply {
    this.manager(member);
    const reply = this.props.reply;
    if (!reply) throw new RuleViolationError('NO_REPLY', 'This review has no reply');
    if (now > reviewEditableUntil(reply.at)) throw new RuleViolationError('REPLY_LOCKED', 'A reply can be changed for 1 day after writing it');
    return reply;
  }
}
