import { localized, REVIEW_COMMENT_MAX, type MyReview, type PostReviewRequest } from '@sernus/contracts';
import { formatDateTime, intlLocale, isLocale } from '@sernus/i18n';
import { Button, FormBanner, MAX_FONT_SCALE, Text, TopBar, useTextScale } from '@sernus/mobile-ui';
import { colors, nativeFontFamily, radius, spacing, typeScale } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { Avatar } from '@/components/avatar';
import { Chip } from '@/components/chip';
import { LineIcon } from '@/components/line-icon';
import { Sheet } from '@/components/sheet';
import { useNow } from '@/hooks/use-now';
import { useBooking, useDeleteReview, useEditReview, useMyReview, usePostReview } from '@/hooks/use-booking';
import { useCategories, useProviderProfile } from '@/hooks/use-providers';
import { deviceTimeZone } from '@/utils/clock';
import { problemOf } from '@/utils/problem';
import { chipsFor, hasSentence, toggleSentence } from '@/utils/review-chips';

import { DetailSkeleton } from '../booking-detail/detail-skeleton';

const STARS = [1, 2, 3, 4, 5] as const;
const RATINGS = ['veryPoor', 'poor', 'okay', 'good', 'excellent'] as const;

/** The API's refusals, in the customer's words. */
const ERRORS: Record<string, 'closed' | 'locked' | 'exists' | 'hidden'> = {
  REVIEW_WINDOW_CLOSED: 'closed',
  REVIEW_NOT_OPEN: 'closed',
  REVIEW_LOCKED: 'locked',
  REVIEW_KEPT: 'locked',
  REVIEW_EXISTS: 'exists',
  REVIEW_HIDDEN: 'hidden',
};

/**
 * C03 Leave a review and Edit your review: stars, the chips that add a sentence to the comment, and an
 * optional comment. With a review already posted it opens as Edit, with Save changes and Delete review.
 */
export function ReviewScreen({ id, startDeleting = false }: { id: string; startDeleting?: boolean }) {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const state = useMyReview(id);
  const booking = useBooking(id);
  const profile = useProviderProfile(booking.data?.provider.orgId ?? '', null, { enabled: !!booking.data });
  const categories = useCategories().data ?? [];

  if (state.isError || booking.isError) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.bar}>
          <TopBar title={t('review.title')} backLabel={tc('auth.back')} onBack={() => router.back()} />
        </View>
        <View style={styles.problem}>
          <FormBanner tone="problem" message={t('review.loadFailed')} />
          <Button label={t('review.tryAgain')} variant="secondary" onPress={() => void Promise.all([state.refetch(), booking.refetch()])} />
        </View>
      </View>
    );
  }
  if (!state.data || !booking.data) return <DetailSkeleton />;

  const category = categories.find((c) => c.id === profile.data?.categoryId) ?? null;
  return (
    <ReviewForm
      id={id}
      startDeleting={startDeleting}
      existing={state.data.review}
      openUntil={state.data.openUntil}
      providerName={booking.data.provider.name ?? profile.data?.name ?? ''}
      categoryName={category ? category.name : null}
      categorySlug={category?.slug ?? null}
    />
  );
}

interface ReviewFormProps {
  id: string;
  /** Opened from the detail's Delete (Sernus asked): the delete sheet shows straight away. */
  startDeleting: boolean;
  existing: MyReview | null;
  openUntil: string | null;
  providerName: string;
  categoryName: Parameters<typeof localized>[0] | null;
  categorySlug: string | null;
}

