# Sernus

Service Nusantara: a services marketplace where customers book time slots (or request quotes) with provider businesses, provider admins assign operators, and operators share live location on the way to the job.

Architecture: [Sernus Architecture Overview](https://claude.ai/artifact/QDjrLmw4n9PLtNs3K1E9Yq). Full project context lives in [`docs/`](docs/): [architecture](docs/architecture.md), [product rules](docs/product.md), [design and brand](docs/design.md), and [decisions](docs/decisions.md). Claude Code reads [`CLAUDE.md`](CLAUDE.md).

## Monorepo layout

pnpm workspaces + Turborepo, TypeScript everywhere.

| Path | What | Stack |
| --- | --- | --- |
| `apps/api` | Modular monolith: HTTP + WebSocket (`src/main.ts`) and BullMQ worker (`src/worker.ts`) | NestJS 12 (ESM), Prisma 7 + `@prisma/adapter-pg`, BullMQ, Socket.IO + Redis adapter |
| `apps/web` | Customer web `[locale]/(customer)` (`/en/...`), provider web `/provider`, platform admin `/admin`; translated with `next-intl` | Next.js 16 App Router, Tailwind 4, TanStack Query |
| `apps/mobile-customer` | Customer app "Sernus" (`id.sernus.app`), Android first | Expo SDK 58, expo-router, TanStack Query, expo-notifications |
| `apps/mobile-provider` | Provider app "Sernus Provider" (`id.sernus.provider`) for operators, admins and owners, Android first | Expo SDK 58, expo-router, expo-location, expo-notifications |
| `packages/contracts` | Zod schemas and shared types: booking states and transitions, requests, socket events | Zod 4 |
| `packages/api-client` | Typed client generated from the API's OpenAPI spec; `@sernus/api-client/realtime`, the socket client (reconnect, catch-up from the updates feed) | openapi-fetch + openapi-typescript, socket.io-client |
| `packages/api-mocks` | MSW handlers for client tests, keyed by the API's routes; `createApiServer` for Vitest and Jest | MSW 3 |
| `packages/mobile-ui` | React Native components shared by both Expo apps: `Text`, `Button`, `TextField`, `CodeInput`, `FormBanner`, `TopBar`, `StatusBadge`, `ButtonBar`, page transitions | React Native, react-native-svg, Jest + jest-expo |
| `packages/mobile-core` | Session and offline outbox for both Expo apps: Secure Store tokens, encrypted outbox, `AuthProvider`/`useAuth` | TanStack Query persist, expo-crypto, expo-secure-store |
| `packages/ui-tokens` | Brand colors, Figtree type scale, spacing, `formatRupiah` | — |
| `packages/tsconfig` | Shared TypeScript config for the packages | — |
| `brand/` | Logo mark SVG and `_source/generate-app-icons.py`, which regenerates both mobile apps' icons and splash | rsvg-convert + Pillow |

### API modules

`apps/api/src/modules/` has one folder per bounded context: identity, providers, catalog, scheduling, booking, dispatch, messaging, tracking, billing, reviews, notifications, media. Each one has:

```
domain/          entities, value objects, domain events (no NestJS imports)
application/     use cases and ports
infrastructure/  Prisma repositories and adapters
presentation/    controllers and gateways
```

Each module owns its own Postgres schema (`booking.*`, `billing.*`, …), which is declared in `prisma/schema.prisma`. Modules never read each other's tables. They talk through service interfaces and domain events.

## Prerequisites

- Node.js 24, at least 24.12 (`nvm use`; firebase-admin needs ≥ 24.12)
- pnpm 12 via Corepack: `corepack enable`. Remove any standalone pnpm install so it can't shadow Corepack's.
- Installs are strict: `pnpm install` refuses to run on another Node major or on pnpm < 12 (`engines` in `package.json`, `engineStrict` in `pnpm-workspace.yaml` and `.npmrc`).
- Docker, for local Postgres (PostGIS), Redis and S3 storage (MinIO)

## First run

```bash
corepack enable
pnpm install                 # also runs `prisma generate` for apps/api
pnpm infra:up                # Postgres on 5432, Redis on 6379, MinIO on 9000 (console 9001) (5432 taken? put POSTGRES_PORT=5433 in a root .env and use that port in apps/api/.env)

cp apps/api/.env.example apps/api/.env
printf 'INVITE_CODE_KEY=%s\n' "$(openssl rand -base64 32)" >> apps/api/.env   # the API won't start without it
cp apps/web/.env.example apps/web/.env.local
cp apps/mobile-customer/.env.example apps/mobile-customer/.env
cp apps/mobile-provider/.env.example apps/mobile-provider/.env

pnpm build --filter "./packages/*"
pnpm dev                     # api :3000, web :3001, Expo dev server
```

- API docs: http://localhost:3000/docs (the OpenAPI JSON is served at `/docs-json`)
- Health check: http://localhost:3000/health
- Worker: `pnpm --filter @sernus/api dev:worker`
- Regenerate the API client after adding endpoints: `pnpm --filter @sernus/api-client generate`
- Add a mobile package: run `npx expo install <pkg>` inside the app's folder (`apps/mobile-customer` or `apps/mobile-provider`), so you get SDK-compatible versions

## Running the mobile apps

**Android emulator (no Android Studio).** Install with Homebrew: `brew install openjdk@17` and `brew install --cask android-commandlinetools`. Set `JAVA_HOME` to `/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home` and `ANDROID_HOME` to `/opt/homebrew/share/android-commandlinetools`, and add `$ANDROID_HOME/emulator` and `$ANDROID_HOME/platform-tools` to `PATH`. Then:

```bash
sdkmanager --licenses
sdkmanager "platform-tools" "emulator" "system-images;android-36;google_apis_playstore;arm64-v8a"
avdmanager create avd -n pixel -d pixel_7 -k "system-images;android-36;google_apis_playstore;arm64-v8a"
emulator -avd pixel                      # then, in an app folder: npx expo run:android
adb reverse tcp:3000 tcp:3000            # the emulator's localhost:3000 reaches the API on your machine
```

The first local Android build downloads the NDK and Gradle caches (about 6–10 GB of disk).

**EAS builds (cloud, installable on a real phone).** Each app has an `eas.json` with three profiles. Once: `npx eas-cli@latest login`, then `npx eas-cli@latest init` in each app folder (links it to an EAS project), and set `EXPO_PUBLIC_API_URL` in each EAS environment, for example `npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_API_URL --value <staging API URL> --visibility plaintext`. The customer app's map (Add address) needs `GOOGLE_MAPS_ANDROID_API_KEY` in each environment (`--visibility sensitive`): a Google Cloud key with the Maps SDK for Android enabled, limited to `id.sernus.app` and the app's signing certificate SHA-1s (EAS shows them with `npx eas-cli@latest credentials`). Without it the map is blank. Push (FCM) needs Firebase's `google-services.json` for `id.sernus.app` as an EAS **file** variable in each environment: `npx eas-cli@latest env:create --environment preview --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --visibility secret` (the file is gitignored; delete the local copy after), plus `FIREBASE_SERVICE_ACCOUNT_B64` on the API; without them the app skips push and the in-app list still works. Adding a native module (such as `expo-maps`) needs a new development build.

| Profile | Command (in the app folder) | Gives |
| --- | --- | --- |
| `development` | `npx eas-cli@latest build -p android --profile development` | A development build APK. Install it once, then `npx expo start` on your machine; the phone loads the JavaScript over Wi-Fi (set `EXPO_PUBLIC_API_URL` in `.env` to your machine's LAN address) |
| `preview` | `npx eas-cli@latest build -p android --profile preview` | A stand-alone APK on the staging API; open the install link or QR code on the phone |
| `production` | `npx eas-cli@latest build -p android --profile production` | A Google Play app bundle (needs the Sentry variables, roadmap Phase 18) |

All three use the same package id, so installing one replaces the other.

**Email links on a development build.** Until sernus.com serves `assetlinks.json`, a link reaches the app only through its scheme, for example `adb shell am start -a android.intent.action.VIEW -d "sernus://reset-password#token=<token>"`. No real reset email is sent until an email provider is chosen, so a made-up 43-character token shows the screen and saving answers that the link has expired.

## Scripts

| Command | Does |
| --- | --- |
| `pnpm dev` / `build` / `typecheck` / `lint` / `test` | Runs that task across the workspace through Turborepo |
| `pnpm --filter @sernus/web test:e2e` | Playwright end-to-end tests for the web app: builds it and tests it on port 3101 in desktop Chrome and a phone viewport (first time: `pnpm --filter @sernus/web exec playwright install chromium`) |
| `pnpm db:migrate` | `prisma migrate dev` in apps/api |
| `pnpm db:generate` | `prisma generate` in apps/api |
| `pnpm infra:up` / `infra:down` | Starts or stops local Postgres, Redis and MinIO (S3 storage; the API creates its bucket on start) |
| `pnpm --filter @sernus/api admin:create -- --email <email> --name <name>` | Creates a Sernus admin locally; asks for the password twice at a hidden prompt (12+ characters). On Railway: `railway ssh -s @sernus/api`, then `node dist/admin-cli.js create --email <email> --name <name>`. Never pass the password as an argument |
| `node dist/demo-seed-cli.js` (on Railway staging, through `railway ssh -s @sernus/api`) | Makes the two live sample providers (AC and Massage) for testing the customer app. Takes the Owner logins (`{"ac":{"phone","password"},"massage":{…}}`) from a temporary `DEMO_SEED_OWNERS` variable (`railway variable set DEMO_SEED_OWNERS --stdin -s @sernus/api`, delete it after the run; `railway ssh` forwards no stdin) or one line on stdin locally, never as arguments, and prints only ids, names and statuses. Refuses without `VERIFICATION_DEV_CODE` or in production; a second run changes nothing. The logins live in the gitignored `.sernus-provider-accounts` |

## Notes

- `pnpm-workspace.yaml` has a `minimumReleaseAgeExclude` list. pnpm 12 added it on the first install, because those exact versions (pinned by Expo SDK 58, NestJS 12.5 and others) were newer than its default release-age safety window. You can remove the entries once those versions age past the window.
- Money is always integer Rupiah. Timestamps are stored in UTC. Ids are UUIDv7 (`uuid` v7).

## Not installed yet (open decisions in the architecture doc)

- Address search and server-side geocoding (in-app maps are Google Maps through `expo-maps`)
- WhatsApp/SMS provider for verification codes, and a transactional email service for confirmation links, password resets and receipts
- Logging and monitoring: OpenTelemetry, `nestjs-pino`, Grafana Cloud and Sentry (decided 2026-12-08, see `docs/architecture.md`)
- Masked-number provider for calls
- Payment gateway (Midtrans/Xendit), once payments move off manual transfer
