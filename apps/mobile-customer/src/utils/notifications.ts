import { Id, PushData, type NotificationCategory, type NotificationLink } from '@sernus/contracts';
import type { Href } from 'expo-router';

import { dateOn } from './booking-dates';

/** A line's age as C05 writes it: "Just now", "2 min ago", "2 hours ago", "Yesterday", "12 Nov". */
export type NotificationTime = { kind: 'justNow' } | { kind: 'minutes'; count: number } | { kind: 'hours'; count: number } | { kind: 'yesterday' } | { kind: 'date' };

const MINUTE = 60_000;

export function notificationTime(iso: string, now: Date, zone: string): NotificationTime {
  const age = Math.max(0, now.getTime() - Date.parse(iso));
  if (age < MINUTE) return { kind: 'justNow' };
  if (age < 60 * MINUTE) return { kind: 'minutes', count: Math.floor(age / MINUTE) };
  const day = dateOn(iso, zone);
  if (day === dateOn(now.toISOString(), zone)) return { kind: 'hours', count: Math.floor(age / (60 * MINUTE)) };
  if (day === dateOn(new Date(now.getTime() - 24 * 60 * MINUTE).toISOString(), zone)) return { kind: 'yesterday' };
  return { kind: 'date' };
}

/**
 * Where tapping a line (or its push) leads in the customer app: a quote's lines open its quote detail
 * (which shows Coming soon for states built later); reviews and reports open Coming soon until their
 * screens are built.
 */
export function notificationTarget(link: NotificationLink, category: NotificationCategory): Href {
  if (link.type === 'account') return '/profile';
  if (link.type === 'conversation') return { pathname: '/chat/[id]', params: { id: link.id } };
  if (link.type === 'booking') return category === 'quote' ? { pathname: '/quote/[id]', params: { id: link.id } } : { pathname: '/booking/[id]', params: { id: link.id } };
  return '/coming-soon';
}

/** A tapped push's data: which line it was and where it leads; null for anything else. */
export function pushTarget(data: unknown): { notificationId: string; href: Href } | null {
  const parsed = PushData.safeParse(data);
  if (!parsed.success || !Id.safeParse(parsed.data.linkId).success) return null;
  const { notificationId, category, linkType, linkId } = parsed.data;
  return { notificationId, href: notificationTarget({ type: linkType, id: linkId }, category) };
}
