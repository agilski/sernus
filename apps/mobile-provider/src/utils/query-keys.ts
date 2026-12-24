/** Query keys, one factory per resource. */
export const sessionKeys = {
  me: ['session', 'me'] as const,
  business: ['session', 'business'] as const,
};
