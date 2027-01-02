/** Query keys, one factory per resource. */
export const sessionKeys = {
  me: ['session', 'me'] as const,
};

export const notificationKeys = {
  preferences: ['notifications', 'preferences'] as const,
  /** The bell count and the tab dots. */
  summary: ['notifications', 'summary'] as const,
  /** C05: the list behind the bell. */
  list: ['notifications', 'list'] as const,
};

export const bookingKeys = {
  all: ['bookings'] as const,
  active: ['bookings', 'active'] as const,
  list: (tab: string, filter: string) => ['bookings', 'list', tab, filter] as const,
  counts: ['bookings', 'counts'] as const,
  detail: (id: string) => ['bookings', 'detail', id] as const,
  /** Finished on: the final invoice, its payment screen and the work evidence (under bookings, so live updates reload them). */
  invoice: (id: string) => ['bookings', 'invoice', id] as const,
  refund: (id: string) => ['bookings', 'refund', id] as const,
  payment: (id: string) => ['bookings', 'payment', id] as const,
  evidence: (id: string) => ['bookings', 'evidence', id] as const,
  /** The customer's own review of a booking, or until when Leave a review shows. */
  review: (id: string) => ['bookings', 'review', id] as const,
  /** What Book Now answered, for Booking sent (set at Submit, never fetched). */
  created: (id: string) => ['bookingCreated', id] as const,
};

/** A booking's live trip (On the way). */
export const trackingKeys = {
  detail: (bookingId: string) => ['tracking', bookingId] as const,
};

/** Chat (C07): the list, the tab dot, one thread and its messages. */
export const chatKeys = {
  all: ['chats'] as const,
  list: ['chats', 'list'] as const,
  unread: ['chats', 'unread'] as const,
  thread: (id: string) => ['chats', 'thread', id] as const,
  messages: (id: string) => ['chats', 'messages', id] as const,
};

export const addressKeys = {
  list: ['addresses'] as const,
};

export const catalogKeys = {
  categories: ['categories'] as const,
  areas: ['areas'] as const,
};

export const providerKeys = {
  all: ['providers'] as const,
  search: (params: object) => ['providers', 'search', params] as const,
  suggestions: (q: string) => ['providers', 'suggestions', q] as const,
  profile: (id: string, addressId: string | null) => ['providers', 'profile', id, addressId] as const,
  week: (id: string, from: string) => ['providers', 'week', id, from] as const,
  availability: (id: string, hours: number) => ['providers', 'availability', id, hours] as const,
  reviews: (id: string, stars: string) => ['providers', 'reviews', id, stars] as const,
  saved: (addressId: string | null) => ['providers', 'saved', addressId] as const,
  highlights: ['providers', 'highlights'] as const,
};

/** The location button's pick, kept on the phone. */
export const pickedAddressKeys = {
  id: ['pickedAddressId'] as const,
};
