import { applyDecorators, createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { MemberContext, ProviderPolicy, SubjectActions } from '../application/access/provider-policy.js';
import { AccountKind } from './auth.js';

/** The member acting on a provider route: org and role from their membership, plus their policy. */
export interface Member extends MemberContext {
  policy: ProviderPolicy;
}

export const MEMBER_ROUTE = 'sernus:memberRoute';
export const MEMBER_CAN = 'sernus:memberCan';

/**
 * A provider staff route: staff accounts only, and the member guard (providers module) resolves
 * `org_id` and role from the membership. Use `@CurrentMember()` for them, never the request body.
 */
export const MemberRoute = () => applyDecorators(AccountKind('staff'), SetMetadata(MEMBER_ROUTE, true));

/**
 * A provider route only roles that can ever do `action` on `subject` may call (an operator never
 * sees the booking inbox). Checks on one record (own job, own cash) stay in the use case with `assertCan`.
 */
export const MemberCan = <N extends keyof SubjectActions>(action: SubjectActions[N], subject: N) =>
  applyDecorators(MemberRoute(), SetMetadata(MEMBER_CAN, { action, subject }));

export const CurrentMember = createParamDecorator((_: unknown, ctx: ExecutionContext): Member => {
  const member = ctx.switchToHttp().getRequest<{ member?: Member }>().member;
  if (!member) throw new Error('@CurrentMember() used on a route without @MemberRoute() or @MemberCan()');
  return member;
});
