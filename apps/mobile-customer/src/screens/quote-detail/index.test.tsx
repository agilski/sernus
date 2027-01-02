import { apiError, mockApi } from '@sernus/api-mocks';
import type { CustomerBookingDetail, InvoiceView, JobEvidence, MyReviewState, PaymentScreen, RefundView } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { tokens } from '@/utils/session';
import { BOOKING, aCancelledQuote, aDepositScreen, aRefund, aMyReview, aMyReviewState, aPayment, aPaymentScreen, aQuoteAt, aQuoteInvoice, aQuoteRequest, aSentQuote, anEvidence } from '@/utils/test-bookings';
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

});

/** Part 3: the deposit to Completed, with what the later steps load (payment screen, invoice, evidence, review). */
const showAt = async (
  booking: CustomerBookingDetail,
  more: { payment?: PaymentScreen; invoice?: InvoiceView; evidence?: JobEvidence; review?: MyReviewState; refund?: RefundView } = {},
) => {
  server.use(
    mockApi.get('/bookings/{id}/refund', (more.refund ?? aRefund()) as never),
    mockApi.get('/bookings/{id}/payment', (more.payment ?? aDepositScreen()) as never),
    mockApi.get('/bookings/{id}/invoice', (more.invoice ?? aQuoteInvoice()) as never),
    mockApi.get('/bookings/{id}/evidence', (more.evidence ?? anEvidence({ note: 'Installed all 12 units and tested them.' })) as never),
    mockApi.get('/bookings/{id}/review', (more.review ?? aMyReviewState()) as never),
  );
  await show(booking);
};
const labels = () => footer().getAllByRole('button').map((b) => b.props.accessibilityLabel);
const money = messages.en.customer.quote.money;

describe('QuoteDetailScreen, 3 Deposit due (C06)', () => {
  it('pay the deposit by when, Step 3 of 7, the deposit card; Pay deposit opens the payment screen', async () => {
    await showAt(aQuoteAt('deposit_due'));

    expect(await screen.findByText('Pay the deposit by Sun 22 Nov, 18:00')).toBeOnTheScreen();
    expect(screen.getByText('Rp 15.750.000 to AC Teknik Jaya. If it isn’t paid by then, the booking is cancelled and your dates are freed.')).toBeOnTheScreen();
    expect(screen.getByText('Step 3 of 7')).toBeOnTheScreen();
    expect(within(screen.getByTestId('deposit-card')).getByText('Rp 15.750.000')).toBeOnTheScreen();
    expect(labels()).toEqual([copy.actions.payDeposit, 'Chat with AC Teknik Jaya', copy.actions.cancelBooking]);

    await fireEvent.press(footer().getByRole('button', { name: copy.actions.payDeposit }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/pay/[id]', params: { id: BOOKING } });
  });

  it('Cancel booking: nothing paid so no refund, asks why and sends it with the version', async () => {
    await showAt(aQuoteAt('deposit_due'));
    await fireEvent.press((await loadedFooter()).getByRole('button', { name: copy.actions.cancelBooking }));

    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText(copy.depositCancel.title)).toBeOnTheScreen();
    expect(sheet.getByText(copy.depositCancel.body)).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('radio', { name: messages.en.customer.bookingDetail.cancel.reasons.changed_plans }));
    await fireEvent.press(sheet.getByRole('button', { name: copy.depositCancel.confirm }));

    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([{ version: 4, reason: 'changed_plans' }]);
  });

  it('3b rejected: the reason and the deadline; Upload new proof opens the payment screen', async () => {
    const rejected = aPayment({ amount: 15_750_000, status: 'rejected', decidedAt: '2026-11-20T04:00:00.000Z', rejection: { reason: 'amount_mismatch', note: null } });
    await showAt(aQuoteAt('deposit_due'), { payment: aDepositScreen({ payments: [rejected] }) });

    expect(await screen.findByText(copy.banner.depositRejectedTitle)).toBeOnTheScreen();
    expect(screen.getByText('Reason: Amount does not match. Pay again by Sun 22 Nov, 18:00, or the booking is cancelled.')).toBeOnTheScreen();
    expect(labels()).toEqual([copy.actions.uploadProof, 'Chat with AC Teknik Jaya', copy.actions.cancelBooking]);
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.uploadProof }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/pay/[id]', params: { id: BOOKING } });
  });

  it('3 Deposit review: proof submitted, the payment sent, only Chat', async () => {
    const waiting = aPayment({ amount: 15_750_000, status: 'pending' });
    const b = aQuoteAt('deposit_due', { deposit: { amount: 15_750_000, balance: 36_750_000, dueBy: null, proofWaiting: true, paidAt: null } });
    await showAt(b, { payment: aDepositScreen({ dueBy: null, canPay: false, payments: [waiting] }) });

    expect(await screen.findByText(copy.banner.proofTitle)).toBeOnTheScreen();
    expect(screen.getByText('The provider is checking your transfer.')).toBeOnTheScreen();
    expect(await screen.findByText(messages.en.customer.bookingDetail.payment.title)).toBeOnTheScreen();
    expect(labels()).toEqual(['Chat with AC Teknik Jaya']);
  });
});

