import { Inject, Injectable } from '@nestjs/common';
import { depositAmount, invoiceTotals, type BookingAddressInput, type CreateBookingRequest, type CustomerBooking, type QuoteBriefView, type DepositView, type QuoteView } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { confirmByOf, type Booking, type BookingProps, type QuoteBrief } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import {
  BOOKING_CUSTOMERS,
  BOOKING_PHOTOS,
  BOOKING_PROVIDERS,
  BOOKING_SERVICES,
  BOOKING_SLOTS,
  type BookableService,
  type BookingCustomers,
  type BookingPhotos,
  type BookingProviders,
  type BookingServices,
  type BookingSlots,
  type HoldTime,
} from './ports/booking-sources.port.js';

const HOUR_MS = 3_600_000;
const refuse = (code: string, message: string, details?: Record<string, unknown>) => new RuleViolationError(code, message, details);
const unavailable = () => refuse('SERVICE_UNAVAILABLE', 'This service can’t be booked now');

/** A quote request's brief as both sides see it (12.1). */
export const briefView = (b: QuoteBrief): QuoteBriefView => ({ ...b, budget: b.budget ? { ...b.budget } : null, questions: b.questions.map((q) => ({ ...q, label: { ...q.label } })), answers: { ...b.answers }, fileIds: [...b.fileIds] });

/** The latest sent quote as both sides see it (12.2): money from its lines and the booking's admin fee. */
/** The deposit as the apps show it (12.3): the deadline only while the customer still has to pay. */
export const depositView = (b: Pick<BookingProps, 'deposit' | 'status'>): DepositView | null => {
  const d = b.deposit;
  if (!d) return null;
  const due = b.status === 'deposit_due' && !d.proofAt;
  return { amount: d.amount, dueBy: due ? d.dueBy.toISOString() : null, proofWaiting: b.status === 'deposit_due' && d.proofAt !== null, paidAt: d.paidAt?.toISOString() ?? null };
};

export const quoteView = (b: Pick<BookingProps, 'quote' | 'adminFee' | 'adminFeeWaived'>): QuoteView | null => {
  const q = b.quote;
  if (!q) return null;
  const { subtotal, adminFeeCharged, total } = invoiceTotals(q.lines, { amount: b.adminFee, waived: b.adminFeeWaived });
  return {
    revision: q.revision,
    lines: q.lines.map((l) => ({ ...l, amount: l.qty * l.unitPrice })),
    subtotal,
    adminFee: b.adminFee,
    adminFeeWaived: b.adminFeeWaived,
    adminFeeCharged,
    total,
    deposit: q.deposit ? { percent: q.deposit.percent, amount: depositAmount(total, q.deposit.percent) } : null,
    schedule: q.schedule.map((d) => ({ ...d })),
    terms: { ...q.terms },
    expiresAt: q.expiresAt.toISOString(),
    sentAt: q.sentAt.toISOString(),
  };
};

/** A booking as its customer sees it (the confirmation screen); never the admin fee (BK-09). */
export const customerView = (booking: Booking, addressSaved: boolean | null = null): CustomerBooking => {
  const b = booking.snapshot();
  return {
    id: b.id,
    referenceNo: b.referenceNo,
    type: b.type,
    status: b.status,
    providerOrgId: b.orgId,
    service: { id: b.listingId, title: b.serviceTitle },
    quantity: b.quantity,
    unitPrice: b.unitPrice,
    total: b.total,
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    allDay: b.allDay,
    address: { ...b.address },
    notes: b.notes,
    photoMediaId: b.photoMediaId,
    submittedAt: b.submittedAt.toISOString(),
    confirmBy: confirmByOf(b)?.toISOString() ?? null,
    brief: b.brief ? briefView(b.brief) : null,
    addressSaved,
  };
};

/**
 * Book Now (C03, BK-01–23). Checks the customer, the service and the provider, then holds the time,
 * attaches the photo and saves the booking in one unit of work: a taken time ("This time was just
 * taken"), a photo that isn't theirs or a second ongoing service leaves nothing behind. A new
 * address is saved for next time only after the booking is made.
 */
