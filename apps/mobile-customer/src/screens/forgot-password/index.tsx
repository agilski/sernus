import { Email } from '@sernus/contracts';
import { Button, FormBanner, TextField } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Path, Rect, Svg } from 'react-native-svg';

import { FormScreen } from '@/components/form-screen';
import { TextLink } from '@/components/text-link';
import { useForgotPassword } from '@/hooks/use-password-reset';
import { maskEmail } from '@/utils/mask-email';
import { openEmailApp } from '@/utils/open-email-app';
import { problemOf } from '@/utils/problem';

/**
 * C08 Forgot password: Enter email, then Check your email (same route; back returns to the form).
 * The API answers the same for any email, so the second step always follows. "Contact support"
 * waits for Help (15.10).
 */
export function ForgotPasswordScreen() {
  const { t } = useTranslation('common');
  const forgot = useForgotPassword();
  const [email, setEmail] = useState('');
  const [checked, setChecked] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const valid = Email.safeParse(email).success;
  const emailError = checked && !valid ? t('auth.reset.emailInvalid') : undefined;
  const banner = bannerFor(problemOf(forgot.error), t);

  const submit = () => {
    setChecked(true);
    if (!valid) return;
    forgot.mutate({ email }, { onSuccess: () => setSentTo(email.trim()) });
  };

  const resend = () => {
    if (!sentTo) return;
    setResent(false);
    forgot.mutate({ email: sentTo }, { onSuccess: () => setResent(true) });
  };

  const backToForm = () => {
    setSentTo(null);
    setResent(false);
    forgot.reset();
  };

  if (sentTo) {
    return (
      <FormScreen band="regular" title={t('auth.reset.sentTitle')} body={t('auth.reset.sentBody', { email: maskEmail(sentTo) })} onBack={backToForm}>
        {banner ? <FormBanner tone="problem" message={banner} /> : resent && <FormBanner tone="info" message={t('auth.reset.resent')} />}
        <View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Svg width={34} height={26} viewBox="0 0 34 26" fill="none">
            <Rect x={1} y={2} width={32} height={22} rx={3} stroke={colors.brand.primary} strokeWidth={2} />
            <Path d="M2 4 L17 15 L32 4" stroke={colors.brand.primary} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </View>
        <Button label={t('auth.reset.openEmail')} onPress={() => void openEmailApp()} />
        <View style={styles.center}>
          <TextLink label={t('auth.reset.resend')} onPress={resend} />
        </View>
      </FormScreen>
    );
  }

  return (
    <FormScreen band="regular" title={t('auth.reset.title')} body={t('auth.reset.body')}>
      {banner && <FormBanner tone="problem" message={banner} />}
      <TextField
        label={t('auth.reset.emailLabel')}
        value={email}
        onChangeText={setEmail}
        error={emailError}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={submit}
      />
      <Button label={t('auth.reset.submit')} onPress={submit} loading={forgot.isPending} />
    </FormScreen>
  );
}

type T = ReturnType<typeof useTranslation<'common'>>['t'];

function bannerFor(problem: ReturnType<typeof problemOf>, t: T): string | null {
  if (!problem) return null;
  switch (problem.code) {
    case 'RATE_LIMITED':
      return t('auth.reset.tooMany');
    case 'VALIDATION_FAILED':
      return t('auth.reset.emailInvalid');
    case 'OFFLINE':
      return t('auth.offline');
    default:
      return t('auth.failed');
  }
}

const styles = StyleSheet.create({
  icon: {
    alignSelf: 'center',
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.brand.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { alignItems: 'center', marginTop: spacing[1] },
});
