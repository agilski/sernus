import { Password } from '@sernus/contracts';
import { useAuth } from '@sernus/mobile-core';
import { Button, FormBanner, TextField } from '@sernus/mobile-ui';
import { colors } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator } from 'react-native';

import { FormScreen } from '@/components/form-screen';
import { useResetLinkPreview, useResetPassword } from '@/hooks/use-password-reset';
import { useSession } from '@/hooks/use-session';
import { problemOf } from '@/utils/problem';

/**
 * C08 Forgot password / New password, opened by the emailed link. `token` comes from the link's `#`
 * part (null if missing or malformed) and stays in memory. The link is checked first, so the screen
 * says whose account it is (masked) and warns when another account is logged in here (a link someone
 * sent for their own account can't quietly log a victim into it). Saving logs this phone in and opens Home.
 */
export function ResetPasswordScreen({ token }: { token: string | null }) {
  const { t } = useTranslation('common');
  const router = useRouter();
  const reset = useResetPassword();
  const preview = useResetLinkPreview(token);
  const { status } = useAuth();
  const session = useSession();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [checked, setChecked] = useState(false);

  const problem = problemOf(reset.error);
  const previewProblem = problemOf(preview.error);
  const expired = !token || problem?.code === 'EMAIL_LINK_EXPIRED' || previewProblem?.code === 'EMAIL_LINK_EXPIRED';
  // Fails closed: while logged in, the form waits until it knows who is logged in here.
  const accountUnknown = status === 'signedIn' && !session.data;
  const otherAccount = status === 'signedIn' && !!session.data && !!preview.data && session.data.userId !== preview.data.userId;
  const passwordError = checked && !Password.safeParse(password).success ? t('auth.reset.passwordShort') : undefined;
  const confirmError = checked && !passwordError && confirm !== password ? t('auth.reset.mismatch') : undefined;
  const newLink = () => router.replace('/forgot-password');

  const submit = () => {
    setChecked(true);
    if (!token || accountUnknown || !Password.safeParse(password).success || confirm !== password) return;
    reset.mutate({ token, password }, { onSuccess: () => router.replace('/home') });
  };

  if (expired) {
    return (
      <FormScreen band="regular" title={t('auth.reset.newTitle')} body={t('auth.reset.newBody')}>
        <FormBanner tone="problem" message={t('auth.reset.linkExpired')} />
        <Button label={t('auth.reset.newLink')} onPress={newLink} />
      </FormScreen>
    );
  }

  if (!preview.data || accountUnknown || status === 'loading') {
    const failed = previewProblem ?? (accountUnknown && session.isError ? problemOf(session.error) : null);
    const retry = () => {
      if (preview.isError) void preview.refetch();
      if (session.isError) void session.refetch();
    };
    return (
      <FormScreen band="regular" title={t('auth.reset.newTitle')} body={t('auth.reset.newBody')}>
        {failed ? (
          <>
            <FormBanner tone="problem" message={failed.code === 'OFFLINE' ? t('auth.offline') : t('auth.failed')} />
            <Button label={t('auth.reset.tryAgain')} onPress={retry} loading={preview.isFetching || session.isFetching} />
          </>
        ) : (
          <ActivityIndicator color={colors.brand.primary} />
        )}
      </FormScreen>
    );
  }

  return (
    <FormScreen band="regular" title={t('auth.reset.newTitle')} body={t('auth.reset.newBodyFor', { email: preview.data.email })}>
      {otherAccount && <FormBanner tone="info" message={t('auth.reset.otherAccount')} />}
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
