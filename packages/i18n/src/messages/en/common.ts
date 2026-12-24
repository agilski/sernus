/** Shared by every app. ICU syntax; write apostrophes as ’ (a plain ' escapes ICU syntax). */
export const common = {
  appName: 'Sernus',
  providerAppName: 'Sernus Provider',
  adminAppName: 'Sernus Admin',
  description: 'Book trusted service providers across Nusantara.',
  notFound: {
    title: 'Page not found',
    body: 'This page doesn’t exist or has moved.',
    home: 'Go to the home page',
  },
  /** The web's last-resort error page (global-error) and similar app-wide failures. */
  error: {
    title: 'Something went wrong',
    body: 'We’ve been told about it. Please try again.',
    retry: 'Try again',
  },
  auth: {
    signInBody: 'Sign in with your phone number and password.',
  },
  /** How a status pill reads to screen readers. */
  statusLabel: 'Status: {status}',
  /** Status names as in Figma (design.md → Booking status names); the customer app calls `finished` "Payment due". */
  bookingStatus: {
    quote_requested: 'Quote requested',
    quote_sent: 'Quote sent',
    deposit_due: 'Deposit due',
    pending: 'Pending',
    booked: 'Booked',
    on_the_way: 'On the way',
    on_progress: 'On progress',
    finished: 'Finished',
    completed: 'Completed',
    cancelled: 'Cancelled',
    expired: 'Expired',
  },
} as const;
