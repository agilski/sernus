import type { WarrantyLength, WarrantyRequest } from '@sernus/contracts';
import { ConflictError, RuleViolationError } from '../../../shared/domain/errors.js';

export interface WarrantyProps {
  id: string;
  orgId: string;
  title: string;
  covered: string;
  length: WarrantyLength;
  /** The services it covers; one deleted since simply drops off where it is shown. */
  serviceIds: string[];
  /** Optimistic lock for edits from several team members. */
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

type Edit = { input: WarrantyRequest; seenVersion: number; ownServiceIds: ReadonlySet<string>; now: Date };

/**
 * A warranty a provider gives on some of its services (11.2): what it covers and for how long from
 * the day the job is marked Finished. The Owner or an Admin writes it (the use case checks who);
 * sent invoices keep their own copy, so editing or deleting it never changes them.
 */
export class Warranty {
  private constructor(private props: WarrantyProps) {}

  static create(input: { id: string; orgId: string; input: WarrantyRequest; ownServiceIds: ReadonlySet<string>; now: Date }): Warranty {
    checkServices(input.input.serviceIds, input.ownServiceIds);
    return new Warranty({ id: input.id, orgId: input.orgId, ...details(input.input), version: 1, createdAt: input.now, updatedAt: input.now });
  }

  static restore(props: WarrantyProps): Warranty {
    return new Warranty(structuredClone(props));
  }

  get id() {
    return this.props.id;
  }

  snapshot(): WarrantyProps {
    return structuredClone(this.props);
  }

  /** Replaces the details; false when they are the same (services in any order). */
  edit({ input, seenVersion, ownServiceIds, now }: Edit): boolean {
    if (seenVersion !== this.props.version) throw new ConflictError('This warranty was just changed; reload and try again');
    checkServices(input.serviceIds, ownServiceIds);
    const next = details(input);
    const current = details({ ...this.props, serviceIds: this.props.serviceIds });
    if (JSON.stringify(sorted(next)) === JSON.stringify(sorted(current))) return false;
    this.props = { ...this.props, ...next, version: this.props.version + 1, updatedAt: now };
    return true;
  }
}

const details = (d: Pick<WarrantyRequest, 'title' | 'covered' | 'length' | 'serviceIds'>) => ({
  title: d.title,
  covered: d.covered,
  length: { value: d.length.value, unit: d.length.unit },
  serviceIds: [...d.serviceIds],
});

const sorted = (d: ReturnType<typeof details>) => ({ ...d, serviceIds: [...d.serviceIds].sort() });

const checkServices = (serviceIds: readonly string[], own: ReadonlySet<string>) => {
  const unknown = serviceIds.filter((id) => !own.has(id));
  if (unknown.length > 0) throw new RuleViolationError('WARRANTY_SERVICE_UNKNOWN', 'A warranty covers only the business’s own services', { serviceIds: unknown });
};
