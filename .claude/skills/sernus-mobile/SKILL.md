---
name: sernus-mobile
description: Conventions for building the Sernus React Native apps (apps/mobile-customer and apps/mobile-provider) with Expo, TypeScript, Expo Router and TanStack Query. Use for any screen, hook, API call, test or native module work in either mobile app.
---

# Sernus mobile apps

Two Expo apps in the pnpm + Turborepo monorepo:

- `apps/mobile-customer`: customers browse providers, book, chat, pay and review
- `apps/mobile-provider`: shared by the provider roles operator, admin and owner

For general Expo questions (SDK APIs, EAS builds, upgrades, native modules), follow the official Expo skills. This skill covers what is specific to Sernus.

## When other skills disagree

The official Expo skills are installed alongside this one. Where they, or any other skill, disagree with this skill or `CLAUDE.md`, follow these decisions:

- **Folder structure**: Expo's layout (its `expo-project-structure` skill), as set out under Project structure below. It applies to both apps even though they already exist.
- **Native modules**: the Expo Modules API (Expo's `expo-module` skill), not Turbo Modules.
- **State**: TanStack Query for server state, plus the small session and client-state pieces under Session and client state below. No Jotai. Zustand is the approved backup, only on the conditions given there.
- **Colours, type and spacing**: `packages/ui-tokens`. Don't create a separate theme folder or switch to platform semantic colours.
- **Sheets and form controls**: `@expo/ui` (`BottomSheet`, `Picker`, `Switch` and friends) for every sheet. Sernus sheets are all open-then-dismiss (reasons, payment method, reschedule, addresses, quick replies, Assign PIC, filters). Don't add `@gorhom/bottom-sheet` unless the design gains a persistent sheet over a full-screen map. The live map on the On the way screen is an inline card, not a sheet. Confirm sheets use the customer app's `Sheet` component (`src/components/sheet.tsx`: title, text, optional fields, the button pair, or Close alone). Every other sheet imports `BottomSheet` from the app's `src/components/bottom-sheet.tsx`, never from `@expo/ui`: on Android the wrapper hosts the React Native content in `RNHostView`, and without it nothing inside the sheet can be tapped (a test enforces it; the provider app gets the same wrapper with its first sheet). Exception: switches are React Native's `Switch` with token colours, because `@expo/ui`'s universal Switch takes no colours (decided 2027-01-29).
- **Icons**: Android is the launch platform, so every icon needs a Material source; SF Symbols alone are not enough.

## Before you start

1. Read `CLAUDE.md` and the relevant files in `docs/` for current decisions. They override anything here.
2. Check whether the change belongs in a shared package instead of one app:
   - `packages/contracts`: Zod schemas and types for requests, responses and socket events
   - `packages/api-client`: typed API client used by both apps and the web
   - `packages/ui-tokens`: colours, Figtree type scale, spacing, radii
3. Write the failing test first (see Testing).

## Product rules the code must respect

- The server owns the booking state machine. The app requests transitions and shows what the API allows; client-side checks only disable or hide controls, never decide.
- Booking statuses: Pending, Booked, On the way, On progress, Finished, Completed, Cancelled. Use the shared enum from `packages/contracts`, never string literals.
- Service types are "Standard Service" (button "Book Now") and "Service by Quote" (button "Request a Quote").
- **Work word by category** (Business & Workflow → Category rules): the provider's category decides what the UI calls the work and the person doing it: job / technician for AC and Stove, session / therapist for Massage, event / person in charge for Event Organizer ("My sessions", "Start event", "Your therapist"). In code it is always `job` (names, files, routes, types, API fields, translation keys), and the person is an `operator` (or the PIC on quote jobs). The UI words come from the provider's category values, never a hard-coded "job". Massage has work evidence photos off.
- Booking references look like `SRN-YYMM-NNNN`. Display them as received; never build them in the app.
- Contact is chat only: one thread per customer and provider, which the assigned operator joins. No call buttons, and never show an operator's phone number to customers.
- Money is integer Rupiah from the API. Format with the shared formatter; never use floats or do money arithmetic in the app.
- Timestamps arrive in UTC. Convert to local time only for display.
- Launch is English only, but every user-facing string goes through a translation key from `packages/i18n` (i18next + expo-localization on mobile). No hard-coded copy in components: `const { t } = useTranslation()` reads the app's own namespace (`customer` or `provider`), `useTranslation('common')` the shared one. Add keys to `packages/i18n/src/messages/en/<namespace>.ts` in ICU syntax (`{id}`, plurals), apostrophes as ’. The instance is `src/utils/i18n.ts` (imported by the root layout and Jest's setup).
- Provider roles in code are `owner`, `admin` and `operator`, never dispatcher or technician.

