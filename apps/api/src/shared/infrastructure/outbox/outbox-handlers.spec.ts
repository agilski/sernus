import { OutboxHandlers } from './outbox-handlers.js';

describe('OutboxHandlers', () => {
  it('lists the handlers subscribed to an event type', () => {
    const handlers = new OutboxHandlers();
    const notify = vi.fn();
    const remind = vi.fn();
    handlers.on('BookingStatusChanged', 'notifications.booking-status', notify);
    handlers.on('BookingStatusChanged', 'booking.schedule-reminders', remind);
    handlers.on('PaymentConfirmed', 'billing.write-admin-fee', vi.fn());
    expect(handlers.namesFor('BookingStatusChanged')).toEqual(['notifications.booking-status', 'booking.schedule-reminders']);
    expect(handlers.get('BookingStatusChanged', 'booking.schedule-reminders')).toBe(remind);
  });

  it('has no handlers for an event nobody listens to', () => {
    expect(new OutboxHandlers().namesFor('ReviewPosted')).toEqual([]);
  });

  it('refuses the same handler name twice for one event type', () => {
    const handlers = new OutboxHandlers();
    handlers.on('BookingStatusChanged', 'notifications.booking-status', vi.fn());
    expect(() => handlers.on('BookingStatusChanged', 'notifications.booking-status', vi.fn())).toThrow(/already registered/);
  });
});
