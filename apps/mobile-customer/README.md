# Sernus customer app

Expo app for customers: browse providers, book, chat, pay and review. Android first; iPhone customers use the web app as a PWA until the iOS app is justified.

- Package: `@sernus/mobile-customer`
- App name: Sernus (`id.sernus.app`, scheme `sernus`)
- Routes live in `src/app/` (Expo Router). Tabs: Home, Providers, Bookings, Chat.

```bash
cp .env.example .env
pnpm --filter @sernus/mobile-customer start
npx expo install <pkg>   # run inside this folder for SDK-matched versions
```

The provider app for operators, admins and owners is in `apps/mobile-provider`.
