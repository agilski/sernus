// A stand-in for Expo Router in screen tests (only what screens use): `jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter)`,
// then assert on `router.push` / `replace` / `back`. Cleared after each test (jest-setup.ts).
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
  router,
  Redirect: ({ href }: { href: string }) => {
    router.replace(href);
    return null;
  },
};
