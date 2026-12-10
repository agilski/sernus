import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import type { MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { DomainError } from '../../../shared/domain/errors.js';
import { MemberCan, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import { MemberGuard } from './member.guard.js';

const ORG = '0193b6f2-7c1e-7000-8000-0000000000a1';
const STAFF: AuthUser = { userId: '0193b6f2-7c1e-7000-8000-000000000001', kind: 'staff', sessionId: 's1' };

class Routes {
  open() {}
  member() {}
  inbox() {}
}
const decorate = (decorator: MethodDecorator, method: keyof Routes) =>
  decorator(Routes.prototype, method, Object.getOwnPropertyDescriptor(Routes.prototype, method)!);
decorate(MemberRoute(), 'member');
decorate(MemberCan('read', 'Booking'), 'inbox');

type Req = { user?: AuthUser; member?: Member; body?: unknown };

const contextFor = (method: keyof Routes, req: Req, type = 'http'): ExecutionContext =>
  ({
    getType: () => type,
    getHandler: () => Routes.prototype[method],
    getClass: () => Routes,
    switchToHttp: () => ({ getRequest: () => req }),
  }) as unknown as ExecutionContext;

const setup = (membership: Awaited<ReturnType<MembershipLookup['findActive']>>) => {
  const lookup = { findActive: vi.fn(async () => membership) };
  return { lookup, guard: new MemberGuard(new Reflector(), lookup) };
};

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error.code;
    throw error;
  }
  throw new Error('expected a domain error');
};

describe('MemberGuard (roadmap 1.3: member context)', () => {
  it('ignores routes that are not provider routes', async () => {
    const { guard, lookup } = setup(null);
    await expect(guard.canActivate(contextFor('open', {}))).resolves.toBe(true);
    expect(lookup.findActive).not.toHaveBeenCalled();
  });

  it('takes org and role from the membership, never from the request body', async () => {
    const { guard, lookup } = setup({ orgId: ORG, role: 'admin' });
    const req: Req = { user: STAFF, body: { orgId: 'someone-elses-org', role: 'owner' } };
    await expect(guard.canActivate(contextFor('member', req))).resolves.toBe(true);
    expect(lookup.findActive).toHaveBeenCalledWith(STAFF.userId);
    expect(req.member).toMatchObject({ userId: STAFF.userId, orgId: ORG, role: 'admin' });
    expect(req.member?.policy.can('confirm', 'Booking')).toBe(true);
  });

  it('reads the membership on every request, so a removed member loses access at once', async () => {
    const { guard, lookup } = setup({ orgId: ORG, role: 'operator' });
    await guard.canActivate(contextFor('member', { user: STAFF }));
    lookup.findActive.mockResolvedValueOnce(null);
    expect(await codeOf(guard.canActivate(contextFor('member', { user: STAFF })))).toBe('NOT_A_MEMBER');
  });

  it('refuses a staff account that is in no team', async () => {
    const { guard } = setup(null);
    expect(await codeOf(guard.canActivate(contextFor('member', { user: STAFF })))).toBe('NOT_A_MEMBER');
  });

  it('refuses a customer account outright, without looking for a membership', async () => {
    const { guard, lookup } = setup({ orgId: ORG, role: 'owner' });
    expect(await codeOf(guard.canActivate(contextFor('member', { user: { ...STAFF, kind: 'customer' } })))).toBe('FORBIDDEN');
    expect(lookup.findActive).not.toHaveBeenCalled();
  });

  it('fails closed when no user was authenticated first', async () => {
    const { guard } = setup({ orgId: ORG, role: 'owner' });
    expect(await codeOf(guard.canActivate(contextFor('member', {})))).toBe('UNAUTHENTICATED');
  });

  it('@MemberCan refuses a role that can never do the action', async () => {
    expect(await codeOf(setup({ orgId: ORG, role: 'operator' }).guard.canActivate(contextFor('inbox', { user: STAFF })))).toBe('FORBIDDEN');
    await expect(setup({ orgId: ORG, role: 'admin' }).guard.canActivate(contextFor('inbox', { user: STAFF }))).resolves.toBe(true);
  });
});
