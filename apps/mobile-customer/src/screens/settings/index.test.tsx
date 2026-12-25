import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { SettingsScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.settings;
const preferences = { channels: { bookings_quotes: true, payments: true, chat: true, team: true, news: false } };

afterEach(() => tokens.clear());

describe('SettingsScreen', () => {
  it('shows English as the language, and no notification switches while logged out', async () => {
    await render(<SettingsScreen />, { wrapper: createTestWrapper() });

    expect(screen.getByRole('radio', { name: 'English' })).toBeChecked();
    expect(screen.queryByText(copy.notifications)).toBeNull();
  });

  it('shows each customer channel switched as saved (no Team), and switches News on', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    const sent = jest.fn();
    server.use(
      mockApi.get('/notifications/preferences', preferences),
      mockApi.put('/notifications/preferences', async ({ body }) => {
        const change = (await body()) as { channels: Record<string, boolean> };
        sent(change);
        return { channels: { ...preferences.channels, ...change.channels } };
      }),
    );
    await render(<SettingsScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByRole('switch', { name: copy.channels.bookings_quotes })).toBeChecked();
    expect(screen.getByRole('switch', { name: copy.channels.news })).not.toBeChecked();
    expect(screen.queryByText('Team')).toBeNull();
    expect(screen.getByText(copy.quietHours)).toBeOnTheScreen();

    await fireEvent(screen.getByRole('switch', { name: copy.channels.news }), 'valueChange', true);

    await waitFor(() => expect(sent).toHaveBeenCalledWith({ channels: { news: true } }));
    await waitFor(() => expect(screen.getByRole('switch', { name: copy.channels.news })).toBeChecked());
  });

  it('puts a switch back and says so when saving fails', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/notifications/preferences', preferences), mockApi.put('/notifications/preferences', () => apiError(500, 'INTERNAL_ERROR')));
    await render(<SettingsScreen />, { wrapper: createTestWrapper() });

    await fireEvent(await screen.findByRole('switch', { name: copy.channels.chat }), 'valueChange', false);

    expect(await screen.findByRole('alert', { name: copy.saveFailed })).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: copy.channels.chat })).toBeChecked();
  });

  it('says when the switches can’t load, and tries again', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/notifications/preferences', () => apiError(500, 'INTERNAL_ERROR')));
    await render(<SettingsScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByRole('alert', { name: messages.en.common.auth.failed })).toBeOnTheScreen();
    server.use(mockApi.get('/notifications/preferences', preferences));
    await fireEvent.press(screen.getByRole('button', { name: messages.en.common.auth.reset.tryAgain }));

    expect(await screen.findByRole('switch', { name: copy.channels.chat })).toBeChecked();
  });
});
