import { PUSH_QUIET_FROM_MINUTE, PUSH_QUIET_UNTIL_MINUTE } from '@sernus/contracts';
import { addDays, localDate, minuteOfDay, utcAt } from '../../../shared/domain/zoned-time.js';
import type { NotificationType } from './notification-rules.js';

/**
 * Which lines also push, how urgently, and when (roadmap 10.2, owner decided). Channel switches and
 * whether the app is open are checked when the push is sent.
 */

/**
 * The Owner's and Admins' updates on jobs they aren't on would buzz the office all day, and the
 * customer's review request is a quiet nudge (11.1): in-app only.
 */
const IN_APP_ONLY: ReadonlySet<NotificationType> = new Set(['team_job_on_the_way', 'team_job_started', 'team_job_finished', 'review_request']);
export const pushes = (type: NotificationType): boolean => !IN_APP_ONLY.has(type);

const HIGH: ReadonlySet<NotificationType> = new Set(['booking_to_accept', 'new_job', 'pic_new', 'chat_message']);
export const highPriority = (type: NotificationType): boolean => HIGH.has(type);

/** Goes out even in quiet hours: a new booking for the Owner and Admins (not its reminders). */
const NIGHT_OK: ReadonlySet<NotificationType> = new Set(['booking_to_accept']);

/**
 * When a push due at `at` may go out: null for now, else 06:00 on the business's clock (19:00–06:00
 * is quiet). `nudge`: a reminder about an open item, which always waits.
 */
export function heldUntil(input: { type: NotificationType; at: Date; timeZone: string; nudge: boolean }): Date | null {
  if (!input.nudge && NIGHT_OK.has(input.type)) return null;
  const minute = minuteOfDay(input.at, input.timeZone);
  if (minute >= PUSH_QUIET_UNTIL_MINUTE && minute < PUSH_QUIET_FROM_MINUTE) return null;
  const today = localDate(input.at, input.timeZone);
  return utcAt(minute >= PUSH_QUIET_FROM_MINUTE ? addDays(today, 1) : today, PUSH_QUIET_UNTIL_MINUTE, input.timeZone);
}
