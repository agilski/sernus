import { localized, type Category } from '@sernus/contracts';
import { isLocale } from '@sernus/i18n';
import { MAX_FONT_SCALE, Text, useTextScale } from '@sernus/mobile-ui';
import { colors, nativeFontFamily, spacing, typeScale } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useDeferredValue, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Chip } from '@/components/chip';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { useCategories, useProviderSuggestions } from '@/hooks/use-providers';
import { providerSearch } from '@/utils/provider-search-store';
import { clearRecentSearches, loadRecentSearches, rememberSearch } from '@/utils/recent-searches';

/**
 * C02 Search: recent searches and categories, then suggestions while typing (categories, services,
 * providers). A search or a category goes back to Providers with it; a provider opens its profile.
 */
export function SearchScreen() {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const textScale = useTextScale();
  const [text, setText] = useState(() => providerSearch.get().q);
  const typed = useDeferredValue(text.trim());
  const suggestions = useProviderSuggestions(typed);
  const categories = (useCategories().data ?? []).filter((c) => !c.hidden);
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    void loadRecentSearches().then(setRecent);
  }, []);

  const searchFor = (q: string) => {
    const words = q.trim();
    if (!words) return;
    void rememberSearch(words);
    providerSearch.setQuery(words);
    router.dismissTo('/providers');
  };
  const showCategory = (categoryId: string) => {
    providerSearch.setQuery('');
    providerSearch.setFilters({ ...providerSearch.get().filters, categoryId });
    router.dismissTo('/providers');
  };
  const clearRecent = () => {
    setRecent([]);
    void clearRecentSearches();
  };

  const found = typed ? suggestions.data : undefined;
  const suggestedCategories = (found?.categoryIds ?? []).map((id) => categories.find((c) => c.id === id)).filter((c): c is Category => c !== undefined);
  const hasSuggestions = suggestedCategories.length + (found?.services.length ?? 0) + (found?.providers.length ?? 0) > 0;
  const nothingFound = typed !== '' && found !== undefined && !hasSuggestions;

  const recentList = recent.length > 0 && (
    <View>
      <View style={styles.sectionHead}>
        <Text variant="label" weight="bold" tone="muted" accessibilityRole="header">
          {t('search.recent')}
        </Text>
        <Pressable accessibilityRole="button" onPress={clearRecent} hitSlop={spacing[2]}>
          <Text variant="label" weight="semibold" tone="brand">
            {t('search.clear')}
          </Text>
        </Pressable>
      </View>
      {recent.map((q) => (
        <Row key={q} icon="clock" label={q} onPress={() => searchFor(q)} />
      ))}
    </View>
  );
  const browse = categories.length > 0 && (
    <View>
      <Text variant="label" weight="bold" tone="muted" accessibilityRole="header" style={styles.sectionHead}>
        {t('search.browse')}
      </Text>
      <View style={styles.chips}>
        {categories.map((c) => (
          <Chip key={c.id} label={localized(c.name, locale)} onPress={() => showCategory(c.id)} />
        ))}
      </View>
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('search.back')} onPress={() => router.back()} style={styles.back}>
          <LineIcon name="back" size={18} />
        </Pressable>
        <View style={styles.field}>
          <TextInput
            allowFontScaling={textScale.allowFontScaling}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            value={text}
            onChangeText={setText}
            placeholder={t('search.placeholder')}
            placeholderTextColor={colors.grey.icon}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => searchFor(text)}
            selectionColor={colors.brand.primary}
            style={[styles.input, { fontSize: typeScale.body.size * textScale.scale }]}
          />
          {text !== '' && (
            <Pressable accessibilityRole="button" accessibilityLabel={t('providers.clearSearch')} onPress={() => setText('')} hitSlop={spacing[2]}>
              <LineIcon name="close" size={16} color={colors.neutral.muted} />
            </Pressable>
          )}
          <Pressable accessibilityRole="button" accessibilityLabel={t('search.submit')} onPress={() => searchFor(text)} style={styles.go}>
            <LineIcon name="search" size={17} color={colors.neutral.white} strokeWidth={2.6} />
          </Pressable>
        </View>
      </View>
      <KeyboardAwareScrollView bottomOffset={spacing[6]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        {typed === '' ? (
          <>
            {recentList}
            {browse}
          </>
        ) : nothingFound ? (
          <>
            <View>
              <Pressable accessibilityRole="button" onPress={() => searchFor(typed)} style={styles.row}>
                <Text weight="semibold" tone="brand">
                  {t('search.searchFor', { q: typed })}
                </Text>
              </Pressable>
              <Text variant="label" tone="muted" style={styles.none}>
                {t('search.none')}
              </Text>
            </View>
            {browse}
            {recentList}
          </>
        ) : (
          <>
            {hasSuggestions && (
              <View>
                <Text variant="label" weight="bold" tone="muted" accessibilityRole="header" style={styles.sectionHead}>
                  {t('search.suggestions')}
                </Text>
                {suggestedCategories.map((c) => (
                  <Row key={`c${c.id}`} icon="search" label={localized(c.name, locale)} onPress={() => showCategory(c.id)} />
                ))}
                {found?.services.map((s) => (
                  <Row key={`s${s}`} icon="search" label={s} onPress={() => searchFor(s)} />
                ))}
                {found?.providers.map((p) => (
                  <Row key={`p${p.id}`} icon="search" label={p.name} onPress={() => router.push({ pathname: '/provider/[id]', params: { id: p.id } })} />
                ))}
              </View>
            )}
            {recentList}
          </>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

function Row({ icon, label, onPress }: { icon: LineIconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.row}>
      <LineIcon name={icon} size={18} color={colors.grey.icon} />
      <Text numberOfLines={1} style={styles.rowText}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  header: { height: 64, flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: spacing[2], paddingRight: spacing[4], backgroundColor: colors.neutral.white },
  back: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: {
    flex: 1,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingLeft: spacing[4],
    paddingRight: 4,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.brand.primary,
    backgroundColor: colors.neutral.white,
  },
  input: { flex: 1, height: 42, padding: 0, fontFamily: nativeFontFamily.medium, fontSize: typeScale.body.size, color: colors.neutral.ink },
  go: { width: 36, height: 36, borderRadius: 9, backgroundColor: colors.brand.primary, alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing[4], gap: spacing[6] },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  rowText: { flex: 1 },
  none: { marginTop: spacing[4] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
});
