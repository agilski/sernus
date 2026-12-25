import { Password } from '@sernus/contracts';
import { Button, FormBanner, TextField } from '@sernus/mobile-ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { FormScreen } from '@/components/form-screen';
import { useResetPassword } from '@/hooks/use-password-reset';
import { problemOf } from '@/utils/problem';

/**
 * C08 Forgot password / New password, opened by the emailed link. `token` comes from the link's `#`
 * part (null if missing or malformed) and stays in memory. Saving logs this phone in and opens Home.
 */
export function ResetPasswordScreen({ token }: { token: string | null }) {
  const { t } = useTranslation('common');
  const router = useRouter();
  const reset = useResetPassword();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [checked, setChecked] = useState(false);

  const problem = problemOf(reset.error);
  const expired = !token || problem?.code === 'EMAIL_LINK_EXPIRED';
  const passwordError = checked && !Password.safeParse(password).success ? t('auth.reset.passwordShort') : undefined;
  const confirmError = checked && !passwordError && confirm !== password ? t('auth.reset.mismatch') : undefined;
  const newLink = () => router.replace('/forgot-password');

  const submit = () => {
    setChecked(true);
    if (!token || !Password.safeParse(password).success || confirm !== password) return;
    reset.mutate({ token, password }, { onSuccess: () => router.replace('/home') });
  };

  if (expired) {
    return (
      <FormScreen title={t('auth.reset.newTitle')} body={t('auth.reset.newBody')}>
        <FormBanner tone="problem" message={t('auth.reset.linkExpired')} />
        <Button label={t('auth.reset.newLink')} onPress={newLink} />
      </FormScreen>
    );
  }

  return (
    <FormScreen title={t('auth.reset.newTitle')} body={t('auth.reset.newBody')}>
      {problem && <FormBanner tone="problem" message={problem.code === 'OFFLINE' ? t('auth.offline') : problem.code === 'RATE_LIMITED' ? t('auth.reset.tooMany') : t('auth.failed')} />}
      <TextField
        label={t('auth.reset.newPasswordLabel')}
        value={password}
        onChangeText={setPassword}
        helper={t('auth.reset.newPasswordHelper')}
        error={passwordError}
        secure
        showSecureLabel={t('auth.showPassword')}
        hideSecureLabel={t('auth.hidePassword')}
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <TextField
        label={t('auth.reset.confirmLabel')}
        value={confirm}
        onChangeText={setConfirm}
        error={confirmError}
        secure
        showSecureLabel={t('auth.showPassword')}
        hideSecureLabel={t('auth.hidePassword')}
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button label={t('auth.reset.save')} onPress={submit} loading={reset.isPending} />
    </FormScreen>
  );
}
