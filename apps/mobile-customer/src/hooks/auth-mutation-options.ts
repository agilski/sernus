/**
 * Options for every mutation that sends a password, a sign-up token or a phone code. Offline it fails
 * at once instead of pausing, so it never reaches the offline outbox (which persists paused mutations
 * and replays them later), and `gcTime: 0` drops its variables from the cache once no screen uses it.
 */
export const authMutationOptions = { networkMode: 'always', gcTime: 0 } as const;
