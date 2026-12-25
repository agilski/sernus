import type { VerificationSent } from '@sernus/contracts';

export interface SignUpAttempt {
  /** The attempt's secret: in memory only, never in a route, storage or log. */
  verificationToken: string;
  /** E.164, shown on the verify screen. */
  phone: string;
  verification: VerificationSent;
}

let current: SignUpAttempt | null = null;

/** The sign-up waiting for its phone code, between Create account and Verify (lost if the app closes). */
export const signUpAttempt = {
  get: () => current,
  set: (attempt: SignUpAttempt) => {
    current = attempt;
  },
  resent: (verification: VerificationSent) => {
    if (current) current = { ...current, verification };
  },
  clear: () => {
    current = null;
  },
};
