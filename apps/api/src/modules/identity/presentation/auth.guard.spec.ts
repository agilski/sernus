import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserKind } from '@sernus/contracts';
import { DomainError } from '../../../shared/domain/errors.js';
import { AccountKind, AdminRoute, Public, PublicWithUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { AuthGuard } from './auth.guard.js';

const USER: AuthUser = { userId: '0193b6f2-7c1e-7000-8000-000000000001', kind: 'customer', sessionId: 's1' };

class Routes {
  open() {}
  anyone() {}
  customers() {}
  staff() {}
  admin() {}
  browse() {}
}
PublicWithUser()(Routes.prototype, 'browse', Object.getOwnPropertyDescriptor(Routes.prototype, 'browse')!);
AdminRoute()(Routes.prototype, 'admin', Object.getOwnPropertyDescriptor(Routes.prototype, 'admin')!);
Public()(Routes.prototype, 'open', Object.getOwnPropertyDescriptor(Routes.prototype, 'open')!);
AccountKind('customer')(Routes.prototype, 'customers', Object.getOwnPropertyDescriptor(Routes.prototype, 'customers')!);
AccountKind('staff')(Routes.prototype, 'staff', Object.getOwnPropertyDescriptor(Routes.prototype, 'staff')!);

@AccountKind('staff')
class StaffRoutes {
  list() {}
  @AccountKind('customer', 'staff')
  shared() {}
}

type Req = { headers: Record<string, string>; user?: AuthUser };

const contextFor = (cls: new () => object, method: string, req: Req, type = 'http'): ExecutionContext =>
  ({
    getType: () => type,
    getHandler: () => (cls.prototype as Record<string, unknown>)[method],
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => req }),
  }) as unknown as ExecutionContext;

const setup = (kind: UserKind = 'customer') => {
  const authenticate = { execute: vi.fn(async (token: string) => (token === 'good' ? { ...USER, kind } : Promise.reject(new Error(token)))) };
  return { authenticate, guard: new AuthGuard(new Reflector(), authenticate as never) };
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

describe('AuthGuard (roadmap 1.3)', () => {
  it('lets a @Public() route through without a token', async () => {
    const { guard, authenticate } = setup();
    await expect(guard.canActivate(contextFor(Routes, 'open', { headers: {} }))).resolves.toBe(true);
    expect(authenticate.execute).not.toHaveBeenCalled();
  });

  it('refuses every other route without a bearer token', async () => {
    const { guard } = setup();
    for (const authorization of [undefined, '', 'Basic abc', 'Bearer', 'Bearer ']) {
      const headers: Record<string, string> = authorization === undefined ? {} : { authorization };
      expect(await codeOf(guard.canActivate(contextFor(Routes, 'anyone', { headers })))).toBe('UNAUTHENTICATED');
    }
  });

  it('checks the token (and so the session) on every request, and puts the user on the request', async () => {
    const { guard, authenticate } = setup();
    const req: Req = { headers: { authorization: 'Bearer good' } };
    await expect(guard.canActivate(contextFor(Routes, 'anyone', req))).resolves.toBe(true);
    await guard.canActivate(contextFor(Routes, 'anyone', req));
    expect(authenticate.execute).toHaveBeenCalledTimes(2);
    expect(req.user).toEqual(USER);
  });

  it('passes on what the session check says', async () => {
    const { guard } = setup();
    const req: Req = { headers: { authorization: 'Bearer ended' } };
    await expect(guard.canActivate(contextFor(Routes, 'anyone', req))).rejects.toThrow('ended');
    expect(req.user).toBeUndefined();
  });

  it('keeps customer and staff accounts on their own routes', async () => {
    const customer = setup('customer').guard;
    const staff = setup('staff').guard;
    const req = () => ({ headers: { authorization: 'Bearer good' } });
    await expect(customer.canActivate(contextFor(Routes, 'customers', req()))).resolves.toBe(true);
    expect(await codeOf(customer.canActivate(contextFor(Routes, 'staff', req())))).toBe('FORBIDDEN');
    expect(await codeOf(staff.canActivate(contextFor(Routes, 'customers', req())))).toBe('FORBIDDEN');
    expect(await codeOf(customer.canActivate(contextFor(StaffRoutes, 'list', req())))).toBe('FORBIDDEN');
    await expect(customer.canActivate(contextFor(StaffRoutes, 'shared', req()))).resolves.toBe(true);
  });

  it('an admin account reaches only @AdminRoute() routes, and only an admin reaches those (SA-01)', async () => {
    const req = () => ({ headers: { authorization: 'Bearer good' } });
    const admin = setup('admin').guard;
    await expect(admin.canActivate(contextFor(Routes, 'admin', req()))).resolves.toBe(true);
    // Routes without @AccountKind are for customers and staff, never admins.
    for (const method of ['anyone', 'customers', 'staff']) {
      expect(await codeOf(admin.canActivate(contextFor(Routes, method, req())))).toBe('FORBIDDEN');
    }
    for (const kind of ['customer', 'staff'] as const) {
      expect(await codeOf(setup(kind).guard.canActivate(contextFor(Routes, 'admin', req())))).toBe('FORBIDDEN');
    }
  });

  it('a @PublicWithUser() route takes guests, and puts a logged-in user on the request', async () => {
    const { guard, authenticate } = setup();
    const guest: Req = { headers: {} };
    await expect(guard.canActivate(contextFor(Routes, 'browse', guest))).resolves.toBe(true);
    expect([guest.user, authenticate.execute.mock.calls.length]).toEqual([undefined, 0]);

    const member: Req = { headers: { authorization: 'Bearer good' } };
    await expect(guard.canActivate(contextFor(Routes, 'browse', member))).resolves.toBe(true);
    expect(member.user).toEqual(USER);
  });

  it('a @PublicWithUser() route refuses a bad token, so the app refreshes it rather than browse as a guest', async () => {
    const { guard } = setup();
    await expect(guard.canActivate(contextFor(Routes, 'browse', { headers: { authorization: 'Bearer ended' } }))).rejects.toThrow('ended');
  });

  it('a @PublicWithUser() route treats an admin token as a guest', async () => {
    const req: Req = { headers: { authorization: 'Bearer good' } };
    await expect(setup('admin').guard.canActivate(contextFor(Routes, 'browse', req))).resolves.toBe(true);
    expect(req.user).toBeUndefined();
  });

  it('leaves WebSocket connections to the gateway (they authenticate when they connect, roadmap 7.1)', async () => {
    const { guard, authenticate } = setup();
    await expect(guard.canActivate(contextFor(Routes, 'anyone', { headers: {} }, 'ws'))).resolves.toBe(true);
    expect(authenticate.execute).not.toHaveBeenCalled();
  });
});
