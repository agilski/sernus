import { describe, expect, it } from 'vitest';
import { CreateInviteRequest, INVITE_CODE_ALPHABET, InviteCode, JoinTeamRequest, ChangeRoleRequest, ActivityFilter } from './team.js';

describe('Invite code', () => {
  it('is 6 characters from an alphabet without look-alikes; typed in any case', () => {
    expect(INVITE_CODE_ALPHABET).toHaveLength(32);
    expect(INVITE_CODE_ALPHABET).not.toMatch(/[IO01]/);
    expect(InviteCode.parse(' k7m2qx ')).toBe('K7M2QX');
    for (const bad of ['K7M2Q', 'K7M2QXA', 'K7M2Q0', 'K7M2QI', 'K7-2QX']) expect(InviteCode.safeParse(bad).success).toBe(false);
    expect(JoinTeamRequest.parse({ code: 'k7m2qx' })).toEqual({ code: 'K7M2QX' });
  });
});

describe('Roles an invite or a role change can give', () => {
  it('admin or operator; the business has one Owner', () => {
    expect(CreateInviteRequest.parse({ role: 'operator' })).toEqual({ role: 'operator' });
    expect(CreateInviteRequest.safeParse({ role: 'owner' }).success).toBe(false);
    expect(ChangeRoleRequest.safeParse({ role: 'owner' }).success).toBe(false);
  });
});

describe('Activity filter', () => {
  it('defaults to all', () => {
    expect(ActivityFilter.parse({})).toEqual({ filter: 'all' });
  });
});
