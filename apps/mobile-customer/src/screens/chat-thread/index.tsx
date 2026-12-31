import { localized, type ChatMessage } from '@sernus/contracts';
import { isLocale } from '@sernus/i18n';
import { Button, FormBanner, Text, TopBar, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { LineIcon } from '@/components/line-icon';
import { Sheet } from '@/components/sheet';
import { useChatMessages, useChatThread, useMarkChatRead } from '@/hooks/use-chats';
import { useNow } from '@/hooks/use-now';
import { useCategories, useProviderProfile } from '@/hooks/use-providers';
import { dateOn } from '@/utils/booking-dates';
import { threadRows, type ThreadRow } from '@/utils/chat';
import { deviceTimeZone } from '@/utils/clock';

import { MessageBar, PhotoSheet, PhotoViewer } from './message-bar';
import { DayRow, MessageRow, PendingRow, type RowContext } from './message-row';
import { BookingStrip, ThreadHeader } from './thread-header';
import { ThreadSkeleton } from './thread-skeleton';
import { useOutbox, type Pending } from './use-outbox';

/** The API takes photos up to 10 MB (product.md → Files and photos). */
export const CHAT_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

type Row = ThreadRow | { type: 'pending'; key: string; item: Pending };
type Problem = 'banned' | 'tooBig' | 'wrongType' | 'cameraDenied';

/**
 * C07 thread with one provider: the header (who is in the chat), the open booking strip, the
 * messages newest at the bottom, and the message bar. Sending is shown at once and retried by tap;
 * opening the thread and each new message move the reader's own read mark.
 */
export function ChatThreadScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const zone = deviceTimeZone();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const now = new Date(useNow(false));
  const thread = useChatThread(id);
  const list = useChatMessages(id);
  const orgId = thread.data?.orgId ?? '';
  const profile = useProviderProfile(orgId, null, { enabled: !!orgId });
  const category = (useCategories().data ?? []).find((c) => c.id === profile.data?.categoryId);
  const markRead = useMarkChatRead(id);
  const [draft, setDraft] = useState('');
  const [contactDraft, setContactDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [viewing, setViewing] = useState<ChatMessage | null>(null);

  const outbox = useOutbox(id, {
    onContactDetails: (body) => {
      setDraft(body);
      setContactDraft(body);
    },
    onBanned: (pending) => {
      if (pending.kind === 'text') setDraft(pending.body);
      setProblem('banned');
    },
  });

  // The reader's own read mark follows the newest message from someone else (your own never count as unread).
  const me = thread.data?.customer.userId;
  const newest = me ? list.messages.findLast((m) => m.sender?.userId !== me)?.id : undefined;
  const marked = useRef<string | null>(null);
  useEffect(() => {
    if (!newest || marked.current === newest) return;
    marked.current = newest;
    markRead.mutate(newest);
  }, [newest, markRead]);

  // First loads, or loading again after Try again on a failed one: a skeleton once past 300 ms.
  const threadSkeleton = useShowSkeleton(!thread.data && !(thread.isError && !thread.isFetching));
  const messagesLoading = list.isPending || (list.isError && list.isFetching);
  const messagesSkeleton = useShowSkeleton(messagesLoading);

  const back = () => (router.canGoBack() ? router.back() : router.navigate('/chat'));

  if (!thread.data) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <TopBar backLabel={t('chat.thread.back')} onBack={back} />
        {thread.isError && !thread.isFetching ? (
          <View style={styles.center}>
            <View style={styles.problem}>
              <FormBanner tone="problem" message={t('chat.thread.loadFailed')} />
              <Button variant="secondary" label={t('chat.thread.tryAgain')} onPress={() => void thread.refetch()} />
            </View>
          </View>
        ) : threadSkeleton ? (
          <ThreadSkeleton />
        ) : null}
      </View>
    );
  }

  const data = thread.data;
  const self = data.customer.userId;
  const providerName = data.provider.name ?? profile.data?.name ?? '';
  const doer = category?.doerTitle ?? 'technician';
  const context: RowContext = {
    locale,
    zone,
    now,
    doer,
    work: category?.workWord ?? 'job',
    providerName,
    onViewBooking: (bookingId) => router.push({ pathname: '/booking/[id]', params: { id: bookingId } }),
    onOpenPhoto: setViewing,
  };

  // Messages on their way go last, under a Today row if the thread's last day was earlier.
  const rows: Row[] = threadRows(list.messages, self, zone);
  if (outbox.items.length > 0) {
    const today = dateOn(now.toISOString(), zone);
    const lastDay = [...rows].reverse().find((r) => r.type === 'day');
    if (!lastDay || (lastDay.type === 'day' && lastDay.date !== today)) rows.push({ type: 'day', key: `day-${today}`, date: today, at: now.toISOString() });
    for (const item of outbox.items) rows.push({ type: 'pending', key: item.key, item });
  }
  const empty = list.isSuccess && list.messages.length === 0 && outbox.items.length === 0;

  const send = () => {
    const body = draft.trim();
    if (!body) return;
    setProblem(null);
    setDraft('');
    outbox.sendText(body);
  };

  const pick = async (source: 'camera' | 'gallery') => {
    setChoosing(false);
    setProblem(null);
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return setProblem('cameraDenied');
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
    const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return;
    const mimeType = asset.mimeType ?? 'image/jpeg';
    const fileSize = asset.fileSize ?? (await (await fetch(asset.uri)).blob()).size;
    if (!PHOTO_TYPES.has(mimeType)) return setProblem('wrongType');
    if (fileSize > CHAT_PHOTO_MAX_BYTES) return setProblem('tooBig');
    outbox.sendPhoto({ uri: asset.uri, mimeType, fileSize });
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ThreadHeader name={providerName} operators={data.operators} doer={t(`chat.thread.doer.${doer}`)} categoryName={category ? localized(category.name, locale) : null} onBack={back} />
      <BookingStrip booking={data.openBooking} locale={locale} zone={zone} onView={context.onViewBooking} onBook={() => router.push({ pathname: '/book/[id]', params: { id: data.orgId } })} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        {problem && (
          <View style={styles.banner}>
            <FormBanner tone="problem" message={t(`chat.thread.errors.${problem}`)} />
          </View>
        )}
        {messagesLoading ? (
          messagesSkeleton ? <ThreadSkeleton /> : <View style={styles.flex} />
        ) : list.isError ? (
          <View style={[styles.center, styles.problem]}>
            <FormBanner tone="problem" message={t('chat.thread.loadFailed')} />
            <Button variant="secondary" label={t('chat.thread.tryAgain')} onPress={() => void list.refetch()} />
          </View>
        ) : empty ? (
          <View style={styles.flex}>
            <View style={styles.intro}>
              <LineIcon name="chat" color={colors.brand.primary} strokeWidth={1.8} />
              <Text variant="label" tone="muted" style={styles.flex}>
                {t('chat.thread.intro')}
              </Text>
            </View>
          </View>
        ) : (
          <FlatList
            inverted
            data={[...rows].reverse()}
            keyExtractor={(row) => row.key}
            contentContainerStyle={styles.messages}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item: row }) =>
              row.type === 'day' ? (
                <DayRow at={row.at} date={row.date} context={context} />
              ) : row.type === 'pending' ? (
                <PendingRow item={row.item} onRetry={() => outbox.retry(row.key)} />
              ) : (
                <MessageRow message={row.message} mine={row.mine} labelled={row.labelled} context={context} />
              )
            }
            onEndReached={() => {
              if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
            }}
            onEndReachedThreshold={0.3}
            ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator accessibilityLabel={t('chat.thread.loadingOlder')} color={colors.brand.primary} style={styles.older} /> : undefined}
          />
        )}
        <MessageBar value={draft} onChange={setDraft} onSend={send} onAttach={() => setChoosing(true)} />
      </KeyboardAvoidingView>
      <PhotoSheet open={choosing} onClose={() => setChoosing(false)} onPick={(source) => void pick(source)} />
      <PhotoViewer message={viewing} mine={viewing?.sender?.userId === self} now={now} locale={locale} zone={zone} onClose={() => setViewing(null)} />
      <Sheet
        open={contactDraft !== null}
        onClose={() => setContactDraft(null)}
        title={t('chat.thread.contact.title')}
        body={t('chat.thread.contact.body')}
        main={{
          label: t('chat.thread.contact.send'),
          onPress: () => {
            const body = contactDraft ?? '';
            setContactDraft(null);
            setDraft('');
            outbox.sendText(body, true);
          },
        }}
        other={{ label: t('chat.thread.contact.cancel') }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  problem: { alignSelf: 'stretch', gap: spacing[3], padding: spacing[4] },
  banner: { paddingHorizontal: spacing[4], paddingTop: spacing[3] },
  messages: { paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  older: { marginVertical: spacing[3] },
  // Figma C07 New from provider profile: a white card with the chat icon and the tip.
  intro: { flexDirection: 'row', gap: spacing[3], margin: spacing[4], padding: spacing[4], backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line },
});
