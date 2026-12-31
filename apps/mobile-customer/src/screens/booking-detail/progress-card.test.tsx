import type { CustomerBookingDetail } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { colors } from '@sernus/ui-tokens';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { aBookingDetail } from '@/utils/test-bookings';
import { createTestWrapper } from '@/utils/test-providers';

import { ProgressCard } from './progress-card';

const copy = messages.en.customer.bookingDetail;

const show = async (booking: CustomerBookingDetail = aBookingDetail()) => {
  await render(<ProgressCard booking={booking} providerName="AC Teknik Jaya" serviceLabel="AC cleaning" doer="technician" locale="en" zone="Asia/Jakarta" />, {
    wrapper: createTestWrapper(),
  });
  await fireEvent.press(screen.getByRole('button', { name: copy.viewTimeline }));
};

const step = (status: string) => within(screen.getByTestId(`timeline-${status}`));
const markerOf = (status: string) => ['done', 'current', 'upcoming'].find((m) => step(status).queryByTestId(`marker-${m}`));
const colourOf = (text: ReturnType<typeof screen.getByText>) => StyleSheet.flatten(text.props.style).color;

describe('ProgressCard timeline (C03, design: Timeline Step Done, Current, Upcoming)', () => {
  it('names all six steps: those done ticked, the booking’s step current, the rest upcoming in grey', async () => {
    await show();

    expect(['pending', 'booked', 'on_the_way', 'on_progress', 'finished', 'completed'].map(markerOf)).toEqual(['done', 'current', 'upcoming', 'upcoming', 'upcoming', 'upcoming']);
    expect(step('pending').getByText('Pending')).toBeOnTheScreen();
    expect(step('pending').getByText('12 Nov, 19:05 · You booked AC cleaning.')).toBeOnTheScreen();
    expect(colourOf(step('booked').getByText('Booked'))).toBe(colors.brand.primary);
    expect(step('booked').getByText('12 Nov, 20:10 · Confirmed by AC Teknik Jaya. Rudi Alamsyah assigned.')).toBeOnTheScreen();
    expect(colourOf(step('on_the_way').getByText('On the way'))).toBe(colors.grey.placeholder);
    expect(colourOf(step('on_the_way').getByText('Your technician shares their live location on the way.'))).toBe(colors.grey.placeholder);
    expect(step('finished').getByText('Finished')).toBeOnTheScreen();
  });

  it('ticks every step of a Completed booking', async () => {
    const at = '2026-11-14T05:00:00.000Z';
    await show(aBookingDetail({ status: 'completed', step: 6, timeline: aBookingDetail().timeline.map((s) => ({ ...s, at: s.at ?? at })) }));

    expect(['pending', 'booked', 'on_the_way', 'on_progress', 'finished', 'completed'].map(markerOf)).toEqual(['done', 'done', 'done', 'done', 'done', 'done']);
  });

  it('shows only the steps a cancelled booking reached', async () => {
    await show(
      aBookingDetail({
        status: 'cancelled',
        step: null,
        cancellation: { kind: 'by_provider', at: '2026-11-13T02:00:00.000Z', by: { kind: 'member', name: 'Sari', role: 'admin' }, reasonCode: null, reason: null, photoMediaId: null },
      }),
    );

    expect(markerOf('pending')).toBe('done');
    expect(markerOf('booked')).toBe('done');
    expect(screen.queryByTestId('timeline-on_the_way')).toBeNull();
  });

  it('Hide timeline closes it again', async () => {
    await show();
    await fireEvent.press(screen.getByRole('button', { name: copy.hideTimeline }));
    expect(screen.queryByTestId('timeline-pending')).toBeNull();
  });
});
