import { z } from 'zod';

/** Owner = admin ∪ operator. Admins are the dispatchers, operators the technicians (or PIC on quote jobs). */
export const ProviderMemberRole = z.enum(['owner', 'admin', 'operator']);
export type ProviderMemberRole = z.infer<typeof ProviderMemberRole>;

/** Only `live` providers are visible to customers, including by direct link. */
export const ProviderOrgStatus = z.enum([
  'draft',
  'in_review',
  'changes_requested',
  'rejected',
  'live',
  'suspended',
]);
export type ProviderOrgStatus = z.infer<typeof ProviderOrgStatus>;
