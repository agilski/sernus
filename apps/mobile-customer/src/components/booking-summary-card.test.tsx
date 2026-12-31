import type { BookedService } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { createTestWrapper } from '@/utils/test-providers';

import { BookingSummaryCard, type BookingSummaryCardProps } from './booking-summary-card';

const copy = messages.en.customer.bookingDetail;
const service: BookedService = { id: '0190a000-0000-7000-8000-0000000000f1', title: 'AC cleaning', quantity: 1, hours: 1, unitPrice: 150_000 };

const show = (props: Partial<BookingSummaryCardProps> = {}) =>
  render(
    <BookingSummaryCard
      providerName="AC Teknik Jaya"
      typeLabel="Standard"
      startsAt="2026-11-14T03:30:00.000Z"
      endsAt="2026-11-14T04:30:00.000Z"
      allDay={false}
      address={{ address: 'Jl. Merdeka No. 12', details: 'Gate code 1234', lat: -6.24, lng: 106.99 }}
      services={[service]}
      total={150_000}
      totalLabel="Estimated total"
      locale="en"
      zone="Asia/Jakarta"
      {...props}
    />,
    { wrapper: createTestWrapper() },
  );

describe('BookingSummaryCard (layout A: blob icon blocks)', () => {
  it('shows the date, address and each service in its icon block, then the total', async () => {
    await show();

    expect(within(screen.getByTestId('block-calendar')).getByText('Sat, 14 Nov 2026')).toBeOnTheScreen();
    expect(within(screen.getByTestId('block-calendar')).getByText('10:30 - 11:30 · 1 hour')).toBeOnTheScreen();
    expect(within(screen.getByTestId('block-pin')).getByText('Jl. Merdeka No. 12')).toBeOnTheScreen();
    expect(within(screen.getByTestId('block-pin')).getByText('Gate code 1234')).toBeOnTheScreen();
    expect(within(screen.getByTestId('block-toolbox')).getByText('AC cleaning')).toBeOnTheScreen();
    expect(within(screen.getByTestId('block-toolbox')).getByText('Rp 150.000')).toBeOnTheScreen();
    expect(screen.getByText('Estimated total')).toBeOnTheScreen();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a closable card starts as asked and its chevron shows or hides everything under the provider', async () => {
    await show({ closable: { startOpen: false } });

    expect(screen.getByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.queryByTestId('block-calendar')).toBeNull();
    expect(screen.queryByText('Estimated total')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: copy.showDetails }));
    expect(screen.getByTestId('block-pin')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.hideDetails }));
    expect(screen.queryByTestId('block-pin')).toBeNull();
  });
});
