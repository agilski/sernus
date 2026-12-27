import { Inject, Injectable } from '@nestjs/common';
import type { AddEvidencePhotoRequest, BookingChange, BookingType, EvidenceNoteRequest, JobEvidence, ProviderMemberRole, StartJobRequest } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { utcAt } from '../../../shared/domain/zoned-time.js';
import type { BookingProps } from '../domain/booking.js';
import { checkAddPhoto, checkEditable, finishMissesPhotos } from '../domain/evidence.js';
import { BookingStore } from './booking-store.js';
import { JobMembers } from './job-members.js';
import { BOOKING_PROVIDERS, type BookingProviders } from './ports/booking-sources.port.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import { EVIDENCE_SOURCES, JOB_EVIDENCE_REPOSITORY, type EvidenceSources, type JobEvidenceRepository } from './ports/job-evidence.port.js';

/** The job's photo rule: the one copied when it started (13.3), else the category's current one. */
const photosRuleOf = async (evidence: JobEvidenceRepository, sources: EvidenceSources, bookingId: string, orgId: string): Promise<boolean> =>
  (await evidence.photosRule(bookingId)) ?? (await sources.photosRequired(orgId));

/**
 * On the way → On progress by the member on the job (8.2). Leaving On the way also closes the
 * trip (tracking's outbox handler); points are refused from this commit on.
 */
@Injectable()
export class StartJobUseCase {
  constructor(
    private readonly store: BookingStore,
    private readonly jobs: JobMembers,
    @Inject(JOB_EVIDENCE_REPOSITORY) private readonly evidence: JobEvidenceRepository,
    @Inject(EVIDENCE_SOURCES) private readonly sources: EvidenceSources,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, body: StartJobRequest): Promise<BookingChange> {
    return this.uow.run(async () => {
      const booking = await this.store.forChange(bookingId, member.orgId, body.version);
      const { actor, operatorMemberId } = await this.jobs.actorOf(member, bookingId);
      booking.startWork({ actor, now: this.clock.now() });
      await this.store.save(booking);
      // The job keeps the category's photo rule as it is now, whatever Sernus changes later (13.3).
      await this.evidence.setPhotosRule(bookingId, await this.sources.photosRequired(member.orgId));
      const b = booking.snapshot();
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId };
    });
  }
}

/** What billing needs to draft the final invoice of a job that is finishing (9.1). */
export interface FinishingJob {
  bookingId: string;
  orgId: string;
  customerId: string;
  /** Cash is offered on standard bookings only. */
  type: BookingType;
  /**
   * What was booked, in order: a Book Now booking's 1–5 services (15.3), or a quote job's one
   * service; none for a custom quote request (12.1). Their warranties go on the invoice once it is sent.
   */
  services: { listingId: string; title: string; quantity: number; unitPrice: number }[];
  adminFee: { amount: number; waived: boolean };
  /** A quote job's accepted quote lines (12.5): the invoice starts from them; null on a standard job. */
  quoteLines: { description: string; qty: number; unitPrice: number }[] | null;
  /** A quote's deposit already paid (12.5); 0 without one. */
  depositPaid: number;
  /** Who finished it, and their role (only the Owner or an Admin may write the lines). */
  by: string;
  role: ProviderMemberRole;
  now: Date;
}

/**
 * On progress → Finished (9.1) by the member on the job, the Owner or an Admin, with at least one
 * evidence photo where the category requires them. The booking row is locked first, so a photo
 * removed meanwhile can't slip past the check, and evidence edits after this commit see Finished.
 * `issue` (billing) drafts the final invoice in the same unit of work: no Finished without one.
 * A quote job (12.4) not before its last day: 00:00 on the business's calendar.
 */
