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
  /** Log in and phone codes, the same in both apps (C08, P10). Lines marked * aren't in Figma yet. */
  auth: {
    signInBody: 'Sign in with your phone number and password.',
    back: 'Back',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    phoneLabel: 'Phone number',
    phonePrefix: '+62',
    phonePlaceholder: '812 3456 7890',
    passwordLabel: 'Password',
    logIn: {
      title: 'Log in',
      body: 'Welcome back. Log in with your phone number and password.',
      forgotPassword: 'Forgot password?',
      submit: 'Log in',
      newHere: 'New to Sernus?',
      createAccount: 'Create account',
      /** No tries-left count: it would show which phones have accounts (owner decided 2026-12-25). */
      invalidCredentials: 'Wrong phone number or password. After 5 wrong tries, log in is paused for 15 minutes.',
      /** * */
      locked: 'Log in is paused after 5 wrong passwords. Try again at {time}.',
      /** * */
      passwordRequired: 'Enter your password.',
    },
    /** * */
    phoneInvalid: 'Enter an Indonesian mobile number.',
    /** * */
    offline: 'No connection. Check your internet and try again.',
    /** * */
    failed: 'Something went wrong. Please try again.',
    verify: {
      title: 'Verify your number',
      body: 'Enter the 6-digit code we sent by {channel, select, sms {SMS} other {WhatsApp}} to {phone}.',
      codeLabel: 'Verification code',
      resendIn: 'Resend code in {time}',
      resend: 'Resend code',
      didntGetIt: 'Didn’t get it?',
      sendBySms: 'Send by SMS',
      submit: 'Verify',
      sendNewCode: 'Send a new code',
      changeNumber: 'Change number',
      sentBySmsInstead: 'This number could not get WhatsApp messages, so we sent your code by SMS instead.',
      wrongCode: 'That code is not right. Check the latest message and try again.',
      expired: 'This code has expired. Codes work for 10 minutes.',
      locked: 'Too many wrong codes. For your security, you can try again in 15 minutes.',
      /** * */
      sendLimit: 'Too many codes this hour. Try again at {time}.',
      /** * */
      sendFailed: 'We couldn’t send the code. Try again in a moment.',
    },
    /** C08 Forgot password: Enter email, Check your email, New password (the email link opens the last). */
    reset: {
      title: 'Reset your password',
      body: 'Enter the email on your account. We will send you a link to set a new password.',
      emailLabel: 'Email',
      submit: 'Send reset link',
      noEmail: 'Can’t get to your email?',
      contactSupport: 'Contact support',
      /** * */
      emailInvalid: 'Enter a valid email address.',
      sentTitle: 'Check your email',
      sentBody: 'We sent a reset link to {email}. The link works for 30 minutes.',
      openEmail: 'Open email app',
      resend: 'Resend link',
      /** * */
      resent: 'We sent a new link. Only the newest one works.',
      /** * */
      tooMany: 'Too many tries. Wait a minute and try again.',
      newTitle: 'Set a new password',
      newBody: 'Choose a new password for your account.',
      /** The link's account, masked (owner decided 2026-12-26). * */
      newBodyFor: 'Choose a new password for {email}.',
      /** * */
      otherAccount: 'This link is for another account. Saving logs you out of the one on this phone.',
      /** * */
      tryAgain: 'Try again',
      newPasswordLabel: 'New password',
      newPasswordHelper: 'At least 8 characters.',
      confirmLabel: 'Confirm new password',
      save: 'Save and log in',
      /** * */
      passwordShort: 'Use at least 8 characters.',
      /** * */
      mismatch: 'The passwords don’t match.',
      /** * */
      linkExpired: 'This link has expired or was already used. Ask for a new one.',
      /** * */
      newLink: 'Send a new link',
    },
  },
  cancel: 'Cancel',
  /** What a screen reader says on a loading placeholder (skeleton). */
  loading: 'Loading',
  close: 'Close',
  done: 'Done',
  /** Each language in its own name, for language pickers. */
  languageName: { en: 'English', id: 'Bahasa Indonesia' },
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
