import { Inject, Injectable } from '@nestjs/common';
import type { AccountDeletionBlocker, UserKind } from '@sernus/contracts';
import { BOOKING_FACTS, type BookingFacts } from '../../../shared/application/access/booking-facts.port.js';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import type { AccountDeletionChecks } from '../application/ports/account-deletion-checks.port.js';

/**
 * A customer with a booking or quote still going finishes or cancels it first (CA-19); staff still
 * in a team are removed by their Owner first (GAP-13). Both come from shared registries the
 * booking and providers modules fill in, so identity imports neither.
 */
@Injectable()
export class ModuleAccountDeletionChecks implements AccountDeletionChecks {
  constructor(
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
    @Inject(BOOKING_FACTS) private readonly bookings: BookingFacts,
  ) {}

  async blockerFor({ userId, kind }: { userId: string; kind: UserKind }): Promise<AccountDeletionBlocker | null> {
    if (kind === 'customer' && (await this.bookings.hasOngoing(userId))) return 'ongoing_service';
    if (kind === 'staff' && (await this.memberships.findActive(userId))) return 'in_team';
    return null;
  }
}