describe('QuoteDetailScreen, 4 Booked and 5 On progress (C06)', () => {
  it('deposit confirmed, the locked date, no one in charge yet, the money and the terms', async () => {
    await showAt(aQuoteAt('booked'));

    expect(await screen.findByText(copy.banner.bookedDepositTitle)).toBeOnTheScreen();
    expect(screen.getByText('Your date is locked for Sat 5 Dec.')).toBeOnTheScreen();
    expect(screen.getByText('Step 4 of 7')).toBeOnTheScreen();
    const pic = within(screen.getByTestId('pic-card'));
    expect(pic.getByText('The provider will assign someone to run your job before Sat 5 Dec. You will see their name here.')).toBeOnTheScreen();
    const pay = within(screen.getByTestId('money-card'));
    expect(pay.getByText(money.quoteTotal)).toBeOnTheScreen();
    expect(pay.getByText('Rp 52.500.000')).toBeOnTheScreen();
    expect(pay.getByText(money.depositPaid)).toBeOnTheScreen();
    expect(pay.getByText('Rp 15.750.000')).toBeOnTheScreen();
    expect(pay.getByText(money.balanceAfter)).toBeOnTheScreen();
    expect(pay.getByText('Rp 36.750.000')).toBeOnTheScreen();
    const terms = within(screen.getByTestId('booked-terms'));
    expect(terms.getByText('Refundable until 7 days before the start. No refund after that.')).toBeOnTheScreen();
    expect(terms.getByText(copy.bookedTerms.note)).toBeOnTheScreen();
    expect(labels()).toEqual(['Chat with AC Teknik Jaya', copy.actions.cancelOrChange]);
  });

  it('the person in charge once assigned', async () => {
    await showAt(aQuoteAt('booked', { operator: { name: 'Rizky Pratama' } }));
    const pic = within(await screen.findByTestId('pic-card'));
    expect(pic.getByText('Rizky Pratama')).toBeOnTheScreen();
    expect(pic.getByText(copy.pic.role)).toBeOnTheScreen();
  });

  it('Cancel or change: the provider decides under the quote’s terms; Ask in chat opens the thread', async () => {
    await showAt(aQuoteAt('booked'));
    await fireEvent.press((await loadedFooter()).getByRole('button', { name: copy.actions.cancelOrChange }));

    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText(copy.cancelOrChange.title)).toBeOnTheScreen();
    expect(
      sheet.getByText(
        'AC Teknik Jaya decides cancellations under the terms in your quote: “Refundable until 7 days before the start. No refund after that.” Ask them in chat. If they cancel, they set any refund of your Rp 15.750.000 deposit and send it to you.',
      ),
    ).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('button', { name: copy.cancelOrChange.chat }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
    expect(sent).toEqual([]);
  });

  it('booked without a deposit: Booking confirmed, no deposit line, and the customer can still cancel (nothing paid)', async () => {
    await showAt(aQuoteAt('booked', { deposit: null, quote: { ...aSentQuote().quote!, deposit: null } }));

    expect(await screen.findByText(copy.banner.bookedTitle)).toBeOnTheScreen();
    expect(within(screen.getByTestId('money-card')).queryByText(money.depositPaid)).toBeNull();
    expect(labels()).toEqual(['Chat with AC Teknik Jaya', copy.actions.cancelBooking]);
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.cancelBooking }));
    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText(copy.depositCancel.body)).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('radio', { name: messages.en.customer.bookingDetail.cancel.reasons.changed_plans }));
    await fireEvent.press(sheet.getByRole('button', { name: copy.depositCancel.confirm }));
    await waitFor(() => expect(sent).toEqual([{ version: 5, reason: 'changed_plans' }]));
  });

  it('booked without a deposit, within 2 hours of the first day: Cancel booking is off', async () => {
    // The clock is Fri 20 Nov 10:00 (Jakarta): starting at 11:00 is inside the 2 hours.
    await showAt(aQuoteAt('booked', { deposit: null, quote: { ...aSentQuote().quote!, deposit: null }, startsAt: '2026-11-20T04:00:00.000Z' }));
    expect((await loadedFooter()).getByRole('button', { name: copy.actions.cancelBooking })).toBeDisabled();
  });

  it('5 On progress: when the work started, who started it on the timeline, only Chat', async () => {
    await showAt(aQuoteAt('on_progress', { operator: { name: 'Rizky Pratama' } }));

    expect(await screen.findByText(copy.banner.onProgressTitle)).toBeOnTheScreen();
    expect(screen.getByText('The provider started it on Sat 5 Dec at 08:05.')).toBeOnTheScreen();
    expect(screen.getByTestId('money-card')).toBeOnTheScreen();
    expect(labels()).toEqual(['Chat with AC Teknik Jaya']);

    await fireEvent.press(screen.getByRole('button', { name: messages.en.customer.bookingDetail.viewTimeline }));
    expect(screen.getByText('20 Nov, 12:00 · Date locked.')).toBeOnTheScreen();
    expect(screen.getByText('5 Dec, 08:05 · Rizky Pratama started the work.')).toBeOnTheScreen();
  });
});

