import type { AcceptQuoteRequest, CreateBookingRequest, CreateQuoteRequest, CustomerBooking, CustomerCancelRequest, EditQuoteBriefRequest, MediaContentType, PostReviewRequest, RescheduleBookingRequest, SubmitPaymentRequest, TechnicianDidntComeRequest } from '@sernus/contracts';
import { BOOKING_HORIZON_DAYS } from '@sernus/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { ApiRequestError, unwrap } from '@/utils/api-error';
import { problemOf } from '@/utils/problem';
import { bookingKeys, providerKeys } from '@/utils/query-keys';

/**
 * The booking form's calendar and start times: today and the next 29 days on the provider's clock,
 * with the free starts for a visit of `hours` (null for a full-day visit, which only needs a free day).
 */
export function useBookingAvailability(providerId: string, hours: number | null, { enabled = true }: { enabled?: boolean } = {}) {
  const span = hours === null || hours < 1 ? 1 : hours;
  return useQuery({
    queryKey: providerKeys.availability(providerId, span),
    enabled,
    queryFn: async () => unwrap(await api.GET('/providers/{id}/availability', { params: { path: { id: providerId }, query: { days: BOOKING_HORIZON_DAYS, hours: span } } })),
  });
}

/**
 * Submit Book Now. `key` is made once per booking the customer means to send (Submit), so a retry
 * after a dropped connection gets the same booking back instead of a second one.
 */
export function useCreateBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ body, key }: { body: CreateBookingRequest; key: string; providerName: string }) => unwrap(await api.POST('/bookings', { body, headers: { 'Idempotency-Key': key } })),
    onSuccess: (booking, { providerName }) => {
      queryClient.setQueryData<CreatedBooking>(bookingKeys.created(booking.id), { booking, providerName });
      void queryClient.invalidateQueries({ queryKey: bookingKeys.all });
      void queryClient.invalidateQueries({ queryKey: providerKeys.all });
    },
  });
}

/** A booking of the customer's, with its steps (C03 booking detail). */
export function useBooking(id: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: bookingKeys.detail(id), enabled, queryFn: async () => unwrap(await api.GET('/bookings/{id}', { params: { path: { id } } })) });
}

/** 404 means "not there yet" (no invoice sent, no evidence before Finished): null, not an error. */
async function orNone<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    if (problemOf(error)?.code === 'NOT_FOUND') return null;
    throw error;
  }
}

/** The final invoice once the provider has sent it (C03 5); null before. */
export function useInvoice(id: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: bookingKeys.invoice(id), enabled, queryFn: () => orNone(async () => unwrap(await api.GET('/bookings/{id}/invoice', { params: { path: { id } } }))) });
}

/** The invoice's payment screen: methods, where to pay and the payments so far (C03 5c … 5f); null before the invoice. */
export function usePaymentScreen(id: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: bookingKeys.payment(id), enabled, queryFn: () => orNone(async () => unwrap(await api.GET('/bookings/{id}/payment', { params: { path: { id } } }))) });
}

/** A quote cancelled after its deposit: the refund (C06 9c-9f), due, sent with its proof, or none; null without one. */
export function useRefund(id: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: bookingKeys.refund(id), enabled, queryFn: () => orNone(async () => unwrap(await api.GET('/bookings/{id}/refund', { params: { path: { id } } }))) });
}

/** The job's photos and note, from Finished on; null before. */
export function useEvidence(id: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: bookingKeys.evidence(id), enabled, queryFn: () => orNone(async () => unwrap(await api.GET('/bookings/{id}/evidence', { params: { path: { id } } }))) });
}

/** After any booking action: the booking and every list showing it are fetched again. */
function useBookingAction<B>(send: (body: B) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: send,
    onSettled: () => queryClient.invalidateQueries({ queryKey: bookingKeys.all }),
  });
}

/** C06 Request a quote: one request to one provider; the key makes a retry after a lost answer safe. */
export function useRequestQuote() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ body, key }: { body: CreateQuoteRequest; key: string }) => unwrap(await api.POST('/quote-requests', { body, headers: { 'Idempotency-Key': key } })),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: bookingKeys.all }), queryClient.invalidateQueries({ queryKey: providerKeys.all })]),
  });
}

/** C06 Edit your request: the whole brief again, while the provider hasn't sent a quote. */
export const useEditBrief = (id: string) => useBookingAction(async (body: EditQuoteBriefRequest) => unwrap(await api.PUT('/bookings/{id}/brief', { params: { path: { id } }, body })));

/**
 * C06 Accept this quote: the revision the customer saw, with the terms agreed. `key` is made once per
 * accept the customer confirmed, so a retry after a lost answer gets the same result back.
 */
export function useAcceptQuote(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ body, key }: { body: AcceptQuoteRequest; key: string }) =>
      unwrap(await api.POST('/bookings/{id}/quote/accept', { params: { path: { id } }, body, headers: { 'Idempotency-Key': key } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: bookingKeys.all }),
  });
}

/** Cancel a Pending or Booked booking with a reason, until 2 hours before (6.5); withdraw a quote request. */
export const useCancelBooking = (id: string) =>
  useBookingAction(async (body: CustomerCancelRequest) => unwrap(await api.POST('/bookings/{id}/cancel', { params: { path: { id } }, body })));

