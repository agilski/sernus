import type { DoerTitle, PublicProviderProfile } from '@sernus/contracts';
import { intlLocale, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { BrandIcon, type BrandIconName } from '@/components/brand-icon';
import { LineIcon } from '@/components/line-icon';
import { longestWarranty } from '@/utils/profile-rules';

export interface AboutCardProps {
  profile: PublicProviderProfile;
  cities: string[];
  /** The category's title for who does the work ("6 technicians"). */
  doerTitle: DoerTitle;
  locale: Locale;
}

interface OnlineLink {
  key: string;
  /** The brand's own logo; the website gets a globe. */
  brand: BrandIconName | null;
  label: string;
  url: string;
}

const hostOf = (url: string) => url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');

/**
 * C02 About card: the provider's text, its Specialties (tags it picks, owner decided 2027-02-13), the cities it serves, its turned-on links, then Provider
 * details and Warranty, each folded with Show/Hide. Empty parts are left out (owner decided 2026-12-26).
 */
export function AboutCard({ profile, cities, doerTitle, locale }: AboutCardProps) {
  const { t } = useTranslation('customer');
  const copy = 'providerProfile';
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [warrantyOpen, setWarrantyOpen] = useState(false);
  const { links } = profile;

  const online: OnlineLink[] = [
    ...(links.website ? [{ key: 'website', brand: null, label: hostOf(links.website), url: links.website }] : []),
    ...(links.instagram ? [{ key: 'instagram', brand: 'instagram' as const, label: `@${links.instagram}`, url: `https://www.instagram.com/${links.instagram}` }] : []),
    ...(links.facebook ? [{ key: 'facebook', brand: 'facebook' as const, label: profile.name, url: links.facebook }] : []),
    ...(links.googleMaps ? [{ key: 'maps', brand: 'googleMaps' as const, label: t(`${copy}.googleMaps`), url: links.googleMaps }] : []),
  ];
  const longest = longestWarranty(profile.warranties);
  const memberSince = profile.memberSince
    ? new Intl.DateTimeFormat(intlLocale(locale), { month: 'long', year: 'numeric', timeZone: profile.timeZone }).format(new Date(profile.memberSince))
    : null;
  const details = [
    { label: t(`${copy}.teamSize`), value: t(`${copy}.team.${doerTitle}`, { count: profile.teamSize }) },
    ...(memberSince ? [{ label: t(`${copy}.memberSince`), value: memberSince }] : []),
    { label: t(`${copy}.verification`), value: t(`${copy}.verificationValue`) },
  ];

  return (
    <View style={styles.card}>
      <Text variant="bodyLg" weight="bold" accessibilityRole="header">
        {t(`${copy}.about`)}
      </Text>
      {profile.details ? <Text style={styles.text}>{profile.details}</Text> : null}

      {profile.specialties.length > 0 ? (
        <Section title={t(`${copy}.specialties`)}>
          {profile.specialties.map((specialty) => (
            <View key={specialty} style={[styles.chip, styles.specialty]}>
              <Text variant="label" weight="semibold" tone="brand">
                {specialty}
              </Text>
            </View>
          ))}
        </Section>
      ) : null}

      {cities.length > 0 ? (
        <Section title={t(`${copy}.serviceArea`)}>
          {cities.map((city) => (
            <View key={city} style={styles.chip}>
              <LineIcon name="pin" size={14} color={colors.neutral.muted} />
              <Text variant="label" weight="semibold">
                {city}
              </Text>
            </View>
          ))}
        </Section>
      ) : null}

      {online.length > 0 ? (
        <Section title={t(`${copy}.findUsOnline`)}>
          {online.map((link) => (
            <Pressable key={link.key} accessibilityRole="link" accessibilityLabel={link.label} onPress={() => void Linking.openURL(link.url)} style={styles.chip}>
              {link.brand ? <BrandIcon name={link.brand} size={16} /> : <LineIcon name="globe" size={16} />}
              <Text variant="label" weight="semibold" numberOfLines={1} style={styles.linkLabel}>
                {link.label}
              </Text>
              <LineIcon name="external" size={12} color={colors.neutral.muted} />
            </Pressable>
          ))}
        </Section>
      ) : null}

      <Fold title={t(`${copy}.details`)} open={detailsOpen} onToggle={() => setDetailsOpen(!detailsOpen)}>
        {details.map((row, i) => (
          <View key={row.label} style={[styles.detailRow, i > 0 && styles.divided]}>
            <Text tone="muted">{row.label}</Text>
            <Text weight="semibold">{row.value}</Text>
          </View>
        ))}
      </Fold>

      {longest ? (
        <Fold title={t(`${copy}.warranty`)} icon open={warrantyOpen} onToggle={() => setWarrantyOpen(!warrantyOpen)}>
          <Text variant="caption" tone="muted">
            {t(`${copy}.warrantySummary`, { length: t(`${copy}.length.${longest.unit}`, { count: longest.value }), provider: profile.name })}
          </Text>
          {profile.warranties.map((w) => (
            <View key={w.id} style={styles.warranty}>
              <LineIcon name="shield" size={20} color={colors.brand.primary} />
              <View style={styles.warrantyText}>
                <Text weight="bold">{w.title}</Text>
                <Text variant="caption" tone="muted">
                  {w.covered}
                </Text>
                <Text variant="caption" weight="semibold" style={styles.covers}>
                  {t(`${copy}.covers`, { services: w.services.map((s) => s.title).join(', ') })}
                </Text>
              </View>
            </View>
          ))}
        </Fold>
      ) : null}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="label" weight="semibold" tone="muted">
        {title}
      </Text>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

function Fold({ title, icon = false, open, onToggle, children }: { title: string; icon?: boolean; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const { t } = useTranslation('customer');
  const action = open ? t('providerProfile.hide') : t('providerProfile.show');
  return (
    <View style={styles.fold}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${action}`} accessibilityState={{ expanded: open }} onPress={onToggle} style={styles.foldHead}>
        {icon ? <LineIcon name="shield" size={18} color={colors.brand.primary} /> : null}
        <Text variant="button" weight="bold" style={styles.foldTitle}>
          {title}
        </Text>
        <Text variant="label" weight="semibold" tone="brand">
          {action}
        </Text>
        <LineIcon name="chevronDown" size={14} color={colors.brand.primary} />
      </Pressable>
      {open ? <View style={styles.foldBody}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[2] },
  text: { marginTop: spacing[1] },
  section: { marginTop: spacing[3], gap: spacing[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    height: 32,
    paddingHorizontal: spacing[3],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
    maxWidth: '100%',
  },
  specialty: { backgroundColor: colors.brand.primaryLight, borderColor: colors.brand.primaryLight },
  linkLabel: { flexShrink: 1 },
  fold: { borderTopWidth: 1, borderColor: colors.neutral.line, marginTop: spacing[3], paddingTop: spacing[3] },
  foldHead: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], minHeight: 32 },
  foldTitle: { flex: 1 },
  foldBody: { marginTop: spacing[2], gap: spacing[2] },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing[3], paddingVertical: spacing[2] },
  divided: { borderTopWidth: 1, borderColor: colors.neutral.line },
  warranty: { flexDirection: 'row', gap: spacing[3], backgroundColor: colors.neutral.bg, borderRadius: radius.control, padding: spacing[3] },
  warrantyText: { flex: 1, gap: 2 },
  covers: { color: colors.brand.eggshellDeep },
});