describe('QuoteDetailScreen, 6 Finished and 7 Completed (C06)', () => {
  it('balance due: the amount, evidence, the note, final invoice minus the deposit; Pay balance', async () => {
    await showAt(aQuoteAt('finished', { operator: { name: 'Rizky Pratama' } }), { payment: aPaymentScreen({ amount: 36_750_000, methods: ['bank_transfer', 'qris'] }) });

    expect(await screen.findByText(copy.banner.balanceDueTitle)).toBeOnTheScreen();
    expect(screen.getByText('Pay Rp 36.750.000 to complete your booking.')).toBeOnTheScreen();
    expect(await screen.findAllByTestId('evidence-photo')).toHaveLength(3);
    expect(screen.getByText('Installed all 12 units and tested them.')).toBeOnTheScreen();
    const pay = within(screen.getByTestId('money-card'));
    expect(pay.getByText(money.finalInvoice)).toBeOnTheScreen();
    expect(pay.getByText('Rp 52.500.000')).toBeOnTheScreen();
    expect(pay.getByText(money.balanceDue)).toBeOnTheScreen();
    expect(pay.getByText('Rp 36.750.000')).toBeOnTheScreen();
    expect(labels()).toEqual([copy.actions.payBalance, 'Chat with AC Teknik Jaya']);
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.payBalance }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/pay/[id]', params: { id: BOOKING } });
  });

  it('waiting for the final invoice: says so, nothing to pay yet', async () => {
    await showAt(aQuoteAt('finished'), { invoice: aQuoteInvoice({ status: 'draft', issuedAt: null }) });
    expect(await screen.findByText(copy.banner.finishedWaitingTitle)).toBeOnTheScreen();
    expect(screen.getByText('AC Teknik Jaya is preparing the final invoice.')).toBeOnTheScreen();
    expect(labels()).toEqual(['Chat with AC Teknik Jaya']);
  });

  it('6b balance review: proof submitted and the payment sent', async () => {
    const waiting = aPayment({ amount: 36_750_000, status: 'pending' });
    await showAt(aQuoteAt('finished'), { payment: aPaymentScreen({ amount: 36_750_000, canPay: false, payments: [waiting] }) });
    expect(await screen.findByText(copy.banner.proofTitle)).toBeOnTheScreen();
    // The payment card as well as the money card ("Payment" titles both).
    expect(screen.getByText(messages.en.customer.bookingDetail.payment.methods.bank_transfer)).toBeOnTheScreen();
    expect(labels()).toEqual(['Chat with AC Teknik Jaya']);
  });

  it('7 Completed: paid on, the receipt of deposit and balance; Leave a review opens the review', async () => {
    const paid = aPayment({ amount: 36_750_000, status: 'confirmed', decidedAt: '2026-12-06T12:00:00.000Z' });
    await showAt(aQuoteAt('completed'), { payment: aPaymentScreen({ amount: 36_750_000, canPay: false, payments: [paid] }) });

    expect(await screen.findByText(copy.banner.completedTitle)).toBeOnTheScreen();
    expect(await screen.findByText('Payment confirmed on Sun 6 Dec.')).toBeOnTheScreen();
    const receipt = within(screen.getByTestId('quote-receipt'));
    expect(receipt.getByText('Rp 15.750.000')).toBeOnTheScreen();
    expect(receipt.getByText('Rp 36.750.000')).toBeOnTheScreen();
    expect(receipt.getByText('Rp 52.500.000')).toBeOnTheScreen();
    expect(receipt.getByText(copy.receipt.paidOn)).toBeOnTheScreen();
    expect(await footer().findByRole('button', { name: copy.actions.review })).toBeOnTheScreen();
    expect(labels()).toEqual([copy.actions.review, 'Chat with AC Teknik Jaya']);
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.review }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/review/[id]', params: { id: BOOKING } });
  });

  it('7 nothing to pay: the invoice equalled the deposit, Balance Rp 0, Completed on; a written review shows instead of the button', async () => {
    await showAt(aQuoteAt('completed'), {
      invoice: aQuoteInvoice({ total: 15_750_000, subtotal: 15_750_000, balance: 0 }),
      payment: aPaymentScreen({ amount: 0, canPay: false, payments: [] }),
      review: aMyReviewState({ review: aMyReview() }),
    });

    expect(await screen.findByText('The final invoice was Rp 15.750.000, the same as your deposit, so there was nothing left to pay.')).toBeOnTheScreen();
    const receipt = within(screen.getByTestId('quote-receipt'));
    expect(receipt.getByText('Rp 0')).toBeOnTheScreen();
    expect(receipt.getByText(copy.receipt.completedOn)).toBeOnTheScreen();
    expect(await screen.findByText('Fast and tidy. Arrived on time.')).toBeOnTheScreen();
    expect(labels()).toEqual(['Chat with AC Teknik Jaya']);
  });
});

