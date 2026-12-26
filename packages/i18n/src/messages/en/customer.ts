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
    /** The avatar at the top right opens Profile. * */
    openProfile: 'Open profile',
  },
  /** C08 Profile. Rows for screens not built yet (Saved providers, Help, Terms) come with them. */
  profile: {
    title: 'Profile',
    accountDetails: 'Account details',
    savedAddresses: 'Saved addresses',
    settings: 'Settings',
    language: 'Language',
    logOut: 'Log out',
    deleteAccount: 'Delete account',
    loggedOut: {
      title: 'You are not logged in',
      body: 'Log in to book services, chat with providers and keep track of your bookings.',
      logIn: 'Log in',
      createAccount: 'Create account',
    },
    confirmEmail: {
      title: 'Confirm your email',
      body: 'We sent a link to {email}. Confirm it so you can get receipts and reset your password by email.',
      resend: 'Resend link',
      change: 'Change email',
      /** * */
      resent: 'We sent a new link. Only the newest one works.',
      /** * */
      tooSoon: 'You can ask for a new link once a minute.',
    },
    logOutSheet: {
      title: 'Log out?',
      body: 'You will need your phone number and password to log in again.',
      confirm: 'Log out',
      unsentTitle: '{count, plural, one {Log out and lose # change?} other {Log out and lose # changes?}}',
      unsentBody: '{count, plural, one {# change not sent yet will be lost.} other {# changes not sent yet will be lost.}} Stay logged in and they send when you’re back online.',
      unsentConfirm: 'Log out anyway',
    },
    deleteSheet: {
      title: 'Delete your account?',
      body: 'This permanently removes your account, saved addresses and chats. Past bookings stay with the providers for their records. This cannot be undone.',
      passwordLabel: 'Enter your password to confirm',
      confirm: 'Delete account',
      /** * */
      passwordRequired: 'Enter your password.',
      /** * */
      wrongPassword: 'That password is not right. After 5 wrong tries, it is paused for 15 minutes.',
      blockedTitle: 'You cannot delete your account yet',
      /** The API doesn't say which booking, so no provider, date or View booking yet. * */
      blockedOngoing: 'You have an ongoing booking or quote. You can delete your account once it is completed or cancelled.',
      /** * */
      blockedBanned: 'Your account is restricted. Contact Sernus support to delete it.',
    },
  },
  /** C08 Settings. Only English ships at launch; the list grows with `locales`. */
  /** C08 Account details, Change phone number, Change password. Phone, email and password changes ask for the current password. */
  account: {
    title: 'Account details',
    nameLabel: 'Full name',
    /** * */
    nameRequired: 'Enter your name.',
    phoneHelper: 'Changing it needs a code sent to the new number.',
    /** * */
    changePhone: 'Change phone number',
    emailLabel: 'Email',
    /** * */
    emailInvalid: 'Enter a valid email address.',
    /** * */
    emailPending: 'Waiting for you to open the link. Until then, {email} stays in use.',
    /** No frame yet (decided 2027-01-29). * */
    changePassword: 'Change password',
    save: 'Save changes',
    /** * */
    saved: 'Changes saved.',
    /** * */
    emailSent: 'We sent a link to {email}. Open it to start using this email.',
    /** * */
    passwordSheet: { title: 'Enter your password', body: 'Your email is where password reset links go, so we ask for your password to change it.', confirm: 'Save changes' },
    /** * */
    currentPasswordLabel: 'Current password',
    /** * */
    passwordRequired: 'Enter your password.',
    /** * */
    wrongPassword: 'That password is not right. After 5 wrong tries, it is paused for 15 minutes.',
    /** * */
    locked: 'Paused after 5 wrong passwords. Try again at {time}.',
    /** * */
    emailTooSoon: 'You can ask for a new link once a minute.',
    /** * */
    emailSendLimit: 'Too many links this hour. Try again at {time}.',
    phone: {
      title: 'Change phone number',
      body: 'We will send a code by WhatsApp to the new number. Your old number stops working for log in once it is verified.',
      newLabel: 'New phone number',
      submit: 'Send code',
      /** * */
      unchanged: 'This is already your phone number.',
      /** * */
      taken: 'This number already has a Sernus account.',
      /** * */
      banned: 'Your account is suspended. Contact Sernus support to change your number.',
      /** * */
      changed: 'Your phone number is now {phone}. Other devices were logged out.',
      /** * */
      startAgain: 'This code is no longer waiting. Send a new one.',
    },
    password: {
      /** No frame yet (decided 2027-01-29). * */
      title: 'Change password',
      /** * */
      body: 'Enter your current password, then a new one. Your other devices will be logged out.',
      /** * */
      changed: 'Password changed. Your other devices were logged out.',
    },
  },
  /** C08 Saved Addresses: List, Empty, Add address. Edit and delete wait for frames (2027-01-31). */
  addresses: {
    title: 'Saved addresses',
    default: 'Default',
    note: 'Note: {note}',
    emptyTitle: 'No saved addresses yet',
    emptyBody: 'Save the places you book for most, like home or the office.',
    add: 'Add address',
    addTitle: 'Add address',
    moveMap: 'Move the map to place the pin',
    /** How screen readers hear the map. * */
    mapLabel: 'Map. Move it to place the pin on your address.',
    labelHeading: 'Label',
    labels: { home: 'Home', office: 'Office', other: 'Other' },
    labelName: 'Label name',
    labelNamePlaceholder: 'Mom’s house',
    /** * */
    labelNameRequired: 'Name this place.',
    addressLabel: 'Address',
    /** * */
    addressRequired: 'Enter the address.',
    noteLabel: 'Note for the provider',
    /** Figma says “the technician”; no provider is picked here, so it can’t use a category’s word. * */
    noteHelper: 'Optional. Helps the provider find you.',
    makeDefault: 'Set as default address',
    save: 'Save address',
    /** Until the 10-address state is designed. * */
    limit: 'You can save up to 10 addresses.',
  },
  /** C02 Providers: results, filter sheet, empty states; C01 Choose location. Lines marked * aren't in Figma. */
  providers: {
    title: 'Providers',
    searchPlaceholder: 'Search for a service or provider',
    /** The search bar opens Search. * */
    openSearch: 'Search for a service or provider',
    /** * */
    clearSearch: 'Clear search text',
    filters: 'Filters',
    /** * */
    filtersOn: '{count, plural, one {Filters, # on} other {Filters, # on}}',
    all: 'All',
    /** A removable chip in the chip row. * */
    remove: 'Remove {name}',
    countNear: '{count, plural, one {# provider near you} other {# providers near you}}',
    /** No address picked, no search, no city. * */
    count: '{count, plural, one {# provider} other {# providers}}',
    countFor: '{count, plural, one {# provider for "{q}"} other {# providers for "{q}"}}',
    countIn: '{count, plural, one {# provider in {cities}} other {# providers in {cities}}}',
    sortedBy: 'Sorted by',
    /** Nearest is the default (owner decided 2026-12-26). */
    sorts: { relevance: 'Nearest', earliest: 'Earliest available', rating: 'Highest rating', price: 'Lowest price' },
    card: {
      from: 'From {price}',
      priceByQuote: 'Price by quote',
      km: '{km} km',
      distanceUnknown: 'Distance unknown',
      /** "4.9 · 2.8 km": the dot joins the distance to the rating. */
      afterRating: '· {text}',
      /** * */
      save: 'Save {name}',
      /** * */
      unsave: 'Remove {name} from saved providers',
    },
    label: {
      quoteOnly: 'Quote only',
      today: 'Available today',
      tomorrow: 'Tomorrow',
      next: 'Next: {date}',
      full: 'Full this week',
      /** A date is picked and the provider has nothing free then. * */
      noSlots: 'No free slots',
      lastSlot: '1 slot left',
      slots: '{count} slots',
      from: 'From {time}',
    },
    location: {
      add: 'Add address',
      /** * */
      choose: 'Location: {label}. Change',
      title: 'Where do you need a service?',
      body: 'Providers, distances and booking use this address.',
      default: 'Default',
      addNew: 'Add new address',
      emptyTitle: 'No saved address yet',
      emptyBody: 'Add one to see how far providers are.',
      emptyAdd: 'Add an address',
      emptyNote: 'You can also add it when you book.',
    },
    banner: {
      title: 'See how far providers are',
      body: 'Add an address, or filter by city.',
      action: 'Add address',
    },
    noResults: {
      title: 'No results for “{q}”',
      body: 'Check the spelling, or try a broader word like “cleaning” or “repair”.',
      browse: 'Or browse what Sernus offers',
      clear: 'Clear search',
    },
    noMatch: {
      title: 'No providers match your filters',
      /** Figma names the filters (“none available today within 5 km”); this says it generally. * */
      body: 'None of them match every filter you picked. Try removing a filter.',
      clear: 'Clear filters',
    },
    /** No search, no filters, nobody listed yet. * */
    noneYet: {
      title: 'No providers here yet',
      body: 'New providers join Sernus all the time. Check back soon.',
    },
    /** * */
    loadFailed: 'Couldn’t load providers. Check your connection and try again.',
    sheet: {
      title: 'Filters',
      clearAll: 'Clear all',
      sortBy: 'Sort by',
      category: 'Category',
      city: 'City',
      cityHint: 'Pick one or more',
      citySoon: 'Other cities are coming soon.',
      /** * */
      cityComingSoon: '{city}, coming soon',
      availability: 'Availability',
      availabilityHint: 'Based on free booking slots',
      when: { any: 'Any time', today: 'Today', tomorrow: 'Tomorrow', weekend: 'This weekend', pick: 'Pick a date' },
      timeOfDay: 'Time of day',
      times: { any: 'Any', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' },
      timesHint: 'Morning before 12:00 · Afternoon 12:00 - 17:00 · Evening after 17:00',
      distance: 'Distance',
      distanceFrom: 'From {address}',
      /** No address picked: the distance does nothing. * */
      distanceNeedsAddress: 'Needs an address',
      km: '{km} km',
      any: 'Any',
      show: '{count, plural, one {Show # provider} other {Show # providers}}',
      /** The date picker's confirm button. * */
      pickDone: 'Done',
    },
  },
  /** C02 Search. */
  search: {
    /** * */
    back: 'Back',
    placeholder: 'Search for a service or provider',
    /** * */
    submit: 'Search',
    suggestions: 'Suggestions',
    recent: 'Recent searches',
    clear: 'Clear',
    browse: 'Browse categories',
    searchFor: 'Search for “{q}”',
    none: 'No services or providers match this yet.',
  },
  /** C08 Log in gate. */
  gate: {
    saveTitle: 'Log in to save providers',
    saveBody: 'Log in or create an account to keep {name} in your saved providers. It only takes a minute.',
    logIn: 'Log in',
    createAccount: 'Create account',
    keepBrowsing: 'You can keep browsing without an account.',
  },
  settings: {
    title: 'Settings',
    language: 'Language',
    notifications: 'Notifications',
    channels: {
      bookings_quotes: 'Bookings and quotes',
      bookings_quotesHelp: 'Confirmations, reminders and updates',
      payments: 'Payments',
      paymentsHelp: 'Invoices, payment reminders and receipts',
      chat: 'Chat',
      chatHelp: 'New messages from providers',
      news: 'News from Sernus',
      newsHelp: 'Tips and offers',
    },
    note: 'These switch phone notifications on or off. Everything still shows in Notifications in the app.',
    quietHours: 'Quiet hours: no phone notifications from 19:00 to 06:00.',
    /** * */
    saveFailed: 'Couldn’t save that change. Try again.',
  },
} as const;
