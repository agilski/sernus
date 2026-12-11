import type { ListingRequest, ListingStatus, ServiceType } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';

/** Search and profiles refresh from it; bookings keep the price they were made at. */
export type ListingChanged = DomainEvent<
  'ListingChanged',
  { listingId: string; orgId: string; change: 'created' | 'updated' | 'paused' | 'resumed' | 'deleted'; priceChanged?: boolean }
>;

export interface ListingProps {
  id: string;
  orgId: string;
  details: ListingRequest;
  status: ListingStatus;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  /** Optimistic lock for edits from several team members. */
  version: number;
}

const priceOf = (d: ListingRequest) => (d.serviceType === 'standard' ? d.price : d.priceFrom);

/** A service a provider offers: Book Now (standard) or Request a Quote (quote). */
export class Listing extends AggregateRoot {
  private constructor(private props: ListingProps) {
    super();
  }

  static create(input: { id: string; orgId: string; input: ListingRequest; allowedTypes: readonly ServiceType[]; now: Date }): Listing {
    assertAllowed(input.input.serviceType, input.allowedTypes);
    const listing = new Listing({
      id: input.id,
      orgId: input.orgId,
      details: structuredClone(input.input),
      status: 'active',
      createdAt: input.now,
      updatedAt: input.now,
      deletedAt: null,
      version: 1,
    });
    listing.changed('created', input.now);
    return listing;
  }

  static restore(props: ListingProps): Listing {
    return new Listing(structuredClone(props));
  }

  get id() { return this.props.id; }
  get orgId() { return this.props.orgId; }
  get details(): ListingRequest { return structuredClone(this.props.details); }
  get status() { return this.props.status; }
  get createdAt() { return this.props.createdAt; }
  get updatedAt() { return this.props.updatedAt; }
  get deletedAt() { return this.props.deletedAt; }
  get version() { return this.props.version; }

  /** A new price applies to new bookings only: bookings snapshot it when made. */
  update(input: ListingRequest, allowedTypes: readonly ServiceType[], now: Date): void {
    this.assertExists();
    if (input.serviceType !== this.props.details.serviceType) {
      throw new RuleViolationError('SERVICE_TYPE_LOCKED', 'A service keeps its type; add a new service instead');
    }
    assertAllowed(input.serviceType, allowedTypes);
    const priceChanged = priceOf(input) !== priceOf(this.props.details);
    this.props.details = structuredClone(input);
    this.changed('updated', now, { priceChanged });
  }

  /** Hidden from profile and search; its existing bookings go ahead. */
  pause(now: Date): void {
    this.setStatus('paused', now);
  }

  resume(now: Date): void {
    this.setStatus('active', now);
  }

  /** Past bookings and reviews keep its name (they snapshot it). */
  remove(now: Date): void {
    this.assertExists();
    this.props.deletedAt = now;
    this.changed('deleted', now);
  }

  private setStatus(status: ListingStatus, now: Date): void {
    this.assertExists();
    if (this.props.status === status) return;
    this.props.status = status;
    this.changed(status === 'paused' ? 'paused' : 'resumed', now);
  }

  private assertExists(): void {
    if (this.props.deletedAt) throw new NotFoundError('No such service');
  }

  private changed(change: ListingChanged['payload']['change'], now: Date, extra: { priceChanged?: boolean } = {}): void {
    this.props.updatedAt = now;
    const event: ListingChanged = { type: 'ListingChanged', occurredAt: now, payload: { listingId: this.props.id, orgId: this.props.orgId, change, ...extra } };
    this.raise(event);
  }
}

const assertAllowed = (type: ServiceType, allowed: readonly ServiceType[]) => {
  if (!allowed.includes(type)) throw new RuleViolationError('SERVICE_TYPE_NOT_ALLOWED', `This category doesn’t offer ${type} services`);
};
