import { describe, expect, it } from 'vitest';
import { ModuleAccountDeletionChecks } from './account-deletion-checks.js';

const memberships = (inTeam: Set<string>) => ({ findActive: async (userId: string) => (inTeam.has(userId) ? { orgId: 'o', role: 'operator' as const } : null) });
const bookings = (going: Set<string>) => ({ ongoingWith: async () => null, hasOngoing: async (c: string) => going.has(c), serviceInUse: async () => false, awaitingAnswer: async () => [], completedCount: async () => 0 });

describe('Account deletion blockers', () => {
  it('a customer with a booking or quote still going (CA-19)', async () => {
    const checks = new ModuleAccountDeletionChecks(memberships(new Set()), bookings(new Set(['c1'])));
    expect(await checks.blockerFor({ userId: 'c1', kind: 'customer' })).toBe('ongoing_service');
    expect(await checks.blockerFor({ userId: 'c2', kind: 'customer' })).toBeNull();
  });

  it('a staff account still in a team (GAP-13)', async () => {
    const checks = new ModuleAccountDeletionChecks(memberships(new Set(['s1'])), bookings(new Set()));
    expect(await checks.blockerFor({ userId: 's1', kind: 'staff' })).toBe('in_team');
    expect(await checks.blockerFor({ userId: 's2', kind: 'staff' })).toBeNull();
  });
});
