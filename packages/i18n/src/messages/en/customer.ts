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
  /** C08 account screens (log in, create account, verify phone, forgot password): the band above the card. */
  accountBand: {
    tagline: 'Local services, booked your way',
  },
  /** C01 Home. */
  home: {
    tagline: 'Service Nusantara: book trusted providers for AC, stoves, massage and events.',
    /** The avatar at the top right opens Profile. * */
    openProfile: 'Open profile',
    /** The bell; the notifications list comes later (Coming soon until then). */
    notifications: 'Notifications',
    notificationsUnread: '{count, plural, one {Notifications, # unread} other {Notifications, # unread}}',
    /** By the phone's clock: morning before 12:00, afternoon until 18:00, evening after (owner decided 2026-12-26). */
    greeting: {
      morning: 'Good morning, {name}',
      afternoon: 'Good afternoon, {name}',
      evening: 'Good evening, {name}',
    },
    greetingNoName: {
      morning: 'Good morning',
      afternoon: 'Good afternoon',
      evening: 'Good evening',
    },
    title: 'What do you need today?',
    welcome: 'Welcome',
    guestTitle: 'Find a trusted pro and book in minutes',
    search: 'Search for a service or provider',
    categories: 'Browse categories',
    active: {
      title: 'Your active booking',
      all: 'All bookings',
      line: '{provider} · {date} · {time}',
      lineAllDay: '{provider} · {date}',
      open: 'Open booking: {service}',
      /** * C01 Home booking to pay (1 Jan 2027): the amount and the Pay button. */
      toPay: '{amount} to pay',
      deposit: '{amount} deposit',
      pay: 'Pay {amount}',
      payDeposit: 'Pay deposit',
    },
    featured: {
      title: 'Featured providers',
      seeAll: 'See all',
    },
    /** Three real reviews of three businesses; hidden while there are fewer (owner decided 2027-02-16). */
    customersSay: {
      title: 'What customers say',
    },
    howItWorks: {
      title: 'How it works',
      counter: '{current} of {total}',
      step: 'Step {n}',
      find: { title: 'Find the right provider', body: 'Compare prices, reviews and distance.' },
      book: { title: 'Book a set price', body: 'See the price first, then pick a time.' },
      track: { title: 'Track your technician', body: 'Follow them on the map on the day.' },
      pay: { title: 'Pay after the job', body: 'Bank transfer, QRIS or cash.' },
      rate: { title: 'Rate the job', body: 'Your review helps others choose.' },
      /** The sample screens drawn in each step's picture. */
      sample: {
        search: 'AC cleaning near Bekasi',
        providerA: 'AC Teknik Jaya',
        providerB: 'Sejuk Abadi AC',
        service: 'AC cleaning',
        serviceMeta: '1 hour · per unit',
        technician: 'Rudi · 6 min away',
        lineA: '1 × AC cleaning',
        lineB: '1 × Freon top-up',
        total: 'Total',
        bank: 'Bank transfer',
        qris: 'QRIS',
        cash: 'Cash',
        stars: '5 of 5',
        review: 'On time and the AC is cold again.',
        post: 'Post review',
      },
    },
  },
  /** C08 Profile. Rows for screens not built yet (Help, Terms) come with them. */
  profile: {
    title: 'Profile',
    accountDetails: 'Account details',
    savedAddresses: 'Saved addresses',
    savedProviders: 'Saved providers',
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
      blockedOngoing: 'You have a service that isn’t finished yet. You can delete your account once it’s completed or cancelled.',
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
      body: 'We’ll send a code by WhatsApp to the new number. Your old number stops working for log in once it’s verified.',
      newLabel: 'New phone number',
      passwordHelper: 'We ask for your password to keep your account safe.',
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
    limit: 'You can save up to {max} addresses. Delete one to add another.',
    /** Edit address (C08 Saved Addresses / Edit address). */
    edit: 'Edit',
    /** How screen readers hear a card's Edit. * */
    editLabel: 'Edit {label}',
    editTitle: 'Edit address',
    saveChanges: 'Save changes',
    defaultLocked: 'To change it, set another address as default.',
    delete: 'Delete address',
    deleteTitle: 'Delete {label}?',
    deleteBodyDefault: '{next} becomes your default address, as it’s the newest one left.',
    deleteBody: 'It won’t be filled in when you book any more.',
    cancel: 'Cancel',
    /** The address was deleted elsewhere, or the link is broken. * */
    gone: 'This address isn’t saved any more.',
    locationOff: 'Location is off, so the map starts in Bekasi. Move it to your address.',
    turnOnLocation: 'Turn on location',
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
    /** The default sort's name when there is no address to measure from (the API lists A–Z). */
    sortAlphabetical: 'A–Z',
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
      /** A date is picked and the provider has nothing free then. */
      noSlots: 'Fully booked',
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
  /** C02 Provider Profile, Provider Gallery and Provider Reviews. Lines marked * aren't in Figma. */
  providerProfile: {
    back: 'Back',
    save: 'Save',
    saved: 'Saved',
    share: 'Share',
    /** Shared with the phone's share sheet (owner decided 2027-02-13: the sernus.com link). */
    shareMessage: '{name} on Sernus: {url}',
    /** The gallery carousel at the top. */
    photoCounter: '{index} / {count}',
    photoOf: 'Photo {index} of {count} from {provider}',
    /** The location line: the provider's own city. */
    cityLine: '{city}, Indonesia',
    verified: 'Verified',
    rating: '{average} ({count, plural, one {# review} other {# reviews}})',
    /** * */
    noReviews: 'No reviews yet',
    open: 'Open',
    /** * */
    closed: 'Closed',
    hoursToday: '·  {opens} - {closes} today',
    /** * */
    closedToday: '·  closed today',
    nextFree: 'Next free {time}',
    /** The opening line opens the Opening hours sheet. * */
    seeHours: 'See opening hours',
    experience: 'Experience',
    jobsDone: 'Jobs done',
    /** Jobs done before the first finished job. */
    newProvider: 'New',
    onTimeRate: 'On-time rate',
    onTimeValue: '{rate}%',
    /** A stat with nothing to show yet. */
    noValue: '—',
    specialties: 'Specialties',
    years: '{count, plural, one {# yr} other {# yrs}}',
    away: 'Away',
    awayFrom: 'From {address}',
    noDistance: 'No distance',
    km: '{km} km',
    about: 'About',
    serviceArea: 'Service area',
    findUsOnline: 'Find us online',
    googleMaps: 'Google Maps',
    details: 'Provider details',
    show: 'Show',
    hide: 'Hide',
    teamSize: 'Team size',
    team: {
      technician: '{count, plural, one {# technician} other {# technicians}}',
      therapist: '{count, plural, one {# therapist} other {# therapists}}',
      person_in_charge: '{count, plural, one {# person in charge} other {# people in charge}}',
    },
    memberSince: 'Member since',
    verification: 'Verification',
    verificationValue: 'ID and phone verified',
    warranty: 'Warranty',
    warrantySummary: 'Up to {length} · from {provider}, not Sernus',
    length: {
      days: '{count, plural, one {# day} other {# days}}',
      months: '{count, plural, one {# month} other {# months}}',
      years: '{count, plural, one {# year} other {# years}}',
    },
    covers: 'Covers: {services}',
    services: 'Services',
    standardLine: 'Standard service · {duration}',
    hours: '{count, plural, one {# hour} other {# hours}}',
    /** * */
    fullDay: 'full day',
    quoteLine: "By quote · {days, plural, =0 {no notice} one {# day’s notice} other {# days’ notice}}",
    from: 'From',
    /** A quote service with no starting price. */
    custom: 'Custom',
    customQuoteTitle: 'Need something not listed?',
    customQuoteLink: 'Request a custom quote',
    reviews: 'Reviews',
    reviewCount: '{count, plural, one {# review} other {# reviews}}',
    booked: 'Booked: {service}',
    seeAllReviews: 'See all {count, plural, one {# review} other {# reviews}}',
    /** A review whose account has no name. */
    aCustomer: 'A customer',
    stars: '{count, plural, one {# star} other {# stars}}',
    ago: {
      /** * */
      today: 'Today',
      days: '{count, plural, one {# day ago} other {# days ago}}',
      weeks: '{count, plural, one {# week ago} other {# weeks ago}}',
      months: '{count, plural, one {# month ago} other {# months ago}}',
      years: '{count, plural, one {# year ago} other {# years ago}}',
    },
    ongoingTitle: 'You have an ongoing service',
    ongoingBody: 'Check your ongoing booking or service by quote in My Bookings. You can book or request a quote from {provider} again once it is completed or cancelled.',
    ongoingLine: '{service} · {when}',
    ongoingLabel: 'Ongoing service',
    /** Above the greyed Book now while the business's bookings are paused (no reason given). */
    notTaking: 'Not taking bookings right now',
    viewBooking: 'View booking',
    viewQuote: 'View quote',
    chat: 'Chat',
    outOfArea: '{provider} doesn’t serve your {address} address',
    askQuestion: 'Ask a question',
    bookNow: 'Book now',
    requestQuote: 'Request a quote',
    schedule: {
      title: 'Opening hours',
      closed: 'Closed',
      dayOff: 'Day off',
      today: 'Today',
      freeThisWeek: 'Free slots this week: {count}',
    },
    /** * */
    notFound: 'This provider isn’t on Sernus right now.',
    /** * */
    loadFailed: 'We couldn’t load this provider. Check your connection and try again.',
    /** * */
    tryAgain: 'Try again',
    galleryPage: {
      title: 'Gallery · {provider}',
      intro: '{count, plural, one {# photo} other {# photos}} from {provider}. Tap a photo to see it full size.',
      showing: 'Showing {shown} of {count}',
      loadMore: 'Load more',
      position: '{index} of {count}',
      swipe: 'Swipe for more',
      /** * */
      close: 'Close',
      photo: 'Photo {index} of {count}',
    },
    reviewsPage: {
      title: 'Reviews · {provider}',
      all: 'All',
      threeAndBelow: '3 stars and below',
      newestFirst: 'Newest first',
      reply: 'Reply from {provider}',
      filtered: '{count, plural, one {# review} other {# reviews}} with {stars}',
      /** * */
      filteredLow: '{count, plural, one {# review} other {# reviews}} with 3 stars or less',
      /** * */
      none: 'No reviews with this rating yet.',
      /** * */
      loadFailed: 'We couldn’t load the reviews. Check your connection and try again.',
    },
  },
  /** C08 Saved Providers: List, Select, Remove – Confirm, Empty. Lines marked * aren't in Figma. */
  savedProviders: {
    title: 'Saved providers',
    select: 'Select',
    cancel: 'Cancel',
    selected: '{count} selected',
    footnote: 'Tap the heart on any provider to save them here.',
    remove: '{count, plural, one {Remove # provider} other {Remove # providers}}',
    /** The heart on a row. * */
    unsave: 'Remove {name} from saved providers',
    /** A row in Select mode. * */
    pick: 'Select {name}',
    confirmTitle: '{count, plural, one {Remove # saved provider?} other {Remove # saved providers?}}',
    confirmBody: '{names} leave your list. You can save them again from their profile.',
    /** The single-provider form of the line above. * */
    confirmBodyOne: '{names} leaves your list. You can save them again from their profile.',
    confirm: 'Remove',
    /** Joins names: "A, B and C". */
    namesJoin: '{rest} and {last}',
    emptyTitle: 'No saved providers yet',
    emptyBody: 'Tap the heart on a provider to find them here later.',
    browse: 'Browse providers',
    /** * */
    loadFailed: 'We couldn’t load your saved providers. Check your connection and try again.',
    /** * */
    removeFailed: 'Some providers couldn’t be removed. Check your connection and try again.',
    /** * */
    tryAgain: 'Try again',
  },
  /** Book now, Request a quote, chat and bookings open this until they are built (owner decided 2026-12-26). * */
  comingSoon: {
    title: 'Coming soon',
    body: 'This part of Sernus is still being built.',
  },
  /** C03 Booking: Form, Summary sheet, Confirmation (Booking sent). Lines marked * aren't in Figma. */
  booking: {
    title: 'Book {provider}',
    services: {
      heading: '1. Services',
      hint: 'Add up to {max}. They’re done back to back in one visit.',
      meta: '{price} · {hours, plural, one {# hour} other {# hours}} each · up to {max}',
      /** * A service that takes one unit only. */
      metaOne: '{price} · {hours, plural, one {# hour} other {# hours}}',
      /** * */
      metaFullDay: '{price} · full day',
      add: 'Add',
      /** * Screen reader labels for the row buttons. */
      addLabel: 'Add {service}',
      removeLabel: 'Remove {service}',
      fewerLabel: 'One fewer {service}',
      moreLabel: 'One more {service}',
      unitsLabel: '{count, plural, one {# unit} other {# units}} of {service}',
      /** * Under a full-day service once hourly ones are added, and the other way round. */
      otherKind: 'Can’t be in the same visit as the services you added.',
      summary: '{services, plural, one {# service} other {# services}} · {hours, plural, one {# hour} other {# hours}}',
      summaryUnits: '{services, plural, one {# service} other {# services}}, {units} units · {hours, plural, one {# hour} other {# hours}}',
      /** * */
      summaryFullDay: '{services, plural, one {# service} other {# services}} · full day',
      empty: 'No services added yet. Add one to see times.',
    },
    when: {
      heading: '2. Date and time',
      startsFor: '{date} · start times for a {hours}-hour visit',
      addService: '{date} · add a service to see start times',
      /** * */
      fullDay: '{date} · full day from {time}',
      /** * */
      pickDay: 'Pick a day to see start times.',
      /** * */
      noDays: 'No free days in the next 30 days. Try fewer hours, or check back later.',
      /** The calendar's weekday row, Monday first, split on spaces. */
      weekdays: 'Mo Tu We Th Fr Sa Su',
      /** * */
      previousMonth: 'Previous month',
      nextMonth: 'Next month',
      taken: 'This time was just taken. Pick another time.',
      takenBanner: 'We couldn’t book {time}. Someone took this time a moment ago. Everything else you entered is kept: just pick another time.',
      /** * */
      takenLabel: '{time}, taken',
      loadFailed: 'We couldn’t load the free times. Check your connection and try again.',
      tryAgain: 'Try again',
    },
    address: {
      heading: '3. Address',
      /** * The saved address card (owner decided 2027-02-09) instead of typed fields. */
      change: 'Change',
      changeLabel: 'Change address, now {label}',
      add: 'Add an address',
      empty: 'Add the address for this visit.',
      /** Under the card when the provider doesn't serve the picked address (C03 Form – Out of area). */
      outsideArea: 'Outside {provider}’s service area.',
    },
    notes: {
      heading: '4. Notes',
      optional: 'Optional',
      placeholder: 'Gate code, AC unit location, pets...',
    },
    photo: {
      heading: '5. Photo',
      add: 'Add photo',
      hint: 'Take a photo or choose from gallery.',
      limit: 'JPG or PNG, up to 5 MB',
      /** * The choice sheet and the picked photo. */
      chooseTitle: 'Add a photo',
      takePhoto: 'Take a photo',
      chooseGallery: 'Choose from gallery',
      uploading: 'Adding photo…',
      added: 'Photo added',
      remove: 'Remove',
      removeLabel: 'Remove photo',
      tooBig: 'This photo is over 5 MB. Choose a smaller one.',
      wrongType: 'Choose a JPG or PNG photo.',
      failed: 'We couldn’t add the photo. Try again, or book without it.',
      cameraDenied: 'Sernus can’t use the camera. Allow it in your phone’s settings, or choose from gallery.',
    },
    total: 'Total',
    review: 'Review Booking',
    summary: {
      title: 'Booking summary',
      time: '{range} · {hours, plural, one {# hour} other {# hours}}',
      /** * */
      fullDay: 'Full day · {range}',
      line: '{quantity} × {hours, plural, one {# hour} other {# hours}}',
      /** * */
      lineFullDay: '{quantity} × full day',
      total: 'Total',
      freeCancel: 'Free cancellation up to 2 hours before',
      submit: 'Submit Booking',
    },
    /** * Why Submit was refused, as a banner at the top of the form. */
    errors: {
      ongoing: 'You already have a service going with {provider}. You can book again once it is completed or cancelled.',
      outOfArea: '{provider} doesn’t serve this address. Pick another address, or book a provider who serves it.',
      unavailable: '{service} can’t be booked right now. Take it out to continue.',
      unavailableAny: 'A service you added can’t be booked right now. Go back and try again.',
      tooMany: 'You can book up to {max} of {service}.',
      photo: 'The photo couldn’t be used. Add it again, or remove it.',
      notOffered: 'This time can’t be booked any more. Pick another time.',
    },
    sent: {
      title: 'Booking sent',
      status: 'Waiting for confirmation',
      body: '{provider} will confirm soon. We’ll notify you.',
      standard: 'Standard',
      viewBookings: 'View my bookings',
      home: 'Back to home',
    },
  },
  /** C03 Booking Detail (1 Pending … 7f) and Booking Actions (Reschedule, Cancel confirm sheet). Lines marked * aren't in Figma. */
  bookingDetail: {
    /** * */
    loadFailed: 'We couldn’t load this booking. Check your connection and try again.',
    /** * */
    notFound: 'This booking isn’t in your account.',
    tryAgain: 'Try again',
    /** A wait: "23h", "40 min" (Auto-cancels in …); "1 hour 30 min" (Starts in …). */
    wait: {
      short: '{hours}h',
      minutes: '{minutes} min',
      hours: '{hours, plural, one {# hour} other {# hours}}',
      long: '{hours, plural, one {# hour} other {# hours}} {minutes} min',
    },
    /** The category's words for who does the work. */
    doer: { technician: 'technician', therapist: 'therapist', person_in_charge: 'person in charge' },
    doerTitle: { technician: 'Technician', therapist: 'Therapist', person_in_charge: 'Person in charge' },
    yourDoer: { technician: 'Your technician', therapist: 'Your therapist', person_in_charge: 'Your person in charge' },
    banner: {
      pendingTitle: 'Waiting for confirmation',
      pendingBody: 'Auto-cancels in {wait}, 1 hour before your booking.',
      bookedTitle: 'Confirmed by {provider}',
      bookedBody: 'See you {date} at {time}.',
      lockedTitle: 'Starts in {wait}',
      /** * Between the start and 1 hour after it. */
      startedTitle: 'Your booking has started',
      lockedBody: 'New times and cancelling close 2 hours before your appointment.',
      requestedTitle: 'Waiting for {provider} to confirm',
      requestedBody: 'You asked to move to {next}. Until {provider} confirms, you stay on {current}. They can accept until {answerBy} that day, 1 hour before your current time. If not, nothing changes.',
      declinedTitle: 'Your booking stays on {date}',
      declinedBody: '{provider} could not make the new time, so your booking stays at {time}. Cancel for free or ask for another time until {deadline}.',
      expiredTitle: 'Reschedule request expired',
      expiredBody: '{provider} didn’t answer by 1 hour before your booking, so your original time stays: {when}.',
      lateTitle: '{name} hasn’t started the trip',
      lateBody: 'Your booking started at {time} and the {doer} isn’t on the way yet. If nobody came, tell us and we’ll cancel it at no charge.',
      onTheWayTitle: '{name} is on the way',
      onTheWayBody: 'Arriving around {time}.',
      /** Their live location stopped (no point for 2 minutes): the last arrival time still shows. */
      onTheWayStale: 'Arriving around {time}. Their live location isn’t coming through right now.',
      onTheWayStaleNoEta: 'Their live location isn’t coming through right now.',
      runningLateTitle: 'Running late',
      runningLateBody: '{name} was due around {time} and is {minutes, plural, one {# minute} other {# minutes}} past that. {provider} has been told. Chat with them for an update.',
      chat: 'Chat',
      onProgressTitle: 'Work in progress',
      onProgressBody: 'Started at {start}. Estimated finish {end}.',
      finishedTitle: 'Work finished',
      finishedBody: 'Pay the final invoice to complete your booking.',
      /** 5 Finished – Waiting for the invoice. */
      preparingBody: '{provider} is preparing your invoice.',
      /** 5i: after the automatic reminders (1, 2 and 3 hours after the invoice). */
      reminderTitle: 'Payment due · reminder {count} of {total}',
      reminderBody: 'Please pay {amount} to {provider} by bank transfer, QRIS or cash.',
      /** * When the business doesn't take all three. */
      reminderBodyShort: 'Please pay {amount} to {provider}.',
      /** 5c, 5g. */
      submittedTitle: 'Payment submitted',
      submittedBody: 'Waiting for {provider} to confirm your payment.',
      submittedReminded: 'Waiting for {provider} to confirm your payment. We reminded them at {time}.',
      /** 5d: the reason in the title, the provider's note (not translated) in the body. */
      rejectedTitle: 'Payment not confirmed: {reason}',
      /** * Reason Other. */
      rejectedTitlePlain: 'Payment not confirmed',
      rejectedNote: '{provider}’s note: “{note}” Upload a new proof for the full {amount}.',
      rejectedBody: 'Upload a new proof for the full {amount}.',
      rejectReasons: { amount_mismatch: 'amount does not match', unreadable: 'the proof can’t be read', not_received: 'payment not received', other: 'other' },
      /** 5e (Figma "he received it": neutral here, the name comes from the booking). */
      cashWaitingTitle: 'Waiting for {name} to confirm',
      cashWaitingBody: 'You confirmed you paid {amount} in cash. Your booking completes when {name} confirms receiving it.',
      /** 5f. */
      cashNotReceivedTitle: '{name} has not received the cash',
      cashNotReceivedBody: '{name} reported not receiving {amount}. Sernus will contact you both to sort it out. Your booking stays open until then.',
      completedTitle: 'Payment received',
      /** * The amount comes with the invoice (15.8). */
      completedBody: 'Paid on {when}.',
      cancelled: {
        auto_cancelled: { title: 'Automatically cancelled', body: '{provider} didn’t confirm by 1 hour before your booking. You weren’t charged.' },
        provider_suspended: { title: 'Automatically cancelled', body: '{provider} can’t take {reference} right now, so it was cancelled. Try another provider.' },
        by_provider: { title: 'Cancelled by {provider}', body: 'Their reason: “{reason}” You weren’t charged.' },
        /** * */
        declined: { title: 'Declined by {provider}', body: 'Their reason: “{reason}” You weren’t charged.' },
        /** * */
        by_customer: { title: 'You cancelled this booking', body: 'Your reason: {reason}. You weren’t charged.' },
        customer_not_there: { title: 'Technician marked you as not there', body: '{name} waited 30 minutes at {address} and couldn’t reach you, so the booking was cancelled. You weren’t charged.' },
        /** * Without the report number until reports are built (15.10). */
        technician_didnt_come: { title: 'Cancelled: technician didn’t come', body: 'You told us nobody came by {time}. Sernus will look into it and reply within 1 working day. You weren’t charged.' },
        customer_banned: { title: 'Cancelled by Sernus', body: 'Your account is suspended, so Sernus cancelled this booking. You weren’t charged.' },
      },
      /** * A cancel with no words from the provider. */
      notCharged: 'You weren’t charged.',
    },
    step: 'Step {step} of {total}',
    stopped: 'Stopped at step {step}',
    viewTimeline: 'View timeline',
    hideTimeline: 'Hide timeline',
    /** The booking details card's chevron (read by screen readers). */
    showDetails: 'Show booking details',
    hideDetails: 'Hide booking details',
    timeline: {
      pending: '{at} · You booked {service}.',
      booked: '{at} · Confirmed by {provider}.',
      assigned: '{name} assigned.',
      on_the_way: '{at} · {name} started the trip to your address.',
      on_progress: '{at} · {name} arrived and started the job.',
      finished: '{at} · Job finished. Check the work and pay the final invoice.',
      /** * */
      completed: '{at} · Payment confirmed.',
    },
    ahead: {
      /** * */
      booked: 'After {provider} confirms.',
      /** * */
      on_the_way: 'Your {doer} shares their live location on the way.',
      /** * */
      on_progress: 'When your {doer} arrives.',
      finished: 'Work evidence and the final invoice show here.',
      completed: 'After your payment is confirmed.',
    },
    /** * The first service when there are several. */
    serviceMore: '{service} + {count} more',
    standard: 'Standard',
    estimatedTotal: 'Estimated total',
    toBeAssigned: 'To be assigned',
    assignedBefore: 'Assigned before your visit',
    doerLine: '{doer} · {provider}',
    /** C03 3 On the way: the live location card (roadmap 15.5). */
    live: {
      map: 'Map of {name} on the way to your address',
      live: '{distance} away · live location',
      stale: 'Last update {time} · {distance} away',
      waiting: 'Waiting for their first location',
      unavailable: 'Location unavailable',
      lastKnown: 'Last known · {time}',
      yourAddress: 'Your address',
      distance: { m: '{value} m', km: '{value} km' },
    },
    note: {
      freeChanges: 'Free changes until 2 hours before your appointment.',
      noChanges: 'Reschedule and cancel are no longer available.',
      confirmExtras: 'Please confirm the work and any extras with your {doer} before they finish.',
    },
    /** C03 5 … 6: the work evidence and the doer's note. */
    evidence: {
      title: 'Work evidence',
      viewAll: 'View all {count} photos',
      /** * Read by screen readers. */
      photo: 'Work photo {index} of {count}',
      noteTitle: { technician: 'Technician’s note', therapist: 'Therapist’s note', person_in_charge: 'Person in charge’s note' },
    },
    /** C03 5 … 6: the final invoice (read-only for the customer). */
    invoice: {
      title: 'Final invoice',
      line: '{qty} × {description}',
      subtotal: 'Subtotal',
      adminFee: 'Sernus admin fee',
      free: 'Free',
      total: 'Total',
      /** Owner decided 2027-02-16: the line under the total is about the admin fee. */
      feeWaived: 'Free during the launch period.',
      feeCharged: '{amount} goes to Sernus for running the app.',
      warranty: 'Warranty',
      show: 'Show',
      hide: 'Hide',
      warrantyFrom: 'From {provider} · starts {date}',
      warrantyFor: 'For {service} · until {date}',
      notReady: 'Not ready yet',
      notReadyBody: 'We’ll let you know as soon as {provider} sends it. Then you can pay.',
      paid: 'Paid',
      cashConfirmed: 'Cash · you confirmed',
      cashReview: 'Cash · under review',
      questions: 'Questions about this invoice?',
      questionsWork: 'Questions about the work?',
    },
    /** C03 6: the receipt (no receipt number or download yet, owner decided 2027-02-16). */
    receipt: {
      title: 'Receipt',
      total: 'Total paid',
      paidOn: 'Paid on',
      method: 'Payment method',
    },
    /** C03 6b … 6h: the customer's own review on the booking. */
    myReview: {
      title: 'Your review',
      edit: 'Edit',
      delete: 'Delete',
      edited: 'Edited',
      changeWindow: 'Reviews can be changed for 1 day after posting.',
      /** * The provider's reply, as on the profile. */
      reply: 'Reply from {provider}',
      reason: 'Reason: {reason}',
      reasons: { rude_or_threatening: 'Rude or threatening', not_a_real_booking: 'Not a real booking', personal_details: 'Shares personal details', other: 'Other' },
      note: '“{note}”',
      asked: { title: 'Please check your review', until: 'You can edit or delete it until {date}. It stays up meanwhile.' },
      hidden: { title: 'Hidden by Sernus', body: 'Only you can see it now. It no longer counts in the rating.' },
      kept: { title: 'Sernus kept your review up' },
      unhidden: { title: 'Your review is back' },
    },
    /** C03 5c, 5d: the payment waiting for the provider, or rejected. */
    payment: {
      title: 'Payment',
      method: 'Method',
      amount: 'Amount',
      submitted: 'Submitted',
      viewProof: 'View proof',
      methods: { bank_transfer: 'Bank transfer', qris: 'QRIS', cash: 'Cash' },
    },
    actions: {
      pay: 'Pay {amount}',
      uploadProof: 'Upload new proof',
      /** 5f: the report opens with reports (15.10). */
      viewReport: 'View report',
      cancel: 'Cancel',
      cancelBooking: 'Cancel booking',
      reschedule: 'Reschedule',
      message: 'Message',
      chatProvider: 'Chat with {provider}',
      askAgain: 'Ask for another time',
      didntCome: '{doer} didn’t come',
      bookAgain: 'Book again',
      review: 'Leave a review',
      findAnother: 'Find another provider',
    },
    requested: {
      title: 'Requested change',
      current: 'Current time',
      next: 'New time',
    },
    /** "Fri 21 Nov · 10:00". */
    when: '{date} · {time}',
    reschedule: {
      title: 'Reschedule',
      current: 'Current appointment',
      heading: 'New date and time',
      confirmNote: '{provider} needs to confirm the new time.',
      staysNote: 'Your time stays until they accept, up to 1 hour before it.',
      closeNote: 'Requests close 2 hours before.',
      submit: 'Request new time',
    },
    cancel: {
      title: 'Cancel this booking?',
      body: 'Tell us why. This helps {provider} improve.',
      reasons: { changed_plans: 'Changed my plans', found_another_provider: 'Found another provider', wrong_details: 'Booked wrong details', other: 'Other' },
      confirm: 'Cancel booking',
      keep: 'Keep booking',
    },
    late: {
      title: '{doer} didn’t come?',
      body: 'We’ll cancel booking {reference} and send a report to Sernus. You won’t be charged.',
      hint: 'Only use this if nobody came. If {name} is just late, chat with {provider} first.',
      confirm: 'Cancel and report',
      keep: 'Keep waiting',
    },
    /** * Why an action was refused, as a banner at the top. */
    errors: {
      locked: 'New times and cancelling closed 2 hours before your appointment.',
      changed: 'This booking just changed. Check it and try again.',
      slotTaken: 'That time was just taken. Pick another time.',
      notOffered: 'That time can’t be booked. Pick another time.',
      sameTime: 'Your booking is already at that time.',
      requestWaiting: 'You already asked for a new time. Wait for the answer.',
      tooEarly: 'You can report this from 1 hour after the start.',
    },
  },
  /** C03 Live map: the On the way card opened full screen. Lines marked * aren't in Figma. */
  liveMap: {
    back: 'Back', // *
    recenter: 'Show both on the map', // *
    map: 'Live map of {name} on the way to your address', // *
    open: 'Open the live map', // *
    onTheWay: '{name} is on the way',
    runningLate: '{name} is running late',
    lateTag: 'Running late',
    unavailable: 'Location unavailable',
    join: ' · ',
    away: '{distance} away',
    arriving: 'Arriving around {time}',
    due: 'Was due around {time}',
    lastUpdate: 'Last update {time}',
    waiting: 'Waiting for their first location',
    message: 'Message',
    arrivedTitle: '{name} has arrived',
    arrivedBody: 'The {work} has started.',
    cancelledTitle: 'Booking cancelled',
    cancelledBody: 'This booking was cancelled. The live map has ended.',
    backToBooking: 'Back to booking',
    loadFailed: 'We couldn’t load this booking.', // *
    tryAgain: 'Try again', // *
  },
  /** C04 My Bookings. */
  /** C03 Booking Actions / Leave a review (Chips picked, Low rating) and Edit review. Lines marked * aren't in Figma. */
  /** C06 Service by Quote (roadmap 15.9). Lines marked * aren't in Figma. */
  quote: {
    request: {
      title: 'Request a quote',
      customTitle: 'Request a custom quote',
      editTitle: 'Edit your request',
      custom: 'Custom request',
      customLine: '{provider} · for anything not on their list',
      /** * C06 Request a Quote as built (2 Jan 2027): beside a named service's locked Project name. */
      setByService: 'Set by the service',
      from: 'From {price}',
      /** * A quote service with no starting price. */
      customPrice: 'Custom price',
      notice: '{count, plural, one {# day’s notice} other {# days’ notice}}',
      project: '1. Project',
      projectName: 'Project name',
      projectPlaceholder: 'e.g. Office AC maintenance contract',
      startDate: 'Start date',
      pickDate: 'Pick a date',
      days: 'Days in a row',
      daysValue: '{count, plural, one {# day} other {# days}}',
      /** * Read by screen readers. */
      fewerDays: 'One day less',
      /** * Read by screen readers. */
      moreDays: 'One day more',
      location: 'Location',
      /** * Figma's "2. Units and budget" is the AC category's; other categories ask other questions. */
      details: '2. Details and budget',
      /** * With no questions for the category. */
      budgetOnly: '2. Budget',
      budget: 'Budget',
      optional: 'Optional',
      budgetFrom: 'From',
      budgetUpTo: 'Up to',
      notes: '3. Notes',
      notesLabel: 'Notes for provider',
      notesPlaceholder: 'Tell them what you need and how often',
      files: 'Reference files',
      addFiles: 'Add files',
      filesHint: 'Up to 5 photos or PDFs, 10 MB each',
      /** * */
      fileUploading: '{size} MB · uploading…',
      /** * */
      fileUploaded: '{size} MB',
      /** * */
      fileFailed: '{size} MB · didn’t upload',
      /** * */
      fileRetry: 'Try again',
      /** * */
      fileRemove: 'Remove {name}',
      /** * A file already on the request (Edit your request): its name isn't kept. */
      savedFile: 'Reference file {n}',
      footer: 'The provider can quote until 6 hours before your first date.',
      editNote: 'You can change this request until {provider} sends a quote. After that, ask for changes in the chat.',
      editFooter: 'New dates give {provider} a new deadline.',
      send: 'Send request',
      save: 'Save changes',
      dateSheet: {
        title: 'Start date',
        hint: 'Start more than 6 hours from now, up to 180 days ahead. Earliest: {date}.',
        hintNotice: 'Start more than 6 hours from now (and {count, plural, one {# day’s notice} other {# days’ notice}} for this service), up to 180 days ahead. Earliest: {date}.',
        cancel: 'Cancel',
      },
      /** * */
      errors: {
        projectName: 'Name your project (at least 2 characters).',
        startDate: 'Pick a start date.',
        address: 'Pick where the work is.',
        required: 'Answer this question.',
        tooSmall: 'At least {min}.',
        tooLarge: 'At most {max}.',
        budget: 'The top of the budget is below the bottom.',
        tooMany: 'Up to 5 files.',
        tooBig: 'This file is over 10 MB. Choose a smaller one.',
        wrongType: 'Choose photos (PNG, JPG) or PDF files.',
        uploading: 'Wait for the files to finish uploading.',
        dateNotOffered: 'This date can’t be requested any more. Pick a later one.',
        briefInvalid: 'Check the answers.',
        fileInvalid: 'One of the files can’t be used. Remove it and add it again.',
        serviceUnavailable: '{provider} isn’t taking requests for this service right now.',
        ongoing: 'You already have an ongoing service with {provider}.',
        outOfArea: '{provider} doesn’t serve this address.',
        changed: 'This request changed. Check it and try again.',
        quoteSent: '{provider} has already sent a quote, so the request can’t change. Ask for changes in the chat.',
      },
    },
    steps: {
      quote_requested: 'Requested',
      quote_sent: 'Quote',
      deposit_due: 'Deposit',
      booked: 'Booked',
      on_progress: 'On progress',
      finished: 'Finished',
      completed: 'Completed',
    },
    timeline: {
      quote_requested: '{at} · Quote request sent.',
      quote_sent: '{at} · Quote received.',
      /** * C06 5 – Timeline open, in the app's words (the frame's amounts aren't on the timeline). */
      deposit_due: '{at} · Quote accepted.',
      booked: '{at} · Date locked.',
      on_progress: '{at} · The work started.',
      onProgressBy: '{at} · {name} started the work.',
      finished: '{at} · Work finished.',
      completed: '{at} · Booking completed.',
    },
    ahead: {
      finished: 'When the work is done.',
      completed: 'After the balance is received.',
    },
    banner: {
      requestedTitle: 'Waiting for the provider',
      requestedBody: 'They can send a quote until {when}. You can edit your request until they do.',
      /** * C06 2 Quote received, 2 – No deposit, 2c Revised quote ("Revision 2 replaces…": the frame's line names what changed, which the quote doesn't carry). */
      receivedTitle: 'Review your quote',
      receivedBody: 'Accept before {when} to lock your date.',
      receivedNoDeposit: 'No deposit needed. Accept before {when} to lock your date.',
      revisedTitle: 'Quote updated by provider',
      revisedBody: 'Revision {revision} replaces the earlier quote. Accept before {when} to lock your date.',
      /** * C06 8 Expired, 9 Cancelled – No response, 9b Cancelled – Declined. */
      expiredTitle: 'This quote expired',
      expiredBody: 'It was valid until {when}. Ask the provider for a new one.',
      noResponseTitle: 'No response from the provider',
      noResponseBody: 'No quote came by {when}, 6 hours before your first date. Nothing was charged.',
      declinedTitle: 'The provider declined',
      declinedBody: 'Reason: {reason}. Nothing was charged.',
      declinedNoReason: 'Nothing was charged.',
      /** * C06 3 Deposit due, 3 Deposit review, 3b Deposit rejected. */
      depositDueTitle: 'Pay the deposit by {when}',
      depositDueBody: '{amount} to {provider}. If it isn’t paid by then, the booking is cancelled and your dates are freed.',
      proofTitle: 'Proof submitted',
      proofBody: '{method, select, qris {The provider is checking your QRIS payment.} other {The provider is checking your transfer.}}',
      depositRejectedTitle: 'Deposit not confirmed',
      depositRejectedBody: 'Reason: {reason}. Pay again by {when}, or the booking is cancelled.',
      depositRejectedNoTime: 'Reason: {reason}. Upload a new proof to pay again.',
      /** * C06 4 Booked, 5 On progress; Booking confirmed without a deposit (no frame). */
      bookedDepositTitle: 'Deposit confirmed',
      bookedTitle: 'Booking confirmed',
      bookedBody: 'Your date is locked for {date}.',
      onProgressTitle: 'The work is under way',
      onProgressBody: 'The provider started it on {date} at {time}.',
      /** * C06 6 Finished – Balance due, 6b Balance review; waiting for the invoice and rejected: no frame. */
      finishedWaitingTitle: 'Work finished',
      finishedWaitingBody: '{provider} is preparing the final invoice.',
      balanceDueTitle: 'Work finished: balance due',
      balanceDueBody: 'Pay {amount} to complete your booking.',
      balanceRejectedTitle: 'Balance not confirmed',
      balanceRejectedBody: 'Reason: {reason}. Upload a new proof for the full {amount}.',
      /** * C06 7 Completed, 7 – Nothing to pay. */
      completedTitle: 'Booking completed',
      completedBody: 'Payment confirmed on {date}.',
      completedNothing: 'The final invoice was {amount}, the same as your deposit, so there was nothing left to pay.',
      /** * C06 9c Refund pending, 9d Refunded, 9e Partial refund, 9f No refund; the provider asking: no frame. */
      refundPendingTitle: 'Refund pending',
      refundPendingBody: 'Cancelled at your request. Under the terms you get a full refund of {amount}. The provider sends it by {date}.',
      refundProviderBody: '{provider} cancelled: “{reason}” You get a full refund of {amount}. They send it by {date}.',
      partialTitle: 'Partial refund pending',
      partialBody: 'Cancelled at your request. Under the terms the provider refunds {amount} of your deposit by {date}.',
      noRefundTitle: 'Cancelled, no refund',
      noRefundBody: 'Cancelled at your request. Under the terms your {amount} deposit is not refunded.',
      refundedTitle: 'Refund sent',
      refundedBody: '{amount} was transferred on {date}.',
      /** * No frame: auto-cancelled because the deposit wasn’t paid in time. */
      depositExpiredTitle: 'Deposit not paid',
      depositExpiredBody: 'The deposit wasn’t paid by {when}, so the booking was cancelled and your dates were freed. You weren’t charged.',
      /** * No frame: cancelled by the customer (deposit due, or booked without a deposit) or by the provider before a deposit. */
      cancelledNoReason: 'You weren’t charged.',
    },
    yourRequest: {
      title: 'Your request',
      edit: 'Edit',
      bookingId: 'Booking ID',
      type: 'Type',
      byQuote: 'By quote',
      project: 'Project',
      dates: 'Dates',
      location: 'Location',
      budget: 'Budget',
      budgetFrom: 'From {amount}',
      budgetUpTo: 'Up to {amount}',
      notes: 'Notes',
      /** * */
      files: 'Reference files',
      /** * */
      fileCount: '{count, plural, one {# file} other {# files}}',
    },
    /** * C06 2 Quote received: the quote (Days added, owner decided 2027-02-16), the deposit and the terms. */
    card: {
      title: 'Quote',
      revision: 'Revision {revision}',
      lineQty: '{qty} × {price}',
      days: 'Days',
      subtotal: 'Subtotal',
      adminFee: 'Sernus admin fee',
      free: 'Free',
      total: 'Total',
    },
    deposit: { title: 'Deposit', amount: 'Deposit ({percent}%)', paidTo: 'Paid to', due: 'Deposit due' },
    rejectReasons: { amount_mismatch: 'Amount does not match', unreadable: 'The proof can’t be read', not_received: 'Payment not received', other: 'Other' },
    /** * C06 4 Booked – Person in charge. */
    pic: {
      title: 'Person in charge',
      waiting: 'The provider will assign someone to run your job before {date}. You will see their name here.',
      role: 'Person in charge for your job',
    },
    /** * C06 4–6 Payment. */
    money: {
      title: 'Payment',
      quoteTotal: 'Quote total',
      finalInvoice: 'Final invoice',
      depositPaid: 'Deposit paid',
      balanceAfter: 'Balance due after the work',
      balanceDue: 'Balance due',
      depositTitle: 'Deposit',
      balanceTitle: 'Balance',
    },
    bookedTerms: { title: 'Cancellation and refund terms', note: 'From your accepted quote. Need to cancel? Ask the provider in chat.', from: 'From your accepted quote.' },
    /** * C06 9c-9f Refund; 9d Transfer proof. */
    refund: {
      title: 'Refund',
      depositPaid: 'Deposit paid',
      amount: 'Refund amount',
      reason: 'Reason',
      youAsked: 'You asked to cancel',
      cancelled: 'Cancelled',
      proofTitle: 'Transfer proof',
      proofImage: 'Transfer proof',
      sentAmount: 'Amount',
      sentOn: 'Sent on',
    },
    /** * C06 7 Completed – Receipt. */
    receipt: { title: 'Receipt', deposit: 'Deposit', balance: 'Balance', paidOn: 'Paid on', completedOn: 'Completed on', total: 'Total paid' },
    terms: { title: 'Terms from the provider', agree: 'By accepting, you agree to these terms.' },
    actions: {
      acceptPay: 'Accept and pay deposit',
      accept: 'Accept quote',
      requestChanges: 'Request changes',
      decline: 'Decline',
      requestNew: 'Request a new quote',
      tryAnother: 'Try another provider',
      payDeposit: 'Pay deposit',
      payBalance: 'Pay balance',
      uploadProof: 'Upload new proof',
      cancelBooking: 'Cancel booking',
      cancelOrChange: 'Cancel or change',
      review: 'Leave a review',
      downloadProof: 'Download proof',
    },
    /** * C06 2 – Accept quote, Terms agreed, Day taken, Newer quote; the rest no frame (the same sheet's error box). */
    accept: {
      title: 'Accept this quote?',
      bodyDeposit: 'Your dates are held while you pay the {amount} deposit to {provider}. Pay within 24 hours to lock them.',
      bodyNoDeposit: 'Your dates with {provider} are booked as soon as you accept.',
      terms: 'I agree to the provider’s cancellation and refund terms: “{terms}”',
      back: 'Back',
      viewLatest: 'View latest quote',
      errors: {
        daysTakenTitle: '{count, plural, one {{dates} is no longer free} other {{dates} are no longer free}}',
        daysTakenBody: '{provider} can’t take your job on {dates} any more. Ask them in chat to change the dates.',
        staleTitle: 'A newer quote is available',
        staleBody: '{provider} sent a newer quote. Check it before you accept.',
        expiredTitle: 'This quote expired',
        expiredBody: 'Ask {provider} for a new one in chat.',
        providerTitle: 'You can’t accept this quote',
        providerBody: '{provider} can’t take new work right now. Try another provider.',
        bannedTitle: 'Your account is suspended',
        bannedBody: 'You can’t accept this quote or ask for changes.',
      },
    },
    /** * C06 2 – Request changes; sent as a chat message (owner decided 2027-02-16), so the body differs from the frame. */
    changes: {
      title: 'Request changes',
      body: 'Tell {provider} what to change. It goes to your chat with them, and they can send a revised quote. This one stays open until {when}.',
      label: 'What would you like changed?',
      send: 'Send to provider',
      cancel: 'Cancel',
      contact: 'Keep payments and contact in Sernus. Send anyway?',
      sendAnyway: 'Send anyway',
    },
    /** * C06 3 Deposit due – Cancel booking. */
    depositCancel: { title: 'Cancel this booking?', body: 'Tell us why. Nothing has been paid yet, so there’s no refund.', confirm: 'Cancel booking', keep: 'Keep booking' },
    /** * C06 4 Booked – Cancel or change (after a deposit; without one the customer cancels with the reasons sheet). */
    cancelOrChange: {
      title: 'Need to cancel or change?',
      body: '{provider} decides cancellations under the terms in your quote: “{terms}” Ask them in chat. If they cancel, they set any refund of your {amount} deposit and send it to you.',
      chat: 'Ask in chat',
      close: 'Close',
    },
    /** * No frame: the Withdraw sheet's pattern with its own words. */
    decline: {
      title: 'Decline this quote?',
      body: '{provider} is told you declined. Tell us why.',
      confirm: 'Decline quote',
      keep: 'Keep quote',
    },
    withdraw: {
      action: 'Withdraw request',
      title: 'Withdraw this request?',
      body: '{provider} is told and stops working on a quote. Tell us why.',
      confirm: 'Withdraw',
      keep: 'Keep request',
    },
    /** * */
    loadFailed: 'We couldn’t load this request. Check your connection and try again.',
    tryAgain: 'Try again',
  },
  review: {
    title: 'Leave a review',
    editTitle: 'Edit your review',
    question: 'How was the service?',
    /** * Read by screen readers. */
    star: '{count, plural, one {# star} other {# stars}}',
    /** The rating's word, from 1 star to 5. */
    ratings: { veryPoor: 'Very poor', poor: 'Poor', okay: 'Okay', good: 'Good', excellent: 'Excellent' },
    good: 'What went well?',
    bad: 'What could be better?',
    chipsHint: 'Tap to add to your comment',
    /** The chip and the sentence it adds to the comment (owner approved the sentences 2027-02-16). */
    chips: {
      onTime: { label: 'On time', sentence: 'Arrived on time.' },
      tidy: { label: 'Tidy work', sentence: 'Tidy work, left the room clean.' },
      friendly: { label: 'Friendly', sentence: 'Friendly and polite.' },
      explained: { label: 'Explained clearly', sentence: 'Explained the work clearly.' },
      fairPrice: { label: 'Fair price', sentence: 'Fair price.' },
      acCold: { label: 'AC is cold again', sentence: 'The AC is cold again.' },
      late: { label: 'Came late', sentence: 'Came later than agreed.' },
      messy: { label: 'Messy work', sentence: 'Left a mess after the work.' },
      noExplain: { label: 'Didn’t explain', sentence: 'Didn’t explain what was done.' },
      priceUp: { label: 'Price went up', sentence: 'The price went up on site.' },
      notFixed: { label: 'Problem not fixed', sentence: 'The problem isn’t fixed.' },
    },
    comment: 'Comment',
    optional: 'Optional',
    placeholder: 'Share more about your experience',
    counter: '{count}/{max}',
    submit: 'Submit review',
    save: 'Save changes',
    delete: 'Delete review',
    editUntil: 'You can edit or delete it until {when}.',
    /** * The confirm sheet (the app's confirm sheet pattern; no frame). */
    deleteSheet: {
      title: 'Delete your review?',
      body: 'It comes off {provider}’s profile. You can write a new one until {date}.',
      bodyClosed: 'It comes off {provider}’s profile.',
      confirm: 'Delete',
      keep: 'Keep it',
    },
    /** * */
    loadFailed: 'We couldn’t load your review. Check your connection and try again.',
    tryAgain: 'Try again',
    errors: {
      /** * */
      failed: 'We couldn’t send it. Check your connection and try again.',
      /** * */
      closed: 'Reviews for this booking are closed.',
      /** * */
      locked: 'This review can’t be changed any more.',
      /** * */
      exists: 'You’ve already reviewed this booking.',
      /** * */
      hidden: 'Sernus hid this review, so it can’t be changed.',
    },
  },
  /** C03 Payment: Bank transfer (and Proof added, Waiting for connection), QRIS, Cash. Lines marked * aren't in Figma. */
  payment: {
    title: 'Payment',
    /** * C06 Quote Payment / Deposit, Balance. */
    titleDeposit: 'Pay deposit',
    titleBalance: 'Pay balance',
    paidDirectBalance: 'Remaining balance, paid direct to the provider',
    /** * */
    loadFailed: 'We couldn’t load the payment. Check your connection and try again.',
    tryAgain: 'Try again',
    amount: { bank_transfer: 'Amount to transfer', qris: 'Amount to pay', cash: 'Amount to pay in cash' },
    paidDirect: 'Final invoice, paid direct to the provider',
    method: 'Payment method',
    methods: {
      bank_transfer: { title: 'Bank transfer', hint: 'Transfer to the provider’s account' },
      qris: { title: 'QRIS', hint: 'Scan with any e-wallet or banking app' },
      cash: { title: 'Cash', hint: 'Pay your {doer} on site' },
    },
    transfer: {
      title: 'Transfer to',
      bank: 'Bank',
      account: 'Account number',
      name: 'Account name',
      copy: 'Copy',
      /** * For 2 seconds after Copy. */
      copied: 'Copied',
    },
    scan: {
      title: 'Scan to pay',
      hint: 'Scan with any e-wallet or banking app',
      /** * Read by screen readers. */
      code: 'QR code of {provider}',
      save: 'Save QR code',
      /** * */
      saved: 'QR code saved to your photos.',
      /** * */
      saveFailed: 'We couldn’t save the QR code. Try again.',
      /** * */
      noPermission: 'Allow Sernus to save to your photos in your phone’s settings.',
    },
    proof: {
      title: { bank_transfer: 'Proof of transfer', qris: 'Proof of payment' },
      upload: { bank_transfer: 'Upload receipt', qris: 'Upload screenshot' },
      hint: 'PNG, JPG or PDF, up to 10 MB',
      /** "1.1 MB · uploaded". */
      size: '{size} MB',
      uploaded: '{size} · uploaded',
      /** * */
      uploading: '{size} · uploading…',
      /** * */
      failed: '{size} · didn’t upload',
      /** * */
      retry: 'Try again',
      remove: 'Remove',
    },
    cash: {
      title: 'Pay in cash',
      /** Figma "Rudi then confirms he received it": the name comes from the booking, the pronoun isn't known. */
      body: 'Hand the cash to {name}, your {doer}. Tap I paid in cash once you hand it over. {name} then confirms receiving it.',
    },
    submit: 'Submit proof',
    paidCash: 'I paid in cash',
    offline: {
      bar: 'You’re offline. Changes are saved and sent when you’re back online.',
      chip: 'Sends when you’re back online',
      note: 'Your proof is saved and sends automatically.',
      waiting: 'Waiting for connection',
    },
    errors: {
      /** * */
      proofRequired: 'Add your proof first.',
      /** * */
      tooBig: 'This file is over 10 MB. Choose a smaller one.',
      /** * */
      wrongType: 'Choose a PNG, JPG or PDF file.',
      /** * */
      uploadFailed: 'The proof didn’t upload. Check your connection and try again.',
      /** * A payment is already waiting for the provider. */
      paymentOpen: 'A payment is already waiting for the provider to confirm.',
      /** * Sernus is looking into a cash payment. */
      underReview: 'Sernus is looking into your payment, so you can’t pay again yet.',
      /** * Anything else the API refuses (the invoice changed, the method isn't offered). */
      changed: 'This payment changed. Go back to your booking and try again.',
    },
  },
  bookings: {
    title: 'My bookings',
    /** C04 My Bookings / Guest: no tabs, just the way in. */
    guest: {
      title: 'Log in to see your bookings',
      body: 'Book a provider and follow each booking from start to finish.',
      logIn: 'Log in',
      createAccount: 'Create an account',
    },
    tabs: { active: 'Active', payment_due: 'Payment due', past: 'Past' },
    /** * Read out on the Payment due tab while something waits for payment. */
    paymentDueDot: 'Payment due, needs your attention',
    filters: { all: 'All', completed: 'Completed', cancelled: 'Cancelled' },
    filterCount: '{label} · {count}',
    cancelledNote: 'Cancelled bookings and quotes that expired or were declined.',
    moreServices: ' + {count} more',
    allDay: 'Full day',
    priceOnQuote: 'Price on quote',
    open: 'Open {service} with {provider}',
    /** * Simple lines until tracking (15.5) and payments (15.8) give exact times and amounts (owner decided 2027-02-11). */
    line: {
      pending: 'Waiting for confirmation · auto-cancels in {wait}',
      pendingNoWait: 'Waiting for confirmation',
      booked: 'Confirmed by provider',
      rescheduleRequested: 'New time requested · waiting for the provider',
      onTheWay: 'On the way to you',
      onProgress: 'Work in progress',
      finished: 'Work finished · pay to complete',
      completed: 'Paid · booking complete',
      quoteRequested: 'Waiting for the quote',
      quoteSent: 'Quote received · review it',
      depositDue: 'Pay the deposit to confirm',
      expired: 'Quote expired · you weren’t charged',
      cancelled: {
        by_customer: 'Cancelled by you',
        by_provider: 'Cancelled by provider',
        declined: 'Declined by provider',
        auto_cancelled: 'Auto-cancelled · you weren’t charged',
        customer_banned: 'Cancelled by Sernus',
        customer_not_there: 'Cancelled · marked as not there',
        technician_didnt_come: 'Cancelled · nobody came',
        other: 'Cancelled',
      },
    },
    leaveReview: 'Leave a review',
    bookAgain: 'Book again',
    requestAgain: 'Request again',
    rated: '{rating, plural, one {Rated # star} other {Rated # stars}}',
    empty: {
      active: { title: 'No active bookings', body: 'When you book a service, you can track it here from start to finish.' },
      /** * No Figma frame: the Active layout with its own copy (owner decided 2027-02-11). */
      payment_due: { title: 'Nothing to pay', body: 'Bookings waiting for your payment show up here.' },
      past: { title: 'No past bookings yet', body: 'Finished and cancelled bookings show up here, so you can review them or book again.' },
      pastFiltered: { title: 'Nothing here yet', body: 'No bookings match this filter.' },
      findProvider: 'Find a provider',
    },
    loadFailed: 'We couldn’t load your bookings. Check your connection and try again.',
    tryAgain: 'Try again',
    loadingMore: 'Loading more bookings',
  },
  /** C05 Notifications: the list behind Home's bell. */
  notifications: {
    title: 'Notifications',
    back: 'Back',
    unread: 'Unread',
    bookingsTabDot: 'Bookings, new updates',
    time: {
      justNow: 'Just now',
      minutes: '{count} min ago',
      hours: '{count, plural, one {# hour ago} other {# hours ago}}',
      yesterday: 'Yesterday',
    },
    /** * No frame: the list's empty state in the app's pattern. */
    empty: { title: 'No notifications yet', body: 'Updates about your bookings, chats and payments show up here.' },
    loadFailed: 'We couldn’t load your notifications. Check your connection and try again.',
    tryAgain: 'Try again',
    loadingMore: 'Loading more notifications',
  },
  /** C07 Chat: the list (Chats) and a thread. */
  chat: {
    title: 'Chat',
    /** * C07 guest Chat tab (no frame yet): like guest Bookings (owner decided 2027-02-14). */
    guest: {
      title: 'Log in to see your chats',
      body: 'Ask providers about services, prices or availability, and talk to them about your bookings.',
      logIn: 'Log in',
      createAccount: 'Create an account',
    },
    empty: {
      title: 'No chats yet',
      body: 'Ask a provider a question from their profile, or book a service to start chatting.',
      findProvider: 'Find a provider',
    },
    yesterday: 'Yesterday',
    today: 'Today',
    you: 'You: {text}',
    from: '{name}: {text}',
    /** * The list's last message when it has no text. */
    lastPhoto: 'Photo',
    lastBooking: 'Booking update',
    unreadLabel: '{count, plural, one {# unread message} other {# unread messages}}',
    /** * Read out on the Chat tab while a thread has unread messages. */
    tabDot: 'Chat, new messages',
    loadFailed: 'We couldn’t load your chats. Check your connection and try again.',
    tryAgain: 'Try again',
    /** One thread. */
    thread: {
      back: 'Back',
      inChat: '{name} ({doer}) is in this chat',
      noBooking: 'No booking yet',
      bookNow: 'Book now',
      viewBooking: 'View booking',
      bookingLine: '{service} · {when}',
      intro: 'Ask about services, prices or availability. Phone numbers stay private, so keep the conversation here.',
      label: '{name} · {role}',
      role: { owner: 'Owner', admin: 'Admin', customer: 'Customer' },
      placeholder: 'Type a message',
      send: 'Send',
      attach: 'Send a photo',
      photo: 'Photo',
      openPhoto: 'Open photo',
      photoPreparing: 'Photo is being prepared',
      sending: 'Sending...',
      notSent: 'Not sent. Tap to retry',
      loadingOlder: 'Loading older messages',
      loadFailed: 'We couldn’t load this chat. Check your connection and try again.',
      tryAgain: 'Try again',
      card: { created: 'Booking created', completed: 'Booking completed', cancelled: 'Booking cancelled' },
      /** * Automatic lines: the API sends what happened, the app words it. */
      line: {
        joined: '{name} ({doer}) joined the chat',
        left: '{name} left the chat.',
        confirmed: 'Booking confirmed.',
        onTheWay: '{name} is on the way.',
        onTheWayNoName: 'Your {doer} is on the way.',
        started: 'The {work} has started.',
        finished: 'The {work} is finished.',
        completed: 'Booking completed.',
        rescheduled: 'Booking time changed.',
        cancelledByYou: 'You cancelled the booking.',
        cancelledByProvider: '{provider} cancelled the booking.',
        cancelled: 'Booking cancelled.',
      },
      doer: { technician: 'technician', therapist: 'therapist', person_in_charge: 'person in charge' },
      work: { job: 'job', session: 'session', event: 'event' },
      /** * No frame: the existing confirm sheet pattern. */
      contact: {
        title: 'Keep payments and contact in Sernus',
        body: 'Send anyway?',
        send: 'Send anyway',
        cancel: 'Cancel',
      },
      photoSheet: { title: 'Send a photo', takePhoto: 'Take photo', chooseGallery: 'Choose from gallery', cancel: 'Cancel' },
      viewer: { close: 'Close', you: 'You', when: '{day}, {time}' },
      errors: {
        banned: 'Your account can’t send messages right now.',
        tooBig: 'This photo is too big. Pick one under 10 MB.',
        wrongType: 'Use a JPEG, PNG or WebP photo.',
        cameraDenied: 'Allow camera access in Settings to take a photo.',
        openFailed: 'We couldn’t open the chat. Check your connection and try again.',
      },
    },
  },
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
    bookTitle: 'Log in to book',
    bookBody: 'Log in or create an account to book {name}. It only takes a minute.',
    /** * No frame: the gate's pattern for Ask a question and Chat (15.6). */
    chatTitle: 'Log in to chat',
    chatBody: 'Log in or create an account to chat with {name}. It only takes a minute.',
    /** * No frame: the gate's pattern for Request a quote (15.9). */
    quoteTitle: 'Log in to request a quote',
    quoteBody: 'Log in or create an account to request a quote from {name}. It only takes a minute.',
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