/** A new time: Pending moves at once; Booked asks the provider (6.6). */
export const useRescheduleBooking = (id: string) =>
  useBookingAction(async (body: RescheduleBookingRequest) => unwrap(await api.POST('/bookings/{id}/reschedule', { params: { path: { id } }, body })));

/** Nobody came: cancels a Booked booking from 1 hour after the start and reports it to Sernus (8.3). */
export const useTechnicianDidntCome = (id: string) =>
  useBookingAction(async (body: TechnicianDidntComeRequest) => unwrap(await api.POST('/bookings/{id}/technician-didnt-come', { params: { path: { id } }, body })));

/**
 * Pay the final invoice (C03 Payment): a transfer or QRIS with its uploaded proof, or "I paid in cash".
 * `key` is made once per payment the customer means to send, so a retry gets the same payment back.
 */
export function useSubmitPayment(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ body, key }: { body: SubmitPaymentRequest; key: string }) =>
      unwrap(await api.POST('/bookings/{id}/payments', { params: { path: { id } }, body, headers: { 'Idempotency-Key': key } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: bookingKeys.all }),
  });
}

/** The customer's review of a Completed booking, or until when Leave a review shows (C03 6 … 6h). */
export function useMyReview(id: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: bookingKeys.review(id), enabled, queryFn: async () => unwrap(await api.GET('/bookings/{id}/review', { params: { path: { id } } })) });
}

/** After a review changes: the booking, its lists and the provider's rating are fetched again. */
function useReviewAction<B>(send: (body: B) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: send,
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: bookingKeys.all }), queryClient.invalidateQueries({ queryKey: providerKeys.all })]),
  });
}

/** Leave a review: once Completed, for 30 days; one per booking. */
export const usePostReview = (id: string) => useReviewAction(async (body: PostReviewRequest) => unwrap(await api.POST('/bookings/{id}/review', { params: { path: { id } }, body })));

/** Edit it within 1 day of posting (or while Sernus asked). */
export const useEditReview = (id: string) => useReviewAction(async (body: PostReviewRequest) => unwrap(await api.PATCH('/bookings/{id}/review', { params: { path: { id } }, body })));

/** Delete it within the same time; the booking can be reviewed again while its 30 days last. */
export const useDeleteReview = (id: string) => useReviewAction(async () => unwrap(await api.DELETE('/bookings/{id}/review', { params: { path: { id } } })));

/** What Book Now answered and who it went to, kept from Submit for Booking sent. */
export interface CreatedBooking {
  booking: CustomerBooking;
  providerName: string;
}

/** The booking just sent (Booking sent); null once the app has restarted since. */
export function useCreatedBooking(id: string): CreatedBooking | null {
  return useQuery<CreatedBooking | null>({ queryKey: bookingKeys.created(id), queryFn: () => null, enabled: false, staleTime: Infinity }).data ?? null;
}

/** A photo the customer picked, as the image picker gives it. */
export interface PickedPhoto {
  uri: string;
  mimeType: string;
  fileSize: number;
}

const POLL_TRIES = 30;

/**
 * The booking form's photo: ask for an upload, post the file straight to the storage (no Sernus
 * token goes there), confirm it, then wait while the worker cleans it, since Submit only takes a
 * ready photo (PHOTO_INVALID). Resolves with the media id.
 */
export const useUploadBookingPhoto = (options: { pollMs?: number } = {}) => useUploadPhoto('booking_photo', options);

/** Any upload (a booking's photo, a chat's, a payment proof, which may be a PDF): the same steps, for its purpose. */
export function useUploadPhoto(purpose: 'booking_photo' | 'chat_photo' | 'payment_proof' | 'brief_file', { pollMs = 1000 }: { pollMs?: number } = {}) {
  return useMutation({
    networkMode: 'always',
    mutationFn: async (photo: PickedPhoto): Promise<string> => {
      const contentType = photo.mimeType as MediaContentType;
      const upload = unwrap(await api.POST('/media/uploads', { body: { purpose, contentType, size: photo.fileSize } }));

      const form = new FormData();
      for (const [name, value] of Object.entries(upload.fields)) form.append(name, value);
      // React Native sends a { uri, name, type } entry as the file itself.
      form.append('file', { uri: photo.uri, name: 'photo', type: contentType } as unknown as Blob);
      const stored = await fetch(upload.url, { method: 'POST', body: form });
      if (!stored.ok) throw new ApiRequestError('UPLOAD_FAILED', stored.status);

      const path = { params: { path: { id: upload.mediaId } } };
      let media = unwrap(await api.POST('/media/{id}/confirm', path));
      for (let tries = 0; media.status !== 'ready'; tries += 1) {
        if (media.status === 'rejected' || tries >= POLL_TRIES) throw new ApiRequestError('UPLOAD_REJECTED', 422);
        await new Promise((resolve) => setTimeout(resolve, pollMs));
        media = unwrap(await api.GET('/media/{id}', path));
      }
      return upload.mediaId;
    },
  });
}
