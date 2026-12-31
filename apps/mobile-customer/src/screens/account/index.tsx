import { Email, type Profile } from '@sernus/contracts';
import { Button, FormBanner, TextField, TopBar } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Sheet } from '@/components/sheet';
import { TextLink } from '@/components/text-link';
import { useChangeEmail, useUpdateProfile } from '@/hooks/use-account';
import { useSession } from '@/hooks/use-session';
import { localTime } from '@/utils/clock';
import { formatPhone } from '@/utils/phone';
import { passwordFieldError } from '@/utils/password-field-error';
import { problemOf, type Problem } from '@/utils/problem';

/**
 * C08 Account details: name and email are edited here (a new email asks for the password in a
 * sheet); the phone and the password change on their own screens.
 */
export function AccountScreen() {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const session = useSession();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={t('account.title')} backLabel={tc('auth.back')} onBack={() => router.back()} />
      {session.data ? (
        <AccountForm profile={session.data} />
      ) : session.isError ? (
        <View style={styles.content}>
          <FormBanner tone="problem" message={tc('auth.failed')} />
          <Button label={tc('auth.reset.tryAgain')} onPress={() => void session.refetch()} loading={session.isFetching} />
        </View>
      ) : (
        <ActivityIndicator color={colors.brand.primary} style={styles.content} />
      )}
    </View>
  );
}

function AccountForm({ profile }: { profile: Profile }) {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const updateProfile = useUpdateProfile();
  const changeEmail = useChangeEmail();
  const shownEmail = profile.pendingEmail ?? profile.email;
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(shownEmail);
  const [checked, setChecked] = useState(false);
  const [askPassword, setAskPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordChecked, setPasswordChecked] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const newName = name.trim();
  const newEmail = email.trim().toLowerCase();
  const nameChanged = newName !== profile.name;
  const emailChanged = newEmail !== shownEmail.toLowerCase();
  const nameError = checked && !newName ? t('account.nameRequired') : undefined;
  const emailError = checked && emailChanged && !Email.safeParse(newEmail).success ? t('account.emailInvalid') : undefined;

  const saveProblem = problemOf(updateProfile.error);
  const emailProblem = problemOf(changeEmail.error);
  const passwordError = passwordChecked && !password ? t('account.passwordRequired') : passwordFieldError(emailProblem, t);
  const sheetBanner = emailProblem && !passwordFieldError(emailProblem, t) ? emailBanner(emailProblem, t, tc) : null;

  const save = () => {
    setChecked(true);
    setDone(null);
    if (!newName || (emailChanged && !Email.safeParse(newEmail).success)) return;
    if (emailChanged) {
      changeEmail.reset();
      setPassword('');
      setPasswordChecked(false);
      setAskPassword(true);
      return;
    }
    updateProfile.mutate({ name: newName }, { onSuccess: () => setDone(t('account.saved')) });
  };

  const confirmEmail = async () => {
    setPasswordChecked(true);
    if (!password) return;
    try {
      if (nameChanged) await updateProfile.mutateAsync({ name: newName });
      await changeEmail.mutateAsync({ email: newEmail, password });
      setAskPassword(false);
      setEmail(newEmail);
      setDone(t('account.emailSent', { email: newEmail }));
    } catch {
      // Shown from the mutation's error.
    }
  };

  return (
    <>
      <KeyboardAwareScrollView bottomOffset={spacing[6]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {done && <FormBanner tone="info" message={done} />}
        {saveProblem && !askPassword && <FormBanner tone="problem" message={saveProblem.code === 'OFFLINE' ? tc('auth.offline') : tc('auth.failed')} />}
        <TextField label={t('account.nameLabel')} value={name} onChangeText={setName} error={nameError} autoCapitalize="words" autoComplete="name" textContentType="name" />
        <View style={styles.field}>
          <TextField
            label={tc('auth.phoneLabel')}
            prefix={tc('auth.phonePrefix')}
            value={formatPhone(profile.phone).replace(/^\+62 /, '')}
            onChangeText={() => {}}
            editable={false}
            helper={t('account.phoneHelper')}
          />
          <TextLink variant="label" label={t('account.changePhone')} onPress={() => router.push('/change-phone')} />
        </View>
        <TextField
          label={t('account.emailLabel')}
          value={email}
          onChangeText={setEmail}
          error={emailError}
          helper={profile.pendingEmail ? t('account.emailPending', { email: profile.email }) : undefined}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
        />
        <TextLink label={t('account.changePassword')} onPress={() => router.push('/change-password')} />
      </KeyboardAwareScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + spacing[4] }]}>
        <Button label={t('account.save')} onPress={save} disabled={!nameChanged && !emailChanged} loading={updateProfile.isPending && !askPassword} />
      </View>
      <Sheet
        open={askPassword}
        onClose={() => setAskPassword(false)}
        title={t('account.passwordSheet.title')}
        body={t('account.passwordSheet.body')}
        main={{ label: t('account.passwordSheet.confirm'), onPress: () => void confirmEmail(), loading: updateProfile.isPending || changeEmail.isPending }}
        other={{ label: tc('cancel') }}
      >
        {sheetBanner && <FormBanner tone="problem" message={sheetBanner} />}
        <TextField
          label={t('account.currentPasswordLabel')}
          value={password}
          onChangeText={setPassword}
          error={passwordError}
          secure
          showSecureLabel={tc('auth.showPassword')}
          hideSecureLabel={tc('auth.hidePassword')}
          autoComplete="current-password"
          textContentType="password"
        />
      </Sheet>
    </>
  );
}

type T = ReturnType<typeof useTranslation<'customer'>>['t'];
type TC = ReturnType<typeof useTranslation<'common'>>['t'];

function emailBanner(problem: Problem, t: T, tc: TC): string {
  if (problem.code === 'EMAIL_RESEND_TOO_SOON') return t('account.emailTooSoon');
  if (problem.code === 'EMAIL_SEND_LIMIT') return t('account.emailSendLimit', { time: localTime(String(problem.details.retryAt)) });
  if (problem.code === 'OFFLINE') return tc('auth.offline');
  return tc('auth.failed');
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  content: { padding: spacing[5], gap: spacing[5] },
  field: { gap: spacing[2] },
  foot: { backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line, paddingHorizontal: spacing[5], paddingTop: spacing[4] },
});
