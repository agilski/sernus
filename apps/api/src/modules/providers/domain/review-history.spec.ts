import { describe, expect, it } from 'vitest';
import { ProviderOrg } from './provider-org.js';
import { feedbackFrom } from './review-history.js';

const orgId = '0193a1b2-0000-7000-8000-0000000000a1';
const owner = '0193a1b2-0000-7000-8000-0000000000c1';
const admin = '0193a1b2-0000-7000-8000-0000000000e1';
const t = (n: number) => new Date(Date.UTC(2026, 11, 11, n));
const ready = { business_basics: true, location: true, services: true, payment: true, owner_id: true, photos: false, working_hours: false, online_links: false, team: false };

const history = () => {
  const { org } = ProviderOrg.start({ orgId, memberId: orgId, userId: owner, now: t(0) });
  org.submit(ready, { by: owner, now: t(1) });
  org.requestChanges({ steps: [{ step: 'photos', note: 'Use a photo of your shop' }], note: 'Almost there' }, { by: admin, now: t(2) });
  org.submit(ready, { by: owner, now: t(3) });
  org.reject({ reason: 'id_mismatch', note: null }, { by: admin, now: t(4) });
  org.reopen('Upload your own KTP', { by: admin, now: t(5) });
  return { org, records: org.pullReviewRecords() };
};

describe('Review history', () => {
  it('records every submission and decision, notes included', () => {
    expect(history().records.map((r) => [r.action, r.actorId, r.at])).toEqual([
      ['submitted', owner, t(1)],
      ['changes_requested', admin, t(2)],
      ['submitted', owner, t(3)],
      ['rejected', admin, t(4)],
      ['reopened', admin, t(5)],
    ]);
    expect(history().records[1]).toMatchObject({ orgId, reason: null, note: 'Almost there', steps: [{ step: 'photos', note: 'Use a photo of your shop' }] });
    expect(history().records[3]).toMatchObject({ reason: 'id_mismatch', note: null, steps: [] });
  });

  it('the events carry ids and codes only, never the notes (they go to the outbox)', () => {
    const { org } = ProviderOrg.start({ orgId, memberId: orgId, userId: owner, now: t(0) });
    org.submit(ready, { by: owner, now: t(1) });
    org.requestChanges({ steps: [{ step: 'photos', note: 'Ask Budi Santoso for a photo' }], note: 'Call 0812' }, { by: admin, now: t(2) });
    org.submit(ready, { by: owner, now: t(3) });
    org.reject({ reason: 'other', note: 'Budi Santoso is not the Owner' }, { by: admin, now: t(4) });
    org.reopen('Budi called support', { by: admin, now: t(5) });
    const payloads = JSON.stringify(org.pullEvents().map((e) => e.payload));
    expect(payloads).not.toMatch(/Budi|0812/);
    expect(payloads).toContain('"steps":["photos"]');
  });
});

describe('Feedback for the Owner', () => {
  const { records } = history();

  it('is the decision that put the business where it is', () => {
    expect(feedbackFrom('changes_requested', records.slice(0, 2))).toEqual({
      decision: 'changes_requested',
      reason: null,
      note: 'Almost there',
      steps: [{ step: 'photos', note: 'Use a photo of your shop' }],
      at: t(2).toISOString(),
    });
    expect(feedbackFrom('rejected', records.slice(0, 4))).toMatchObject({ decision: 'rejected', reason: 'id_mismatch' });
  });

  it('after a reopen: changes requested with the support note', () => {
    expect(feedbackFrom('changes_requested', records)).toEqual({ decision: 'changes_requested', reason: null, note: 'Upload your own KTP', steps: [], at: t(5).toISOString() });
  });

  it('none in draft, in review or live', () => {
    for (const status of ['draft', 'in_review', 'live'] as const) expect(feedbackFrom(status, records)).toBeNull();
  });
});
