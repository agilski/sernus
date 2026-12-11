import { SETUP_STEPS, type ProviderOrgStatus, type SetupChecklist, type SetupStepKey } from '@sernus/contracts';

/** Statuses a business can be submitted for review from. */
const SUBMITTABLE: ReadonlySet<ProviderOrgStatus> = new Set(['draft', 'changes_requested']);

/**
 * The 9-step checklist from what the business has now (each step's facts come from its own data,
 * so removing the last payment method undoes step 4). Steps 1 to 5 are required to submit.
 */
export const setupChecklist = (done: Record<SetupStepKey, boolean>, status: ProviderOrgStatus): SetupChecklist => {
  const steps = SETUP_STEPS.map((step) => ({ ...step, done: done[step.key] }));
  const requiredLeft = steps.filter((s) => s.required && !s.done).length;
  return { steps, requiredLeft, canSubmit: requiredLeft === 0 && SUBMITTABLE.has(status) };
};
