import { describe, expect, it } from 'vitest';
import { heldUntil, highPriority, pushes } from './push-rules.js';

const jakarta = 'Asia/Jakarta'; // UTC+7
const wib = (hhmm: string, day = '2026-11-21') => new Date(`${day}T${hhmm}:00+07:00`);

describe('push rules (roadmap 10.2, owner decided)', () => {
  it('every line pushes except the office’s updates on jobs they aren’t on', () => {
    for (const type of ['team_job_on_the_way', 'team_job_started', 'team_job_finished'] as const) expect(pushes(type)).toBe(false);
    // The review request is a quiet line (owner decided, 11.1); replies and new reviews push.
    expect(pushes('review_request')).toBe(false);
    for (const type of ['review_replied', 'new_review', 'review_edited'] as const) expect(pushes(type)).toBe(true);
    for (const type of ['booking_to_accept', 'booking_confirmed', 'chat_message', 'new_job', 'payment_reminder', 'running_late', 'job_soon'] as const) expect(pushes(type)).toBe(true);
  });

  it('a new booking, a new job and chat go out at high priority', () => {
    expect(['booking_to_accept', 'new_job', 'pic_new', 'chat_message'].every((t) => highPriority(t as never))).toBe(true);
    expect(highPriority('booking_confirmed')).toBe(false);
    expect(highPriority('payment_reminder')).toBe(false);
  });

  it('from 19:00 to 06:00 on the business’s clock a push waits until 06:00', () => {
    expect(heldUntil({ type: 'chat_message', at: wib('18:59'), timeZone: jakarta, nudge: false })).toBeNull();
    expect(heldUntil({ type: 'chat_message', at: wib('19:00'), timeZone: jakarta, nudge: false })).toEqual(wib('06:00', '2026-11-22'));
    expect(heldUntil({ type: 'chat_message', at: wib('23:30'), timeZone: jakarta, nudge: false })).toEqual(wib('06:00', '2026-11-22'));
    expect(heldUntil({ type: 'payment_reminder', at: wib('02:00'), timeZone: jakarta, nudge: false })).toEqual(wib('06:00'));
    expect(heldUntil({ type: 'chat_message', at: wib('06:00'), timeZone: jakarta, nudge: false })).toBeNull();
  });

  it('the clock is the business’s: 19:30 in Jayapura is 17:30 in Jakarta', () => {
    const at = new Date('2026-11-21T10:30:00Z'); // 19:30 WIT, 17:30 WIB
    expect(heldUntil({ type: 'chat_message', at, timeZone: 'Asia/Jayapura', nudge: false })).toEqual(new Date('2026-11-21T21:00:00Z'));
    expect(heldUntil({ type: 'chat_message', at, timeZone: jakarta, nudge: false })).toBeNull();
  });

  it('only a new booking for the Owner and Admins goes out at night; its reminders wait like the rest', () => {
    expect(heldUntil({ type: 'booking_to_accept', at: wib('23:00'), timeZone: jakarta, nudge: false })).toBeNull();
    expect(heldUntil({ type: 'booking_to_accept', at: wib('23:00'), timeZone: jakarta, nudge: true })).toEqual(wib('06:00', '2026-11-22'));
  });
});
