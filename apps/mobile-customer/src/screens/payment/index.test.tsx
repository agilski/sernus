import { apiError, mockApi } from '@sernus/api-mocks';
import type { CustomerBookingDetail, PaymentScreen } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { onlineManager } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Asset } from 'expo-media-library';
import { http, HttpResponse } from 'msw';

import { tokens } from '@/utils/session';
import { BOOKING, aBookingDetail, aDepositScreen, aMedia, aPaymentScreen, aQuoteAt } from '@/utils/test-bookings';
import { aCategory, aProfile } from '@/utils/test-catalog';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { PaymentScreenView } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
// Files deleted on the phone, by uri.
const mockDeleted: string[] = [];
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache/' },
  File: Object.assign(
    jest.fn().mockImplementation((dirOrUri: string, name?: string) => {
      const uri = name ? `file:///cache/${name}` : dirOrUri;
      return { uri, delete: () => mockDeleted.push(uri) };
    }),
    { downloadFileAsync: jest.fn(async (_url: string, to: { uri: string }) => ({ uri: to.uri, delete: jest.fn() })) },
  ),
}));
jest.mock('expo-media-library', () => ({ requestPermissionsAsync: jest.fn(async () => ({ granted: true })), Asset: { create: jest.fn(async () => ({})) } }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockKey}` }));

const copy = messages.en.customer.payment;
const MEDIA = '0190a000-0000-7000-8000-0000000000e1';
const STORAGE = 'https://storage.example.test/upload';

let sent: { body: unknown; key: string | null }[] = [];

const show = async (payment: PaymentScreen = aPaymentScreen(), answer?: () => Response, booking: CustomerBookingDetail = aBookingDetail({ status: 'finished', step: 5 })) => {
  server.use(
    mockApi.get('/bookings/{id}/payment', payment),
    mockApi.get('/bookings/{id}', booking),
    mockApi.get('/providers/{id}', aProfile()),
    mockApi.get('/categories', [aCategory()]),
    mockApi.post('/media/uploads', { mediaId: MEDIA, url: STORAGE, fields: {}, expiresAt: '2026-11-14T08:00:00.000Z' }),
    http.post(STORAGE, () => new HttpResponse(null, { status: 204 })),
    mockApi.post('/media/{id}/confirm', aMedia({ purpose: 'payment_proof', status: 'ready' })),
    mockApi.post('/bookings/{id}/payments', async ({ request, body }) => {
      sent.push({ body: await body(), key: request.headers.get('Idempotency-Key') });
      return (answer ? answer() : aPaymentScreen({ canPay: false })) as never;
    }),
  );
  await render(<PaymentScreenView id={BOOKING} />, { wrapper: createTestWrapper() });
};

const pick = (asset: Partial<DocumentPicker.DocumentPickerAsset> = {}) =>
  jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({
    canceled: false,
    assets: [{ uri: 'file:///picked/transfer-proof.jpg', name: 'transfer-proof.jpg', mimeType: 'image/jpeg', size: 1_150_000, lastModified: 0, ...asset }],
  } as DocumentPicker.DocumentPickerResult);

beforeEach(async () => {
  sent = [];
  mockDeleted.length = 0;
  onlineManager.setOnline(true);
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => {
  onlineManager.setOnline(true);
  return tokens.clear();
});

const PICKED = 'file:///picked/transfer-proof.jpg';
const uploadButton = () => screen.findByRole('button', { name: `${copy.proof.upload.bank_transfer}, ${copy.proof.hint}` });

describe('PaymentScreenView: no copy of the receipt stays on the phone', () => {
  it('deletes a refused file at once', async () => {
    await show();
    pick({ size: 11 * 1024 * 1024 });
    fireEvent.press(await uploadButton());
    await screen.findByText(copy.errors.tooBig);
    expect(mockDeleted).toEqual([PICKED]);
  });

  it('deletes the proof when removed', async () => {
    await show();
    pick();
    fireEvent.press(await uploadButton());
    await screen.findByText('1.1 MB · uploaded');
    fireEvent.press(screen.getByRole('button', { name: copy.proof.remove }));
    await waitFor(() => expect(mockDeleted).toEqual([PICKED]));
  });

  it('deletes the proof once the payment is sent', async () => {
    await show();
    pick();
    fireEvent.press(await uploadButton());
    await screen.findByText('1.1 MB · uploaded');
    fireEvent.press(screen.getByRole('button', { name: copy.submit }));
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(mockDeleted).toContain(PICKED);
  });

  it('deletes a proof left behind when the screen closes', async () => {
    await show();
    pick();
    fireEvent.press(await uploadButton());
    await screen.findByText('1.1 MB · uploaded');
    await screen.unmount();
    expect(mockDeleted).toEqual([PICKED]);
  });
});

describe('PaymentScreenView: sends only what the customer confirmed', () => {
  it('a proof waiting offline is dropped from the queue when the method changes: no cash is declared on reconnect', async () => {
    await show();
    await screen.findByText(copy.amount.bank_transfer);
    onlineManager.setOnline(false);
    pick();
    fireEvent.press(await uploadButton());
    await screen.findByText(copy.offline.chip);

    fireEvent.press(screen.getByText(copy.methods.cash.title));
    await screen.findByText(copy.amount.cash);
    onlineManager.setOnline(true);
    await screen.findByRole('button', { name: copy.paidCash });
    await new Promise((r) => setTimeout(r, 50));
    expect(sent).toEqual([]);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('while sending: Remove and the methods are locked', async () => {
    let release = () => {};
    await show();
    // After show()'s handlers, so the slow storage wins.
    server.use(http.post(STORAGE, () => new Promise<Response>((resolve) => (release = () => resolve(new HttpResponse(null, { status: 204 }))))));
    pick();
    fireEvent.press(await uploadButton());
    await screen.findByText('1.1 MB · uploading…');

    fireEvent.press(screen.getByRole('button', { name: copy.submit }));
    await waitFor(() => expect(screen.getByRole('button', { name: copy.proof.remove })).toBeDisabled());
    expect(screen.getByRole('radio', { name: `${copy.methods.qris.title}, ${copy.methods.qris.hint}` })).toBeDisabled();
    release();
    await waitFor(() => expect(router.back).toHaveBeenCalled());
  });

  it('keeps the receipt thumbnail out of the image disk cache', async () => {
    await show();
    pick();
    fireEvent.press(await uploadButton());
    expect(await screen.findByTestId('proof-thumbnail')).toHaveProp('cachePolicy', 'none');
  });
});

describe('PaymentScreenView, a quote’s deposit and balance (C06 Quote Payment)', () => {
  it('the deposit: Pay deposit, transfer or QRIS', async () => {
    await show(aDepositScreen(), undefined, aQuoteAt('deposit_due'));
    expect(await screen.findAllByText(copy.titleDeposit)).not.toHaveLength(0);
    expect(screen.getByText('Rp 15.750.000')).toBeOnTheScreen();
    expect(screen.getByText(copy.paidDirect)).toBeOnTheScreen();
    expect(screen.queryByText(copy.methods.cash.title)).toBeNull();
  });

  it('the balance after the deposit: Pay balance, the remaining balance', async () => {
    await show(aPaymentScreen({ amount: 36_750_000, methods: ['bank_transfer', 'qris'] }), undefined, aQuoteAt('finished'));
    expect(await screen.findByText(copy.paidDirectBalance)).toBeOnTheScreen();
    expect(screen.getAllByText(copy.titleBalance)).not.toHaveLength(0);
  });
});

describe('PaymentScreenView (C03 Payment)', () => {
  it('bank transfer first: the amount, the three methods and where to transfer', async () => {
    await show();

    expect(await screen.findByText(copy.amount.bank_transfer)).toBeOnTheScreen();
    expect(screen.getByText('Rp 250.000')).toBeOnTheScreen();
    expect(screen.getByText(copy.paidDirect)).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: `${copy.methods.bank_transfer.title}, ${copy.methods.bank_transfer.hint}` })).toBeChecked();
    expect(screen.getByText(copy.methods.qris.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.methods.cash.title)).toBeOnTheScreen();
    expect(screen.getByText('BCA')).toBeOnTheScreen();
    expect(screen.getByText('1234 5678 90')).toBeOnTheScreen();
    expect(screen.getByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText(copy.proof.hint)).toBeOnTheScreen();
  });

  it('copies the account number without spaces', async () => {
    await show();

    fireEvent.press(await screen.findByRole('button', { name: copy.transfer.copy }));
    await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledWith('1234567890'));
    expect(await screen.findByText(copy.transfer.copied)).toBeOnTheScreen();
  });

  it('offers only the methods the business takes', async () => {
    await show(aPaymentScreen({ methods: ['qris'], bank: null }));

    expect(await screen.findByText(copy.scan.title)).toBeOnTheScreen();
    expect(screen.queryByText(copy.methods.bank_transfer.title)).toBeNull();
    expect(screen.queryByText(copy.methods.cash.title)).toBeNull();
  });

  it('uploads the receipt, then submits it with the transfer; back to the booking', async () => {
    await show();
    pick();

    fireEvent.press(await screen.findByRole('button', { name: `${copy.proof.upload.bank_transfer}, ${copy.proof.hint}` }));
    expect(await screen.findByText('transfer-proof.jpg')).toBeOnTheScreen();
    expect(await screen.findByText('1.1 MB · uploaded')).toBeOnTheScreen();

    fireEvent.press(screen.getByRole('button', { name: copy.submit }));
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([{ body: { method: 'bank_transfer', proofMediaId: MEDIA }, key: expect.stringMatching(/^key-/) }]);
  });

  it('asks for the proof before submitting', async () => {
    await show();

    fireEvent.press(await screen.findByRole('button', { name: copy.submit }));
    expect(await screen.findByText(copy.errors.proofRequired)).toBeOnTheScreen();
    expect(sent).toEqual([]);
  });

  it('refuses a file over 10 MB or of another kind, before uploading', async () => {
    await show();
    pick({ size: 11 * 1024 * 1024 });
    fireEvent.press(await screen.findByRole('button', { name: `${copy.proof.upload.bank_transfer}, ${copy.proof.hint}` }));
    expect(await screen.findByText(copy.errors.tooBig)).toBeOnTheScreen();

    pick({ name: 'proof.heic', mimeType: 'image/heic' });
    fireEvent.press(screen.getByRole('button', { name: `${copy.proof.upload.bank_transfer}, ${copy.proof.hint}` }));
    expect(await screen.findByText(copy.errors.wrongType)).toBeOnTheScreen();
  });

  it('Remove takes the proof away', async () => {
    await show();
    pick();
    fireEvent.press(await screen.findByRole('button', { name: `${copy.proof.upload.bank_transfer}, ${copy.proof.hint}` }));
    await screen.findByText('1.1 MB · uploaded');

    fireEvent.press(screen.getByRole('button', { name: copy.proof.remove }));
    await waitFor(() => expect(screen.queryByText('transfer-proof.jpg')).toBeNull());
    expect(screen.getByRole('button', { name: `${copy.proof.upload.bank_transfer}, ${copy.proof.hint}` })).toBeOnTheScreen();
  });

  it('QRIS: the code, Save QR code to the photos, and a screenshot as proof', async () => {
    await show();

    fireEvent.press(await screen.findByText(copy.methods.qris.title));
    expect(await screen.findByText(copy.amount.qris)).toBeOnTheScreen();
    expect(screen.getByLabelText('QR code of AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText(copy.proof.upload.qris)).toBeOnTheScreen();

    fireEvent.press(screen.getByRole('button', { name: copy.scan.save }));
    expect(await screen.findByText(copy.scan.saved)).toBeOnTheScreen();
    expect(File.downloadFileAsync).toHaveBeenCalledWith('https://cdn.example.com/qris.png', expect.anything());
    expect(Asset.create).toHaveBeenCalled();
  });

  it('cash: hand it to the technician, then I paid in cash', async () => {
    await show();

    fireEvent.press(await screen.findByText(copy.methods.cash.title));
    expect(await screen.findByText(copy.amount.cash)).toBeOnTheScreen();
    expect(screen.getByText('Hand the cash to Rudi Alamsyah, your technician. Tap I paid in cash once you hand it over. Rudi Alamsyah then confirms receiving it.')).toBeOnTheScreen();

    fireEvent.press(screen.getByRole('button', { name: copy.paidCash }));
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([{ body: { method: 'cash' }, key: expect.stringMatching(/^key-/) }]);
  });

  it('says why when the payment is refused', async () => {
    await show(aPaymentScreen(), () => apiError(422, 'PAYMENT_OPEN'));

    fireEvent.press(await screen.findByText(copy.methods.cash.title));
    fireEvent.press(await screen.findByRole('button', { name: copy.paidCash }));
    expect(await screen.findByText(copy.errors.paymentOpen)).toBeOnTheScreen();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('offline: the proof waits, then uploads and submits when the connection is back', async () => {
    await show();
    await screen.findByText(copy.amount.bank_transfer);
    onlineManager.setOnline(false);
    pick();

    fireEvent.press(await screen.findByRole('button', { name: `${copy.proof.upload.bank_transfer}, ${copy.proof.hint}` }));
    expect(await screen.findByText(copy.offline.bar)).toBeOnTheScreen();
    expect(screen.getByText(copy.offline.chip)).toBeOnTheScreen();
    expect(screen.getByText(copy.offline.note)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.offline.waiting })).toBeDisabled();
    expect(sent).toEqual([]);

    onlineManager.setOnline(true);
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([{ body: { method: 'bank_transfer', proofMediaId: MEDIA }, key: expect.stringMatching(/^key-/) }]);
  });
});
