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
  home: {
    tagline: 'Service Nusantara: book trusted providers for AC, stoves, massage and events.',
  },
} as const;
