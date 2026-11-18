import { createSernusClient } from '@sernus/api-client';

export const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

/** Typed API client. Pass a token getter once auth is wired up. */
export const api = createSernusClient({ baseUrl: apiBaseUrl });
