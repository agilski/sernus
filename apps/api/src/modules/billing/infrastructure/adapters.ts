import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { CancelWithRefundRequest, PaymentProof } from '@sernus/contracts';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { DomainError } from '../../../shared/domain/errors.js';
import { BookingDeposits } from '../../booking/application/booking-deposits.js';
import { CompleteJobUseCase, FinishJobUseCase } from '../../booking/application/job-work.js';
import { JobMembers } from '../../booking/application/job-members.js';
import { MediaService } from '../../media/application/media.service.js';
import { WarrantiesUseCase } from '../../catalog/application/warranties.js';
import { ProviderDirectory } from '../../providers/application/provider-directory.js';
import { ProviderPaymentDetails } from '../../providers/application/payment-details.js';
import type { BillingDeposits, BillingJobs, BillingWarranties, FinishingJob, PaymentDetails, PaymentProofs, ProviderTimeZones, RefundProofs, RefundToOpen } from '../application/ports/billing.ports.js';
import { PAYMENT_REPOSITORY, REFUND_REPOSITORY, type PaymentRepository, type RefundRepository } from '../application/ports/billing.ports.js';

/** Booking's Finish and Complete, and who is on the job, for billing. */
@Injectable()
export class BillingJobsAdapter implements BillingJobs {
  constructor(
    private readonly finishJob: FinishJobUseCase,
    private readonly completeJob: CompleteJobUseCase,
    private readonly members: JobMembers,
  ) {}

  finish(member: MemberContext, bookingId: string, version: number, issue: (job: FinishingJob) => Promise<void>) {
    return this.finishJob.execute(member, bookingId, { version }, issue);
  }

  complete(member: MemberContext, bookingId: string, via: 'proof' | 'cash', record: () => Promise<void>) {
    return this.completeJob.execute(member, bookingId, via, record);
  }

  completeBySernus(bookingId: string, record: () => Promise<void>) {
    return this.completeJob.bySernus(bookingId, record);
  }

  async onTheJob(member: MemberContext, bookingId: string) {
    return (await this.members.actorOf(member, bookingId)).actor.assigned;
  }
}

/** Booking's deposit side of a quote (12.3), for billing's deposit payments. */
@Injectable()
export class BillingDepositsAdapter implements BillingDeposits {
  constructor(private readonly deposits: BookingDeposits) {}

  of(bookingId: string) {
    return this.deposits.of(bookingId);
  }
  proofSubmitted(customerId: string, bookingId: string, record: () => Promise<void>) {
    return this.deposits.proofSubmitted(customerId, bookingId, record);
  }
  confirmed(member: MemberContext, bookingId: string, record: () => Promise<void>) {
    return this.deposits.confirmed(member, bookingId, record);
  }
  rejected(member: MemberContext, bookingId: string, record: () => Promise<void>) {
    return this.deposits.rejected(member, bookingId, record);
  }
  cancelWithRefund(member: MemberContext, bookingId: string, body: CancelWithRefundRequest, open: (refund: RefundToOpen) => Promise<void>) {
    return this.deposits.cancelWithRefund(member, bookingId, body, open);
  }
}

/** The catalog's warranties covering a service (copied onto the invoice when it is sent). */
@Injectable()
export class BillingWarrantiesAdapter implements BillingWarranties {
  constructor(private readonly warranties: WarrantiesUseCase) {}

  forService(orgId: string, listingId: string) {
    return this.warranties.forService(orgId, listingId);
  }
}

/** A business's time zone from the providers module (Asia/Jakarta if it has none). */
@Injectable()
export class ProviderTimeZonesAdapter implements ProviderTimeZones {
  constructor(private readonly directory: ProviderDirectory) {}

  async timeZoneOf(orgId: string) {
    return (await this.directory.summariesOf([orgId])).get(orgId)?.timeZone ?? 'Asia/Jakarta';
  }
}

/** Providers' main bank account and QRIS link. */
@Injectable()
export class PaymentDetailsAdapter implements PaymentDetails {
  constructor(private readonly details: ProviderPaymentDetails) {}

  detailsOf(orgId: string) {
    return this.details.detailsOf(orgId);
  }
}

/** Media subject type of a payment's proof. */
export const PAYMENT_PROOF_SUBJECT = 'payment';