describe('QuoteDetailScreen, cancelled after the deposit: the refund (C06 9c-9f)', () => {
  const byProvider = { kind: 'by_provider' as const, at: '2026-11-25T03:00:00.000Z', by: { kind: 'member' as const, name: 'Budi', role: 'admin' as const }, reasonCode: null, reason: 'Customer asked to cancel', photoMediaId: null };
  const refund = copy.refund;

  it('9c refund pending: a full refund by when, stopped at step 4, the refund and the terms; only Chat', async () => {
    await showAt(aCancelledQuote(byProvider));

    expect(await screen.findByText(copy.banner.refundPendingTitle)).toBeOnTheScreen();
    expect(screen.getByText('Cancelled at your request. Under the terms you get a full refund of Rp 15.750.000. The provider sends it by Sat 28 Nov.')).toBeOnTheScreen();
    expect(screen.getByText('Stopped at step 4')).toBeOnTheScreen();
    const card = within(screen.getByTestId('refund-card'));
    expect(card.getByText(refund.amount)).toBeOnTheScreen();
    expect(card.getByText('Rp 15.750.000')).toBeOnTheScreen();
    expect(card.queryByText(refund.depositPaid)).toBeNull();
    expect(card.getByText(refund.youAsked)).toBeOnTheScreen();
    expect(card.getByText('Wed 25 Nov')).toBeOnTheScreen();
    const terms = within(screen.getByTestId('booked-terms'));
    expect(terms.getByText('Refundable until 7 days before the start. No refund after that.')).toBeOnTheScreen();
    expect(terms.getByText(copy.bookedTerms.from)).toBeOnTheScreen();
    expect(labels()).toEqual(['Chat with AC Teknik Jaya']);
  });

  it('9e partial refund: what is refunded of the deposit', async () => {
    await showAt(aCancelledQuote(byProvider), { refund: aRefund({ amount: 7_875_000 }) });

    expect(await screen.findByText(copy.banner.partialTitle)).toBeOnTheScreen();
    expect(screen.getByText('Cancelled at your request. Under the terms the provider refunds Rp 7.875.000 of your deposit by Sat 28 Nov.')).toBeOnTheScreen();
    const card = within(screen.getByTestId('refund-card'));
    expect(card.getByText(refund.depositPaid)).toBeOnTheScreen();
    expect(card.getByText('Rp 15.750.000')).toBeOnTheScreen();
    expect(card.getByText('Rp 7.875.000')).toBeOnTheScreen();
  });

  it('9f no refund: the deposit is kept under the terms', async () => {
    await showAt(aCancelledQuote(byProvider), { refund: aRefund({ status: 'none', amount: 0, dueBy: null }) });

    expect(await screen.findByText(copy.banner.noRefundTitle)).toBeOnTheScreen();
    expect(screen.getByText('Cancelled at your request. Under the terms your Rp 15.750.000 deposit is not refunded.')).toBeOnTheScreen();
    expect(within(screen.getByTestId('refund-card')).getByText('Rp 0')).toBeOnTheScreen();
  });

  it('9d refunded: when it was sent, the transfer proof; Download proof opens it', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const proof = { id: '0190a000-0000-7000-8000-0000000000f9', status: 'ready' as const, url: 'https://cdn.example.com/refund.jpg', thumbnailUrl: null, urlExpiresAt: null };
    await showAt(aCancelledQuote(byProvider), { refund: aRefund({ status: 'refunded', dueBy: null, proof, refundedAt: '2026-11-26T05:00:00.000Z' }) });

    expect(await screen.findByText(copy.banner.refundedTitle)).toBeOnTheScreen();
    expect(screen.getByText('Rp 15.750.000 was transferred on Thu 26 Nov.')).toBeOnTheScreen();
    const card = within(screen.getByTestId('refund-proof'));
    expect(card.getByText(refund.sentOn)).toBeOnTheScreen();
    expect(card.getByText('Thu 26 Nov')).toBeOnTheScreen();
    expect(card.getByTestId('refund-proof-image')).toHaveProp('cachePolicy', 'none');
    expect(screen.queryByTestId('refund-card')).toBeNull();
    expect(labels()).toEqual([copy.actions.downloadProof, 'Chat with AC Teknik Jaya']);
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.downloadProof }));
    expect(open).toHaveBeenCalledWith('https://cdn.example.com/refund.jpg');
    open.mockRestore();
  });

  it('the provider asked to cancel: their words and a full refund', async () => {
    await showAt(aCancelledQuote({ ...byProvider, reason: 'Our team is unavailable that week' }), {
      refund: aRefund({ askedBy: 'provider', reason: 'Our team is unavailable that week' }),
    });

    expect(await screen.findByText('AC Teknik Jaya cancelled: “Our team is unavailable that week” You get a full refund of Rp 15.750.000. They send it by Sat 28 Nov.')).toBeOnTheScreen();
    expect(within(screen.getByTestId('refund-card')).getByText('Our team is unavailable that week')).toBeOnTheScreen();
  });
});

