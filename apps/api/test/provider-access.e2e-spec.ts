import { Body, Controller, Get, Post, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ApiError, type ProviderMemberRole } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../src/shared/application/access/membership-lookup.port.js';
import { newId } from '../src/shared/domain/id.js';
import { AccountKind, CurrentUser, type AuthUser } from '../src/shared/presentation/auth.js';
import { CurrentMember, MemberCan, MemberRoute, type Member } from '../src/shared/presentation/member.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

@Controller('access-test')
class AccessTestController {
  @Post('member')
  @MemberRoute()
  member(@CurrentMember() member: Member, @Body() _body: unknown) {
    return { orgId: member.orgId, role: member.role };
  }

  @Get('inbox')
  @MemberCan('read', 'Booking')
  inbox() {
    return { ok: true };
  }

  @Get('customer')
  @AccountKind('customer')
  customer(@CurrentUser() user: AuthUser) {
    return { userId: user.userId };
  }
}

/** Memberships the test controls, so any role can be tried without building a team. */
class FakeMemberships implements MembershipLookup {
  readonly members = new Map<string, { orgId: string; role: ProviderMemberRole }>();
  async findActive(userId: string) {
    return this.members.get(userId) ?? null;
  }
}

const ORG = '0193b6f2-7c1e-7000-8000-0000000000a1';
const errorCode = (body: unknown) => ApiError.parse(body).error.code;

describe('Provider access (e2e, roadmap 1.3)', () => {
  let app: INestApplication<App>;
  const memberships = new FakeMemberships();
  const http = () => request(app.getHttpServer());

  /** A logged-in account of the kind; returns its id and access token. */
  const account = async (kind: 'customer' | 'staff') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62813${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule], controllers: [AccessTestController] })
      .overrideProvider(MEMBERSHIP_LOOKUP)
      .useValue(memberships)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('a member route takes org and role from the membership, not from the body', async () => {
    const staff = await account('staff');
    memberships.members.set(staff.userId, { orgId: ORG, role: 'admin' });
    const res = await http().post('/access-test/member').set('authorization', staff.auth).send({ orgId: newId(), role: 'owner' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ orgId: ORG, role: 'admin' });
  });

  it('a staff account in no team gets 403 NOT_A_MEMBER, and loses access as soon as it is removed', async () => {
    const staff = await account('staff');
    expect(errorCode((await http().post('/access-test/member').set('authorization', staff.auth)).body)).toBe('NOT_A_MEMBER');
    memberships.members.set(staff.userId, { orgId: ORG, role: 'operator' });
    expect((await http().post('/access-test/member').set('authorization', staff.auth)).status).toBe(201);
    memberships.members.delete(staff.userId);
    const removed = await http().post('/access-test/member').set('authorization', staff.auth);
    expect(removed.status).toBe(403);
    expect(errorCode(removed.body)).toBe('NOT_A_MEMBER');
  });

  it('@MemberCan keeps a role out of what it can never do (operators have no booking inbox)', async () => {
    const operator = await account('staff');
    const admin = await account('staff');
    memberships.members.set(operator.userId, { orgId: ORG, role: 'operator' });
    memberships.members.set(admin.userId, { orgId: ORG, role: 'admin' });
    const refused = await http().get('/access-test/inbox').set('authorization', operator.auth);
    expect(refused.status).toBe(403);
    expect(errorCode(refused.body)).toBe('FORBIDDEN');
    expect((await http().get('/access-test/inbox').set('authorization', admin.auth)).status).toBe(200);
  });

  it('customer and staff accounts stay on their own routes', async () => {
    const customer = await account('customer');
    const staff = await account('staff');
    memberships.members.set(staff.userId, { orgId: ORG, role: 'owner' });
    expect(errorCode((await http().post('/access-test/member').set('authorization', customer.auth)).body)).toBe('FORBIDDEN');
    expect(errorCode((await http().get('/access-test/customer').set('authorization', staff.auth)).body)).toBe('FORBIDDEN');
    expect((await http().get('/access-test/customer').set('authorization', customer.auth)).status).toBe(200);
  });

  it('a provider route without a token is 401, not 403: the auth guard runs first', async () => {
    const res = await http().post('/access-test/member');
    expect(res.status).toBe(401);
    expect(errorCode(res.body)).toBe('UNAUTHENTICATED');
  });
});