@Injectable()
export class FinishJobUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(JOB_EVIDENCE_REPOSITORY) private readonly evidence: JobEvidenceRepository,
    @Inject(EVIDENCE_SOURCES) private readonly sources: EvidenceSources,
    private readonly jobs: JobMembers,
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, body: { version: number }, issue: (job: FinishingJob) => Promise<void>): Promise<BookingChange> {
    return this.uow.run(async () => {
      const booking = await this.store.forChange(bookingId, member.orgId, body.version);
      await this.evidence.lock(bookingId);
      const { actor, operatorMemberId } = await this.jobs.actorOf(member, bookingId);
      const now = this.clock.now();
      const lastDay = booking.lastQuoteDay();
      const timeZone = lastDay ? ((await this.providers.summariesOf([member.orgId])).get(member.orgId)?.timeZone ?? 'Asia/Jakarta') : null;
      booking.finish({ actor, now, finishOpensAt: lastDay && timeZone ? utcAt(lastDay, 0, timeZone) : undefined });
      const b = booking.snapshot();
      const state = { photosRequired: await photosRuleOf(this.evidence, this.sources, bookingId, b.orgId), photoIds: (await this.evidence.photos(bookingId)).map((p) => p.mediaId) };
      if (finishMissesPhotos(state)) throw new RuleViolationError('EVIDENCE_REQUIRED', 'Add at least one work photo before finishing');
      await this.store.save(booking);
      await issue({
        bookingId: b.id,
        orgId: b.orgId,
        customerId: b.customerId,
        type: b.type,
        services:
          b.type === 'standard'
            ? b.services.map((l) => ({ listingId: l.listingId, title: l.title, quantity: l.quantity, unitPrice: l.unitPrice }))
            : b.listingId
              ? [{ listingId: b.listingId, title: b.serviceTitle, quantity: 1, unitPrice: b.unitPrice }]
              : [],
        adminFee: { amount: b.adminFee, waived: b.adminFeeWaived },
        quoteLines: b.quote ? b.quote.lines.map((l) => ({ description: l.description, qty: l.qty, unitPrice: l.unitPrice })) : null,
        depositPaid: b.deposit?.paidAt ? b.deposit.amount : 0,
        by: member.userId,
        role: member.role,
        now,
      });
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId };
    });
  }
}

/**
 * Finished → Completed once paid (9.2): the Owner or an Admin on a transfer or QRIS proof, the
 * member who did the job on cash. Billing confirms the payment and marks the invoice paid in
 * `record`, in the same unit of work, after the booking's checks: no Completed without it.
 * The payment decides what was seen, so the booking's current version is the one guarded.
 */
@Injectable()
export class CompleteJobUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    private readonly store: BookingStore,
    private readonly jobs: JobMembers,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, via: 'proof' | 'cash', record: () => Promise<void>): Promise<BookingChange> {
    return this.uow.run(async () => {
      const current = (await this.bookings.get(bookingId))?.snapshot().version ?? 0;
      const booking = await this.store.forChange(bookingId, member.orgId, current);
      const { actor, operatorMemberId } = await this.jobs.actorOf(member, bookingId);
      booking.complete({ actor, now: this.clock.now(), via });
      await this.store.save(booking);
      await record();
      const b = booking.snapshot();
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId };
    });
  }

  /** Sernus marked the payment received on a report (13.1): Finished → Completed as a system move; `record` runs in the same transaction. */
  bySernus(bookingId: string, record: () => Promise<void>): Promise<BookingChange> {
    return this.uow.run(async () => {
      const found = await this.bookings.get(bookingId);
      if (!found) throw new NotFoundError('No such booking');
      const booking = await this.store.forChange(bookingId, found.snapshot().orgId, found.snapshot().version);
      booking.completeBySernus({ now: this.clock.now() });
      await this.store.save(booking);
      await record();
      const b = booking.snapshot();
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId: null };
    });
  }
}

const SEEN_BY_CUSTOMER = new Set(['finished', 'completed']);

/**
 * Work evidence (8.2): photos (up to 10, none where the category has them off) and a note, changed
 * by the member on the job while On progress, under the booking row's lock so a change and a
 * status move don't cross. The team reads it any time; the customer from Finished on.
 */
