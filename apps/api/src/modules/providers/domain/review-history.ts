import type { ProviderOrgStatus, ReviewFeedback } from '@sernus/contracts';
import type { ReviewRecord } from './provider-org.js';

export type { ReviewRecord };

/**
 * What Sernus last said, while the Owner has to act on it (changes requested, or rejected): the
 * newest decision in the history. A reopen counts as asking for changes, with the support note.
 */
export const feedbackFrom = (status: ProviderOrgStatus, history: readonly ReviewRecord[]): ReviewFeedback | null => {
  if (status !== 'changes_requested' && status !== 'rejected') return null;
  const last = history.findLast((r) => r.action === 'changes_requested' || r.action === 'rejected' || r.action === 'reopened');
  if (!last) return null;
  return {
    decision: last.action === 'rejected' ? 'rejected' : 'changes_requested',
    reason: last.reason,
    note: last.note,
    steps: last.steps.map((s) => ({ ...s })),
    at: last.at.toISOString(),
  };
};