## Project structure (per app)

Follows Expo's folder structure (decided 2026-12-08):

```
src/
  app/                    Expo Router routes ONLY: every file is a route
    (auth)/               sign-in, sign-up
    (tabs)/               customer: home, providers, bookings, chat
                          provider: bookings, quotes, jobs, chat, more, profile (shown per role, see below)
  components/             reusable UI: one named export per file; a complex one gets a folder + index.tsx
  screens/                screen bodies that route files render
    booking-detail/
      index.tsx           rendered by the route
      status-card.tsx     used only by this screen (colocated)
  hooks/                  reusable hooks, including TanStack Query hooks (use-bookings.ts, use-booking.ts)
  utils/                  standalone helpers with colocated tests: query keys, mappers, display rules,
                          formatters, api.ts (client setup), realtime.ts, i18n setup
  constants.ts
modules/                  local Expo native modules (e.g. the Kotlin technician tracker), at the app root
```

- File names are kebab-case (`booking-card.tsx`, `use-bookings.ts`), matching the Expo template.
- Route files only read params and render a screen from `src/screens/`. No business logic in `src/app/`.
- Code used by one screen lives inside that screen's folder; move it to `components/`, `hooks/` or `utils/` once a second screen needs it.
- Pure helpers in `utils/` (mappers, display rules, formatters, query keys) have no React or Expo imports, so they can be unit tested directly. Setup files there (`api.ts`, `realtime.ts`, `technician-tracker.ts`) may use Expo APIs.
- There is no `theme.ts`: colours, type and spacing come from `packages/ui-tokens`.
- Keep the `StyleSheet.create` object at the bottom of the component file, not in a separate styles file.
- Platform-specific files only when the difference is large (`map-card.android.tsx` + `map-card.tsx`, same props); otherwise `Platform.select`.

## Navigation (Expo Router)

- Use typed routes. Build links with the route helpers, not string concatenation.
- Validate route params with Zod at the screen boundary; show an error state if invalid.
- Deep links from push notifications open the booking detail or chat thread route by id.

## Data (TanStack Query)

- Components never call `fetch` or `api-client` directly; they use hooks from `src/hooks/`.
- Define query keys with one factory per resource in `src/utils/query-keys.ts`, for example `bookingKeys.detail(id)`.
- Parse responses with the schemas from `packages/contracts`.
- After a mutation, invalidate the affected keys rather than editing the cache by hand. Exceptions: sending a chat message, and a Settings switch (notification channels), are optimistic, with rollback on failure.
- Socket events (status changes, new messages, assignments) update or invalidate the matching query keys in one place, `src/utils/realtime.ts`, not inside screens. Build it on `createRealtime` from `@sernus/api-client/realtime` (it reconnects, re-watches bookings and catches up from the updates feed): invalidate booking keys in `onBookingUpdate` and everything booking-related in `onResync`, refetch chat and notifications in `onReconnect`, and `disconnect()` when the app goes to the background, `connect()` when it returns.
- Every screen handles loading, empty, error and offline states explicitly.

## Session and client state

