// A stand-in for Expo Router in screen tests (only what screens use): `jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter)`,
// then assert on `router.push` / `replace` / `back`. Cleared after each test (jest-setup.ts).
import { useEffect } from 'react';

export const router = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  dismissTo: jest.fn(),
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
};

export const expoRouter = {
  useRouter: () => router,
  // A screen under test is always the one in front.
  useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  router,
  Redirect: ({ href }: { href: string }) => {
    router.replace(href);
    return null;
  },
};
