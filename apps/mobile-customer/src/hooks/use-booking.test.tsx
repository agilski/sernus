import { apiError, mockApi } from '@sernus/api-mocks';
import type { CreateBookingRequest } from '@sernus/contracts';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';

import { tokens } from '@/utils/session';
import { aCreatedBooking, aMedia } from '@/utils/test-bookings';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useBookingAvailability, useCancelBooking, useCreateBooking, useRescheduleBooking, useTechnicianDidntCome, useUploadBookingPhoto } from './use-booking';

const PROVIDER = '0190a000-0000-7000-8000-0000000000b1';
const MEDIA = '0190a000-0000-7000-8000-0000000000e1';
const STORAGE = 'https://storage.example.test/upload';

const body: CreateBookingRequest = {
  services: [{ serviceId: '0190a000-0000-7000-8000-0000000000f1', quantity: 1 }],
  start: '2026-11-14T03:30:00.000Z',
  address: { savedAddressId: '0190a000-0000-7000-8000-0000000000a9' },
};

afterEach(() => tokens.clear());

describe('useBookingAvailability', () => {
  it('asks for the whole 30 days for the visit’s hours', async () => {
    const asked = jest.fn();
    server.use(
      mockApi.get('/providers/{id}/availability', ({ query }) => {
        asked(query.get('days'), query.get('hours'));
        return { timeZone: 'Asia/Jakarta', days: [] };
      }),
    );

    const { result } = await renderHook(() => useBookingAvailability(PROVIDER, 3), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.data?.timeZone).toBe('Asia/Jakarta'));
    expect(asked).toHaveBeenCalledWith('30', '3');
  });

  it('asks for 1-hour starts for a full-day visit, which only needs the day', async () => {
    const asked = jest.fn();
    server.use(
      mockApi.get('/providers/{id}/availability', ({ query }) => {
        asked(query.get('hours'));
        return { timeZone: 'Asia/Jakarta', days: [] };
      }),
    );

    const { result } = await renderHook(() => useBookingAvailability(PROVIDER, null), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(asked).toHaveBeenCalledWith('1');
  });
});

describe('useCreateBooking', () => {
  it('sends the booking with the key it was given, so a retry can’t book twice', async () => {
    const sent = jest.fn();
    server.use(
      mockApi.post('/bookings', async ({ body: read, request }) => {
        sent(await read(), request.headers.get('Idempotency-Key'));
        return aCreatedBooking();
      }),
    );

    const { result } = await renderHook(() => useCreateBooking(), { wrapper: createTestWrapper() });
    await act(() => result.current.mutateAsync({ body, key: 'key-1', providerName: 'AC Teknik Jaya' }));

    expect(sent).toHaveBeenCalledWith(body, 'key-1');
  });

  it('fails with the API’s refusal', async () => {
    server.use(mockApi.post('/bookings', () => apiError(422, 'SLOT_TAKEN')));

    const { result } = await renderHook(() => useCreateBooking(), { wrapper: createTestWrapper() });
    await act(async () => {
      await result.current.mutateAsync({ body, key: 'key-2', providerName: 'AC Teknik Jaya' }).catch(() => undefined);
    });

    await waitFor(() => expect(result.current.error).toMatchObject({ code: 'SLOT_TAKEN' }));
  });
});

describe('useUploadBookingPhoto', () => {
  const photo = { uri: 'file:///photo.jpg', mimeType: 'image/jpeg', fileSize: 120_000 };

  it('asks for an upload, sends the file to the storage, confirms it and waits until it’s ready', async () => {
    const steps: string[] = [];
    let views = 0;
    server.use(
      mockApi.post('/media/uploads', async ({ body: read }) => {
        steps.push(`upload ${JSON.stringify(await read())}`);
        return { mediaId: MEDIA, url: STORAGE, fields: { key: 'k' }, expiresAt: '2026-11-14T04:00:00.000Z' };
      }),
      http.post(STORAGE, () => {
        steps.push('storage');
        return new HttpResponse(null, { status: 204 });
      }),
      mockApi.post('/media/{id}/confirm', () => {
        steps.push('confirm');
        return aMedia({ status: 'processing' });
      }),
      mockApi.get('/media/{id}', () => {
        views += 1;
        return aMedia({ status: views > 1 ? 'ready' : 'processing' });
      }),
    );

    const { result } = await renderHook(() => useUploadBookingPhoto({ pollMs: 10 }), { wrapper: createTestWrapper() });
    let id: string | undefined;
    await act(async () => {
      id = await result.current.mutateAsync(photo);
    });

    expect(id).toBe(MEDIA);
    expect(steps).toEqual([`upload ${JSON.stringify({ purpose: 'booking_photo', contentType: 'image/jpeg', size: 120_000 })}`, 'storage', 'confirm']);
    expect(views).toBe(2);
  });

  it('fails when the photo is rejected', async () => {
    server.use(
      mockApi.post('/media/uploads', { mediaId: MEDIA, url: STORAGE, fields: {}, expiresAt: '2026-11-14T04:00:00.000Z' }),
      http.post(STORAGE, () => new HttpResponse(null, { status: 204 })),
      mockApi.post('/media/{id}/confirm', aMedia({ status: 'rejected' })),
      // Never asked: a rejected photo doesn't turn ready.
      mockApi.get('/media/{id}', aMedia({ status: 'ready' })),
    );

    const { result } = await renderHook(() => useUploadBookingPhoto({ pollMs: 10 }), { wrapper: createTestWrapper() });
    await act(async () => {
      await result.current.mutateAsync(photo).catch(() => undefined);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

describe('booking actions', () => {
  const ID = '0190a000-0000-7000-8000-0000000000d1';
  const change = { id: ID, status: 'cancelled' as const, version: 3, operatorMemberId: null };

  it('cancels with the version the screen showed and the picked reason', async () => {
    const got = jest.fn();
    server.use(
      mockApi.post('/bookings/{id}/cancel', async ({ body: read, params }) => {
        got(params.id, await read());
        return change;
      }),
    );
    const { result } = await renderHook(() => useCancelBooking(ID), { wrapper: createTestWrapper() });
    await act(() => result.current.mutateAsync({ version: 2, reason: 'changed_plans' }));
    expect(got).toHaveBeenCalledWith(ID, { version: 2, reason: 'changed_plans' });
  });

  it('asks for a new time', async () => {
    const got = jest.fn();
    server.use(
      mockApi.post('/bookings/{id}/reschedule', async ({ body: read }) => {
        got(await read());
        return { id: ID, status: 'booked' as const, version: 3, startsAt: '2026-11-17T06:00:00.000Z', endsAt: '2026-11-17T07:00:00.000Z', allDay: false, reschedule: null };
      }),
    );
    const { result } = await renderHook(() => useRescheduleBooking(ID), { wrapper: createTestWrapper() });
    await act(() => result.current.mutateAsync({ version: 2, start: '2026-11-17T06:00:00.000Z' }));
    expect(got).toHaveBeenCalledWith({ version: 2, start: '2026-11-17T06:00:00.000Z' });
  });

  it('reports that the technician didn’t come', async () => {
    const got = jest.fn();
    server.use(
      mockApi.post('/bookings/{id}/technician-didnt-come', async ({ body: read }) => {
        got(await read());
        return change;
      }),
    );
    const { result } = await renderHook(() => useTechnicianDidntCome(ID), { wrapper: createTestWrapper() });
    await act(() => result.current.mutateAsync({ version: 2 }));
    expect(got).toHaveBeenCalledWith({ version: 2 });
  });
});
