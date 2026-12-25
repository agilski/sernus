/** The customer apps (web and mobile). */
export const customer = {
  tabs: {
    home: 'Home',
    providers: 'Providers',
    bookings: 'Bookings',
    chat: 'Chat',
    profile: 'Profile',
  },
  /** Overrides `common.bookingStatus` for customers. */
  bookingStatus: {
    finished: 'Payment due',
  },
  /** C08 Sign up / Create account. Lines marked * aren't in Figma yet. */
  signUp: {
    title: 'Create your account',
    body: 'Book services, chat with providers and track your bookings.',
    nameLabel: 'Full name',
    phoneHelper: 'Used to log in. Providers never see it; you chat in the app.',
    emailLabel: 'Email',
    emailHelper: 'For booking receipts and account recovery.',
    passwordHelper: 'At least 8 characters.',
    terms: 'I agree to the Sernus terms of use and privacy policy',
    submit: 'Create account',
    haveAccount: 'Already have an account?',
    logIn: 'Log in',
    nameRequired: 'Enter your full name.',
    emailInvalid: 'Enter a valid email address.',
    passwordShort: 'Use at least 8 characters.',
    termsRequired: 'Please accept the terms to continue.',
    phoneTaken: 'This number already has a Sernus account.',
  },
  home: {
    tagline: 'Service Nusantara: book trusted providers for AC, stoves, massage and events.',
  },
} as const;
