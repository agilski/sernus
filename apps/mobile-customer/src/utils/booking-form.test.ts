import type { AvailabilityDay, PublicListing } from '@sernus/contracts';

import { addState, bookingTotal, dayOpenFor, monthGrid, monthsOf, setQuantity, startGrid, visitHours, visitSummary } from './booking-form';

const hourly = (id: string, hours: number, price: number, maxQuantity = 10): PublicListing => ({
  id,
  serviceType: 'standard',
  title: `Service ${id}`,
  description: null,
  price,
  duration: { kind: 'hours', hours },
  maxQuantity,
});
const fullDay = (id: string): PublicListing => ({ id, serviceType: 'standard', title: `Day ${id}`, description: null, price: 900_000, duration: { kind: 'full_day' }, maxQuantity: 1 });
const quote: PublicListing = { id: 'q', serviceType: 'quote', title: 'Quote', description: null, priceFrom: null, minimumNoticeDays: 0, duration: { kind: 'full_day' }, deposit: null };

const services = [hourly('a', 1, 150_000), hourly('b', 2, 450_000, 5), fullDay('d'), quote];

const day = (over: Partial<AvailabilityDay> = {}): AvailabilityDay => ({
  date: '2026-11-14',
  hours: { opens: '08:00', closes: '17:00' },
  closed: false,
  closedReason: null,
  slots: [{ start: '2026-11-14T03:00:00.000Z', time: '10:00' }],
  ...over,
});

describe('visit length and total', () => {
  it('adds each service’s hours times its units', () => {
    expect(visitHours([{ serviceId: 'a', quantity: 2 }, { serviceId: 'b', quantity: 1 }], services)).toBe(4);
  });

  it('is null for a full-day visit and 0 with nothing added', () => {
    expect(visitHours([{ serviceId: 'd', quantity: 1 }], services)).toBeNull();
    expect(visitHours([], services)).toBe(0);
  });

  it('totals the unit prices times units', () => {
    expect(bookingTotal([{ serviceId: 'a', quantity: 2 }, { serviceId: 'b', quantity: 1 }], services)).toBe(750_000);
    expect(bookingTotal([], services)).toBe(0);
  });
});

describe('the line under the services', () => {
  it('counts services, and units only when one has more than one', () => {
    expect(visitSummary([{ serviceId: 'a', quantity: 1 }])).toEqual({ services: 1, units: null });
    expect(visitSummary([{ serviceId: 'a', quantity: 2 }])).toEqual({ services: 1, units: 2 });
    expect(visitSummary([{ serviceId: 'a', quantity: 1 }, { serviceId: 'b', quantity: 2 }])).toEqual({ services: 2, units: 3 });
  });
});

describe('adding services', () => {
  it('lets a service be added until five are in the visit', () => {
    const five = ['1', '2', '3', '4', '5'].map((id) => ({ serviceId: id, quantity: 1 }));
    const many = [...services, ...five.map((l) => hourly(l.serviceId, 1, 1000))];
    expect(addState(services[0]!, [], services)).toBe('add');
    expect(addState(services[0]!, five, many)).toBe('full');
  });

  it('says when a service is already in the visit', () => {
    expect(addState(services[0]!, [{ serviceId: 'a', quantity: 1 }], services)).toBe('picked');
  });

  it('keeps full-day and hourly services apart (one visit is one or the other)', () => {
    expect(addState(services[2]!, [{ serviceId: 'a', quantity: 1 }], services)).toBe('otherKind');
    expect(addState(services[0]!, [{ serviceId: 'd', quantity: 1 }], services)).toBe('otherKind');
  });

  it('changes units, dropping a service at zero and keeping within its maximum', () => {
    const lines = [{ serviceId: 'a', quantity: 1 }];
    expect(setQuantity(lines, 'b', 1, services)).toEqual([...lines, { serviceId: 'b', quantity: 1 }]);
    expect(setQuantity(lines, 'a', 3, services)).toEqual([{ serviceId: 'a', quantity: 3 }]);
    expect(setQuantity(lines, 'a', 0, services)).toEqual([]);
    expect(setQuantity([{ serviceId: 'b', quantity: 5 }], 'b', 6, services)).toEqual([{ serviceId: 'b', quantity: 5 }]);
  });
});

describe('start times', () => {
  it('runs every hour from opening while an hour still fits before closing', () => {
    expect(startGrid({ opens: '08:30', closes: '12:00' })).toEqual(['08:30', '09:30', '10:30']);
    expect(startGrid({ opens: '08:00', closes: '10:00' })).toEqual(['08:00', '09:00']);
  });

  it('has none on a day without hours', () => {
    expect(startGrid(null)).toEqual([]);
  });
});

describe('which days can be picked', () => {
  it('needs the day open with a free start', () => {
    expect(dayOpenFor(day())).toBe(true);
    expect(dayOpenFor(day({ slots: [] }))).toBe(false);
    expect(dayOpenFor(day({ closed: true }))).toBe(false);
    expect(dayOpenFor(day({ hours: null }))).toBe(false);
    expect(dayOpenFor(undefined)).toBe(false);
  });
});

describe('the month calendar', () => {
  it('lays a month out in Monday-first weeks, blank before the 1st and after the last day', () => {
    const weeks = monthGrid('2026-11');
    // 1 Nov 2026 is a Sunday.
    expect(weeks[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(weeks[1]![0]).toBe('2026-11-02');
    expect(weeks.at(-1)).toEqual(['2026-11-30', null, null, null, null, null, null]);
    expect(weeks).toHaveLength(6);
  });

  it('lists the months the bookable days fall in', () => {
    expect(monthsOf(['2026-11-14', '2026-11-30', '2026-12-01', '2026-12-13'])).toEqual(['2026-11', '2026-12']);
    expect(monthsOf([])).toEqual([]);
  });
});
