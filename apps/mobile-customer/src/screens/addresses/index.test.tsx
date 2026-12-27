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

  it('opens Edit address from a card’s Edit', async () => {
    server.use(mockApi.get('/user/addresses', [anAddress(), anAddress({ id: '0190a000-0000-7000-8000-0000000000a2', label: 'Office', isDefault: false })]));
    await render(<AddressesScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('button', { name: 'Edit Office' }));

    expect(router.push).toHaveBeenCalledWith({ pathname: '/edit-address/[id]', params: { id: '0190a000-0000-7000-8000-0000000000a2' } });
  });

  it('greys Add address at 10 addresses, saying to delete one first', async () => {
    const ten = Array.from({ length: 10 }, (_, i) => anAddress({ id: `0190a000-0000-7000-8000-0000000001${String(i).padStart(2, '0')}`, label: `Place ${i}`, isDefault: i === 0 }));
    server.use(mockApi.get('/user/addresses', ten));
    await render(<AddressesScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('You can save up to 10 addresses. Delete one to add another.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.add })).toBeDisabled();
  });

  it('says there are none yet, with Add address', async () => {
    server.use(mockApi.get('/user/addresses', []));
    await render(<AddressesScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.emptyTitle)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.add }));
    expect(router.push).toHaveBeenCalledWith('/add-address');
  });
});
