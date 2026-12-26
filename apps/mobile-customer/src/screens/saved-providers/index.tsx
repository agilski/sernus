import { localized, type ProviderCard } from '@sernus/contracts';
import { intlLocale, isLocale, type Locale } from '@sernus/i18n';
import { Button, FormBanner, Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { Sheet } from '@/components/sheet';
import { useCategories, usePickedAddress, useRemoveSaved, useSavedProviders, useToggleSaved } from '@/hooks/use-providers';


/**
 * C08 Saved Providers: newest saved first, each row opening the profile, its heart removing it at once;
 * Select picks several for Remove (with a confirm sheet); Empty offers Browse providers.
 */
export function SavedProvidersScreen() {
  const { t, i18n } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const picked = usePickedAddress();
  const list = useSavedProviders(picked.address?.id ?? null, { enabled: picked.ready });
  const categories = useCategories().data ?? [];
  const unsave = useToggleSaved();
  const remove = useRemoveSaved();
  const [selecting, setSelecting] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);

  const items = list.data ?? [];
  const categoryName = (id: string) => {
    const category = categories.find((c) => c.id === id);
    return category ? localized(category.name, locale) : '';
  };
  const stopSelecting = () => {
    setSelecting(false);
    setChosen([]);
  };
  const toggle = (id: string) => setChosen(chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]);
  const chosenNames = items.filter((c) => chosen.includes(c.id)).map((c) => c.name);
  // "AC Teknik Jaya and Sejuk Abadi AC" (Hermes has no Intl.ListFormat).
  const namesLine = chosenNames.length > 1 ? t('savedProviders.namesJoin', { rest: chosenNames.slice(0, -1).join(', '), last: chosenNames.at(-1) }) : (chosenNames[0] ?? '');

  const confirmRemove = () => {
    setConfirming(false);
    remove.mutate(chosen, { onSuccess: stopSelecting });
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel={tc('auth.back')} onPress={() => router.back()} hitSlop={8}>
          <LineIcon name="back" />
        </Pressable>
        <Text variant="title" weight="bold" accessibilityRole="header" style={styles.title}>
          {selecting ? t('savedProviders.selected', { count: chosen.length }) : t('savedProviders.title')}
        </Text>
        {items.length > 0 ? (
          <Pressable accessibilityRole="button" onPress={selecting ? stopSelecting : () => setSelecting(true)} hitSlop={8}>
            <Text variant="button" weight="bold" tone="brand">
              {selecting ? t('savedProviders.cancel') : t('savedProviders.select')}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {remove.isError ? (
        <View style={styles.banner}>
          <FormBanner tone="problem" message={t('savedProviders.removeFailed')} />
        </View>
      ) : null}

      {list.isError && !list.data ? (
        <View style={styles.problem}>
          <FormBanner tone="problem" message={t('savedProviders.loadFailed')} />
          <Button variant="secondary" label={t('savedProviders.tryAgain')} onPress={() => void list.refetch()} />
        </View>
      ) : !list.data ? (
        <ActivityIndicator color={colors.brand.primary} style={styles.loading} />
      ) : items.length === 0 ? (
        <View style={styles.empty}>
          <View style={styles.emptyMark}>
            <LineIcon name="heart" size={32} color={colors.brand.primary} />
          </View>
          <Text variant="title" weight="bold" style={styles.center}>
            {t('savedProviders.emptyTitle')}
          </Text>
          <Text tone="muted" style={styles.center}>
            {t('savedProviders.emptyBody')}
          </Text>
          <View style={styles.browse}>
            <Button label={t('savedProviders.browse')} onPress={() => router.navigate('/providers')} />
          </View>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(c) => c.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <SavedRow
              card={item}
              categoryName={categoryName(item.categoryId)}
              locale={locale}
              selecting={selecting}
              selected={chosen.includes(item.id)}
              onPress={() => (selecting ? toggle(item.id) : router.push({ pathname: '/provider/[id]', params: { id: item.id } }))}
              onUnsave={() => unsave.mutate({ providerId: item.id, saved: true })}
            />
          )}
          ListFooterComponent={
            <Text variant="label" tone="muted" style={styles.footnote}>
              {t('savedProviders.footnote')}
            </Text>
          }
        />
      )}

      {selecting ? (
        <View style={[styles.foot, { paddingBottom: insets.bottom + spacing[4] }]}>
          <Button
            variant="danger"
            label={t('savedProviders.remove', { count: chosen.length })}
            onPress={() => setConfirming(true)}
            disabled={chosen.length === 0}
            loading={remove.isPending}
          />
        </View>
      ) : null}

      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('savedProviders.confirmTitle', { count: chosen.length })}
        body={chosenNames.length === 1 ? t('savedProviders.confirmBodyOne', { names: namesLine }) : t('savedProviders.confirmBody', { names: namesLine })}
        main={{ label: t('savedProviders.confirm'), variant: 'danger', onPress: confirmRemove }}
        other={{ label: t('savedProviders.cancel') }}
      />
    </View>
  );
}

