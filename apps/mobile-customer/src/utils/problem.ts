import { ApiRequestError } from './api-error';

export interface Problem {
  /** The API's code, or `OFFLINE` (no answer at all) or `FAILED` (anything else). */
  code: string;
  details: Record<string, unknown>;
  issues: { path: string; message: string }[];
}

/** What went wrong with a request, for a screen to pick its message. */
export function problemOf(error: unknown): Problem | null {
  if (!error) return null;
  if (error instanceof ApiRequestError) return { code: error.code, details: error.details, issues: error.issues };
  // fetch rejects with a TypeError when there is no connection or the API can't be reached. By name,
  // since the error may come from another realm (Node's fetch in tests) where instanceof fails.
  if (typeof error === 'object' && (error as { name?: unknown }).name === 'TypeError') return { code: 'OFFLINE', details: {}, issues: [] };
  return { code: 'FAILED', details: {}, issues: [] };
}
