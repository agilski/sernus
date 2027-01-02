import { apiError, mockApi } from '@sernus/api-mocks';
import type { CustomerBookingDetail } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { BOOKING, aQuoteRequest, aSentQuote } from '@/utils/test-bookings';
import { aCategory, aProfile } from '@/utils/test-catalog';
import { aChatMessage, aChatThread, THREAD_ID } from '@/utils/test-chat';
import { createTestWrapper, testQueryClient } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { QuoteDetailScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockKey}` }));
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
jest.mock('@/hooks/use-now', () => ({ useNow: () => Date.parse('2026-11-20T03:00:00.000Z') }));

const copy = messages.en.customer.quote;
let sent: unknown[] = [];
/** What Accept and the chat message sent: body and Idempotency-Key. */
let accepted: { body: unknown; key: string | null }[] = [];
let messaged: { body: unknown; key: string | null }[] = [];
let acceptReply: () => Response | object = () => ({ id: BOOKING, status: 'deposit_due', version: 3, deposit: null });
let messageReply: () => Response | object = () => aChatMessage();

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
    mockApi.post('/bookings/{id}/quote/accept', async ({ body, request }) => {
      accepted.push({ body: await body(), key: request.headers.get('Idempotency-Key') });
      return acceptReply() as never;
    }),
    mockApi.post('/chats/{id}/messages', async ({ body, request }) => {
      messaged.push({ body: await body(), key: request.headers.get('Idempotency-Key') });
      return messageReply() as never;
    }),
  );
  await render(<QuoteDetailScreen id={BOOKING} />, { wrapper: createTestWrapper() });
};

const footer = () => within(screen.getByTestId('quote-actions'));
/** The footer once the quote has loaded. */
const loadedFooter = async () => within(await screen.findByTestId('quote-actions'));

beforeEach(async () => {
  sent = [];
  accepted = [];
  messaged = [];
  acceptReply = () => ({ id: BOOKING, status: 'deposit_due', version: 3, deposit: null });
  messageReply = () => aChatMessage();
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

describe('QuoteDetailScreen, 2 Quote received (C06)', () => {
  it('the quote to review: until when, Step 2 of 7, the lines, days, deposit and terms', async () => {
    await show(aSentQuote());

    expect(await screen.findByText(copy.banner.receivedTitle)).toBeOnTheScreen();
    expect(screen.getByText('Accept before Sat 21 Nov, 18:00 to lock your date.')).toBeOnTheScreen();
    expect(screen.getByText('Step 2 of 7')).toBeOnTheScreen();

    const quote = within(screen.getByTestId('quote-card'));
    expect(quote.getByText('Revision 1')).toBeOnTheScreen();
    expect(quote.getByText('AC units and install')).toBeOnTheScreen();
    expect(quote.getByText('Rp 30.000.000')).toBeOnTheScreen();
    expect(quote.getByText('Piping, 150 m')).toBeOnTheScreen();
    expect(quote.getByText('150 × Rp 150.000')).toBeOnTheScreen();
    expect(quote.getByText('Sat 5 - Sun 6 Dec 2026')).toBeOnTheScreen();
    expect(quote.getByText('08:00 - 17:00')).toBeOnTheScreen();
    expect(quote.getByText('Rp 5.000')).toBeOnTheScreen();
    expect(quote.getByText(copy.card.free)).toBeOnTheScreen();
    expect(quote.getAllByText('Rp 52.500.000')).toHaveLength(2);

    const deposit = within(screen.getByTestId('deposit-card'));
    expect(deposit.getByText('Deposit (30%)')).toBeOnTheScreen();
    expect(deposit.getByText('Rp 15.750.000')).toBeOnTheScreen();
    expect(deposit.getByText('AC Teknik Jaya')).toBeOnTheScreen();

    const terms = within(screen.getByTestId('terms-card'));
    expect(terms.getByText('Refundable until 7 days before the start. No refund after that.')).toBeOnTheScreen();
    expect(terms.getByText(copy.terms.agree)).toBeOnTheScreen();

    expect(screen.queryByRole('button', { name: copy.yourRequest.edit })).toBeNull();
    expect(footer().getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([copy.actions.acceptPay, copy.actions.requestChanges, copy.actions.decline]);
  });

  it('without a deposit: no deposit card, and Accept quote', async () => {
    const base = aSentQuote();
    await show(aSentQuote({ quote: { ...base.quote!, deposit: null } }));

    expect(await screen.findByText('No deposit needed. Accept before Sat 21 Nov, 18:00 to lock your date.')).toBeOnTheScreen();
    expect(screen.queryByTestId('deposit-card')).toBeNull();
    expect(footer().getByRole('button', { name: copy.actions.accept })).toBeOnTheScreen();
  });

  it('a revised quote says it was updated', async () => {
    const base = aSentQuote();
    await show(aSentQuote({ quote: { ...base.quote!, revision: 2 } }));

    expect(await screen.findByText(copy.banner.revisedTitle)).toBeOnTheScreen();
    expect(screen.getByText('Revision 2 replaces the earlier quote. Accept before Sat 21 Nov, 18:00 to lock your date.')).toBeOnTheScreen();
    expect(within(screen.getByTestId('quote-card')).getByText('Revision 2')).toBeOnTheScreen();
  });

  it('accept: the terms must be ticked, then it sends the revision seen with a key', async () => {
    await show(aSentQuote());
    await fireEvent.press(await (await loadedFooter()).findByRole('button', { name: copy.actions.acceptPay }));

    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText(copy.accept.title)).toBeOnTheScreen();
    expect(sheet.getByText('Your dates are held while you pay the Rp 15.750.000 deposit to AC Teknik Jaya. Pay within 24 hours to lock them.')).toBeOnTheScreen();
    const confirm = sheet.getByRole('button', { name: copy.actions.acceptPay });
    expect(confirm).toBeDisabled();
    await fireEvent.press(sheet.getByRole('checkbox', { name: 'I agree to the provider’s cancellation and refund terms: “Refundable until 7 days before the start. No refund after that.”' }));
    await fireEvent.press(sheet.getByRole('button', { name: copy.actions.acceptPay }));

    await waitFor(() => expect(accepted).toHaveLength(1));
    expect(accepted[0]!.body).toEqual({ version: 2, revision: 1, termsAccepted: true });
    expect(accepted[0]!.key).toMatch(/^key-/);
  });

  it('accept sends what the customer agreed to, even if a newer revision loads while the sheet is open', async () => {
    const base = aSentQuote();
    let current = base;
    const client = testQueryClient();
    server.use(
      mockApi.get('/bookings/{id}', () => current as never),
      mockApi.get('/providers/{id}', aProfile()),
      mockApi.get('/categories', [aCategory()]),
      mockApi.post('/bookings/{id}/quote/accept', async ({ body, request }) => {
        accepted.push({ body: await body(), key: request.headers.get('Idempotency-Key') });
        return acceptReply() as never;
      }),
    );
    await render(<QuoteDetailScreen id={BOOKING} />, { wrapper: createTestWrapper(client) });
    await fireEvent.press(await (await loadedFooter()).findByRole('button', { name: copy.actions.acceptPay }));
    const sheet = within(await screen.findByTestId('bottom-sheet'));
    const agreedTo = 'I agree to the provider’s cancellation and refund terms: “Refundable until 7 days before the start. No refund after that.”';
    await fireEvent.press(sheet.getByRole('checkbox', { name: agreedTo }));

    current = aSentQuote({ version: 3, quote: { ...base.quote!, revision: 2, terms: { template: 'strict', body: 'No refund.' } } });
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(within(screen.getByTestId('quote-card')).getByText('Revision 2')).toBeOnTheScreen());

    expect(sheet.getByRole('checkbox', { name: agreedTo })).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('button', { name: copy.actions.acceptPay }));
    await waitFor(() => expect(accepted).toHaveLength(1));
    // The revision and version seen when agreeing: the API refuses it as stale instead of accepting terms never shown.
    expect(accepted[0]!.body).toEqual({ version: 2, revision: 1, termsAccepted: true });
  });

  it('accept refused because a day was taken: names it and offers the chat', async () => {
    acceptReply = () => apiError(422, 'QUOTE_DAYS_TAKEN', { details: { dates: ['2026-12-06'] } });
    await show(aSentQuote());
    await fireEvent.press(await (await loadedFooter()).findByRole('button', { name: copy.actions.acceptPay }));
    const sheet = within(await screen.findByTestId('bottom-sheet'));
    await fireEvent.press(sheet.getByRole('checkbox'));
    await fireEvent.press(sheet.getByRole('button', { name: copy.actions.acceptPay }));

    expect(await sheet.findByText('Sun 6 Dec is no longer free')).toBeOnTheScreen();
    expect(sheet.getByText('AC Teknik Jaya can’t take your job on Sun 6 Dec any more. Ask them in chat to change the dates.')).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('button', { name: 'Chat with AC Teknik Jaya' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
  });

  it('accept refused because a newer quote came: View latest quote loads it', async () => {
    acceptReply = () => apiError(422, 'QUOTE_REVISION_STALE', { details: { latest: 2 } });
    let loads = 0;
    await show(() => {
      loads += 1;
      return aSentQuote() as never;
    });
    await fireEvent.press(await (await loadedFooter()).findByRole('button', { name: copy.actions.acceptPay }));
    const sheet = within(await screen.findByTestId('bottom-sheet'));
    await fireEvent.press(sheet.getByRole('checkbox'));
    await fireEvent.press(sheet.getByRole('button', { name: copy.actions.acceptPay }));

    expect(await sheet.findByText(copy.accept.errors.staleTitle)).toBeOnTheScreen();
    const before = loads;
    await fireEvent.press(sheet.getByRole('button', { name: copy.accept.viewLatest }));
    await waitFor(() => expect(loads).toBeGreaterThan(before));
  });

  it('accept refused because the provider can’t take work, or the account is suspended', async () => {
    acceptReply = () => apiError(422, 'PROVIDER_SUSPENDED');
    await show(aSentQuote());
    await fireEvent.press(await (await loadedFooter()).findByRole('button', { name: copy.actions.acceptPay }));
    let sheet = within(await screen.findByTestId('bottom-sheet'));
    await fireEvent.press(sheet.getByRole('checkbox'));
    await fireEvent.press(sheet.getByRole('button', { name: copy.actions.acceptPay }));
    expect(await sheet.findByText(copy.accept.errors.providerTitle)).toBeOnTheScreen();
    expect(sheet.getByText('AC Teknik Jaya can’t take new work right now. Try another provider.')).toBeOnTheScreen();
    expect(sheet.queryByRole('button', { name: copy.actions.acceptPay })).toBeNull();

    acceptReply = () => apiError(403, 'CUSTOMER_BANNED');
    await fireEvent.press(sheet.getByRole('button', { name: copy.accept.back }));
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.acceptPay }));
    sheet = within(await screen.findByTestId('bottom-sheet'));
    await fireEvent.press(sheet.getByRole('checkbox'));
    await fireEvent.press(sheet.getByRole('button', { name: copy.actions.acceptPay }));
    expect(await sheet.findByText(copy.accept.errors.bannedTitle)).toBeOnTheScreen();
  });

  it('request changes: the message goes to the chat with the provider, then the thread opens', async () => {
    await show(aSentQuote());
    await fireEvent.press(await (await loadedFooter()).findByRole('button', { name: copy.actions.requestChanges }));

    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText('Tell AC Teknik Jaya what to change. It goes to your chat with them, and they can send a revised quote. This one stays open until Sat 21 Nov, 18:00.')).toBeOnTheScreen();
    expect(sheet.getByRole('button', { name: copy.changes.send })).toBeDisabled();
    await fireEvent.changeText(sheet.getByLabelText(copy.changes.label), '  Can you add the outdoor brackets?  ');
    await fireEvent.press(sheet.getByRole('button', { name: copy.changes.send }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
    expect(messaged).toEqual([{ body: { kind: 'text', body: 'Can you add the outdoor brackets?', confirmContact: false }, key: expect.stringMatching(/^key-/) }]);
  });

  it('request changes with a phone number: asks first, then sends anyway with the same key', async () => {
    messageReply = () => apiError(422, 'CONTACT_DETAILS');
    await show(aSentQuote());
    await fireEvent.press(await (await loadedFooter()).findByRole('button', { name: copy.actions.requestChanges }));
    const sheet = within(await screen.findByTestId('bottom-sheet'));
    await fireEvent.changeText(sheet.getByLabelText(copy.changes.label), 'Call me on 0812 3456 7890');
    await fireEvent.press(sheet.getByRole('button', { name: copy.changes.send }));

    expect(await sheet.findByText(copy.changes.contact)).toBeOnTheScreen();
    messageReply = () => aChatMessage();
    await fireEvent.press(sheet.getByRole('button', { name: copy.changes.sendAnyway }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
    expect(messaged.map((m) => (m.body as { confirmContact: boolean }).confirmContact)).toEqual([false, true]);
    expect(messaged[1]!.key).not.toBe(messaged[0]!.key);
  });

  it('decline: asks why, sends it with the version, then goes back', async () => {
    await show(aSentQuote());
    await fireEvent.press(await (await loadedFooter()).findByRole('button', { name: copy.actions.decline }));

    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText(copy.decline.title)).toBeOnTheScreen();
    expect(sheet.getByText('AC Teknik Jaya is told you declined. Tell us why.')).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('radio', { name: messages.en.customer.bookingDetail.cancel.reasons.found_another_provider }));
    await fireEvent.press(sheet.getByRole('button', { name: copy.decline.confirm }));

    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([{ version: 2, reason: 'found_another_provider' }]);
  });
});

describe('QuoteDetailScreen, ended before a booking (C06 8, 9, 9b)', () => {
  const at = '2026-11-21T11:00:00.000Z';

  it('8 Expired: until when it was valid, Stopped at step 2, Request a new quote and Chat', async () => {
    await show(aSentQuote({ status: 'expired', step: null }));

    expect(await screen.findByText(copy.banner.expiredTitle)).toBeOnTheScreen();
    expect(screen.getByText('It was valid until Sat 21 Nov, 18:00. Ask the provider for a new one.')).toBeOnTheScreen();
    expect(screen.getByText('Stopped at step 2')).toBeOnTheScreen();
    expect(screen.getByTestId('quote-card')).toBeOnTheScreen();
    expect(footer().getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([copy.actions.requestNew, 'Chat with AC Teknik Jaya']);

    await fireEvent.press(footer().getByRole('button', { name: copy.actions.requestNew }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/request-quote/[id]', params: { id: aSentQuote().provider.orgId, serviceId: '0190a000-0000-7000-8000-0000000000d2' } });
  });

  it('9 No response: no quote came by the deadline; Try another provider', async () => {
    await show(aQuoteRequest({ status: 'cancelled', step: null, cancellation: { kind: 'auto_cancelled', at, by: { kind: 'system', name: null, role: null }, reasonCode: null, reason: null, photoMediaId: null } }));

    expect(await screen.findByText(copy.banner.noResponseTitle)).toBeOnTheScreen();
    expect(screen.getByText('No quote came by Fri 4 Dec, 18:00, 6 hours before your first date. Nothing was charged.')).toBeOnTheScreen();
    expect(screen.getByText('Stopped at step 1')).toBeOnTheScreen();
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.tryAnother }));
    expect(router.navigate).toHaveBeenCalledWith('/providers');
  });

  it('9b Declined: the provider’s reason', async () => {
    await show(aQuoteRequest({ status: 'cancelled', step: null, cancellation: { kind: 'declined', at, by: { kind: 'member', name: 'Budi', role: 'admin' }, reasonCode: null, reason: 'Outside our service area', photoMediaId: null } }));

    expect(await screen.findByText(copy.banner.declinedTitle)).toBeOnTheScreen();
    expect(screen.getByText('Reason: Outside our service area. Nothing was charged.')).toBeOnTheScreen();
    expect(footer().getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([copy.actions.tryAnother]);
  });

  it('states built later show Coming soon', async () => {
    await show(aSentQuote({ status: 'deposit_due', step: 3 }));

    expect(await screen.findByText(messages.en.customer.comingSoon.body)).toBeOnTheScreen();
    expect(screen.queryByTestId('quote-card')).toBeNull();
  });
});
