import { describe, expect, it } from 'vitest';
import { render } from './render.js';
import type { NotificationType } from './notification-rules.js';

const booking = {
  ref: 'SRN-2611-4821',
  service: 'AC cleaning',
  business: 'AC Teknik Jaya',
  customer: 'Tara',
  when: '2026-11-21T03:00:00.000Z',
  allDay: false,
  timeZone: 'Asia/Jakarta',
};

describe('wording a notification in the reader’s language (roadmap 10.1)', () => {
  it('uses the design’s copy, money with formatRupiah and times on the business’s clock', () => {
    expect(render('booking_confirmed', booking, 'en')).toEqual({ title: 'Booking confirmed', body: 'AC Teknik Jaya accepted SRN-2611-4821 for Sat 21 Nov, 10:00.' });
    expect(render('invoice_ready', { ...booking, amount: 250_000 }, 'en')).toEqual({ title: 'Invoice ready', body: 'Pay Rp\u00a0250.000 to AC Teknik Jaya.' });
    expect(render('proof_to_confirm', { ...booking, amount: 250_000 }, 'en').body).toBe('Tara sent payment proof for SRN-2611-4821. Confirm or reject it.');
    expect(render('booking_to_accept', booking, 'en').body).toBe('Tara booked AC cleaning for Sat 21 Nov, 10:00.');
  });

  it('a quote shows its total and when it expires on the business’s clock (12.2)', () => {
    const f = { ...booking, amount: 1_500_000, until: '2026-11-19T10:00:00.000Z' };
    expect(render('quote_received', f, 'en')).toEqual({ title: 'Quote received', body: 'AC Teknik Jaya quoted Rp\u00a01.500.000 for SRN-2611-4821. Reply by Thu 19 Nov, 17:00.' });
    expect(render('quote_revised', f, 'en')).toEqual({ title: 'Quote updated', body: 'AC Teknik Jaya sent a new quote for SRN-2611-4821: Rp\u00a01.500.000. Reply by Thu 19 Nov, 17:00.' });
  });

  it('an edited brief says the new start only when the dates changed (12.1)', () => {
    expect(render('quote_brief_edited', { ...booking, datesChanged: false }, 'en').body).toBe('Check the new brief for SRN-2611-4821.');
    expect(render('quote_brief_edited', { ...booking, datesChanged: true }, 'en').body).toBe('SRN-2611-4821 now starts Sat 21 Nov, 10:00. Check the brief.');
  });

  it('a deposit: accepted, reminded, confirmed and expired (12.3)', () => {
    const f = { ...booking, amount: 900_000, until: '2026-11-19T10:00:00.000Z' };
    expect(render('quote_accepted', { ...f, deposit: true }, 'en')).toEqual({ title: 'Quote accepted', body: 'Tara accepted the quote for SRN-2611-4821. A deposit is due before the job.' });
    expect(render('quote_accepted', { ...f, deposit: false }, 'en').body).toBe('Tara accepted the quote for SRN-2611-4821. It’s booked.');
    expect(render('deposit_reminder', f, 'en')).toEqual({ title: 'Deposit due', body: 'Pay the Rp\u00a0900.000 deposit to AC Teknik Jaya by Thu 19 Nov, 17:00, or SRN-2611-4821 is cancelled.' });
    expect(render('payment_received', { ...f, deposit: true }, 'en').body).toBe('The Rp\u00a0900.000 deposit for SRN-2611-4821 is confirmed. The job is booked.');
    expect(render('payment_received', { ...f, deposit: false }, 'en').body).toBe('Rp\u00a0900.000 for SRN-2611-4821 is confirmed. The booking is completed.');
    expect(render('payment_confirmed', { ...f, deposit: true }, 'en').body).toBe('AC Teknik Jaya confirmed your Rp\u00a0900.000 deposit. SRN-2611-4821 is booked.');
    expect(render('deposit_expired', f, 'en')).toEqual({ title: 'Booking cancelled', body: 'The deposit for SRN-2611-4821 wasn’t paid in time, so the booking was cancelled.' });
    expect(render('team_deposit_expired', f, 'en')).toEqual({ title: 'Deposit not paid', body: 'Tara didn’t pay the deposit for SRN-2611-4821 in time. The days are free again.' });
  });

  it('the three payment reminders read as the design wrote them', () => {
    const f = { ...booking, amount: 250_000 };
    expect(render('payment_reminder', { ...f, n: 1 }, 'en')).toEqual({ title: 'Payment due', body: 'Pay Rp\u00a0250.000 to AC Teknik Jaya for your AC cleaning.' });
    expect(render('payment_reminder', { ...f, n: 2 }, 'en').body).toBe('AC Teknik Jaya is waiting for Rp\u00a0250.000. Pay by transfer, QRIS or cash.');
    expect(render('payment_reminder', { ...f, n: 3 }, 'en')).toEqual({ title: 'Last reminder', body: 'Please pay Rp\u00a0250.000 to AC Teknik Jaya. If something is wrong, chat with them.' });
  });

  it('a full-day job shows the date only; days off list their dates', () => {
    expect(render('new_job', { ...booking, allDay: true }, 'en').body).toBe('AC cleaning for Tara on Sat 21 Nov (SRN-2611-4821).');
    expect(render('day_off_to_answer', { name: 'Agus', dates: ['2026-12-20', '2026-12-21', '2026-12-22'] }, 'en').body).toBe('Agus asked for Sun 20 Dec to Tue 22 Dec (3 days).');
    expect(render('days_off_approved', { dates: ['2026-12-20'] }, 'en').body).toBe('Sun 20 Dec.');
  });

  it('missing names fall back to neutral words', () => {
    expect(render('chat_message', { from: null }, 'en').title).toBe('New message');
    expect(render('booking_to_accept', { ...booking, customer: null }, 'en').body).toBe('A customer booked AC cleaning for Sat 21 Nov, 10:00.');
  });

  it('every type has words for every reason it can carry', () => {
    for (const reason of ['amount_mismatch', 'unreadable', 'not_received', 'other']) {
      expect(render('payment_rejected', { ...booking, reason }, 'en').body.length).toBeGreaterThan(10);
    }
    const types: NotificationType[] = [
      'booking_confirmed', 'booking_declined', 'booking_expired', 'booking_cancelled_by_provider', 'booking_no_show', 'operator_on_the_way', 'job_started',
      'reschedule_accepted', 'reschedule_declined', 'reschedule_expired', 'invoice_ready', 'payment_reminder', 'payment_rejected', 'payment_confirmed',
      'booking_to_accept', 'reschedule_to_answer', 'proof_to_confirm', 'running_late', 'day_off_to_answer', 'booking_cancelled_by_customer',
      'technician_didnt_come', 'team_job_on_the_way', 'team_job_started', 'team_job_finished', 'payment_received', 'member_joined', 'new_job',
      'photos_needed', 'cash_to_confirm', 'job_unassigned', 'job_cancelled', 'job_rescheduled', 'days_off_approved', 'days_off_declined', 'chat_message',
      'quote_request_declined', 'quote_request_expired', 'quote_to_send', 'quote_request_withdrawn', 'quote_brief_edited',
      'quote_received', 'quote_revised', 'quote_expired', 'team_quote_expired',
      'quote_accepted', 'deposit_reminder', 'deposit_expired', 'team_deposit_expired',
      'pic_assigned', 'pic_changed', 'team_pic_assigned', 'team_pic_changed', 'pic_missing', 'pic_new', 'pic_removed',
      'booking_cancelled_refund', 'booking_cancelled_no_refund', 'refund_sent', 'team_booking_cancelled', 'refund_due',
      'report_reply', 'report_action', 'report_resolved', 'refund_requested', 'report_refund_sent', 'pay_by_transfer', 'invoice_reopened', 'invoice_to_fix',
      'business_suspended', 'business_reinstated', 'booking_provider_unavailable',
      'review_asked', 'review_hidden', 'review_kept', 'review_unhidden', 'review_flag_asked', 'review_flag_hidden', 'review_flag_kept', 'review_flag_unhidden',
      'statement_to_pay', 'statement_waived', 'statement_overdue', 'statement_bookings_paused', 'statement_proof_rejected', 'statement_paid',
      'account_warned', 'account_banned', 'account_unbanned', 'booking_cancelled_ban', 'team_booking_customer_banned',
      'payment_method_approved', 'payment_method_rejected', 'category_suggestion_merged', 'category_suggestion_declined',
    ];
    for (const type of types) {
      const words = render(type, { ...booking, amount: 1000, n: 1, reason: 'other', operator: 'Agus', name: 'Agus', role: 'operator', dates: ['2026-12-20'], from: 'Tara', until: booking.when, report: 'RPT-2701-0001', day: '2027-01-07', month: '2026-12', overdue: false, flagReason: 'other', sanctionReason: 'other', hasNote: false, methodKind: 'bank', paymentRejectReason: 'other', suggestionDeclineReason: 'other' }, 'en');
      expect(words.title, type).not.toMatch(/undefined|null|\{/);
      expect(words.body, type).not.toMatch(/undefined|null|\{/);
    }
  });

  it('reports (13.1): the report’s reference, the refund date as a day, and who sent the refund', () => {
    expect(render('refund_requested', { ...booking, amount: 50_000, day: '2027-01-07' }, 'en')).toEqual({
      title: 'Refund requested',
      body: 'Sernus asks you to refund Rp\u00a050.000 to Tara for SRN-2611-4821 by Thu 7 Jan. Upload the transfer proof.',
    });
    expect(render('report_refund_sent', { ...booking, amount: 50_000, byProvider: false }, 'en').body).toBe('Sernus sent your Rp\u00a050.000 refund for SRN-2611-4821. Open the report to see the proof.');
    expect(render('report_refund_sent', { ...booking, amount: 50_000, byProvider: true }, 'en').body).toBe('AC Teknik Jaya sent your Rp\u00a050.000 refund for SRN-2611-4821. Open the report to see the proof.');
    expect(render('report_resolved', { report: 'RPT-2701-0001', business: null }, 'en')).toEqual({ title: 'Report resolved', body: 'Sernus resolved RPT-2701-0001. Open it to read the note.' });
  });

  it('statements (13.2): the month in words, the amount and the due day', () => {
    const f = { ref: 'ADM-2612-0001', month: '2026-12', amount: 25_000, day: '2027-01-15' };
    expect(render('statement_to_pay', f, 'en')).toEqual({ title: 'Admin fee due', body: 'Your December 2026 statement ADM-2612-0001: pay Rp\u00a025.000 to Sernus by Fri 15 Jan.' });
    expect(render('statement_waived', f, 'en')).toEqual({ title: 'Admin fee waived', body: 'Your December 2026 statement ADM-2612-0001 is ready. Nothing to pay this month.' });
    expect(render('statement_overdue', f, 'en').body).toBe('ADM-2612-0001 was due Fri 15 Jan. Pay it within 7 days or new bookings pause.');
    expect(render('statement_bookings_paused', f, 'en').body).toBe('ADM-2612-0001 is still unpaid, so customers can’t book you. Pay it to take bookings again.');
    expect(render('statement_proof_rejected', { ...f, overdue: false }, 'en').body).toBe('Sernus couldn’t match your proof for ADM-2612-0001. Open it to see why and send it again.');
    expect(render('statement_paid', f, 'en')).toEqual({ title: 'Admin fee paid', body: 'Sernus received Rp\u00a025.000 for ADM-2612-0001. Thank you.' });
  });

  it('suspension (13.3): Sernus’s reason, and the customer’s cancelled booking', () => {
    expect(render('business_suspended', { reason: 'Customers paid outside Sernus' }, 'en')).toEqual({ title: 'Business suspended', body: 'Sernus suspended your business: Customers paid outside Sernus. Confirmed bookings go ahead; contact Sernus support.' });
    expect(render('business_reinstated', {}, 'en')).toEqual({ title: 'Business live again', body: 'Sernus reinstated your business. Customers can find and book you again.' });
    expect(render('booking_provider_unavailable', booking, 'en')).toEqual({ title: 'Booking cancelled', body: 'AC Teknik Jaya can’t take SRN-2611-4821 right now, so it was cancelled. Try another provider.' });
  });

  it('warnings and bans (13.3): the reason in words, only a mention of Sernus’s note, and the cancelled bookings', () => {
    expect(render('account_warned', { sanctionReason: 'no_shows', hasNote: true }, 'en')).toEqual({
      title: 'A warning from Sernus',
      body: 'Sernus warned you about missed bookings. Sernus left you a note.',
    });
    expect(render('account_banned', { sanctionReason: 'paying_outside', hasNote: false }, 'en')).toEqual({
      title: 'Your account is suspended',
      body: 'Sernus suspended your account for paying providers outside Sernus. You can’t book or chat; bookings already confirmed go ahead.',
    });
    expect(render('account_unbanned', {}, 'en')).toEqual({ title: 'Your account is active again', body: 'Sernus lifted the suspension. You can book and chat again.' });
  });

  it('payment method re-review (13.3): which method, why it was turned down, and only that a note exists', () => {
    expect(render('category_suggestion_merged', {}, 'en')).toEqual({ title: 'Category updated', body: 'Sernus moved your business from Other to a listed category. Check your profile and services.' });
    expect(render('category_suggestion_declined', { suggestionDeclineReason: 'existing_fits' }, 'en')).toEqual({
      title: 'Category not added',
      body: 'Sernus didn’t add the category you suggested: an existing category fits your business. You stay in Other and can suggest another.',
    });
    expect(render('payment_method_approved', { methodKind: 'bank' }, 'en')).toEqual({ title: 'Payment method approved', body: 'Sernus approved your new bank account. Customers can pay into it now.' });
    expect(render('payment_method_approved', { methodKind: 'qris' }, 'en').body).toBe('Sernus approved your new QRIS. Customers can pay into it now.');
    expect(render('payment_method_rejected', { methodKind: 'bank', paymentRejectReason: 'name_mismatch', hasNote: true }, 'en')).toEqual({
      title: 'Payment method not approved',
      body: 'Sernus didn’t approve your new bank account: the account isn’t in your or your business’s name. It was removed. Sernus left you a note.',
    });
    expect(render('payment_method_rejected', { methodKind: 'qris', paymentRejectReason: 'qris_unreadable', hasNote: false }, 'en').body).toBe(
      'Sernus didn’t approve your new QRIS: the QRIS can’t be read. It was removed.',
    );
    expect(render('booking_cancelled_ban', booking, 'en')).toEqual({ title: 'Booking cancelled', body: 'SRN-2611-4821 with AC Teknik Jaya was cancelled because your account is suspended.' });
    expect(render('team_booking_customer_banned', { ...booking, customer: 'Tara' }, 'en')).toEqual({
      title: 'Booking cancelled by Sernus',
      body: 'Sernus banned Tara, so SRN-2611-4821 was cancelled. The time is free again.',
    });
  });

  it('review decisions (13.3): the flag’s reason in words, the ask deadline, and only a mention of Sernus’s note', () => {
    const until = '2027-01-12T03:00:00.000Z';
    expect(render('review_asked', { ...booking, flagReason: 'personal_details', until, hasNote: true }, 'en')).toEqual({
      title: 'Please check your review',
      body: 'Sernus got a concern about your review of AC Teknik Jaya: it shares personal details. You can edit or delete it until Tue 12 Jan, 10:00. Sernus left you a note.',
    });
    expect(render('review_hidden', { ...booking, flagReason: 'rude_or_threatening', hasNote: false }, 'en').body).toBe('Your review of AC Teknik Jaya was hidden because it’s rude or threatening.');
    expect(render('review_flag_asked', { ...booking, until, hasNote: false }, 'en').body).toBe('Tara can edit or delete their review until Tue 12 Jan, 10:00.');
    expect(render('review_flag_kept', { ...booking, hasNote: true }, 'en')).toEqual({ title: 'Sernus kept the review you flagged', body: 'Tara’s review stays on your profile. Sernus left you a note.' });
  });
});
