import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PaymentProof } from '@sernus/contracts';
import type { Env } from '../../../config/env.js';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { DomainError } from '../../../shared/domain/errors.js';
import { BookingCards } from '../../booking/application/booking-cards.js';
import { MediaService } from '../../media/application/media.service.js';
import { ProviderBookingsPause } from '../../providers/application/provider-bookings-pause.js';
import { ProviderDirectory } from '../../providers/application/provider-directory.js';
import {
  STATEMENT_REPOSITORY,
  type BookingsPause,
  type SernusPayToValue,
  type StatementBookings,
  type StatementBusinesses,
  type StatementProofs,
  type StatementRepository,
} from '../application/ports/statements.ports.js';

/** Booking's reference and service title for each fee line. */
@Injectable()
export class StatementBookingsAdapter implements StatementBookings {
  constructor(private readonly cards: BookingCards) {}

  async cardsOf(bookingIds: readonly string[]) {
    const found = await this.cards.cardsOf(bookingIds);
    return new Map([...found].map(([id, { card }]) => [id, { referenceNo: card.referenceNo, serviceTitle: card.serviceTitle }] as const));
  }
}

/** Providers' `bookings_paused`, in billing's transaction. */
@Injectable()
export class BookingsPauseAdapter implements BookingsPause {
  constructor(private readonly pause: ProviderBookingsPause) {}

  set(orgId: string, paused: boolean) {
    return this.pause.set(orgId, paused);
  }
}

@Injectable()
export class StatementBusinessesAdapter implements StatementBusinesses {
  constructor(private readonly directory: ProviderDirectory) {}

  async namesOf(orgIds: readonly string[]) {
    const found = await this.directory.summariesOf(orgIds);
    return new Map(orgIds.map((id) => [id, found.get(id)?.name ?? null] as const));
  }
}

/** Media subject type of an admin fee statement's transfer proof. */
export const STATEMENT_PROOF_SUBJECT = 'statement';

@Injectable()
export class StatementProofsAdapter implements StatementProofs {
  constructor(private readonly media: MediaService) {}

  async attach(mediaId: string, by: string, statementId: string) {
    try {
      await this.media.attach(mediaId, { by, purposes: ['payment_proof'], subject: { type: STATEMENT_PROOF_SUBJECT, id: statementId } });
      return true;
    } catch (error) {
      if (error instanceof DomainError) return false;
      throw error;
    }
  }

  async proofOf(mediaId: string, statementId: string): Promise<PaymentProof | null> {
    const l = (await this.media.attachedPhotos(STATEMENT_PROOF_SUBJECT, [{ mediaId, subjectId: statementId }], ['payment_proof'])).get(mediaId);
    return l ? { id: l.id, status: l.status, url: l.url, thumbnailUrl: l.thumbnailUrl, urlExpiresAt: l.urlExpiresAt } : null;
  }
}

/** Who opens a statement's proof through /media/:id: Sernus admins, and the business's Owner and Admins. */
@Injectable()
export class StatementProofRule implements OnModuleInit {
  constructor(
    private readonly media: MediaService,
    @Inject(STATEMENT_REPOSITORY) private readonly statements: StatementRepository,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
  ) {}

  onModuleInit() {
    this.media.rules.allow(STATEMENT_PROOF_SUBJECT, async (viewer, statementId) => {
      if (viewer.kind === 'admin') return true;
      if (viewer.kind === 'customer') return false;
      const statement = (await this.statements.get(statementId))?.snapshot();
      if (!statement) return false;
      const member = await this.memberships.findActive(viewer.userId);
      return member?.orgId === statement.orgId && (member.role === 'owner' || member.role === 'admin');
    });
  }
}

/** Sernus's bank account for statements (SERNUS_BANK_*); null until all three are set. */
export const sernusPayToFrom = (config: ConfigService<Env, true>): SernusPayToValue => {
  const bankName = config.get('SERNUS_BANK_NAME', { infer: true });
  const accountNumber = config.get('SERNUS_BANK_ACCOUNT_NUMBER', { infer: true });
  const accountHolder = config.get('SERNUS_BANK_ACCOUNT_HOLDER', { infer: true });
  return bankName && accountNumber && accountHolder ? { bankName, accountNumber, accountHolder } : null;
};
