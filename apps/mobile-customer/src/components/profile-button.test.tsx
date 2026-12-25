import { mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ProfileButton } from './profile-button';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const me = {
  userId: '0190a000-0000-7000-8000-000000000001',
  kind: 'customer' as const,
  name: 'Tania Ayu',
  phone: '+6281298765432',
  email: 'tania@example.com',
  emailConfirmed: true,
  pendingEmail: null,
  locale: 'en' as const,
  ban: null,
  warnings: [],
};

afterEach(() => tokens.clear());

describe('ProfileButton', () => {
  it('shows the customer’s initials and opens Profile', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user', me));
    await render(<ProfileButton />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('TA', { includeHiddenElements: true })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: messages.en.customer.home.openProfile }));

    expect(router.push).toHaveBeenCalledWith('/profile');
  });
});
