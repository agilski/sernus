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

/** 403 codes on provider routes: not in any team (removed, or not joined yet), or the role can't do it. */
export const ProviderAccessErrorCode = z.enum([
  /** The staff account isn't an active member of a provider: removed, or hasn't joined one. */
  'NOT_A_MEMBER',
  /** The member's role can't do this (docs/product.md → Provider role capabilities). */
  'FORBIDDEN',
]);
export type ProviderAccessErrorCode = z.infer<typeof ProviderAccessErrorCode>;
