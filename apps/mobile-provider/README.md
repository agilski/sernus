# Sernus provider app

Expo app shared by provider roles: operators (technicians), admins (dispatchers) and owners (both). Android first.

- Package: `@sernus/mobile-provider`
- App name: Sernus Provider (`id.sernus.provider`, scheme `sernus-provider`)
- Routes live in `src/app/` (Expo Router). Live location runs behind `TechnicianTracker` in `src/utils/technician-tracker.ts`.

```bash
cp .env.example .env
pnpm --filter @sernus/mobile-provider start
npx expo install <pkg>   # run inside this folder for SDK-matched versions
```

The customer app is in `apps/mobile-customer`.
