import { Button, FormBanner, Text, TextField } from '@sernus/mobile-ui';
import { spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { FormScreen } from '@/components/form-screen';
import { TextLink } from '@/components/text-link';
import { useLogIn } from '@/hooks/use-log-in';
import { localTime } from '@/utils/clock';
import { phoneFromField } from '@/utils/phone';
import { problemOf } from '@/utils/problem';

/** C08 Log in: phone number after +62, password; Create account switches to sign up. */
export function LogInScreen() {
  const { t } = useTranslation('common');
  const router = useRouter();
  const logIn = useLogIn();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);

  const e164 = phoneFromField(phone);
  const phoneError = checked && !e164 ? t('auth.phoneInvalid') : undefined;
  const passwordError = checked && !password ? t('auth.logIn.passwordRequired') : undefined;
  const banner = bannerFor(problemOf(logIn.error), t);

  const submit = () => {
    setChecked(true);
    if (!e164 || !password) return;
    logIn.mutate({ phone: e164, password });
  };

  return (
    <FormScreen band="tall" title={t('auth.logIn.title')} body={t('auth.logIn.body')}>
      {banner && <FormBanner tone="problem" message={banner} />}
      <TextField
        label={t('auth.phoneLabel')}
        prefix={t('auth.phonePrefix')}
        placeholder={t('auth.phonePlaceholder')}
        value={phone}
        onChangeText={setPhone}
        error={phoneError}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
      />
      <TextField
        label={t('auth.passwordLabel')}
        value={password}
        onChangeText={setPassword}
        error={passwordError}
        secure
        showSecureLabel={t('auth.showPassword')}
        hideSecureLabel={t('auth.hidePassword')}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <View style={styles.forgot}>
        <TextLink label={t('auth.logIn.forgotPassword')} onPress={() => router.push('/forgot-password')} />
      </View>
      <Button label={t('auth.logIn.submit')} onPress={submit} loading={logIn.isPending} />
      <View style={styles.switch}>
        <Text tone="muted">{t('auth.logIn.newHere')} </Text>
        <TextLink label={t('auth.logIn.createAccount')} onPress={() => router.replace('/sign-up')} />
      </View>
    </FormScreen>
  );
}

type T = ReturnType<typeof useTranslation<'common'>>['t'];

function bannerFor(problem: ReturnType<typeof problemOf>, t: T): string | null {
  if (!problem) return null;
  switch (problem.code) {
    case 'INVALID_CREDENTIALS':
      return t('auth.logIn.invalidCredentials');
    case 'LOG_IN_LOCKED':
      return t('auth.logIn.locked', { time: localTime(String(problem.details.retryAt)) });
    case 'OFFLINE':
      return t('auth.offline');
    default:
      return t('auth.failed');
  }
}

const styles = StyleSheet.create({
  forgot: { alignSelf: 'flex-start' },
  switch: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: spacing[1] },
});
