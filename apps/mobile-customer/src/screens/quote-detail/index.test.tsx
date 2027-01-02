import { apiError, mockApi } from '@sernus/api-mocks';
import type { CustomerBookingDetail } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { BOOKING, aQuoteRequest } from '@/utils/test-bookings';
import { aCategory, aProfile } from '@/utils/test-catalog';
import { aChatThread, THREAD_ID } from '@/utils/test-chat';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { QuoteDetailScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
jest.mock('@/hooks/use-now', () => ({ useNow: () => Date.parse('2026-11-20T03:00:00.000Z') }));

const copy = messages.en.customer.quote;
let sent: unknown[] = [];

const show = async (booking: CustomerBookingDetail | (() => Response) = aQuoteRequest(), cancel?: () => Response) => {
  server.use(
    mockApi.get('/bookings/{id}', () => (typeof booking === 'function' ? booking() : booking) as never),
    mockApi.get('/providers/{id}', aProfile()),
    mockApi.get('/categories', [aCategory()]),
    mockApi.post('/chats', aChatThread()),
    mockApi.post('/bookings/{id}/cancel', async ({ body }) => {
      sent.push(await body());
      return (cancel ? cancel() : {}) as never;
    }),
  );
  await render(<QuoteDetailScreen id={BOOKING} />, { wrapper: createTestWrapper() });
};

const footer = () => within(screen.getByTestId('quote-actions'));

beforeEach(async () => {
  sent = [];
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => tokens.clear());

describe('QuoteDetailScreen, 1 Requested (C06)', () => {
  it('waiting for the provider: until when they can quote, Step 1 of 7 and the request', async () => {
    await show();

    expect(await screen.findAllByText('SRN-2611-0610')).toHaveLength(2);
    expect(screen.getByText(copy.banner.requestedTitle)).toBeOnTheScreen();
    expect(screen.getByText('They can send a quote until Fri 4 Dec, 18:00. You can edit your request until they do.')).toBeOnTheScreen();
    expect(screen.getByText('Step 1 of 7')).toBeOnTheScreen();
    expect(screen.getAllByText(copy.steps.quote_requested).length).toBeGreaterThan(0);

    const request = within(screen.getByTestId('your-request'));
    expect(request.getByText('SRN-2611-0610')).toBeOnTheScreen();
    expect(request.getByText(copy.yourRequest.byQuote)).toBeOnTheScreen();
    expect(request.getByText('New building AC setup')).toBeOnTheScreen();
    expect(request.getByText('Sat 5 - Sun 6 Dec 2026')).toBeOnTheScreen();
    expect(request.getByText('Jl. Melati No. 5, Bekasi Selatan, Bekasi')).toBeOnTheScreen();
    expect(request.getByText('AC units')).toBeOnTheScreen();
    expect(request.getByText('12')).toBeOnTheScreen();
    expect(request.getByText('Rp 40.000.000 - 60.000.000')).toBeOnTheScreen();
    expect(request.getByText('New 3-floor office, split units')).toBeOnTheScreen();
    expect(footer().getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Chat with AC Teknik Jaya', copy.withdraw.action]);
  });

  it('the timeline: sent, then the steps ahead', async () => {
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: messages.en.customer.bookingDetail.viewTimeline }));

    expect(screen.getByText('19 Nov, 14:20 · Quote request sent.')).toBeOnTheScreen();
    expect(screen.getByText(copy.steps.deposit_due)).toBeOnTheScreen();
    expect(screen.getByText(copy.ahead.completed)).toBeOnTheScreen();
  });

  it('a custom request shows its project name; only one end of the budget', async () => {
    const base = aQuoteRequest();
    await show(aQuoteRequest({ service: { id: null, title: 'Office AC overhaul' }, brief: { ...base.brief!, custom: true, projectName: 'Office AC overhaul', budget: { min: null, max: 60_000_000 } } }));

    const request = within(await screen.findByTestId('your-request'));
    expect(request.getByText('Office AC overhaul')).toBeOnTheScreen();
    expect(request.getByText('Up to Rp 60.000.000')).toBeOnTheScreen();
  });

  it('Edit opens Edit your request; Chat opens the thread with the business', async () => {
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: copy.yourRequest.edit }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/edit-request/[id]', params: { id: BOOKING } });

    await fireEvent.press(footer().getByRole('button', { name: 'Chat with AC Teknik Jaya' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
  });

  it('withdraw: asks why, sends the reason with the version, then goes back', async () => {
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: copy.withdraw.action }));

    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText(copy.withdraw.title)).toBeOnTheScreen();
    expect(sheet.getByText('AC Teknik Jaya is told and stops working on a quote. Tell us why.')).toBeOnTheScreen();
    expect(sheet.getByRole('button', { name: copy.withdraw.confirm })).toBeDisabled();
    await fireEvent.press(sheet.getByRole('radio', { name: messages.en.customer.bookingDetail.cancel.reasons.changed_plans }));
    await fireEvent.press(sheet.getByRole('button', { name: copy.withdraw.confirm }));

    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([{ version: 1, reason: 'changed_plans' }]);
  });

  it('withdraw refused because a quote just came in: says so and stays', async () => {
    await show(aQuoteRequest(), () => apiError(409, 'CONFLICT'));
    await fireEvent.press(await screen.findByRole('button', { name: copy.withdraw.action }));
    const sheet = within(await screen.findByTestId('bottom-sheet'));
    await fireEvent.press(sheet.getByRole('radio', { name: messages.en.customer.bookingDetail.cancel.reasons.other }));
    await fireEvent.press(sheet.getByRole('button', { name: copy.withdraw.confirm }));

    expect(await screen.findByText(messages.en.customer.bookingDetail.errors.changed)).toBeOnTheScreen();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('offers to try again when it can’t load', async () => {
    await show(() => apiError(500, 'FAILED'));

    expect(await screen.findByText(copy.loadFailed)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.tryAgain })).toBeOnTheScreen();
  });
});
