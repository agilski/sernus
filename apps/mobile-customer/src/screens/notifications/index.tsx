import type { NotificationView } from '@sernus/contracts';
import { isLocale, type Locale } from '@sernus/i18n';
import { Button, Skeleton, SkeletonBlock, SkeletonText, Text, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { NotificationIcon } from '@/components/notification-icon';
import { useMarkNotificationsRead, useNotifications } from '@/hooks/use-notifications';
import { useNow } from '@/hooks/use-now';
import { shortDate } from '@/utils/chat';
import { deviceTimeZone } from '@/utils/clock';
import { notificationTarget, notificationTime } from '@/utils/notifications';

/** C05 Notifications: one flat list, newest first; unread lines highlighted until opened. */
export function NotificationsScreen() {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const zone = deviceTimeZone();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const list = useNotifications();
  const markRead = useMarkNotificationsRead();
  const now = new Date(useNow(false));
  // First load, or loading again after Try again on a failed one.
  const loading = list.isPending || (list.isError && list.isFetching);
  const skeleton = useShowSkeleton(loading);

  const open = (item: NotificationView) => {
    if (!item.readAt) markRead.mutate([item.id]);
    router.push(notificationTarget(item.link, item.category));
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('notifications.back')} onPress={() => router.back()} hitSlop={spacing[2]} style={styles.back}>
          <LineIcon name="back" size={20} strokeWidth={2.4} />
        </Pressable>
        <Text variant="title" weight="bold" accessibilityRole="header">
          {t('notifications.title')}
        </Text>
        <View style={styles.back} />
      </View>
      <FlatList
        data={list.isSuccess ? list.items : []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[6] }]}
        renderItem={({ item }) => <NotificationRow item={item} now={now} locale={locale} zone={zone} onOpen={() => open(item)} />}
        ListEmptyComponent={
          loading ? (
            skeleton ? <NotificationsSkeleton /> : undefined
          ) : list.isError ? (
            <View style={styles.empty}>
              <Text tone="muted" style={styles.center}>
                {t('notifications.loadFailed')}
              </Text>
              <View style={styles.emptyButton}>
                <Button size="md" label={t('notifications.tryAgain')} onPress={() => void list.refetch()} />
              </View>
            </View>
          ) : (
            <View style={styles.empty}>
              <View style={styles.emptyArt} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <LineIcon name="bell" size={36} color={colors.brand.primary} strokeWidth={1.8} />
              </View>
              <Text variant="h3" weight="bold" style={styles.center}>
                {t('notifications.empty.title')}
              </Text>
              <Text tone="muted" style={styles.center}>
                {t('notifications.empty.body')}
              </Text>
            </View>
          )
        }
        ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator accessibilityLabel={t('notifications.loadingMore')} color={colors.brand.primary} style={styles.more} /> : undefined}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        onEndReachedThreshold={0.5}
        refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} colors={[colors.brand.primary]} />}
      />
    </View>
  );
}

/** Each placeholder row's text bars (title, text lines, age) and whether it has the unread dot (C05 Notifications / Loading). */
const SKELETON_ROWS: { lines: number[]; unread: boolean }[] = [
  { lines: [230, 222, 53], unread: true },
  { lines: [169, 184, 104, 59], unread: true },
  { lines: [92, 207, 64], unread: true },
  { lines: [230, 144, 54], unread: false },
  { lines: [161, 230, 36, 54], unread: false },
  { lines: [124, 140, 37], unread: false },
  { lines: [149, 230, 36], unread: false },
  { lines: [134, 230, 165, 36], unread: false },
];

/** The list while it loads: the rows on white with their text as bars; the icons are left out. */
function NotificationsSkeleton() {
  return (
    <Skeleton>
      {SKELETON_ROWS.map(({ lines, unread }, i) => (
        <View key={i} style={[styles.row, { backgroundColor: colors.neutral.white }]}>
          <View style={styles.iconSpace} />
          <View style={styles.text}>
            {lines.map((width, j) => (
              <SkeletonText key={j} variant={j === 0 ? 'button' : j === lines.length - 1 ? 'caption' : 'label'} width={width} style={j === lines.length - 1 ? styles.when : undefined} />
            ))}
          </View>
          {unread && <SkeletonBlock width={10} height={10} radius={5} style={styles.skeletonDot} />}
        </View>
      ))}
    </Skeleton>
  );
}

interface RowProps {
  item: NotificationView;
  now: Date;
  locale: Locale;
  zone: string;
  onOpen: () => void;
}

/** A line: the topic's icon in its tone, title, text, age; unread on Pale Eggshell with a dot. */
function NotificationRow({ item, now, locale, zone, onOpen }: RowProps) {
  const { t } = useTranslation('customer');
  const age = notificationTime(item.createdAt, now, zone);
  const when = age.kind === 'date' ? shortDate(item.createdAt, locale, zone) : age.kind === 'minutes' || age.kind === 'hours' ? t(`notifications.time.${age.kind}`, { count: age.count }) : t(`notifications.time.${age.kind}`);
  const unread = !item.readAt;
  return (
    <Pressable testID={`notification-${item.id}`} accessibilityRole="button" onPress={onOpen} style={[styles.row, { backgroundColor: unread ? colors.brand.primaryLight : colors.neutral.white }]}>
      <NotificationIcon category={item.category} tone={item.tone} />
      <View style={styles.text}>
        <Text variant="button" weight="bold">
          {item.title}
        </Text>
        <Text variant="label" tone="muted">
          {item.body}
        </Text>
        <Text variant="caption" tone="muted" style={styles.when}>
          {when}
        </Text>
      </View>
      {unread && <View accessible accessibilityLabel={t('notifications.unread')} style={styles.dot} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  // Figma C05: a white 56 px bar, a round outlined back button and the centred title.
  header: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing[4] + 2, backgroundColor: colors.neutral.white, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  back: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.neutral.line, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.neutral.white },
  content: { flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[2], paddingLeft: spacing[3], paddingRight: spacing[4], paddingVertical: spacing[4], borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  text: { flex: 1, gap: 2 },
  when: { marginTop: spacing[1] },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand.primary, marginTop: spacing[2] },
  iconSpace: { width: 50, height: 50 },
  skeletonDot: { marginTop: spacing[2] },
  more: { marginVertical: spacing[4] },
  empty: { alignItems: 'center', gap: spacing[2], paddingTop: spacing[12], paddingHorizontal: spacing[6] },
  emptyArt: { width: 80, height: 80, borderRadius: 40, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: spacing[4] },
  emptyButton: { marginTop: spacing[4], width: 240 },
  center: { textAlign: 'center' },
});