No global store library by default. Each kind of state has a fixed home:

- **Tokens**: access and refresh tokens live only in `expo-secure-store`, through `tokens` in `src/utils/session.ts` (`createTokenStore` from `@sernus/mobile-core`). `src/utils/api.ts` hands that store to `createSernusClient({ session, onSessionEnded })`, which adds the token, refreshes an expired one and retries; never refresh by hand. Code outside React (push handlers, the socket connection) reads `tokens`, never component state.
- **Signed in or not**: `AuthProvider` from `@sernus/mobile-core`, wrapped per app in `src/components/app-providers.tsx`. `useAuth()` gives `status` (`loading` / `signedIn` / `signedOut`), `signIn(tokens)`, `signOut()` and `unsentWrites`. The root layout guards routes with `Stack.Protected`. When the server ends the session, `sessionEnded` (in `src/utils/session.ts`) fires and the provider signs out.
- **Who is signed in**: `useSession()` in `src/hooks/use-session.ts`, TanStack Query on the server, enabled only while signed in. Customer: `GET /user`. Provider: `{ user, business, role, isLoading }` from `GET /user` and `GET /provider/business` (`business` and `role` null for staff in no team). Never copy role or org into other state.
- **Remembered choices** (last Providers filters, selected saved address): a small hook that saves to AsyncStorage (`appStorage` from `@sernus/mobile-core/expo`) and restores on start. Never store personal data there unencrypted; use `createEncryptedStorage` if a value is personal.
- **Offline writes**: TanStack Query's paused mutations, saved encrypted by the outbox (`outbox` in `src/utils/query-client.ts`, `PersistQueryClientProvider` in the root layout) for up to 7 days and resumed on start and reconnect. Only paused writes are saved, never query data. A write that may be replayed needs `queryClient.setMutationDefaults(key, { mutationFn })` (a restored mutation has no function of its own) and an `Idempotency-Key` made when the write is first made and kept in its variables. `useOnline()` (mobile-core) says whether the phone has signal, for the "Waiting for connection" bar. Before signing out, show the `unsentWrites` warning; `signOut()` discards them. The outbox belongs to the session: `createOutbox` takes the token store and never saves or restores without tokens, and `signIn` empties it first, so never write tokens by hand around `signIn`/`signOut`.
- **Secrets from links**: a token that arrives in a link (password reset, invite) is read from the URL's `#` part (`useLinkingURL()` in the route file, parsed by a helper in `utils/`) and passed to the screen as a prop. Never put it in route params, storage or logs.
- **Auth and secrets never go offline**: any mutation that sends a password, a sign-up `verificationToken`, a phone or email code, or a reset token spreads `authMutationOptions` (`src/hooks/auth-mutation-options.ts`: `networkMode: 'always'`, `gcTime: 0`). It must fail at once offline and never pause, because paused mutations are persisted by the outbox and replayed. Test it like `src/hooks/auth-mutation.test.tsx` (add every new one to its list). A password needed again later in a flow (Change phone's resend) stays in that screen's state, never in a route param, store or storage.
- **Jest doubles for native UI** (`src/utils/jest-setup.ts`): `@expo/ui`'s `BottomSheet` renders a `bottom-sheet` View while open (find a sheet's buttons with `within(screen.getByTestId('bottom-sheet'))`, since they often share a label with the row that opened it), and `ButtonBar` renders its buttons in order (the real one waits for a measurement). Decorative text hidden from screen readers (avatar initials) needs `includeHiddenElements: true`.
- **Forms**: component state, or react-hook-form with the Zod schemas from `packages/contracts`. Not global state.

**Backup: Zustand.** Switch a piece of client state to a Zustand store (with its `persist` middleware for device storage) only when one of these happens, and record it in `docs/decisions.md`:

