import { Inject, Injectable } from '@nestjs/common';
import {
  checkBriefAnswers,
  cleanBriefAnswers,
  QUOTE_HORIZON_DAYS,
  type BookingAddressInput,
  type CreateQuoteRequest,
  type CustomerBooking,
  type EditQuoteBriefRequest,
} from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { addDays, localDate, utcAt } from '../../../shared/domain/zoned-time.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { newId } from '../../../shared/domain/id.js';
import type { QuoteBrief } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { addressFrom, customerView, ongoingService } from './create-booking.use-case.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import {
  BOOKING_BRIEF_FILES,
  BOOKING_CUSTOMERS,
  BOOKING_PROVIDERS,
  BOOKING_SERVICES,
  type BookingBriefFiles,
  type BookingCustomers,
  type BookingProviders,
  type BookingServices,
} from './ports/booking-sources.port.js';

const refuse = (code: string, message: string, details?: Record<string, unknown>) => new RuleViolationError(code, message, details);
const dateNotOffered = () => refuse('QUOTE_DATE_NOT_OFFERED', 'This date can’t be requested');
const fileInvalid = () => refuse('FILE_INVALID', 'Upload the file again');

type Brief = Pick<CreateQuoteRequest, 'startDate' | 'days' | 'budget' | 'answers' | 'fileIds'>;

/** Shared by request and edit: the dates on the provider's calendar, the horizon and notice, and the answers. */
const briefFor = async (
  services: BookingServices,
  provider: { categoryId: string | null; timeZone: string },
  body: Brief,
  o: { now: Date; noticeDays: number | null; checkDates: boolean; custom: boolean; projectName: string | null },
): Promise<{ brief: QuoteBrief; startsAt: Date; endsAt: Date }> => {
  const today = localDate(o.now, provider.timeZone);
  if (o.checkDates) {
    if (body.startDate > addDays(today, QUOTE_HORIZON_DAYS)) throw dateNotOffered();
    if (o.noticeDays !== null && body.startDate < addDays(today, o.noticeDays)) throw dateNotOffered();
  }
  const fields = await services.briefFieldsOf(provider.categoryId);
  const problems = checkBriefAnswers(fields, body.answers);
  if (problems.length > 0) throw refuse('BRIEF_INVALID', 'Check the answers', { problems });
  return {
    // Whole days: the first date's 00:00 to the end of the last (the domain refuses one starting within 6 hours).
    startsAt: utcAt(body.startDate, 0, provider.timeZone),
    endsAt: utcAt(addDays(body.startDate, body.days), 0, provider.timeZone),
    brief: {
      custom: o.custom,
      projectName: o.projectName,
      startDate: body.startDate,
      days: body.days,
      budget: body.budget,
      questions: fields.map(({ key, type, label }) => ({ key, type, label: { ...label } })),
      answers: cleanBriefAnswers(fields, body.answers),
      fileIds: [...body.fileIds],
    },
  };
};

const addressDetails = (input: BookingAddressInput) => ('details' in input ? (input.details ?? null) : null);

/**
 * Request a Quote (C06, 12.1): a named quote service of the provider, or a custom request under the
 * customer's project name. Checks the customer, the service and the provider, the dates (more than 6
 * hours away, within 180 days, the service's minimum notice) and the category's answers; then attaches
 * the files and saves the request in one unit of work. No time is held until Booked.
 */
