import { Password } from '@sernus/contracts';
import { Button, FormBanner, TextField } from '@sernus/mobile-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { FormScreen } from '@/components/form-screen';
import { useChangePassword } from '@/hooks/use-account';
import { passwordFieldError } from '@/utils/password-field-error';
import { problemOf } from '@/utils/problem';

/** C08 Change password (CA-22; no frame yet): current password, new one twice. Other devices are logged out. */
export function ChangePasswordScreen() {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const change = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [checked, setChecked] = useState(false);

  const problem = problemOf(change.error);
  const currentError = checked && !current ? t('account.passwordRequired') : passwordFieldError(problem, t);
  const nextError = checked && !Password.safeParse(next).success ? tc('auth.reset.passwordShort') : undefined;
  const againError = checked && again !== next ? tc('auth.reset.mismatch') : undefined;
  const banner = problem && !passwordFieldError(problem, t) ? (problem.code === 'OFFLINE' ? tc('auth.offline') : tc('auth.failed')) : null;

  const submit = () => {
    setChecked(true);
    change.reset();
    if (!current || !Password.safeParse(next).success || again !== next) return;
    change.mutate(
      { currentPassword: current, newPassword: next },
      {
        onSuccess: () => {
          setCurrent('');
          setNext('');
          setAgain('');
          setChecked(false);
        },
      },
    );
  };

  const secure = { secure: true, showSecureLabel: tc('auth.showPassword'), hideSecureLabel: tc('auth.hidePassword') };
  return (
    <FormScreen title={t('account.password.title')} body={t('account.password.body')}>
      {change.isSuccess && <FormBanner tone="info" message={t('account.password.changed')} />}
      {banner && <FormBanner tone="problem" message={banner} />}
      <TextField label={t('account.currentPasswordLabel')} value={current} onChangeText={setCurrent} error={currentError} {...secure} autoComplete="current-password" textContentType="password" />
      <TextField
        label={tc('auth.reset.newPasswordLabel')}
        value={next}
        onChangeText={setNext}
        helper={tc('auth.reset.newPasswordHelper')}
        error={nextError}
        {...secure}
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <TextField label={tc('auth.reset.confirmLabel')} value={again} onChangeText={setAgain} error={againError} {...secure} autoComplete="new-password" textContentType="newPassword" />
      <Button label={t('account.changePassword')} onPress={submit} loading={change.isPending} />
    </FormScreen>
  );
}
