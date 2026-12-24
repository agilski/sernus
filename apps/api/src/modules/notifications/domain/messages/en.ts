import type { Catalog } from '../render.js';

/**
 * English notification copy (the design's words where it has them: design.md → Reminder copy and the
 * handoff lines). Provider-written names (business, service) are shown as they were written.
 */
/** Sernus's note itself shows on the review (13.3); the line only says there is one. */
const sernusNote = (f: Record<string, string>) => (f.hasNote === 'true' ? ' Sernus left you a note.' : '');

export const en: Catalog = {
  intlLocale: 'en-GB',
  words: {
    aCustomer: 'A customer',
    theProvider: 'The provider',
    yourTechnician: 'Your technician',
    someone: 'Someone',
    range: (first, last, n) => `${first} to ${last} (${n} days)`,
    roles: { owner: 'Owner', admin: 'Admin', operator: 'Operator' },
    sanctionReasons: {
      abusive_behaviour: 'abusive behaviour',
      no_shows: 'missed bookings',
      paying_outside: 'paying providers outside Sernus',
      other: 'breaking the Sernus rules',
    },
    methodKinds: { bank: 'bank account', qris: 'QRIS' },
    paymentRejectReasons: {
      name_mismatch: 'the account isn’t in your or your business’s name',
      wrong_details: 'the details are wrong',
      qris_unreadable: 'the QRIS can’t be read',
      other: 'it doesn’t meet the Sernus rules',
    },
    suggestionDeclineReasons: {
      existing_fits: 'an existing category fits your business',
      not_offered: 'Sernus doesn’t list this kind of service',
      unclear: 'the suggestion wasn’t clear',
      other: 'it doesn’t fit the Sernus categories for now',
    },
    flagReasons: { rude_or_threatening: 'it’s rude or threatening', not_a_real_booking: 'it isn’t about a real booking', personal_details: 'it shares personal details', other: 'it breaks the review rules' },
  },
  types: {
    appointment_soon: (f) => ({ title: 'Your booking starts soon', body: `${f.business} comes at ${f.when} (${f.ref}).` }),
    booking_confirmed: (f) => ({ title: 'Booking confirmed', body: `${f.business} accepted ${f.ref} for ${f.when}.` }),
    booking_declined: (f) => ({ title: 'Booking declined', body: `${f.business} can’t take ${f.ref}. Try another time or provider.` }),
    booking_expired: (f) => ({ title: 'Booking not confirmed', body: `${f.business} didn’t answer ${f.ref} in time, so it was cancelled.` }),
    booking_cancelled_by_provider: (f) => ({ title: 'Booking cancelled', body: `${f.business} cancelled ${f.ref}. Open it to see why.` }),
    booking_no_show: (f) => ({ title: 'Booking cancelled', body: `${f.business} couldn’t find you for ${f.ref}.` }),
    operator_on_the_way: (f) => ({ title: `${f.operator} is on the way`, body: 'Track their live location.' }),
    job_started: (f) => ({ title: 'Work started', body: `${f.operator} started your ${f.service}.` }),
    reschedule_accepted: (f) => ({ title: 'New time confirmed', body: `${f.business} moved ${f.ref} to ${f.when}.` }),
    reschedule_declined: (f) => ({ title: 'Time change declined', body: `${f.business} kept ${f.ref} at its current time.` }),
    reschedule_expired: (f) => ({ title: 'Time change expired', body: `${f.business} didn’t answer in time, so ${f.ref} keeps its time.` }),
    invoice_ready: (f) => ({ title: 'Invoice ready', body: `Pay ${f.amount} to ${f.business}.` }),
    payment_reminder: (f) =>
      f.n === '1'
        ? { title: 'Payment due', body: `Pay ${f.amount} to ${f.business} for your ${f.service}.` }
        : f.n === '2'
          ? { title: 'Reminder', body: `${f.business} is waiting for ${f.amount}. Pay by transfer, QRIS or cash.` }
          : { title: 'Last reminder', body: `Please pay ${f.amount} to ${f.business}. If something is wrong, chat with them.` },
    payment_rejected: (f) => ({
      title: 'Payment not confirmed',
      body:
        f.reason === 'amount_mismatch'
          ? 'The amount doesn’t match. Upload a new proof.'
          : f.reason === 'unreadable'
            ? 'The proof can’t be read. Upload a new one.'
            : f.reason === 'not_received'
              ? `${f.business} hasn’t received it. Check your transfer and upload a new proof.`
              : `See ${f.business}’s note and upload a new proof.`,
    }),
    payment_confirmed: (f) =>
      f.deposit === 'true'
        ? { title: 'Deposit confirmed', body: `${f.business} confirmed your ${f.amount} deposit. ${f.ref} is booked.` }
        : { title: 'Payment confirmed', body: `${f.business} confirmed ${f.amount} for ${f.ref}. Thank you!` },
    deposit_reminder: (f) => ({ title: 'Deposit due', body: `Pay the ${f.amount} deposit to ${f.business} by ${f.until}, or ${f.ref} is cancelled.` }),
    deposit_expired: (f) => ({ title: 'Booking cancelled', body: `The deposit for ${f.ref} wasn’t paid in time, so the booking was cancelled.` }),
    pic_assigned: (f) => ({ title: 'Person in charge assigned', body: `${f.name} from ${f.business} is in charge of ${f.ref}.` }),
    pic_changed: (f) => ({ title: 'Person in charge changed', body: `${f.name} is now in charge of ${f.ref} for ${f.business}.` }),
    booking_cancelled_refund: (f) => ({ title: 'Booking cancelled', body: `${f.business} cancelled ${f.ref} and will refund ${f.amount}. Open it to see why.` }),
    booking_cancelled_no_refund: (f) => ({ title: 'Booking cancelled', body: `${f.business} cancelled ${f.ref} with no refund under the quote’s terms. Open it to see why.` }),
    report_refund_sent: (f) => ({ title: 'Refund sent', body: `${f.byProvider === 'true' ? f.business : 'Sernus'} sent your ${f.amount} refund for ${f.ref}. Open the report to see the proof.` }),
    pay_by_transfer: (f) => ({ title: 'Pay by transfer or QRIS', body: `Sernus asks you to pay ${f.business} for ${f.ref} by bank transfer or QRIS instead.` }),
    invoice_reopened: (f) => ({ title: 'Invoice being corrected', body: `${f.business} is fixing the invoice for ${f.ref}. You’ll get the new one to pay.` }),
    report_reply: (f) => ({ title: 'Sernus replied', body: `About report ${f.report}. Open it to read the reply.` }),
    report_action: (f) => ({ title: 'Sernus needs your reply', body: `About report ${f.report}. Open it to answer.` }),
    report_resolved: (f) => ({ title: 'Report resolved', body: `Sernus resolved ${f.report}. Open it to read the note.` }),
    refund_sent: (f) => ({ title: 'Refund sent', body: `${f.business} sent your ${f.amount} refund for ${f.ref}. Open it to see the proof.` }),
    review_request: (f) => ({ title: 'How was the service?', body: `Rate ${f.business} for your ${f.service}.` }),
    review_replied: (f) => ({ title: `${f.business} replied to your review`, body: `About your ${f.service}.` }),
    review_asked: (f) => ({ title: 'Please check your review', body: `Sernus got a concern about your review of ${f.business}: ${f.flagReason}. You can edit or delete it until ${f.until}.${sernusNote(f)}` }),
    review_hidden: (f) => ({ title: 'Sernus hid your review', body: `Your review of ${f.business} was hidden because ${f.flagReason}.${sernusNote(f)}` }),
    review_kept: (f) => ({ title: 'Your review stays up', body: `Sernus checked a concern about your review of ${f.business} and kept it.${sernusNote(f)}` }),
    review_unhidden: (f) => ({ title: 'Your review is back', body: `Sernus showed your review of ${f.business} again.${sernusNote(f)}` }),
    quote_request_declined: (f) => ({ title: 'Quote request declined', body: `${f.business} can’t take ${f.ref}. You can ask another provider.` }),
    quote_request_expired: (f) => ({ title: 'No quote in time', body: `${f.business} didn’t send a quote for ${f.ref} in time, so the request was cancelled.` }),
    quote_received: (f) => ({ title: 'Quote received', body: `${f.business} quoted ${f.amount} for ${f.ref}. Reply by ${f.until}.` }),
    quote_revised: (f) => ({ title: 'Quote updated', body: `${f.business} sent a new quote for ${f.ref}: ${f.amount}. Reply by ${f.until}.` }),
    quote_expired: (f) => ({ title: 'Quote expired', body: `The quote from ${f.business} for ${f.ref} expired. You can ask for a new one.` }),
    team_quote_expired: (f) => ({ title: 'Quote expired', body: `${f.customer} didn’t accept the quote for ${f.ref} in time.` }),
    quote_to_send: (f) => ({ title: 'New quote request', body: `${f.customer} asks for a quote: ${f.service}, from ${f.when}.` }),
    quote_request_withdrawn: (f) => ({ title: 'Quote request withdrawn', body: `${f.customer} withdrew ${f.ref}.` }),
    quote_accepted: (f) => ({ title: 'Quote accepted', body: `${f.customer} accepted the quote for ${f.ref}. ${f.deposit === 'true' ? 'A deposit is due before the job.' : 'It’s booked.'}` }),
    team_deposit_expired: (f) => ({ title: 'Deposit not paid', body: `${f.customer} didn’t pay the deposit for ${f.ref} in time. The days are free again.` }),
    team_pic_assigned: (f) => ({ title: 'Person in charge assigned', body: `${f.name} is in charge of ${f.ref} for ${f.customer}.` }),
    team_pic_changed: (f) => ({ title: 'Person in charge changed', body: `${f.name} is now in charge of ${f.ref} for ${f.customer}.` }),
    team_booking_cancelled: (f) => ({ title: 'Booking cancelled', body: `${f.ref} for ${f.customer} was cancelled. Refund: ${f.amount}.` }),
    refund_requested: (f) => ({ title: 'Refund requested', body: `Sernus asks you to refund ${f.amount} to ${f.customer} for ${f.ref} by ${f.day}. Upload the transfer proof.` }),
    business_suspended: (f) => ({ title: 'Business suspended', body: `Sernus suspended your business: ${f.reason}. Confirmed bookings go ahead; contact Sernus support.` }),
    account_warned: (f) => ({ title: 'A warning from Sernus', body: `Sernus warned you about ${f.sanctionReason}.${sernusNote(f)}` }),
    account_banned: (f) => ({
      title: 'Your account is suspended',
      body: `Sernus suspended your account for ${f.sanctionReason}. You can’t book or chat; bookings already confirmed go ahead.${sernusNote(f)}`,
    }),
    account_unbanned: () => ({ title: 'Your account is active again', body: 'Sernus lifted the suspension. You can book and chat again.' }),
    booking_cancelled_ban: (f) => ({ title: 'Booking cancelled', body: `${f.ref} with ${f.business} was cancelled because your account is suspended.` }),
    team_booking_customer_banned: (f) => ({ title: 'Booking cancelled by Sernus', body: `Sernus banned ${f.customer}, so ${f.ref} was cancelled. The time is free again.` }),
    payment_method_approved: (f) => ({ title: 'Payment method approved', body: `Sernus approved your new ${f.methodKind}. Customers can pay into it now.` }),
    payment_method_rejected: (f) => ({
      title: 'Payment method not approved',
      body: `Sernus didn’t approve your new ${f.methodKind}: ${f.paymentRejectReason}. It was removed.${sernusNote(f)}`,
    }),
    category_suggestion_merged: () => ({ title: 'Category updated', body: 'Sernus moved your business from Other to a listed category. Check your profile and services.' }),
    category_suggestion_declined: (f) => ({
      title: 'Category not added',
      body: `Sernus didn’t add the category you suggested: ${f.suggestionDeclineReason}. You stay in Other and can suggest another.`,
    }),
    business_reinstated: () => ({ title: 'Business live again', body: 'Sernus reinstated your business. Customers can find and book you again.' }),
    booking_provider_unavailable: (f) => ({ title: 'Booking cancelled', body: `${f.business} can’t take ${f.ref} right now, so it was cancelled. Try another provider.` }),
    statement_to_pay: (f) => ({ title: 'Admin fee due', body: `Your ${f.month} statement ${f.ref}: pay ${f.amount} to Sernus by ${f.day}.` }),
    statement_waived: (f) => ({ title: 'Admin fee waived', body: `Your ${f.month} statement ${f.ref} is ready. Nothing to pay this month.` }),
    statement_overdue: (f) => ({ title: 'Admin fee overdue', body: `${f.ref} was due ${f.day}. Pay it within 7 days or new bookings pause.` }),
    statement_bookings_paused: (f) => ({ title: 'New bookings paused', body: `${f.ref} is still unpaid, so customers can’t book you. Pay it to take bookings again.` }),
    statement_proof_rejected: (f) => ({ title: 'Proof not accepted', body: `Sernus couldn’t match your proof for ${f.ref}. Open it to see why and send it again.` }),
    statement_paid: (f) => ({ title: 'Admin fee paid', body: `Sernus received ${f.amount} for ${f.ref}. Thank you.` }),
    invoice_to_fix: (f) => ({ title: 'Fix the invoice', body: `Sernus reopened the invoice for ${f.ref}. Correct it and send it again.` }),
    refund_due: (f) => ({ title: 'Refund due', body: `Transfer ${f.amount} to ${f.customer} for ${f.ref} by ${f.until} and upload the proof.` }),
    pic_missing: (f) => ({ title: 'No person in charge yet', body: `${f.ref} for ${f.customer} starts ${f.when}. Assign a person in charge.` }),
    quote_brief_edited: (f) => ({ title: `${f.customer} edited their request`, body: f.datesChanged === 'true' ? `${f.ref} now starts ${f.when}. Check the brief.` : `Check the new brief for ${f.ref}.` }),
    booking_to_accept: (f) => ({ title: 'New booking to accept', body: `${f.customer} booked ${f.service} for ${f.when}.` }),
    reschedule_to_answer: (f) => ({ title: 'Time change requested', body: `${f.customer} asks to move ${f.ref} to ${f.when}.` }),
    proof_to_confirm: (f) => ({ title: 'Payment proof to confirm', body: `${f.customer} sent payment proof for ${f.ref}. Confirm or reject it.` }),
    running_late: (f) => ({ title: `${f.operator} is running late`, body: `${f.ref} for ${f.customer} hasn’t started yet. Check with them.` }),
    day_off_to_answer: (f) => ({ title: 'Days off to approve', body: `${f.name} asked for ${f.dates}.` }),
    booking_cancelled_by_customer: (f) => ({ title: 'Booking cancelled', body: `${f.customer} cancelled ${f.ref} (${f.when}).` }),
    technician_didnt_come: (f) => ({ title: 'Customer says nobody came', body: `${f.customer} cancelled ${f.ref}: the technician didn’t come.` }),
    team_job_on_the_way: (f) => ({ title: `${f.operator} is on the way`, body: `${f.ref} · ${f.service} for ${f.customer}.` }),
    team_job_started: (f) => ({ title: `${f.operator} started work`, body: `${f.ref} · ${f.service} for ${f.customer}.` }),
    team_job_finished: (f) => ({ title: `${f.operator} finished ${f.ref}`, body: 'Check the invoice and send it.' }),
    payment_received: (f) => ({
      title: 'Payment received',
      body: f.deposit === 'true' ? `The ${f.amount} deposit for ${f.ref} is confirmed. The job is booked.` : `${f.amount} for ${f.ref} is confirmed. The booking is completed.`,
    }),
    new_review: (f) => ({ title: `New ${f.rating}-star review`, body: `${f.customer} reviewed ${f.service} (${f.ref}).` }),
    review_edited: (f) => ({ title: `${f.customer} edited their review`, body: `Now ${f.rating} stars. Check your reply still fits.` }),
    review_flag_asked: (f) => ({ title: 'Sernus asked the customer', body: `${f.customer} can edit or delete their review until ${f.until}.${sernusNote(f)}` }),
    review_flag_hidden: (f) => ({ title: 'Sernus hid the review you flagged', body: `${f.customer}’s review no longer counts toward your rating.${sernusNote(f)}` }),
    review_flag_kept: (f) => ({ title: 'Sernus kept the review you flagged', body: `${f.customer}’s review stays on your profile.${sernusNote(f)}` }),
    review_flag_unhidden: (f) => ({ title: 'Sernus showed a review again', body: `${f.customer}’s review counts toward your rating again.${sernusNote(f)}` }),
    member_joined: (f) => ({ title: `${f.name} joined the team`, body: `As ${f.role}.` }),
    job_soon: (f) => ({ title: 'Job starting soon', body: `${f.service} for ${f.customer} at ${f.when} (${f.ref}). You can start the trip now.` }),
    new_job: (f) => ({ title: 'New job assigned', body: `${f.service} for ${f.customer} on ${f.when} (${f.ref}).` }),
    photos_needed: (f) => ({ title: 'Work photos needed', body: `Add at least one photo to finish ${f.ref}.` }),
    cash_to_confirm: (f) => ({ title: `Confirm cash for ${f.ref}`, body: `${f.customer} says they paid ${f.amount} in cash. Confirm you received it.` }),
    pic_new: (f) => ({ title: 'You’re in charge', body: `${f.service} for ${f.customer} from ${f.when} (${f.ref}).` }),
    pic_removed: (f) => ({ title: 'No longer in charge', body: `Someone else is now in charge of ${f.ref}.` }),
    job_unassigned: (f) => ({ title: 'Job moved to someone else', body: `${f.ref} on ${f.when} is no longer yours.` }),
    job_cancelled: (f) => ({ title: 'Job cancelled', body: `${f.ref} on ${f.when} was cancelled.` }),
    job_rescheduled: (f) => ({ title: 'Job moved', body: `${f.ref} is now on ${f.when}.` }),
    days_off_approved: (f) => ({ title: 'Days off approved', body: `${f.dates}.` }),
    days_off_declined: (f) => ({ title: 'Days off declined', body: `${f.dates}.` }),
    chat_message: (f) => ({ title: f.from ? `New message from ${f.from}` : 'New message', body: 'Open the chat to reply.' }),
  },
};
