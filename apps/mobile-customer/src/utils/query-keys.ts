/** Query keys, one factory per resource. */
export const sessionKeys = {
  me: ['session', 'me'] as const,
};

export const notificationKeys = {
  preferences: ['notifications', 'preferences'] as const,
};

export const addressKeys = {
  list: ['addresses'] as const,
};
