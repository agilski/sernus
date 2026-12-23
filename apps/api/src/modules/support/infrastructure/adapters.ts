import { Injectable } from '@nestjs/common';
import type { MediaPurpose, PaymentProof } from '@sernus/contracts';
import { DomainError } from '../../../shared/domain/errors.js';
import { BillingSupport } from '../../billing/application/billing-support.js';
import { ReportableBookings } from '../../booking/application/reportable-bookings.js';
import { AccountDirectory } from '../../identity/application/account-directory.js';
import { MediaService } from '../../media/application/media.service.js';
import { ReportableChats } from '../../messaging/application/reportable-chats.js';
import { ProviderDirectory } from '../../providers/application/provider-directory.js';
import type { ReportFiles, ReportFileSubject, SupportBilling, SupportBookings, SupportChats, SupportProviders } from '../application/ports/support.ports.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';

@Injectable()
export class SupportBookingsAdapter implements SupportBookings {
  constructor(private readonly bookings: ReportableBookings) {}

  get(bookingId: string) {
    return this.bookings.get(bookingId);
  }
  async referencesOf(bookingIds: readonly string[]) {
    return new Map([...(await this.bookings.many(bookingIds))].map(([id, b]) => [id, b.referenceNo]));
  }
  isOnTheJob(member: MemberContext, bookingId: string) {
    return this.bookings.isOnTheJob(member, bookingId);
  }
}

@Injectable()
export class SupportChatsAdapter implements SupportChats {
  constructor(private readonly chats: ReportableChats) {}

  thread(threadId: string) {
    return this.chats.thread(threadId);
  }
  threadOf(customerId: string, orgId: string) {
    return this.chats.threadOf(customerId, orgId);
  }
  transcript(threadId: string) {
    return this.chats.transcript(threadId);
  }
}

@Injectable()
export class SupportProvidersAdapter implements SupportProviders {
  constructor(
    private readonly directory: ProviderDirectory,
    private readonly accounts: AccountDirectory,
  ) {}

  async exists(orgId: string) {
    return (await this.directory.summariesOf([orgId])).has(orgId);
  }
  async namesOf(orgIds: readonly string[]) {
    return new Map([...(await this.directory.summariesOf(orgIds))].map(([id, s]) => [id, s.name]));
  }
  async timeZoneOf(orgId: string) {
    const org = (await this.directory.summariesOf([orgId])).get(orgId);
    if (!org) throw new Error(`No provider ${orgId}`);
    return org.timeZone;
  }
  staffNames(userIds: readonly string[]) {
    return this.accounts.namesOf(userIds);
  }
}

@Injectable()
export class SupportBillingAdapter implements SupportBilling {
  constructor(private readonly billing: BillingSupport) {}

  facts(bookingId: string) {
    return this.billing.facts(bookingId);
  }
  askToPay(bookingId: string, adminId: string, paymentId: string | null) {
    return this.billing.askToPay(bookingId, adminId, paymentId);
  }
  markReceived(bookingId: string, adminId: string, paymentId: string | null) {
    return this.billing.markReceived(bookingId, adminId, paymentId);
  }
  reopenInvoice(bookingId: string) {
    return this.billing.reopenInvoice(bookingId);
  }
}

/** Report files are `report_file` photos; a refund proof is a `payment_proof`. */
const PURPOSES: Record<ReportFileSubject, readonly MediaPurpose[]> = { report: ['report_file'], report_message: ['report_file'], report_refund: ['payment_proof'] };

@Injectable()
export class ReportFilesAdapter implements ReportFiles {
  constructor(private readonly media: MediaService) {}

  async attach(mediaIds: readonly string[], by: string, subject: { type: ReportFileSubject; id: string }) {
    try {
      for (const mediaId of mediaIds) await this.media.attach(mediaId, { by, purposes: PURPOSES[subject.type], subject });
      return true;
    } catch (error) {
      // Not found, not theirs, the wrong purpose, not uploaded, used elsewhere or changed meanwhile.
      if (error instanceof DomainError) return false;
      throw error;
    }
  }

  async filesOf(type: ReportFileSubject, subjectIds: readonly string[]): Promise<Map<string, PaymentProof[]>> {
    if (subjectIds.length === 0) return new Map();
    return this.media.attachedTo(type, subjectIds, PURPOSES[type]);
  }
}
