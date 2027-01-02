import { apiError, mockApi } from '@sernus/api-mocks';
import type { CustomerBookingDetail, PublicProviderProfile } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { formatRupiah } from '@sernus/ui-tokens';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import { http, HttpResponse } from 'msw';

import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { BOOKING, aCreatedBooking, aMedia, aQuoteRequest } from '@/utils/test-bookings';
import { PROVIDER, aCategory, aProfile, aQuoteService } from '@/utils/test-catalog';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { EditRequestScreen, RequestQuoteScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
// Sat 14 Nov 2026, 10:00 in Jakarta.
jest.mock('@/hooks/use-now', () => ({ useNow: () => Date.parse('2026-11-14T03:00:00.000Z') }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
const mockDeleted: string[] = [];
jest.mock('expo-file-system', () => ({ File: jest.fn().mockImplementation((uri: string) => ({ uri, delete: () => mockDeleted.push(uri) })) }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockKey}` }));

const copy = messages.en.customer.quote.request;
const SETUP = aQuoteService();
const UNITS = aCategory({ briefFields: [{ key: 'units', type: 'number', label: { en: 'AC units' }, required: true, min: 1 }] });
const home = anAddress();
const MEDIA = '0190a000-0000-7000-8000-0000000000e1';
const STORAGE = 'https://storage.example.test/upload';
const QUOTE = '0190a000-0000-7000-8000-0000000000d9';

let sent: { method: string; body: unknown; key: string | null }[] = [];

const handlers = (answer?: () => Response, profile: PublicProviderProfile = aProfile({ services: [SETUP] })) => [
  mockApi.get('/providers/{id}', profile),
  mockApi.get('/categories', [UNITS]),
  mockApi.get('/user/addresses', [home]),
  mockApi.post('/media/uploads', { mediaId: MEDIA, url: STORAGE, fields: {}, expiresAt: '2026-11-14T08:00:00.000Z' }),
  http.post(STORAGE, () => new HttpResponse(null, { status: 204 })),
  mockApi.post('/media/{id}/confirm', aMedia({ purpose: 'brief_file', status: 'ready' })),
  mockApi.post('/quote-requests', async ({ request, body }) => {
    sent.push({ method: 'POST', body: await body(), key: request.headers.get('Idempotency-Key') });
    return (answer ? answer() : aCreatedBooking({ id: QUOTE, type: 'quote', status: 'quote_requested' })) as never;
  }),
];

const request = async ({ serviceId = SETUP.id as string | null, answer }: { serviceId?: string | null; answer?: () => Response } = {}) => {
  server.use(...handlers(answer));
  await render(<RequestQuoteScreen providerId={PROVIDER} serviceId={serviceId ?? undefined} />, { wrapper: createTestWrapper() });
};

const pickDate = async (label: string) => {
  await fireEvent.press(await screen.findByRole('button', { name: copy.startDate }));
  const sheet = within(await screen.findByTestId('bottom-sheet'));
  await fireEvent.press(sheet.getByRole('button', { name: label }));
};

beforeEach(async () => {
  sent = [];
  mockDeleted.length = 0;
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => tokens.clear());

describe('RequestQuoteScreen (C06 Quote Request / Form)', () => {
  it('a named quote service: its name, starting price and notice; the project is the service', async () => {
    await request();

    expect(await screen.findByText(copy.title)).toBeOnTheScreen();
    expect(await screen.findAllByText('New building AC setup')).toHaveLength(2);
    expect(screen.getByText('From Rp 5.000.000 · 7 days’ notice')).toBeOnTheScreen();
    expect(screen.getByText('AC units')).toBeOnTheScreen();
    expect(screen.getByText(copy.footer)).toBeOnTheScreen();
  });

  it('the start date sheet: dates before the notice are grey, and it says the earliest', async () => {
    await request();
    await fireEvent.press(await screen.findByRole('button', { name: copy.startDate }));

    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText('Start more than 6 hours from now (and 7 days’ notice for this service), up to 180 days ahead. Earliest: 21 Nov.')).toBeOnTheScreen();
    expect(sheet.getByRole('button', { name: 'Fri, 20 Nov 2026' })).toBeDisabled();
    expect(sheet.getByRole('button', { name: 'Sat, 21 Nov 2026' })).toBeEnabled();
  });

  it('a named service’s Project name is locked: Set by the service, no asterisk', async () => {
    await request();
    const project = await screen.findByTestId('project-locked');
    expect(within(project).getByText('New building AC setup')).toBeOnTheScreen();
    expect(screen.getByText(copy.setByService)).toBeOnTheScreen();
    expect(screen.queryByLabelText(copy.projectName)).toBeNull();
  });

  it('editing a formatted amount keeps only its digits', async () => {
    await request();
    const from = await screen.findByLabelText(copy.budgetFrom);
    await fireEvent.changeText(from, 'Rp 40.000.0001');
    expect(screen.getByLabelText(copy.budgetFrom)).toHaveProp('value', formatRupiah(400_000_001));
  });

  it('says what is missing instead of sending', async () => {
    await request();
    await fireEvent.press(await screen.findByRole('button', { name: copy.send }));

    expect(await screen.findByText(copy.errors.startDate)).toBeOnTheScreen();
    expect(screen.getByText(copy.errors.required)).toBeOnTheScreen();
    expect(sent).toEqual([]);
  });

  it('sends the brief with a key, then opens the request', async () => {
    await request();
    await pickDate('Sat, 21 Nov 2026');
    expect(await screen.findByText('Sat, 21 Nov 2026')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.moreDays }));
    expect(screen.getByText('2 days')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('AC units'), '12');
    await fireEvent.changeText(screen.getByLabelText(copy.budgetFrom), '40000000');
    await fireEvent.changeText(screen.getByLabelText(copy.budgetUpTo), '60000000');
    // Full amounts as the customer types (C06 Request a Quote as built, 2 Jan 2027).
    expect(screen.getByLabelText(copy.budgetFrom)).toHaveProp('value', formatRupiah(40_000_000));
    expect(screen.getByLabelText(copy.budgetUpTo)).toHaveProp('value', formatRupiah(60_000_000));
    await fireEvent.changeText(screen.getByLabelText(copy.notesLabel), '  New 3-floor office  ');
    await fireEvent.press(screen.getByRole('button', { name: copy.send }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/quote/[id]', params: { id: QUOTE } }));
    expect(sent).toEqual([
      {
        method: 'POST',
        key: expect.stringMatching(/^key-/),
        body: {
          providerId: PROVIDER,
          serviceId: SETUP.id,
          startDate: '2026-11-21',
          days: 2,
          address: { savedAddressId: home.id },
          budget: { min: 40_000_000, max: 60_000_000 },
          notes: 'New 3-floor office',
          answers: { units: 12 },
          fileIds: [],
        },
      },
    ]);
  });

  it('a custom request: names the project, no service', async () => {
    await request({ serviceId: null });

    expect(await screen.findByText(copy.customTitle)).toBeOnTheScreen();
    expect(await screen.findByText(copy.custom)).toBeOnTheScreen();
    expect(screen.getByText('AC Teknik Jaya · for anything not on their list')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.send }));
    expect(await screen.findByText(copy.errors.projectName)).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText(copy.projectName), 'Office AC overhaul');
    await pickDate('Mon, 16 Nov 2026');
    await fireEvent.changeText(screen.getByLabelText('AC units'), '4');
    await fireEvent.press(screen.getByRole('button', { name: copy.send }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({ projectName: 'Office AC overhaul', startDate: '2026-11-16', days: 1, budget: null, notes: null });
    expect(sent[0]!.body).not.toHaveProperty('serviceId');
  });

  it('a file is uploaded as soon as it is picked, sent with the request, and the picker’s copy deleted', async () => {
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///picked/plan.pdf', name: 'plan.pdf', mimeType: 'application/pdf', size: 2_200_000, lastModified: 0 }],
    } as DocumentPicker.DocumentPickerResult);
    await request();
    await fireEvent.press(await screen.findByRole('button', { name: copy.addFiles }));

    expect(await screen.findByText('plan.pdf')).toBeOnTheScreen();
    expect(await screen.findByText('2.1 MB')).toBeOnTheScreen();
    expect(mockDeleted).toEqual(['file:///picked/plan.pdf']);

    await pickDate('Sat, 21 Nov 2026');
    await fireEvent.changeText(screen.getByLabelText('AC units'), '12');
    await fireEvent.press(screen.getByRole('button', { name: copy.send }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({ fileIds: [MEDIA] });
  });

  it('a file over 10 MB is refused and its copy deleted', async () => {
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///picked/big.jpg', name: 'big.jpg', mimeType: 'image/jpeg', size: 11 * 1024 * 1024, lastModified: 0 }],
    } as DocumentPicker.DocumentPickerResult);
    await request();
    await fireEvent.press(await screen.findByRole('button', { name: copy.addFiles }));

    expect(await screen.findByText(copy.errors.tooBig)).toBeOnTheScreen();
    expect(mockDeleted).toEqual(['file:///picked/big.jpg']);
  });

  it('says why the API refused', async () => {
    await request({ answer: () => apiError(422, 'QUOTE_DATE_NOT_OFFERED') });
    await pickDate('Sat, 21 Nov 2026');
    await fireEvent.changeText(screen.getByLabelText('AC units'), '12');
    await fireEvent.press(screen.getByRole('button', { name: copy.send }));

    expect(await screen.findByText(copy.errors.dateNotOffered)).toBeOnTheScreen();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe('EditRequestScreen (C06 Form – Edit brief)', () => {
  const edit = async (booking: CustomerBookingDetail = aQuoteRequest(), answer?: () => Response) => {
    server.use(
      ...handlers(),
      mockApi.get('/bookings/{id}', booking),
      mockApi.put('/bookings/{id}/brief', async ({ body }) => {
        sent.push({ method: 'PUT', body: await body(), key: null });
        return (answer ? answer() : aCreatedBooking()) as never;
      }),
    );
    await render(<EditRequestScreen id={BOOKING} />, { wrapper: createTestWrapper() });
  };

  it('opens with the request as sent, the note about quotes, and saves the changes', async () => {
    await edit();

    expect(await screen.findByText(copy.editTitle)).toBeOnTheScreen();
    expect(await screen.findByText('You can change this request until AC Teknik Jaya sends a quote. After that, ask for changes in the chat.')).toBeOnTheScreen();
    expect(screen.getByText('Sat, 5 Dec 2026')).toBeOnTheScreen();
    expect(screen.getByText('2 days')).toBeOnTheScreen();
    expect(screen.getByLabelText('AC units')).toHaveProp('value', '12');
    expect(screen.getByText('New dates give AC Teknik Jaya a new deadline.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: copy.fewerDays }));
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));

    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([
      {
        method: 'PUT',
        key: null,
        body: {
          version: 1,
          startDate: '2026-12-05',
          days: 1,
          address: { address: 'Jl. Melati No. 5, Bekasi Selatan, Bekasi', lat: -6.2383, lng: 106.9756 },
          budget: { min: 40_000_000, max: 60_000_000 },
          notes: 'New 3-floor office, split units',
          answers: { units: 12 },
          fileIds: [],
        },
      },
    ]);
  });

  it('a quote came in meanwhile: says to ask in the chat', async () => {
    await edit(aQuoteRequest(), () => apiError(422, 'BRIEF_LOCKED'));
    await fireEvent.press(await screen.findByRole('button', { name: copy.save }));

    expect(await screen.findByText('AC Teknik Jaya has already sent a quote, so the request can’t change. Ask for changes in the chat.')).toBeOnTheScreen();
  });
});