function ReviewForm({ id, startDeleting, existing, openUntil, providerName, categoryName, categorySlug }: ReviewFormProps) {
  const { t, i18n } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const zone = deviceTimeZone();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const textScale = useTextScale();
  const count = new Intl.NumberFormat(intlLocale(locale));
  const post = usePostReview(id);
  const edit = useEditReview(id);
  const remove = useDeleteReview(id);

  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [comment, setComment] = useState(existing?.comment ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(startDeleting && existing !== null);
  const now = useNow(false);

  const { kind, chips } = chipsFor(rating, categorySlug);
  const busy = post.isPending || edit.isPending || remove.isPending;
  const until = existing?.sernus?.action === 'asked' && existing.sernus.askedUntil ? existing.sernus.askedUntil : existing?.editableUntil;
  const reopens = openUntil && Date.parse(openUntil) > now ? openUntil : null;

  const refused = (error: unknown) => {
    const code = problemOf(error)?.code ?? 'FAILED';
    setProblem(t(`review.errors.${ERRORS[code] ?? 'failed'}`));
  };
  const send = () => {
    setProblem(null);
    const body: PostReviewRequest = { rating, comment: comment.trim() || null };
    (existing ? edit : post).mutate(body, { onSuccess: () => router.back(), onError: refused });
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <TopBar title={t(existing ? 'review.editTitle' : 'review.title')} backLabel={tc('auth.back')} onBack={() => router.back()} />
      </View>
      <KeyboardAwareScrollView bottomOffset={spacing[6]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        {problem && <FormBanner tone="problem" message={problem} />}
        <View style={[styles.card, styles.provider]}>
          <Avatar name={providerName} size={48} />
          <View style={styles.providerText}>
            <Text variant="button" weight="bold">
              {providerName}
            </Text>
            {categoryName && (
              <Text variant="label" tone="muted">
                {localized(categoryName, locale)}
              </Text>
            )}
          </View>
        </View>
        <View style={[styles.card, styles.rating]}>
          <Text variant="button" weight="bold">
            {t('review.question')}
          </Text>
          <View style={styles.stars}>
            {STARS.map((n) => (
              <Pressable key={n} accessibilityRole="button" accessibilityLabel={t('review.star', { count: n })} accessibilityState={{ selected: n <= rating }} hitSlop={spacing[1]} onPress={() => setRating(n)}>
                <LineIcon name="star" size={44} strokeWidth={1.5} color={n <= rating ? colors.amber.mid : colors.grey.disabled} fill={n <= rating ? colors.amber.mid : 'none'} />
              </Pressable>
            ))}
          </View>
          {rating > 0 && (
            <Text variant="button" weight="bold" tone="brand">
              {t(`review.ratings.${RATINGS[rating - 1]!}`)}
            </Text>
          )}
        </View>
        {kind && (
          <View style={styles.section}>
            <View style={styles.heading}>
              <Text variant="button" weight="bold">
                {t(kind === 'good' ? 'review.good' : 'review.bad')}
              </Text>
              <Text variant="caption" tone="muted">
                {t('review.chipsHint')}
              </Text>
            </View>
            <View style={styles.chips}>
              {chips.map((key) => {
                const sentence = t(`review.chips.${key}.sentence`);
                const on = hasSentence(comment, sentence);
                return (
                  <Chip
                    key={key}
                    role="checkbox"
                    label={t(`review.chips.${key}.label`)}
                    selected={on}
                    start={<LineIcon name={on ? 'check' : 'plus'} size={16} color={on ? colors.brand.primary : colors.neutral.ink} />}
                    onPress={() => setComment((c) => toggleSentence(c, sentence).slice(0, REVIEW_COMMENT_MAX))}
                  />
                );
              })}
            </View>
          </View>
        )}
        <View style={styles.section}>
          <View style={styles.heading}>
            <Text variant="button" weight="bold">
              {t('review.comment')}
            </Text>
            <Text variant="caption" tone="muted">
              {t('review.optional')}
            </Text>
          </View>
          <View style={styles.commentBox}>
            <TextInput
              allowFontScaling={textScale.allowFontScaling}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              value={comment}
              onChangeText={setComment}
              placeholder={t('review.placeholder')}
              placeholderTextColor={colors.grey.icon}
              accessibilityLabel={t('review.comment')}
              multiline
              maxLength={REVIEW_COMMENT_MAX}
              textAlignVertical="top"
              style={[styles.comment, { fontSize: typeScale.label.size * textScale.scale }]}
            />
            <Text variant="caption" tone="muted" style={styles.counter}>
              {t('review.counter', { count: count.format(comment.length), max: count.format(REVIEW_COMMENT_MAX) })}
            </Text>
          </View>
        </View>
      </KeyboardAwareScrollView>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing[4] }]}>
        {existing ? (
          <>
            {until && (
              <Text variant="caption" tone="muted" style={styles.until}>
                {t('review.editUntil', { when: formatDateTime(until, locale, zone) })}
              </Text>
            )}
            <View style={styles.row}>
              <ActionButton label={t('review.delete')} look="outlineDanger" enabled={!busy} onPress={() => setDeleting(true)} />
              <ActionButton label={t('review.save')} look="primary" enabled={rating > 0 && !busy} loading={edit.isPending} onPress={send} />
            </View>
          </>
        ) : (
          <Button label={t('review.submit')} disabled={rating === 0 || busy} loading={post.isPending} onPress={send} />
        )}
      </View>
      <Sheet
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t('review.deleteSheet.title')}
        body={reopens ? t('review.deleteSheet.body', { provider: providerName, date: formatDateTime(reopens, locale, zone) }) : t('review.deleteSheet.bodyClosed', { provider: providerName })}
        main={{
          label: t('review.deleteSheet.confirm'),
          variant: 'danger',
          loading: remove.isPending,
          onPress: () => {
            setProblem(null);
            remove.mutate(undefined, {
              onSuccess: () => {
                setDeleting(false);
                router.back();
              },
              onError: (error) => {
                setDeleting(false);
                refused(error);
              },
            });
          },
        }}
        other={{ label: t('review.deleteSheet.keep') }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  bar: { backgroundColor: colors.neutral.white },
  problem: { gap: spacing[3], padding: spacing[4] },
  scroll: { padding: spacing[4], gap: spacing[4] },
  card: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, padding: spacing[4] },
  provider: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  providerText: { flex: 1, gap: spacing[1] },
  rating: { alignItems: 'center', gap: spacing[4], paddingVertical: spacing[5] },
  stars: { flexDirection: 'row', gap: spacing[2] },
  section: { gap: spacing[2] },
  heading: { flexDirection: 'row', alignItems: 'baseline', gap: spacing[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  commentBox: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, padding: spacing[4], gap: spacing[2] },
  comment: { minHeight: 100, padding: 0, fontFamily: nativeFontFamily.regular, fontSize: typeScale.label.size, color: colors.neutral.ink },
  counter: { alignSelf: 'flex-end' },
  bottom: { gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[4], borderTopWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white },
  until: { textAlign: 'center' },
  row: { flexDirection: 'row', gap: spacing[3] },
});
