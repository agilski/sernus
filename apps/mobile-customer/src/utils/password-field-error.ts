import type { TFunction } from 'i18next';

import { localTime } from './clock';
import type { Problem } from './problem';

/** The line under a current-password field when the API refused the password (account changes), else undefined. */
export function passwordFieldError(problem: Problem | null, t: TFunction<'customer'>): string | undefined {
  if (problem?.code === 'WRONG_PASSWORD') return t('account.wrongPassword');
  if (problem?.code === 'LOG_IN_LOCKED') return t('account.locked', { time: localTime(String(problem.details.retryAt)) });
  return undefined;
}
