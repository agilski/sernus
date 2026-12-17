import { Inject, Injectable } from '@nestjs/common';
import {
  CATEGORY_TAB,
  CustomerTab,
  DEFAULT_CHANNELS,
  NOTIFICATION_RETENTION_DAYS,
  NOTIFICATIONS_PAGE_MAX,
  ProviderTab,
  type CustomerNotificationPage,
  type Locale,
  type MarkNotificationsReadRequest,
  type NotificationListQuery,
  type NotificationPreferences,
  type NotificationSummary,
  type NotificationTab,
  type NotificationView,
  type ProviderMemberRole,
  type ProviderNotificationPage,
  type UpdateNotificationPreferencesRequest,
} from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { render } from '../domain/render.js';
import { NOTIFICATION_FACTS, NOTIFICATION_STORE, type NotificationFacts, type NotificationRow, type NotificationStore, type Reader } from './ports/notification.ports.js';
import { PUSH_QUEUE, type PushQueue } from './ports/push.ports.js';

/** Pushes are only a delivery record: a week is enough to look into a complaint. */
export const PUSH_RETENTION_DAYS = 7;

/** The member reading the provider list: their org and role from the membership. */
export interface ReadingMember {
  userId: string;
  orgId: string;
  role: ProviderMemberRole;
}

/** Who is asking: a customer, or a staff member of a business. */
export type Asker = { kind: 'customer'; userId: string } | { kind: 'staff'; member: ReadingMember };

const MANAGERS: ReadonlySet<ProviderMemberRole> = new Set(['owner', 'admin']);
const DAY = 86_400_000;

const readerOf = (asker: Asker): Reader =>
  asker.kind === 'customer'
    ? { userId: asker.userId, orgId: null, manager: false }
    : { userId: asker.member.userId, orgId: asker.member.orgId, manager: MANAGERS.has(asker.member.role) };

const badCursor = () => new RuleViolationError('INVALID_CURSOR', 'That cursor isn’t from this list');

const encode = (row: NotificationRow) => Buffer.from(`${row.createdAt.getTime()}.${row.id}`).toString('base64url');
const decode = (cursor: string): { at: Date; id: string } => {
  const [ms, id] = Buffer.from(cursor, 'base64url').toString().split('.');
  const at = new Date(Number(ms));
  if (!id || Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/.test(id)) throw badCursor();
  return { at, id };
};

/** C05 and P09: the lists, the bell and dots, mark read, tab visits and channel preferences. */
@Injectable()
export class NotificationsUseCase {
  constructor(
    @Inject(NOTIFICATION_STORE) private readonly store: NotificationStore,
    @Inject(NOTIFICATION_FACTS) private readonly facts: NotificationFacts,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async customerPage(userId: string, query: NotificationListQuery, limit = NOTIFICATIONS_PAGE_MAX): Promise<CustomerNotificationPage> {
    const reader = readerOf({ kind: 'customer', userId });
    const before = query.cursor ? decode(query.cursor) : undefined;
    const rows = await this.store.updates(reader, { before, limit: limit + 1 });
    const locale = await this.facts.localeOf(userId);
    const page = rows.slice(0, limit);
    return { items: page.map((r) => view(r, locale)), nextCursor: rows.length > limit ? encode(page.at(-1)!) : null };
  }

  async providerPage(member: ReadingMember, query: NotificationListQuery, limit = NOTIFICATIONS_PAGE_MAX): Promise<ProviderNotificationPage> {
    const reader = readerOf({ kind: 'staff', member });
    const before = query.cursor ? decode(query.cursor) : undefined;
    const [actions, rows, locale] = await Promise.all([
      before ? Promise.resolve([]) : this.store.openActions(reader),
      this.store.updates(reader, { before, limit: limit + 1 }),
      this.facts.localeOf(member.userId),
    ]);
    const page = rows.slice(0, limit);
    return { needsAction: actions.map((r) => view(r, locale)), updates: page.map((r) => view(r, locale)), nextCursor: rows.length > limit ? encode(page.at(-1)!) : null };
  }

  async summary(asker: Asker): Promise<NotificationSummary> {
    const reader = readerOf(asker);
    const userId = reader.userId;
    const [counts, newest, visits] = await Promise.all([this.store.counts(reader), this.store.newestByCategory(reader), this.store.tabVisits(userId)]);
    const side = asker.kind === 'customer' ? CATEGORY_TAB.customer : CATEGORY_TAB.provider;
    const tabs: readonly NotificationTab[] = asker.kind === 'customer' ? CustomerTab.options : ProviderTab.options;
    const dots: Record<string, boolean> = Object.fromEntries(tabs.map((t) => [t, false]));
    for (const [category, at] of newest) {
      const tab = side[category];
      if (!tab) continue;
      const seen = visits.get(tab);
      if (!seen || at > seen) dots[tab] = true;
    }
    return { bellCount: counts.openActions + counts.unreadUpdates, dots };
  }

  async markRead(asker: Asker, request: MarkNotificationsReadRequest): Promise<NotificationSummary> {
    await this.store.markRead(readerOf(asker), 'all' in request ? 'all' : request.ids, this.clock.now());
    return this.summary(asker);
  }

  /** The app opened a tab: its dot clears until something newer arrives. */
  async visitTab(asker: Asker, tab: NotificationTab): Promise<NotificationSummary> {
    const tabs: readonly string[] = asker.kind === 'customer' ? CustomerTab.options : ProviderTab.options;
    if (!tabs.includes(tab)) throw new RuleViolationError('UNKNOWN_TAB', 'That tab isn’t in this app', { tabs });
    await this.store.visitTab(readerOf(asker).userId, tab, this.clock.now());
    return this.summary(asker);
  }

  async preferences(userId: string): Promise<NotificationPreferences> {
    return { channels: { ...DEFAULT_CHANNELS, ...(await this.store.preferences(userId)) } };
  }

  async setPreferences(userId: string, request: UpdateNotificationPreferencesRequest): Promise<NotificationPreferences> {
    const changes = Object.fromEntries(Object.entries(request.channels).filter(([, v]) => v !== undefined));
    await this.store.setPreferences(userId, changes);
    return this.preferences(userId);
  }
}

/** Housekeeping (daily): updates and resolved items older than 90 days go; open Needs action stays. */
@Injectable()
export class PurgeNotificationsUseCase {
  constructor(
    @Inject(NOTIFICATION_STORE) private readonly store: NotificationStore,
    @Inject(PUSH_QUEUE) private readonly pushes: PushQueue,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** How many lines it deleted. Pushes (sent or not) go after PUSH_RETENTION_DAYS. */
  async execute(): Promise<number> {
    const now = this.clock.now().getTime();
    await this.pushes.purge(new Date(now - PUSH_RETENTION_DAYS * DAY));
    return this.store.purge(new Date(now - NOTIFICATION_RETENTION_DAYS * DAY));
  }
}

const view = (r: NotificationRow, locale: Locale): NotificationView => ({
  id: r.id,
  kind: r.kind,
  category: r.category,
  tone: r.tone,
  ...render(r.type, r.facts, locale),
  link: r.link,
  createdAt: r.createdAt.toISOString(),
  readAt: r.readAt?.toISOString() ?? null,
  resolvedAt: r.resolvedAt?.toISOString() ?? null,
});
