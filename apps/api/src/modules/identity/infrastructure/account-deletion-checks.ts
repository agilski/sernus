import { Inject, Injectable } from '@nestjs/common';
import type { AccountDeletionBlocker, UserKind } from '@sernus/contracts';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import type { AccountDeletionChecks } from '../application/ports/account-deletion-checks.port.js';

/**
 * Staff still in a team must be removed by their Owner first (GAP-13). The customer check (a booking
 * or quote still going, CA-19) is wired when bookings exist (roadmap 6.2).
 */
@Injectable()
export class ModuleAccountDeletionChecks implements AccountDeletionChecks {
  constructor(@Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup) {}

  async blockerFor({ userId, kind }: { userId: string; kind: UserKind }): Promise<AccountDeletionBlocker | null> {
    if (kind === 'staff' && (await this.memberships.findActive(userId))) return 'in_team';
    return null;
  }
}
