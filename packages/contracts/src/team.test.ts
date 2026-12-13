import { describe, expect, it } from 'vitest';
import { CreateInviteRequest, INVITE_CODE_ALPHABET, InviteCode, InviteLinkToken, InvitePreviewRequest, JoinTeamRequest, ChangeRoleRequest, ActivityFilter, TakesJobsRequest, MemberActivity, MemberActivityKind, RemoveMemberQuery, TeamErrorCode } from './team.js';

describe('Invite code', () => {
  it('is 6 characters from an alphabet without look-alikes; typed in any case', () => {
    expect(INVITE_CODE_ALPHABET).toHaveLength(32);
    expect(INVITE_CODE_ALPHABET).not.toMatch(/[IO01]/);
    expect(InviteCode.parse(' k7m2qx ')).toBe('K7M2QX');
    for (const bad of ['K7M2Q', 'K7M2QXA', 'K7M2Q0', 'K7M2QI', 'K7-2QX']) expect(InviteCode.safeParse(bad).success).toBe(false);
    expect(JoinTeamRequest.parse({ code: 'k7m2qx' })).toEqual({ code: 'K7M2QX' });
  });
});

describe('Invite link token', () => {
  const token = 'pX3vQk9Lr2mT8wYz4NcHf6';

  it('is 22 base64url characters (128 bits), case kept', () => {
    expect(InviteLinkToken.parse(token)).toBe(token);
    for (const bad of [token.slice(1), `${token}A`, `${token.slice(1)}+`, `${token.slice(1)}=`]) expect(InviteLinkToken.safeParse(bad).success).toBe(false);
  });

  it('preview and join take a code or a link token, not both and not neither', () => {
    for (const Request of [JoinTeamRequest, InvitePreviewRequest]) {
      expect(Request.parse({ token })).toEqual({ token });
      expect(Request.parse({ code: 'k7m2qx' })).toEqual({ code: 'K7M2QX' });
      expect(Request.safeParse({ code: 'K7M2QX', token }).success).toBe(false);
      expect(Request.safeParse({}).success).toBe(false);
    }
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

describe('Takes jobs', () => {
  it('is a plain on or off', () => {
    expect(TakesJobsRequest.parse({ takesJobs: true })).toEqual({ takesJobs: true });
    expect(TakesJobsRequest.safeParse({ takesJobs: 'yes' }).success).toBe(false);
    expect(TakesJobsRequest.safeParse({ takesJobs: true, role: 'admin' }).success).toBe(false);
  });
});

describe('Team and jobs (roadmap 6.4)', () => {
  it('job lines in the activity log name the booking', () => {
    expect(MemberActivityKind.options).toEqual(expect.arrayContaining(['job_assigned', 'job_unassigned']));
    const line = { id: '0190a000-0000-7000-8000-0000000000a1', kind: 'job_assigned', category: 'job', actorId: null, actorName: null, role: null, previousRole: null, dates: null, bookingId: '0190a000-0000-7000-8000-0000000000b1', at: '2026-12-13T03:00:00.000Z' };
    expect(MemberActivity.parse(line)).toEqual(line);
  });

  it('removing a member with upcoming jobs names one replacement', () => {
    const replacementMemberId = '0190a000-0000-7000-8000-000000000002';
    expect(RemoveMemberQuery.parse({ replacementMemberId })).toEqual({ replacementMemberId });
    expect(RemoveMemberQuery.parse({})).toEqual({});
    expect(TeamErrorCode.options).toEqual(expect.arrayContaining(['REPLACEMENT_NEEDED', 'REPLACEMENT_UNAVAILABLE', 'MEMBER_ON_JOB']));
  });
});
