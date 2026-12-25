import type { Profile } from '@sernus/contracts';

/** A logged-in customer's `GET /user` answer for screen tests; pass what a test changes. */
export const aProfile = (changes: Partial<Profile> = {}): Profile => ({
  userId: '0190a000-0000-7000-8000-000000000001',
  kind: 'customer',
  name: 'Tara Anindya',
  phone: '+6281298765432',
  email: 'tara.anindya@gmail.com',
  emailConfirmed: true,
  pendingEmail: null,
  locale: 'en',
  ban: null,
  warnings: [],
  ...changes,
});
