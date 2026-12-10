import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { policyFor } from '../../../shared/application/access/provider-policy.js';
import { ForbiddenError, UnauthorizedError } from '../../../shared/domain/index.js';
import { MEMBER_CAN, MEMBER_ROUTE, type Member } from '../../../shared/presentation/member.js';

/**
 * Global guard (APP_GUARD, after the auth guard): on `@MemberRoute()` / `@MemberCan()` routes it
 * reads the caller's membership on every request and puts `{ userId, orgId, role, policy }` on the
 * request. `org_id` never comes from the request. Not in a team → 403 NOT_A_MEMBER.
 */
@Injectable()
export class MemberGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (!this.reflector.getAllAndOverride<boolean>(MEMBER_ROUTE, targets)) return true;

    const req = context.switchToHttp().getRequest<{ user?: AuthUser; member?: Member }>();
    // The auth guard runs first; fail closed if it didn't.
    if (!req.user) throw new UnauthorizedError('UNAUTHENTICATED', 'Log in');
    if (req.user.kind !== 'staff') throw new ForbiddenError('Provider routes are for staff accounts');

    const membership = await this.memberships.findActive(req.user.userId);
    if (!membership) throw new ForbiddenError('This account is not in a provider team', 'NOT_A_MEMBER');

    const who = { userId: req.user.userId, ...membership };
    const policy = policyFor(who);
    const required = this.reflector.getAllAndOverride<{ action: string; subject: string } | undefined>(MEMBER_CAN, targets);
    if (required && !policy.can(required.action as never, required.subject as never)) {
      throw new ForbiddenError(`Your role can't ${required.action.replaceAll('_', ' ')} ${required.subject}`);
    }
    req.member = { ...who, policy };
    return true;
  }
}