/** Media's attach and links for payment proofs. */
@Injectable()
export class PaymentProofsAdapter implements PaymentProofs {
  constructor(private readonly media: MediaService) {}

  async attach(mediaId: string, by: string, paymentId: string) {
    try {
      await this.media.attach(mediaId, { by, purposes: ['payment_proof'], subject: { type: PAYMENT_PROOF_SUBJECT, id: paymentId } });
      return true;
    } catch (error) {
      // Not found, not theirs, the wrong purpose, not uploaded, used elsewhere or changed meanwhile.
      if (error instanceof DomainError) return false;
      throw error;
    }
  }

  async proofsOf(items: readonly { mediaId: string; paymentId: string }[]): Promise<Map<string, PaymentProof>> {
    const links = await this.media.attachedPhotos(PAYMENT_PROOF_SUBJECT, items.map((i) => ({ mediaId: i.mediaId, subjectId: i.paymentId })), ['payment_proof']);
    return new Map([...links].map(([id, l]) => [id, { id: l.id, status: l.status, url: l.url, thumbnailUrl: l.thumbnailUrl, urlExpiresAt: l.urlExpiresAt }]));
  }
}

/**
 * Who opens a payment proof through /media/:id: Sernus admin, the paying customer, and the business's
 * Owner, Admins and the member on the job (those who see the payment screen).
 */
@Injectable()
export class PaymentProofRule implements OnModuleInit {
  constructor(
    private readonly media: MediaService,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
    private readonly members: JobMembers,
  ) {}

  onModuleInit() {
    this.media.rules.allow(PAYMENT_PROOF_SUBJECT, async (viewer, paymentId) => {
      if (viewer.kind === 'admin') return true;
      const payment = (await this.payments.get(paymentId))?.snapshot();
      if (!payment) return false;
      if (viewer.kind === 'customer') return payment.customerId === viewer.userId;
      const member = await this.memberships.findActive(viewer.userId);
      if (member?.orgId !== payment.orgId) return false;
      if (member.role === 'owner' || member.role === 'admin') return true;
      return (await this.members.actorOf({ userId: viewer.userId, orgId: member.orgId, role: member.role }, payment.bookingId)).actor.assigned;
    });
  }
}

/** Media subject type of a refund's transfer proof (12.5). */
export const REFUND_PROOF_SUBJECT = 'refund';

/** Media's attach and link for refund proofs (uploaded by the Owner or an Admin). */
@Injectable()
export class RefundProofsAdapter implements RefundProofs {
  constructor(private readonly media: MediaService) {}

  async attach(mediaId: string, by: string, refundId: string) {
    try {
      await this.media.attach(mediaId, { by, purposes: ['payment_proof'], subject: { type: REFUND_PROOF_SUBJECT, id: refundId } });
      return true;
    } catch (error) {
      if (error instanceof DomainError) return false;
      throw error;
    }
  }

  async proofOf(mediaId: string, refundId: string): Promise<PaymentProof | null> {
    const l = (await this.media.attachedPhotos(REFUND_PROOF_SUBJECT, [{ mediaId, subjectId: refundId }], ['payment_proof'])).get(mediaId);
    return l ? { id: l.id, status: l.status, url: l.url, thumbnailUrl: l.thumbnailUrl, urlExpiresAt: l.urlExpiresAt } : null;
  }
}

/** Who opens a refund proof through /media/:id: Sernus admin, the booking's customer, and the business's Owner and Admins. */
@Injectable()
export class RefundProofRule implements OnModuleInit {
  constructor(
    private readonly media: MediaService,
    @Inject(REFUND_REPOSITORY) private readonly refunds: RefundRepository,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
  ) {}

  onModuleInit() {
    this.media.rules.allow(REFUND_PROOF_SUBJECT, async (viewer, refundId) => {
      if (viewer.kind === 'admin') return true;
      const refund = (await this.refunds.get(refundId))?.snapshot();
      if (!refund) return false;
      if (viewer.kind === 'customer') return refund.customerId === viewer.userId;
      const member = await this.memberships.findActive(viewer.userId);
      return member?.orgId === refund.orgId && (member.role === 'owner' || member.role === 'admin');
    });
  }
}
