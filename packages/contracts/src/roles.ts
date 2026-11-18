import { z } from 'zod';

export const ProviderMemberRole = z.enum(['owner', 'dispatcher', 'technician']);
export type ProviderMemberRole = z.infer<typeof ProviderMemberRole>;

export const ProviderOrgStatus = z.enum(['draft', 'approved', 'suspended']);
export type ProviderOrgStatus = z.infer<typeof ProviderOrgStatus>;
