import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { LocalDate, localized, type Area, type Category, type ProviderSort, type ProviderWhen, type TimeOfDayFilter } from '@sernus/contracts';
import { formatDate, isLocale } from '@sernus/i18n';
import { Button, Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { BottomSheet } from '@/components/bottom-sheet';
import { Chip } from '@/components/chip';
import { useProviderSearch } from '@/hooks/use-providers';
import { DISTANCE_CHOICES, NO_FILTERS, localDateOf, pickWhen, pickableDates, searchQuery, sortOf, toggleArea, type ProviderFilters } from '@/utils/provider-filters';

const SORTS: ProviderSort[] = ['rating', 'price', 'relevance', 'earliest'];
const WHENS = ['today', 'tomorrow', 'weekend'] as const;
const TIMES: TimeOfDayFilter[] = ['morning', 'afternoon', 'evening'];

export interface FilterSheetProps {
  open: boolean;
  onClose: () => void;
  /** The filters the list uses now; the sheet edits a copy until Show. */
  filters: ProviderFilters;
  onApply: (filters: ProviderFilters) => void;
  q: string;
  /** The picked address: the distance counts from it. */
  address: { id: string; label: string } | null;
  categories: Category[];
  areas: Area[];
}

/** C02 Filter sheet: sort, category, city, availability, time of day, distance; Show N providers. */
/** The list's tallest, and the room the sheet's handle, title and Show button need around it. */
const MAX_LIST_HEIGHT = 620;
const SHEET_CHROME = 240;

export function FilterSheet({ open, onClose, filters, onApply, q, address, categories, areas }: FilterSheetProps) {
  const { height } = useWindowDimensions();
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const [draft, setDraft] = useState(filters);
  const [picking, setPicking] = useState(false);
  const count = useProviderSearch(searchQuery(draft, { q, addressId: address?.id ?? null }), { enabled: open });
  const total = count.data?.pages[0]?.total;

  // Each time the sheet opens it starts from the list's filters.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(filters);
  }

  const sort = sortOf(draft);
  const pickedDate = draft.when !== null && LocalDate.safeParse(draft.when).success ? draft.when : null;
  const setWhen = (when: ProviderWhen | null) => setDraft(pickWhen(draft, when));
  const { min, max } = pickableDates(new Date());

  return (
    // Opens fully: half-way, Show sits below the screen on a small phone.
    <BottomSheet isPresented={open} onDismiss={onClose} snapPoints={['full']} containerColor={colors.neutral.white}>
      <View style={styles.sheet}>
        <View style={styles.head}>
          <Text variant="h3" weight="bold" accessibilityRole="header">
            {t('providers.sheet.title')}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => setDraft(NO_FILTERS)} hitSlop={spacing[2]}>
            <Text weight="bold" tone="brand">
              {t('providers.sheet.clearAll')}
            </Text>
          </Pressable>
        </View>
        <ScrollView testID="filter-list" style={{ maxHeight: Math.min(MAX_LIST_HEIGHT, height - SHEET_CHROME) }} contentContainerStyle={styles.sections}>
          <Section title={t('providers.sheet.sortBy')}>
            {SORTS.map((s) => (
              <Chip key={s} label={t(`providers.sorts.${s}`)} selected={sort === s} onPress={() => setDraft({ ...draft, sort: s })} />
            ))}
          </Section>
          <Section title={t('providers.sheet.category')}>
            <Chip label={t('providers.all')} selected={draft.categoryId === null} onPress={() => setDraft({ ...draft, categoryId: null })} />
            {categories
              .filter((c) => !c.hidden)
              .map((c) => (
                <Chip key={c.id} label={localized(c.name, locale)} selected={draft.categoryId === c.id} onPress={() => setDraft({ ...draft, categoryId: c.id })} />
              ))}
          </Section>
          <Section title={t('providers.sheet.city')} hint={t('providers.sheet.cityHint')} note={t('providers.sheet.citySoon')}>
            {areas.map((a) => {
              const name = localized(a.name, locale);
              const soon = a.status !== 'live';
              return (
                <Chip
                  key={a.id}
                  role="checkbox"
                  label={name}
                  accessibilityLabel={soon ? t('providers.sheet.cityComingSoon', { city: name }) : name}
                  disabled={soon}
                  selected={draft.areaIds.includes(a.id)}
                  onPress={() => setDraft(toggleArea(draft, a.id))}
                />
              );
            })}
          </Section>
          <Section title={t('providers.sheet.availability')} hint={t('providers.sheet.availabilityHint')}>
            <Chip label={t('providers.sheet.when.any')} selected={draft.when === null} onPress={() => setWhen(null)} />
            {WHENS.map((w) => (
              <Chip key={w} label={t(`providers.sheet.when.${w}`)} selected={draft.when === w} onPress={() => setWhen(w)} />
            ))}
            <Chip label={pickedDate ? formatDate(pickedDate, locale) : t('providers.sheet.when.pick')} selected={pickedDate !== null} onPress={() => setPicking(true)} />
          </Section>
          <Section title={t('providers.sheet.timeOfDay')} small note={t('providers.sheet.timesHint')}>
            <Chip label={t('providers.sheet.times.any')} selected={draft.timeOfDay === null} onPress={() => setDraft({ ...draft, timeOfDay: null })} />
            {TIMES.map((time) => (
              <Chip key={time} label={t(`providers.sheet.times.${time}`)} selected={draft.timeOfDay === time} onPress={() => setDraft({ ...draft, timeOfDay: time })} />
            ))}
          </Section>
          <Section
            title={t('providers.sheet.distance')}
            hint={address ? t('providers.sheet.distanceFrom', { address: address.label }) : t('providers.sheet.distanceNeedsAddress')}
          >
            {DISTANCE_CHOICES.map((km) => (
              <Chip key={km} label={t('providers.sheet.km', { km })} disabled={!address} selected={draft.maxKm === km} onPress={() => setDraft({ ...draft, maxKm: km })} />
            ))}
            <Chip label={t('providers.sheet.any')} disabled={!address} selected={draft.maxKm === null} onPress={() => setDraft({ ...draft, maxKm: null })} />
          </Section>
        </ScrollView>
        <View style={styles.foot}>
          <Button label={t('providers.sheet.show', { count: total ?? 0 })} loading={total === undefined} onPress={() => onApply(draft)} />
        </View>
      </View>
      {picking && (
        <DateTimePicker
          value={pickedDate ? new Date(`${pickedDate}T00:00:00`) : min}
          minimumDate={min}
          maximumDate={max}
          accentColor={colors.brand.primary}
          positiveButton={{ label: t('providers.sheet.pickDone') }}
          onValueChange={(_event, day) => {
            setPicking(false);
            setWhen(localDateOf(day));
          }}
          onDismiss={() => setPicking(false)}
        />
      )}
    </BottomSheet>
  );
}

function Section({ title, hint, note, small, children }: { title: string; hint?: string; note?: string; small?: boolean; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text variant={small ? 'label' : 'button'} weight="bold" tone={small ? 'muted' : 'default'} accessibilityRole="header">
          {title}
        </Text>
        {hint && (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        )}
      </View>
      <View style={styles.chips}>{children}</View>
      {note && (
        <Text variant="micro" tone="muted">
          {note}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingTop: spacing[4] },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing[5] },
  sections: { paddingHorizontal: spacing[5], paddingTop: spacing[4], paddingBottom: spacing[4], gap: spacing[6] },
  section: { gap: spacing[3] },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  foot: { borderTopWidth: 1, borderTopColor: colors.neutral.line, paddingHorizontal: spacing[5], paddingTop: spacing[4], paddingBottom: spacing[6] },
});
