import { z } from 'zod';
import { Id } from './common.js';
import { ProviderMemberRole, ProviderOrgStatus } from './roles.js';

/** product.md → Provider onboarding: the setup checklist, in order. Steps 1 to 5 are required to submit. */
export const SetupStepKey = z.enum([
  'business_basics',
  'location',
  'services',
  'payment',
  'owner_id',
  'working_hours',
  'photos',
  'online_links',
  'team',
]);
export type SetupStepKey = z.infer<typeof SetupStepKey>;

export const SETUP_STEPS: readonly { key: SetupStepKey; required: boolean }[] = SetupStepKey.options.map((key, i) => ({ key, required: i < 5 }));

export const SetupStep = z.object({ key: SetupStepKey, required: z.boolean(), done: z.boolean() });
export type SetupStep = z.infer<typeof SetupStep>;

/** Worked out from the business's data each time (a step done can become undone). */
export const SetupChecklist = z.object({
  steps: z.array(SetupStep).length(9),
  /** Required steps not done yet. */
  requiredLeft: z.number().int().min(0).max(5),
  /** Every required step is done and the business is a draft (or Sernus asked for changes). */
  canSubmit: z.boolean(),
});
export type SetupChecklist = z.infer<typeof SetupChecklist>;

/** The caller's business, as the provider app shows it in the header and on Getting started. */
export const ProviderBusiness = z.object({
  id: Id,
  /** Set in step 1; null on a new draft. */
  name: z.string().nullable(),
  status: ProviderOrgStatus,
  categoryId: Id.nullable(),
  /** The caller's role there. */
  role: ProviderMemberRole,
});
export type ProviderBusiness = z.infer<typeof ProviderBusiness>;

/** `error.code` values from the business routes. */
export const ProviderErrorCode = z.enum([
  /** The staff account is already in a team (one team at a time): it can't start a business. */
  'ALREADY_IN_TEAM',
]);
export type ProviderErrorCode = z.infer<typeof ProviderErrorCode>;
