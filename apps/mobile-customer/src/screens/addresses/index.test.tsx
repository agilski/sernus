import { mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { AddressesScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.addresses;

beforeEach(() => tokens.write({ accessToken: 'a1', refreshToken: 'r1' }));
afterEach(() => tokens.clear());

describe('AddressesScreen', () => {
  it('lists the addresses with the default marked and the note, and adds another', async () => {
    server.use(
      mockApi.get('/user/addresses', [
        anAddress({ note: 'Gate is green, ring the bell' }),
        anAddress({ id: '0190a000-0000-7000-8000-0000000000a2', label: 'Office', address: 'Jl. Ahmad Yani No. 1, Bekasi', isDefault: false }),
      ]),
    );
    await render(<AddressesScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('Home')).toBeOnTheScreen();
    expect(screen.getByText(copy.default)).toBeOnTheScreen();
    expect(screen.getByText('Note: Gate is green, ring the bell')).toBeOnTheScreen();
    expect(screen.getByText('Office')).toBeOnTheScreen();
    expect(screen.getAllByText(copy.default)).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: copy.add }));
    expect(router.push).toHaveBeenCalledWith('/add-address');
  });

  it('says there are none yet, with Add address', async () => {
    server.use(mockApi.get('/user/addresses', []));
    await render(<AddressesScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.emptyTitle)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.add }));
    expect(router.push).toHaveBeenCalledWith('/add-address');
  });
});
