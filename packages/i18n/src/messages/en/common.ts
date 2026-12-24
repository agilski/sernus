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
  auth: {
    signInBody: 'Sign in with your phone number and password.',
  },
} as const;
