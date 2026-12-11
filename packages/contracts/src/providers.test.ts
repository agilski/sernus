import { describe, expect, it } from 'vitest';
import { ProviderBusiness, SETUP_STEPS, SetupChecklist } from './providers.js';

const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('Setup checklist', () => {
  it('has the 9 steps in order; 1 to 5 are required', () => {
    expect(SETUP_STEPS.map((s) => [s.key, s.required])).toEqual([
      ['business_basics', true],
      ['location', true],
      ['services', true],
      ['payment', true],
      ['owner_id', true],
      ['working_hours', false],
      ['photos', false],
      ['online_links', false],
      ['team', false],
    ]);
  });

  it('parses a checklist', () => {
    const checklist = {
      steps: SETUP_STEPS.map((s) => ({ ...s, done: false })),
      requiredLeft: 5,
      canSubmit: false,
    };
    expect(SetupChecklist.parse(checklist)).toEqual(checklist);
  });
});

describe('ProviderBusiness', () => {
  it('starts as a nameless draft', () => {
    const draft = { id, name: null, status: 'draft', categoryId: null, role: 'owner' };
    expect(ProviderBusiness.parse(draft)).toEqual(draft);
  });
});
