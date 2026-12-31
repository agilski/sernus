import { useAuth } from '@sernus/mobile-core';
import type { ChatThreadSummary } from '@sernus/contracts';
import { formatTime, isLocale, type Locale } from '@sernus/i18n';
import { Button, Skeleton, SkeletonBlock, SkeletonText, Text, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { LineIcon } from '@/components/line-icon';
import { LogInPill } from '@/components/log-in-pill';
import { ProfileButton } from '@/components/profile-button';
import { useChatThreads } from '@/hooks/use-chats';
import { useNow } from '@/hooks/use-now';
import { dayKind, previewSender, shortDate } from '@/utils/chat';
import { deviceTimeZone } from '@/utils/clock';

/** C07 Chats; guests get the way in instead (like guest Bookings, owner decided 2027-02-14). */
export function ChatsScreen() {
  const { status } = useAuth();
  if (status === 'signedIn') return <Chats />;
  return <GuestChats />;
}

function Header({ trailing }: { trailing: React.ReactNode }) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.top}>
      <Text variant="h3" weight="bold" accessibilityRole="header">
        {t('chat.title')}
      </Text>
      {trailing}
    </View>
  );
}

/** No frame yet: guest Bookings' layout with chat's own words (handoff → For design). */
function GuestChats() {
  const { t } = useTranslation('customer');
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.guestTop}>
        <Header trailing={<LogInPill />} />
      </View>
      <View style={styles.guest}>
        <View style={styles.art} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <LineIcon name="chat" size={48} color={colors.brand.primary} strokeWidth={1.8} />
        </View>
        <Text variant="h3" weight="bold" style={styles.center}>
          {t('chat.guest.title')}
        </Text>
        <Text tone="muted" style={styles.center}>
          {t('chat.guest.body')}
        </Text>
        <View style={styles.guestButton}>
          <Button label={t('chat.guest.logIn')} onPress={() => router.push('/log-in')} />
        </View>
        <Pressable accessibilityRole="button" onPress={() => router.push('/sign-up')} hitSlop={spacing[2]}>
          <Text weight="bold" tone="brand">
            {t('chat.guest.createAccount')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function Chats() {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const zone = deviceTimeZone();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const list = useChatThreads();
  // First load, or loading again after Try again on a failed one.
  const loading = list.isPending || (list.isError && list.isFetching);
  const skeleton = useShowSkeleton(loading);
  const now = new Date(useNow(false));

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.topLine}>
        <Header trailing={<ProfileButton />} />
      </View>
      <FlatList
        data={list.isSuccess ? list.items : []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[6] }]}
        renderItem={({ item }) => <ChatRow item={item} now={now} locale={locale} zone={zone} onOpen={() => router.push({ pathname: '/chat/[id]', params: { id: item.id } })} />}
        ListEmptyComponent={
          loading ? (
            skeleton ? <ChatsSkeleton /> : undefined
          ) : list.isError ? (
            <View style={styles.empty}>
              <Text tone="muted" style={styles.center}>
                {t('chat.loadFailed')}
              </Text>
              <View style={styles.emptyButton}>
                <Button size="md" label={t('chat.tryAgain')} onPress={() => void list.refetch()} />
              </View>
            </View>
          ) : (
            <View style={styles.empty}>
              <View style={styles.emptyArt}>
                <LineIcon name="chat" size={36} color={colors.brand.primary} strokeWidth={1.8} />
              </View>
              <Text variant="h3" weight="bold" style={styles.center}>
                {t('chat.empty.title')}
              </Text>
              <Text tone="muted" style={styles.center}>
                {t('chat.empty.body')}
              </Text>
              <View style={styles.emptyButton}>
                <Button size="md" label={t('chat.empty.findProvider')} onPress={() => router.navigate('/providers')} />
              </View>
            </View>
          )
        }
        ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator color={colors.brand.primary} style={styles.more} /> : undefined}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        onEndReachedThreshold={0.5}
        refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} colors={[colors.brand.primary]} />}
      />
    </View>
  );
}

interface ChatRowProps {
  item: ChatThreadSummary;
  now: Date;
  locale: Locale;
  zone: string;
  onOpen: () => void;
}