describe('QuoteDetailScreen, the other cancellations (C06 9g, 9h; no frame for the rest)', () => {
  const system = { kind: 'system' as const, name: null, role: null };
  const at = '2026-11-22T11:00:00.000Z';

  it('the deposit wasn’t paid in time: says so; Request a new quote', async () => {
    await showAt(aCancelledQuote({ kind: 'auto_cancelled', at, by: system, reasonCode: null, reason: null, photoMediaId: null }, 'deposit_due'));

    expect(await screen.findByText(copy.banner.depositExpiredTitle)).toBeOnTheScreen();
    expect(screen.getByText('The deposit wasn’t paid by Sun 22 Nov, 18:00, so the booking was cancelled and your dates were freed. You weren’t charged.')).toBeOnTheScreen();
    expect(screen.queryByTestId('refund-card')).toBeNull();
    expect(labels()).toEqual([copy.actions.requestNew, 'Chat with AC Teknik Jaya']);
  });

  it('the customer cancelled: their reason; Request a new quote', async () => {
    await showAt(aCancelledQuote({ kind: 'by_customer', at, by: { kind: 'customer', name: 'Dina', role: null }, reasonCode: 'changed_plans', reason: null, photoMediaId: null }, 'deposit_due'));

    expect(await screen.findByText(messages.en.customer.bookingDetail.banner.cancelled.by_customer.title)).toBeOnTheScreen();
    expect(screen.getByText(`Your reason: ${messages.en.customer.bookingDetail.cancel.reasons.changed_plans}. You weren’t charged.`)).toBeOnTheScreen();
    expect(labels()).toEqual([copy.actions.requestNew, 'Chat with AC Teknik Jaya']);
  });

  it('the provider cancelled before any deposit: their reason; Try another provider', async () => {
    await showAt(aCancelledQuote({ kind: 'by_provider', at, by: { kind: 'member', name: 'Budi', role: 'admin' }, reasonCode: null, reason: 'Fully booked that week', photoMediaId: null }, 'deposit_due'));

    expect(await screen.findByText('Cancelled by AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText('Their reason: “Fully booked that week” You weren’t charged.')).toBeOnTheScreen();
    expect(labels()).toEqual([copy.actions.tryAnother]);
  });

  it('9h the provider is unavailable (suspended): Try another provider', async () => {
    await showAt(aCancelledQuote({ kind: 'provider_suspended', at, by: system, reasonCode: null, reason: null, photoMediaId: null }, 'deposit_due'));

    expect(await screen.findByText('AC Teknik Jaya can’t take SRN-2611-0610 right now, so it was cancelled. Try another provider.')).toBeOnTheScreen();
    expect(labels()).toEqual([copy.actions.tryAnother]);
  });

  it('9g the customer’s account is suspended: cancelled by Sernus, Try another provider is off', async () => {
    await showAt(aCancelledQuote({ kind: 'customer_banned', at, by: system, reasonCode: null, reason: null, photoMediaId: null }, 'deposit_due'));

    expect(await screen.findByText(messages.en.customer.bookingDetail.banner.cancelled.customer_banned.title)).toBeOnTheScreen();
    expect(footer().getByRole('button', { name: copy.actions.tryAnother })).toBeDisabled();
  });
});