@Injectable()
export class RequestQuoteUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_SERVICES) private readonly services: BookingServices,
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(BOOKING_CUSTOMERS) private readonly customers: BookingCustomers,
    @Inject(BOOKING_BRIEF_FILES) private readonly files: BookingBriefFiles,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthUser, body: CreateQuoteRequest): Promise<CustomerBooking> {
    if (await this.customers.isBanned(user.userId)) throw new ForbiddenError('This account can’t make bookings', 'CUSTOMER_BANNED');

    let service: { id: string; title: string; noticeDays: number | null } | null = null;
    if (body.serviceId !== undefined) {
      const found = await this.services.forBooking(body.serviceId);
      if (!found) throw new NotFoundError('No such service');
      if (found.orgId !== body.providerId || found.type !== 'quote' || !found.active) throw refuse('SERVICE_UNAVAILABLE', 'This service can’t be requested now');
      service = { id: found.id, title: found.title, noticeDays: found.minimumNoticeDays };
    }

    const address = await addressFrom(this.customers, user.userId, body.address);
    const provider = await this.providers.forBooking(body.providerId, address);
    if (!provider) throw new NotFoundError('No such provider');
    if (!provider.acceptingBookings) throw refuse('BOOKINGS_PAUSED', 'This business isn’t taking new bookings right now');
    if (!provider.servesPoint) throw refuse('OUT_OF_AREA', 'The provider doesn’t serve this address');

    const now = this.clock.now();
    const projectName = service ? null : body.projectName!;
    const { brief, startsAt, endsAt } = await briefFor(this.services, provider, body, { now, noticeDays: service?.noticeDays ?? null, checkDates: true, custom: !service, projectName });

    const ongoing = await this.bookings.ongoingFor(user.userId, body.providerId);
    if (ongoing) throw ongoingService(ongoing);

    const id = newId();
    const booking = await this.uow.run(async () => {
      if (brief.fileIds.length > 0 && !(await this.files.attach(brief.fileIds, user.userId, id))) throw fileInvalid();
      return this.store.requestQuote({
        id,
        customerId: user.userId,
        orgId: body.providerId,
        listingId: service?.id ?? null,
        title: service?.title ?? projectName!,
        startsAt,
        endsAt,
        address: { ...address, details: addressDetails(body.address) },
        notes: body.notes,
        brief,
        now,
      });
    });

    const saveAs = 'saveAs' in body.address ? body.address.saveAs : undefined;
    const addressSaved = saveAs ? await this.customers.saveAddress(user.userId, { label: saveAs.label, ...address }) : null;
    return customerView(booking, addressSaved);
  }
}

/**
 * Edit brief (C06, 12.1): the customer replaces the whole brief while Quote requested (a custom
 * request's name too). New dates must meet the horizon and notice again, and restart the auto-cancel
 * and reminder (QuoteBriefEdited). Files taken out are deleted once the change is saved.
 */
@Injectable()
export class EditQuoteBriefUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_SERVICES) private readonly services: BookingServices,
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(BOOKING_CUSTOMERS) private readonly customers: BookingCustomers,
    @Inject(BOOKING_BRIEF_FILES) private readonly files: BookingBriefFiles,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthUser, bookingId: string, body: EditQuoteBriefRequest): Promise<CustomerBooking> {
    const current = (await this.store.forCustomerChange(bookingId, user.userId, body.version)).snapshot();
    const old = current.brief;
    if (current.status !== 'quote_requested' || !old) throw refuse('BRIEF_LOCKED', 'Only a request still waiting for its quote can be edited');
    if (!old.custom && body.projectName !== undefined) throw refuse('PROJECT_NAME_NOT_ALLOWED', 'Only a custom request can be renamed');

    const address = body.address;
    const resolved = await addressFrom(this.customers, user.userId, address);
    const provider = await this.providers.forBooking(current.orgId, resolved);
    if (!provider) throw new NotFoundError('No such provider');
    if (!provider.servesPoint) throw refuse('OUT_OF_AREA', 'The provider doesn’t serve this address');

    const noticeDays = current.listingId ? ((await this.services.forBooking(current.listingId))?.minimumNoticeDays ?? null) : null;
    const checkDates = body.startDate !== old.startDate || body.days !== old.days;
    const projectName = old.custom ? (body.projectName ?? old.projectName) : null;
    const now = this.clock.now();
    const { brief, startsAt, endsAt } = await briefFor(this.services, provider, body, { now, noticeDays, checkDates, custom: old.custom, projectName });

    const added = brief.fileIds.filter((id) => !old.fileIds.includes(id));
    const removed = old.fileIds.filter((id) => !brief.fileIds.includes(id));
    const booking = await this.uow.run(async () => {
      const b = await this.store.forCustomerChange(bookingId, user.userId, body.version);
      b.editBrief({
        actor: { kind: 'customer', userId: user.userId },
        now,
        brief,
        time: { startsAt, endsAt },
        address: { ...resolved, details: addressDetails(address) },
        notes: body.notes,
        title: old.custom ? projectName! : current.serviceTitle,
      });
      if (added.length > 0 && !(await this.files.attach(added, user.userId, bookingId))) throw fileInvalid();
      await this.store.save(b);
      return b;
    });
    if (removed.length > 0) await this.files.remove(removed);
    return customerView(booking);
  }
}