/** A Chats row: initials, provider, when, who wrote last, and the unread count (time and text go strong while unread). */
function ChatRow({ item, now, locale, zone, onOpen }: ChatRowProps) {
  const { t } = useTranslation('customer');
  const last = item.lastMessage;
  const unread = item.unreadCount > 0;
  const day = dayKind(last.sentAt, now, zone);
  const when = day === 'today' ? formatTime(last.sentAt, locale, zone) : day === 'yesterday' ? t('chat.yesterday') : shortDate(last.sentAt, locale, zone);
  const text = last.body ?? (last.kind === 'photo' ? t('chat.lastPhoto') : t('chat.lastBooking'));
  const sender = previewSender(last, item.customer.userId);
  const preview = sender?.kind === 'you' ? t('chat.you', { text }) : sender ? t('chat.from', { name: sender.name, text }) : text;
  const name = item.provider.name ?? '';

  return (
    <Pressable testID={`chat-${item.id}`} accessibilityRole="button" onPress={onOpen} style={styles.row}>
      <Avatar name={name} size={44} />
      <View style={styles.rowText}>
        <View style={styles.rowLine}>
          <Text weight="bold" numberOfLines={1} style={styles.flex}>
            {name}
          </Text>
          <Text variant="caption" weight="medium" style={{ color: unread ? colors.brand.primary : colors.neutral.muted }}>
            {when}
          </Text>
        </View>
        <View style={styles.rowLine}>
          <Text variant="label" weight={unread ? 'semibold' : 'regular'} tone={unread ? undefined : 'muted'} numberOfLines={1} style={styles.flex}>
            {preview}
          </Text>
          {unread && (
            <View accessible accessibilityLabel={t('chat.unreadLabel', { count: item.unreadCount })} style={styles.badge}>
              <Text variant="caption" weight="bold" style={styles.badgeText}>
                {item.unreadCount}
              </Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

/** Each placeholder row's name, time and preview bars, and whether it has the unread count (C07 Chats / Loading). */
const SKELETON_ROWS = [
  { name: 104, time: 31, preview: 230, unread: true },
  { name: 121, time: 54, preview: 230, unread: true },
  { name: 170, time: 33, preview: 230, unread: false },
];

/** The list while it loads: the white rows with the avatar, name, time, preview and count as grey blocks. */
function ChatsSkeleton() {
  return (
    <Skeleton>
      {SKELETON_ROWS.map((row, i) => (
        <View key={i} style={styles.row}>
          <SkeletonBlock width={44} height={44} radius={22} />
          <View style={styles.rowText}>
            <View style={styles.rowLine}>
              <View style={styles.flex}>
                <SkeletonText variant="body" width={row.name} />
              </View>
              <SkeletonText variant="caption" width={row.time} />
            </View>
            <View style={styles.rowLine}>
              <View style={styles.flex}>
                <SkeletonText variant="label" width={row.preview} />
              </View>
              {row.unread && <SkeletonBlock width={22} height={22} radius={11} />}
            </View>
          </View>
        </View>
      ))}
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  top: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: spacing[4], backgroundColor: colors.neutral.white },
  topLine: { borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  guestTop: { paddingRight: spacing[4], backgroundColor: colors.neutral.white },
  content: { flexGrow: 1 },
  // Figma C07 Chats / All: 76 px white rows split by a line, a 44 px avatar.
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: spacing[4], backgroundColor: colors.neutral.white, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  rowText: { flex: 1, gap: spacing[1] },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  flex: { flex: 1 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.brand.primary, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: colors.neutral.white },
  more: { marginVertical: spacing[4] },
  empty: { alignItems: 'center', gap: spacing[2], paddingTop: spacing[12], paddingHorizontal: spacing[6] },
  emptyArt: { width: 80, height: 80, borderRadius: 40, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: spacing[4] },
  emptyButton: { marginTop: spacing[4], width: 240 },
  center: { textAlign: 'center' },
  guest: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing[8], gap: spacing[2] },
  art: { width: 112, height: 112, borderRadius: 56, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: spacing[4] },
  guestButton: { width: 200, marginTop: spacing[5], marginBottom: spacing[3] },
});
