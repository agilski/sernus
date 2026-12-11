import type { SetupStepKey } from '@sernus/contracts';

/**
 * Whether each setup step is done for a business, from the data each step saves (business basics,
 * location and areas, payment methods, KTP, working hours, photos, links here; services from the
 * catalog module; team from members and invites). Read fresh every time.
 */
export interface SetupFacts {
  of(orgId: string): Promise<Record<SetupStepKey, boolean>>;
}

export const SETUP_FACTS = Symbol('SetupFacts');