@Injectable()
export class CreateBookingUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_SERVICES) private readonly services: BookingServices,
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(BOOKING_CUSTOMERS) private readonly customers: BookingCustomers,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(BOOKING_PHOTOS) private readonly photos: BookingPhotos,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthUser, body: CreateBookingRequest): Promise<CustomerBooking> {
    if (await this.customers.isBanned(user.userId)) throw new ForbiddenError('This account can’t make bookings', 'CUSTOMER_BANNED');

    const service = await this.services.forBooking(body.serviceId);
    if (!service) throw new NotFoundError('No such service');
    if (service.type !== 'standard' || !service.active || service.unitPrice === null) throw unavailable();
    if (body.quantity > service.maxQuantity) throw refuse('QUANTITY_TOO_HIGH', `Up to ${service.maxQuantity} for this service`, { max: service.maxQuantity });

    const address = await this.addressOf(user, body);
    const provider = await this.providers.forBooking(service.orgId, address);
    if (!provider) throw new NotFoundError('No such provider');
    if (!provider.acceptingBookings) throw refuse('BOOKINGS_PAUSED', 'This business isn’t taking new bookings right now');
    if (!provider.servesPoint) throw refuse('OUT_OF_AREA', 'The provider doesn’t serve this address');

    const ongoing = await this.bookings.ongoingFor(user.userId, service.orgId);
    if (ongoing) throw ongoingService(ongoing);

    const { time, startsAt, endsAt } = await this.timeOf(service, body);
    const id = newId();
    const booking = await this.uow.run(async () => {
      const held = await this.slots.hold(id, service.orgId, time);
      if (held === 'taken') throw refuse('SLOT_TAKEN', 'This time was just taken');
      if (held === 'not_offered') throw refuse('SLOT_NOT_OFFERED', 'This time can’t be booked');
      if (body.photoMediaId && !(await this.photos.attach(body.photoMediaId, user.userId, id))) {
        throw refuse('PHOTO_INVALID', 'Upload the photo again');
      }
      return this.store.create({
        id,
        customerId: user.userId,
        orgId: service.orgId,
        listingId: service.id,
        serviceTitle: service.title,
        quantity: body.quantity,
        unitPrice: service.unitPrice!,
        startsAt,
        endsAt,
        allDay: 'allDay' in time,
        address: { address: address.address, details: 'details' in body.address ? body.address.details : null, lat: address.lat, lng: address.lng },
        notes: body.notes ?? null,
        photoMediaId: body.photoMediaId ?? null,
        now: this.clock.now(),
      });
    });

    const saveAs = 'saveAs' in body.address ? body.address.saveAs : undefined;
    const addressSaved = saveAs ? await this.customers.saveAddress(user.userId, { label: saveAs.label, ...address }) : null;
    return customerView(booking, addressSaved);
  }

  private addressOf(user: AuthUser, body: CreateBookingRequest) {
    return addressFrom(this.customers, user.userId, body.address);
  }

  private async timeOf(service: BookableService, body: CreateBookingRequest): Promise<{ time: HoldTime; startsAt: Date; endsAt: Date }> {
    if (service.durationKind === 'full_day') {
      if (!body.date) throw unavailable();
      const opening = await this.slots.openingOn(service.orgId, body.date);
      if (!opening) throw refuse('SLOT_NOT_OFFERED', 'This date can’t be booked');
      return { time: { date: body.date, allDay: true }, startsAt: opening.opens, endsAt: opening.closes };
    }
    if (!body.start || service.durationHours === null) throw unavailable();
    const start = new Date(body.start);
    const hours = service.durationHours * body.quantity;
    return { time: { start, hours }, startsAt: start, endsAt: new Date(start.getTime() + hours * HOUR_MS) };
  }
}

/** The form's address: one of the customer's saved addresses, or the one typed in. */
export const addressFrom = async (customers: BookingCustomers, userId: string, input: BookingAddressInput): Promise<{ address: string; lat: number; lng: number }> => {
  if ('savedAddressId' in input) {
    const saved = await customers.savedAddress(userId, input.savedAddressId);
    if (!saved) throw new NotFoundError('No such saved address');
    return saved;
  }
  const { address, lat, lng } = input;
  return { address, lat, lng };
};

export const ongoingService = (bookingId: string) =>
  new RuleViolationError('ONGOING_SERVICE', 'You already have a service going with this provider', { bookingId });
