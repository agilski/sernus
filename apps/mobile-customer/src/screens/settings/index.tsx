import { locales, type Locale } from '@sernus/i18n';
import { useAuth } from '@sernus/mobile-core';
import { Button, FormBanner, Text, TopBar } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNotificationPreferences, useSetNotificationChannel } from '@/hooks/use-account';

/** The channels a customer sees; `team` is for provider staff only. */
const CUSTOMER_CHANNELS = ['bookings_quotes', 'payments', 'chat', 'news'] as const;

/**
 * C08 Settings: language (only the languages that ship) and, while logged in, one push switch per
 * channel. A switch saves at once and flips back if saving fails.
 */
export function SettingsScreen() {
  const { t } = useTranslation('customer');
  const { t: tc, i18n } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { status } = useAuth();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={t('settings.title')} backLabel={tc('auth.back')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[6] }]}>
        <Text variant="label" weight="bold" tone="muted" style={styles.heading}>
          {t('settings.language')}
        </Text>
        <View style={styles.card} accessibilityRole="radiogroup">
          {locales.map((locale: Locale, i) => {
            const checked = i18n.language === locale;
            return (
              <Fragment key={locale}>
                {i > 0 && <View style={styles.line} />}
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked }}
                  accessibilityLabel={tc(`languageName.${locale}`)}
                  onPress={() => void i18n.changeLanguage(locale)}
                  style={styles.row}
                >
                  <Text variant="button" weight="semibold" style={styles.flex}>
                    {tc(`languageName.${locale}`)}
                  </Text>
                  <View style={[styles.radio, checked && styles.radioOn]}>{checked && <View style={styles.radioDot} />}</View>
                </Pressable>
              </Fragment>
            );
          })}
        </View>
        {status === 'signedIn' && <Notifications />}
      </ScrollView>
    </View>
  );
}

function Notifications() {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const preferences = useNotificationPreferences();
  const setChannel = useSetNotificationChannel();

  return (
    <>
      <Text variant="label" weight="bold" tone="muted" style={styles.heading}>
        {t('settings.notifications')}
      </Text>
      {setChannel.isError && <FormBanner tone="problem" message={t('settings.saveFailed')} />}
      {preferences.data ? (
        <View style={styles.card}>
          {CUSTOMER_CHANNELS.map((channel, i) => (
            <Fragment key={channel}>
              {i > 0 && <View style={styles.line} />}
              <View style={styles.row}>
                <View style={styles.flex}>
                  <Text variant="button" weight="semibold">
                    {t(`settings.channels.${channel}`)}
                  </Text>
                  <Text variant="label" tone="muted">
                    {t(`settings.channels.${channel}Help`)}
                  </Text>
                </View>
                <Switch
                  accessibilityLabel={t(`settings.channels.${channel}`)}
                  value={preferences.data.channels[channel]}
                  onValueChange={(on) => setChannel.mutate({ channel, on })}
                  trackColor={{ false: colors.neutral.line, true: colors.brand.primary }}
                  thumbColor={colors.neutral.white}
                />
              </View>
            </Fragment>
          ))}
        </View>
      ) : preferences.isError ? (
        <>
          <FormBanner tone="problem" message={tc('auth.failed')} />
          <Button label={tc('auth.reset.tryAgain')} variant="secondary" onPress={() => void preferences.refetch()} loading={preferences.isFetching} />
        </>
      ) : (
        <ActivityIndicator color={colors.brand.primary} />
      )}
      <Text variant="label" tone="muted">
        {t('settings.note')}
      </Text>
      <Text variant="label" tone="muted">
        {t('settings.quietHours')}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  content: { padding: spacing[4], gap: spacing[3] },
  heading: { marginTop: spacing[2] },
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, overflow: 'hidden' },
  line: { height: 1, backgroundColor: colors.neutral.line, marginLeft: spacing[4] },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing[4], paddingVertical: spacing[3], gap: spacing[3] },
  flex: { flex: 1, gap: spacing[1] },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.neutral.line, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.brand.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand.primary },
});
