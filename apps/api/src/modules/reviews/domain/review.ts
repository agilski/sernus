import { reviewAskedUntil, reviewEditableUntil, reviewOpenUntil, type BookingStatus, type ProviderMemberRole, type ReviewFlagAction, type ReviewFlagReason } from '@sernus/contracts';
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

/** Something Sernus did about a flag (13.3), with its optional note for each side. */
export interface ReviewFlagActionRecord {
  id: string;
  action: ReviewFlagAction;
  adminId: string;
  customerNote: string | null;
  providerNote: string | null;
  at: Date;
}

/** The latest flag and what Sernus did about it (13.3). */
export interface ReviewFlag {
  id: string;
  reason: ReviewFlagReason;
  note: string | null;
  by: string;
  at: Date;
  decision: 'kept' | 'hidden' | null;
  decidedAt: Date | null;
  /** Sernus asked the customer; they may edit or delete it until `askedUntil` while it still waits. */
  askedAt: Date | null;
  askedUntil: Date | null;
  /** Oldest first. */
  actions: ReviewFlagActionRecord[];
}

/** A Sernus decision: who, when, and an optional note for each side. */
export interface SernusDecision {
  actionId: string;
  adminId: string;
  customerNote: string | null;
  providerNote: string | null;
  now: Date;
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
/**
 * Sernus asked, hid, kept or showed it again. The notes stay in the review (shown on its screens,
 * never in a notification): the event only says whether each side has one.
 */
export type ReviewFlagDecided = DomainEvent<
  'ReviewFlagDecided',
  Ids & { flagId: string; actionId: string; action: ReviewFlagAction; reason: ReviewFlagReason; askedUntil: string | null; customerNote: boolean; providerNote: boolean }
>;

const MANAGERS: ReadonlySet<ProviderMemberRole> = new Set(['owner', 'admin']);

const copyFlag = (flag: ReviewFlag | null): ReviewFlag | null => (flag ? { ...flag, actions: flag.actions.map((a) => ({ ...a })) } : null);

/**
 * A customer's review of a booking (11.1): stars and an optional comment, once the booking is
 * Completed and for 30 days after. The customer edits or deletes it within 1 day of posting. The
 * business's Owner or an Admin writes one public reply (edit or delete within 1 day of writing it)
 * and flags it for Sernus; it stays visible meanwhile. Sernus (13.3) hides it, keeps it, or asks the
 * customer, who may then edit or delete it for 7 days before Sernus hides or keeps it; a hidden
 * review is locked for the customer and Sernus can show it again.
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
    return new Review({ ...props, reply: props.reply ? { ...props.reply } : null, flag: copyFlag(props.flag) });
  }

  snapshot(): Readonly<ReviewProps> {
    return { ...this.props, reply: this.props.reply ? { ...this.props.reply } : null, flag: copyFlag(this.props.flag) };
  }

  /** The last moment the customer can edit or delete it: a day after posting, or the end of Sernus's ask while the flag waits. */
  editableUntil(): Date {
    const day = reviewEditableUntil(this.props.postedAt);
    const flag = this.props.flag;
    const asked = flag && flag.decision === null ? flag.askedUntil : null;
    return asked && asked > day ? asked : day;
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
    this.props.flag = { id: input.id, reason: input.reason, note: input.note, by: input.member.userId, at: input.now, decision: null, decidedAt: null, askedAt: null, askedUntil: null, actions: [] };
    const { id: reviewId, bookingId, orgId } = this.props;
    this.raise({ type: 'ReviewFlagged', occurredAt: input.now, payload: { reviewId, flagId: input.id, bookingId, orgId, reason: input.reason } } satisfies ReviewFlagged);
  }

  /** Sernus asks the customer to look at it (once per flag): 7 days to edit or delete; the flag keeps waiting. */
  ask(input: SernusDecision): void {
    const flag = this.waitingFlag();
    if (flag.askedAt) throw new RuleViolationError('ALREADY_ASKED', 'Sernus already asked the customer about this review');
    flag.askedAt = input.now;
    flag.askedUntil = reviewAskedUntil(input.now);
    this.decided(flag, 'asked', input);
  }

  /** Off the profile and out of the rating; locked for the customer. */
  hide(input: SernusDecision): void {
    const flag = this.waitingFlag();
    flag.decision = 'hidden';
    flag.decidedAt = input.now;
    this.props.hiddenAt = input.now;
    this.decided(flag, 'hidden', input);
  }

  /** It stays up; flagged again only after the customer edits it. */
  keep(input: SernusDecision): void {
    const flag = this.waitingFlag();
    flag.decision = 'kept';
    flag.decidedAt = input.now;
    this.decided(flag, 'kept', input);
  }

  /** A hidden review shows and counts again; its flag reads as kept from now. */
  unhide(input: SernusDecision): void {
    const flag = this.props.flag;
    if (!this.props.hiddenAt || !flag) throw new RuleViolationError('NOT_HIDDEN', 'This review is not hidden');
    this.props.hiddenAt = null;
    flag.decision = 'kept';
    flag.decidedAt = input.now;
    this.decided(flag, 'unhidden', input);
  }

  private waitingFlag(): ReviewFlag {
    const flag = this.props.flag;
    if (!flag || flag.decision !== null) throw new RuleViolationError('NO_FLAG_WAITING', 'No flag on this review is waiting for Sernus');
    return flag;
  }

  private decided(flag: ReviewFlag, action: ReviewFlagAction, input: SernusDecision): void {
    flag.actions.push({ id: input.actionId, action, adminId: input.adminId, customerNote: input.customerNote, providerNote: input.providerNote, at: input.now });
    const askedUntil = action === 'asked' && flag.askedUntil ? flag.askedUntil.toISOString() : null;
    this.raise({
      type: 'ReviewFlagDecided',
      occurredAt: input.now,
      payload: { ...this.ids(), flagId: flag.id, actionId: input.actionId, action, reason: flag.reason, askedUntil, customerNote: input.customerNote !== null, providerNote: input.providerNote !== null },
    } satisfies ReviewFlagDecided);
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