interface SavedRowProps {
  card: ProviderCard;
  categoryName: string;
  locale: Locale;
  selecting: boolean;
  selected: boolean;
  onPress: () => void;
  onUnsave: () => void;
}

/** A saved provider: photo, name, category, rating · distance, From price; the heart, or the check in Select mode. */
function SavedRow({ card, categoryName, locale, selecting, selected, onPress, onUnsave }: SavedRowProps) {
  const { t } = useTranslation('customer');
  const photo = card.coverPhoto?.thumbnailUrl ?? card.coverPhoto?.url;
  const km = card.distanceMeters === null ? null : new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(card.distanceMeters / 1000);
  const distance = km === null ? t('providers.card.distanceUnknown') : t('providers.card.km', { km });
  const meta = card.rating.average !== null ? `${card.rating.average.toFixed(1)} ${t('providers.card.afterRating', { text: distance })}` : distance;
  const price = card.fromPrice === null ? t('providers.card.priceByQuote') : t('providers.card.from', { price: formatRupiah(card.fromPrice) });

  return (
    <Pressable
      accessibilityRole={selecting ? 'checkbox' : 'button'}
      accessibilityLabel={selecting ? t('savedProviders.pick', { name: card.name }) : card.name}
      accessibilityState={selecting ? { checked: selected } : undefined}
      onPress={onPress}
      style={[styles.row, selected && styles.rowSelected]}
    >
      <View style={styles.photo}>{photo ? <Image source={photo} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} /> : null}</View>
      <View style={styles.rowText}>
        <Text variant="button" weight="bold" numberOfLines={1}>
          {card.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {categoryName}
        </Text>
        <View style={styles.meta}>
          {card.rating.average !== null ? <LineIcon name="star" size={12} color={colors.amber.mid} fill={colors.amber.mid} strokeWidth={1} /> : null}
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {meta}
          </Text>
        </View>
        <Text variant="caption" weight="bold">
          {price}
        </Text>
      </View>
      {selecting ? (
        <View style={[styles.check, selected ? styles.checkOn : styles.checkOff]}>{selected ? <LineIcon name="check" size={14} color={colors.neutral.white} strokeWidth={3} /> : null}</View>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={t('savedProviders.unsave', { name: card.name })} onPress={onUnsave} hitSlop={spacing[2]} style={styles.heart}>
          <LineIcon name="heart" size={16} color={colors.brand.primary} fill={colors.brand.primary} strokeWidth={1.8} />
        </Pressable>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  bar: { height: 56, flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: spacing[4], backgroundColor: colors.neutral.white },
  title: { flex: 1 },
  banner: { paddingHorizontal: spacing[5], paddingTop: spacing[4] },
  problem: { padding: spacing[5], gap: spacing[3] },
  loading: { marginTop: spacing[10] },
  list: { padding: spacing[5], gap: spacing[1] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    padding: spacing[2],
    backgroundColor: colors.neutral.white,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.neutral.line,
  },
  rowSelected: { borderColor: colors.brand.primary },
  photo: { width: 80, height: 80, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.brand.primaryLight },
  rowText: { flex: 1, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing[1] },
  heart: { alignSelf: 'flex-start', width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.neutral.white },
  check: { alignSelf: 'flex-start', width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', margin: spacing[1] },
  checkOn: { backgroundColor: colors.brand.primary },
  checkOff: { borderWidth: 1.5, borderColor: colors.grey.placeholder, backgroundColor: colors.neutral.white },
  footnote: { marginTop: spacing[3] },
  empty: { alignItems: 'center', paddingHorizontal: spacing[5], paddingTop: spacing[10], gap: spacing[2] },
  emptyMark: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: spacing[3] },
  center: { textAlign: 'center' },
  browse: { alignSelf: 'stretch', marginTop: spacing[4] },
  foot: { backgroundColor: colors.neutral.white, borderTopWidth: 1, borderColor: colors.neutral.line, paddingHorizontal: spacing[4], paddingTop: spacing[4] },
});