@Injectable()
export class JobEvidenceUseCase {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(JOB_EVIDENCE_REPOSITORY) private readonly evidence: JobEvidenceRepository,
    @Inject(EVIDENCE_SOURCES) private readonly sources: EvidenceSources,
    private readonly jobs: JobMembers,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async addPhoto(member: MemberContext, bookingId: string, body: AddEvidencePhotoRequest): Promise<JobEvidence> {
    const b = await this.uow.run(async () => {
      const b = await this.editable(member, bookingId);
      const photos = await this.evidence.photos(bookingId);
      const state = { photosRequired: await photosRuleOf(this.evidence, this.sources, bookingId, b.orgId), photoIds: photos.map((p) => p.mediaId) };
      if (checkAddPhoto(state, body.mediaId) === 'already') return b;
      if (!(await this.sources.attach(body.mediaId, member.userId, bookingId))) {
        throw new RuleViolationError('INVALID_PHOTO', 'Upload the photo as work evidence first (your own, not used elsewhere)');
      }
      const at = this.clock.now();
      await this.evidence.addPhoto(
        bookingId,
        { mediaId: body.mediaId, addedBy: member.userId, addedAt: at },
        { type: 'JobEvidenceAdded', occurredAt: at, payload: { bookingId, orgId: b.orgId, mediaId: body.mediaId, actorId: member.userId } },
      );
      return b;
    });
    return this.view(b);
  }

  async removePhoto(member: MemberContext, bookingId: string, mediaId: string): Promise<JobEvidence> {
    const b = await this.uow.run(async () => {
      const b = await this.editable(member, bookingId);
      if (!(await this.evidence.removePhoto(bookingId, mediaId))) throw new NotFoundError('No such photo on this job');
      return b;
    });
    // The file goes after the commit (storage is outside the transaction).
    await this.sources.remove(mediaId);
    return this.view(b);
  }

  async setNote(member: MemberContext, bookingId: string, body: EvidenceNoteRequest): Promise<JobEvidence> {
    const b = await this.uow.run(async () => {
      const b = await this.editable(member, bookingId);
      await this.evidence.setNote(bookingId, body.note, member.userId, this.clock.now());
      return b;
    });
    return this.view(b);
  }

  /** The Owner, Admins, or the member on the job. */
  async forTeam(member: MemberContext, bookingId: string): Promise<JobEvidence> {
    const b = await this.ofBusiness(member, bookingId);
    const manager = member.role === 'owner' || member.role === 'admin';
    if (!manager && !(await this.jobs.actorOf(member, bookingId)).actor.assigned) throw new NotFoundError('No such job');
    return this.view(b);
  }

  /** The booking's customer, from Finished on. */
  async forCustomer(user: AuthUser, bookingId: string): Promise<JobEvidence> {
    const b = (await this.bookings.get(bookingId))?.snapshot();
    if (!b || b.customerId !== user.userId || !SEEN_BY_CUSTOMER.has(b.status)) throw new NotFoundError('No work evidence yet');
    return this.view(b);
  }

  private async ofBusiness(member: MemberContext, bookingId: string): Promise<BookingProps> {
    const b = (await this.bookings.get(bookingId))?.snapshot();
    if (!b || b.orgId !== member.orgId) throw new NotFoundError('No such booking');
    return b;
  }

  /** Locks the booking row, then checks it again as locked: the member on the job, while On progress. */
  private async editable(member: MemberContext, bookingId: string): Promise<BookingProps> {
    await this.ofBusiness(member, bookingId);
    await this.evidence.lock(bookingId);
    const b = await this.ofBusiness(member, bookingId);
    if (!(await this.jobs.actorOf(member, bookingId)).actor.assigned) throw new ForbiddenError('Only the member on this job adds its evidence');
    checkEditable(b.status);
    return b;
  }

  private async view(b: BookingProps): Promise<JobEvidence> {
    const [photos, note, photosRequired] = await Promise.all([this.evidence.photos(b.id), this.evidence.note(b.id), photosRuleOf(this.evidence, this.sources, b.id, b.orgId)]);
    const views = await this.sources.views(b.id, photos.map((p) => p.mediaId));
    return {
      bookingId: b.id,
      photosRequired,
      photos: photos.flatMap((p) => {
        const v = views.get(p.mediaId);
        return v ? [{ ...v, addedAt: p.addedAt.toISOString() }] : [];
      }),
      note,
      editable: b.status === 'on_progress',
    };
  }
}
