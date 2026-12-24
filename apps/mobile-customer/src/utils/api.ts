import { createSernusClient } from '@sernus/api-client';

import { sessionEnded, tokens } from './session';

export const apiBaseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

/** Sends the saved access token, refreshes it when it expires, and signals when the session ends. */
export const api = createSernusClient({ baseUrl: apiBaseUrl, session: tokens, onSessionEnded: sessionEnded.emit });
