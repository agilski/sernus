import { Injectable } from '@nestjs/common';
import type { MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';

/**
 * Stand-in until memberships exist (owner sign-up and team invites, roadmap 3.2 and 3.6): nobody is
 * in a team yet, so every provider route answers 403 NOT_A_MEMBER. Replace with a Prisma lookup on
 * providers.members then.
 */
@Injectable()
export class NoMembershipsYet implements MembershipLookup {
  async findActive(): Promise<null> {
    return null;
  }
}
