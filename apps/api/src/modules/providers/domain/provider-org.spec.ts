import { describe, expect, it } from 'vitest';
import type { SetupStepKey } from '@sernus/contracts';
import { ProviderOrg } from './provider-org.js';
import { setupChecklist } from './setup-checklist.js';

const now = new Date('2026-12-11T03:00:00Z');
const orgId = '0193a1b2-0000-7000-8000-0000000000a1';
const memberId = '0193a1b2-0000-7000-8000-0000000000b1';
const userId = '0193a1b2-0000-7000-8000-0000000000c1';

describe('ProviderOrg.start', () => {
  it('is a nameless draft with its starter as Owner', () => {
    const { org, owner } = ProviderOrg.start({ orgId, memberId, userId, now });
    expect(org).toMatchObject({ id: orgId, name: null, status: 'draft', categoryId: null, createdAt: now });
    expect(owner).toMatchObject({ id: memberId, orgId, userId, role: 'owner', joinedAt: now, removedAt: null });
  });
});

const facts = (done: SetupStepKey[]): Record<SetupStepKey, boolean> => ({
  business_basics: false,
  location: false,
  services: false,
  payment: false,
  owner_id: false,
  working_hours: false,
  photos: false,
  online_links: false,
  team: false,
  ...Object.fromEntries(done.map((key) => [key, true])),
});

describe('setupChecklist', () => {
  it('lists the 9 steps; nothing done on a new draft', () => {
    const checklist = setupChecklist(facts([]), 'draft');
    expect(checklist.steps.map((s) => s.done)).toEqual(Array(9).fill(false));
    expect(checklist).toMatchObject({ requiredLeft: 5, canSubmit: false });
  });

  it('can submit once steps 1 to 5 are done, whatever 6 to 9 are (OB-02, OB-11)', () => {
    const required: SetupStepKey[] = ['business_basics', 'location', 'services', 'payment', 'owner_id'];
    expect(setupChecklist(facts(required), 'draft')).toMatchObject({ requiredLeft: 0, canSubmit: true });
    expect(setupChecklist(facts(required.slice(1)), 'draft')).toMatchObject({ requiredLeft: 1, canSubmit: false });
    expect(setupChecklist(facts(['working_hours', 'photos', 'online_links', 'team']), 'draft')).toMatchObject({ requiredLeft: 5, canSubmit: false });
  });

  it('submits only from draft or after Sernus asked for changes', () => {
    const all = facts(['business_basics', 'location', 'services', 'payment', 'owner_id']);
    expect(setupChecklist(all, 'changes_requested').canSubmit).toBe(true);
    for (const status of ['in_review', 'rejected', 'live', 'suspended'] as const) {
      expect(setupChecklist(all, status).canSubmit).toBe(false);
    }
  });
});