- remembered choices or other client state grow beyond a few values and need to be shared across many screens;
- the offline queue needs more control than TanStack Query's paused mutations give (for example, photo uploads with progress and retry);
- non-React code needs to read or change client state, and a helper function no longer covers it.

Don't add Jotai or any other state library.

## Styling

- Use `StyleSheet` with values from `packages/ui-tokens`. No raw hex colours, font sizes or spacing numbers in components.
- Shared components come from `@sernus/mobile-ui`: `Text` for every piece of text (`variant` from the type scale, `weight`, `tone`; never a plain React Native `Text` with hand-set font styles), `StatusBadge` for a booking's status pill, `ButtonBar` for any two or three buttons that belong together (it applies the button order rule: give each button a `role` of `main`, `other` or `danger`). A component a second app needs moves there, test first (Jest inside the package).
- Status pills and status lines use `colors.bookingStatus[status]` (`fg` text on `bg`) keyed by the contracts `BookingStatus`; countdown lines use `colors.countdown`, info notes `colors.infoNote`, the Owner tag `colors.ownerTag`. They stay distinct from brand colours.
- Pick other colours by meaning: notification icons and banners use `colors.tone.<info|action|problem|done>` (`bg`, `fill`, `text`), the opening line `colors.availability`, destructive buttons `colors.action.delete`, disabled and inactive states `colors.grey.*`. Text uses `Text` tones (`default` ink, `muted`, `brand`, `danger`, `inverse`).
- Font is Figtree in four weights (400, 500, 600, 700), loaded once at app start. Text goes through `Text` from `@sernus/mobile-ui` with a `typeScale` role (`label` 13, `button` 15, `h1` 26 …); corners from `radius` (`control` 12 for inputs and buttons, `card` 14, `sheet` 22).
- Forms use `@sernus/mobile-ui`: `TextField` (label, helper, red error, `prefix="+62"`, `secure` with the eye), `Button` (primary or secondary, `loading`, `disabled`), `FormBanner` (problem or info, read out), `CodeInput`, `TopBar`. Map API refusals with `unwrap` (`ApiRequestError` code) and `problemOf` (`OFFLINE`, `FAILED`) in `src/utils/`.
- Screen tests mock Expo Router with `jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter)` and assert on `router.push` / `replace` / `back`. RNTL 14's `fireEvent` is async: `await` it.
- Check layouts on a small Android phone; Android is the launch platform.

## Errors (Sentry)

- `startSentry()` (`src/utils/sentry.ts`) runs once at the top of the root layout, which is exported through `Sentry.wrap`; `metro.config.js` uses `getSentryExpoConfig`. Without `EXPO_PUBLIC_SENTRY_DSN` nothing is sent.
- Privacy settings live only in mobile-core's `sentryOptions` (no PII, screenshots, view hierarchy, replay or tracing; console breadcrumbs dropped, query strings stripped). Never call `Sentry.setUser` or put personal data in `captureException` extras, tags or breadcrumbs.
- A route that exports `ErrorBoundary` from `expo-router` is reported automatically (Metro's `autoWrapExpoRouterErrorBoundary`).

## Performance basics

Technicians and many customers use budget Android phones. Follow these always; deeper profiling happens in the pre-launch performance pass.

- Long or unbounded lists (bookings, providers, chat, notifications) use `FlashList` or `FlatList`, never a `ScrollView` with `.map()`. `@expo/ui` `List` is only for short, fixed groups.
- No barrel files (`index.ts` that re-exports a folder) inside the apps; import from the file itself so unused code stays out of the bundle.
- React Compiler is on (`app.json` → `experiments.reactCompiler`), so don't add `useMemo`, `useCallback` or `React.memo` by hand unless profiling shows a problem.
- Keep animations and gesture-driven values on the UI thread with Reanimated.
- Page transitions: every `Stack` and `Tabs` layout spreads `usePageTransitions()` from `@sernus/mobile-ui` (`screenOptions={{ ...stack }}` / `{{ ...tabs }}`): the native `fade_from_bottom` for pages, the design's fade-and-rise for bottom tabs, none with Reduce motion. Don't set per-screen animations, except Booking sent (`animation: 'none'`, it has its own motion); in-page tab rows switch instantly.
- Android release builds keep R8 enabled, and new native libraries must support 16 KB page sizes (a Google Play requirement).

## Provider app specifics

- **Tabs per role** (from `docs/product.md` → Navigation): operator gets My jobs, Chat, Profile; admin gets Bookings, Quotes, Chat, More; owner gets Bookings, My jobs, Chat, More. There is no Home tab; notifications open on app start.
- All provider tabs live in one `src/app/(tabs)/` group (decided 2026-12-08). The tab layout reads the role from `useSession()` and hides the tabs that role doesn't get with `href: null`. Don't split routes into per-role groups: one route tree keeps push deep links the same for every role.
- Hiding a tab is not access control. A screen a role can't use still shows a "not available for your role" state if reached by a deep link, and the API enforces the role.
- Gate admin and owner features (team, settings, invoice edits, PIC assignment) on the role from the session, and expect the API to enforce it too.
- Location tracking lives behind the `TechnicianTracker` interface and runs only while a booking is On the way. Screens call `start`, `stop` and `getStatus`; they never touch location APIs directly. Changes to the native side follow the Expo native module skill.

## Testing (TDD)

Work red, green, refactor: write a failing test, make it pass, then clean up.

- Tools: Jest 30 with the `jest-expo` preset and React Native Testing Library 14 (with its `test-renderer` peer), set up in both apps and in `packages/mobile-ui`. Maestro for end-to-end flows later.
- Jest config lives in each app's `package.json` (`jest` block: preset, the app's `jest-environment.js`, the `@/` path mapping, `transformIgnorePatterns` for pnpm and the ESM-only MSW packages, `.mjs` through Expo's Babel preset). `pnpm test` runs once; `pnpm test:watch` watches.
- Hooks and screens that need the session render with `createTestWrapper()` from `src/utils/test-providers.tsx`; write tokens with `tokens.write(...)` to start signed in and clear them in `afterEach`. `jest-setup.ts` mocks Secure Store (in memory) and AsyncStorage.
- RNTL 14's `render` is async: `await render(<Screen />)`, then query with `screen` and assert with `toBeOnTheScreen()`.
- Assert copy through the English messages (`screen.getByText(messages.en.provider.jobDetail.invalidId)`, `messages` from `@sernus/i18n`), so a wording change doesn't break tests. Jest loads the app's i18n through `src/utils/jest-setup.ts`.
- Every test runs against the shared MSW server (`src/utils/test-server.ts`, started in `jest-setup.ts`; a request no handler answers fails the test). Add handlers per test with `server.use(mockApi.get('/route', body))` from `@sernus/api-mocks`; use `apiError(status, code)` and `networkError()` for the error and offline cases. Each app's `jest-environment.js` keeps Node's fetch so MSW can answer.
- `utils/`: plain unit tests for every rule and mapper, in a `.test.ts` file next to the source (not a `__tests__` folder).
- Query hooks in `hooks/` and screens: mock the API with `@sernus/api-mocks` handlers, including error and offline responses. Don't mock `api-client` itself.
- Screens: test what the user sees and does (find by text or accessibility label, press, assert), not implementation details or snapshots.
- Name tests after behaviour, for example "hides Cancel within 2 hours of the appointment".

## Definition of done

- Typecheck, lint and tests pass for every affected app and package (`pnpm turbo run typecheck lint test --filter=...`).
- No hard-coded strings, colours or money arithmetic.
- New user-facing strings have translation keys.
- If the change touches shared contracts, both apps and the web still typecheck.
- Record any new decision in `docs/` and `CLAUDE.md`. If it changes the architecture, say so in your summary so the online Sernus Architecture Overview can be updated.
