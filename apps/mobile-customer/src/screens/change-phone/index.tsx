import type { VerificationChannel, VerificationSent } from '@sernus/contracts';
import { Button, FormBanner, TextField } from '@sernus/mobile-ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { FormScreen } from '@/components/form-screen';
import { PhoneCodeForm } from '@/components/phone-code-form';
import { useConfirmPhoneChange, useRequestPhoneChange } from '@/hooks/use-account';
import { localTime } from '@/utils/clock';
import { passwordFieldError } from '@/utils/password-field-error';
import { formatPhone, phoneFromField } from '@/utils/phone';
import { problemOf } from '@/utils/problem';

/**
 * C08 Change phone number (CA-15, CA-22): the new number and the current password, then the code sent
 * to it. The password stays in this screen's memory only, to ask for a new code.
 */
export function ChangePhoneScreen() {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const request = useRequestPhoneChange();
  const confirm = useConfirmPhoneChange();
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const [asked, setAsked] = useState<{ phone: string; sent: VerificationSent } | null>(null);
  const [changed, setChanged] = useState<string | null>(null);

  const phone = phoneFromField(typed);
  const requestProblem = problemOf(request.error);

  if (changed) {
    return (
      <FormScreen title={t('account.phone.title')} body={t('account.phone.body')}>
        <FormBanner tone="info" message={t('account.phone.changed', { phone: formatPhone(changed) })} />
        <Button label={tc('done')} onPress={() => router.back()} />
      </FormScreen>
    );
  }

  if (asked) {
    const sendAgain = async (channel?: VerificationChannel) => {
      try {
        const sent = await request.mutateAsync({ phone: asked.phone, password, ...(channel && { channel }) });
        setAsked({ phone: asked.phone, sent });
        confirm.reset();
      } catch (error) {
        const problem = problemOf(error);
        if (problem?.code === 'VERIFICATION_RESEND_TOO_SOON') setAsked({ ...asked, sent: { ...asked.sent, resendAvailableAt: String(problem.details.retryAt) } });
        throw error;
      }
    };
    const back = () => {
      request.reset();
      confirm.reset();
      setAsked(null);
    };
    const confirmProblem = problemOf(confirm.error);
    return confirmProblem?.code === 'PHONE_CHANGE_EXPIRED' ? (
      <FormScreen title={t('account.phone.title')} body={t('account.phone.body')} onBack={back}>
        <FormBanner tone="problem" message={t('account.phone.startAgain')} />
        <Button label={tc('auth.verify.sendNewCode')} onPress={back} />
      </FormScreen>
    ) : (
      <PhoneCodeForm
        phone={asked.phone}
        sent={asked.sent}
        onVerify={(code) => confirm.mutate({ code }, { onSuccess: ({ phone: now }) => setChanged(now) })}
        verifying={confirm.isPending}
        verifyError={confirm.error}
        onCodeEdited={() => confirm.reset()}
        onResend={sendAgain}
        resending={request.isPending}
        resendError={request.error}
        onChangeNumber={back}
        onBack={back}
      />
    );
  }

  const phoneError = checked && !phone ? tc('auth.phoneInvalid') : requestProblem?.code === 'PHONE_TAKEN' ? t('account.phone.taken') : requestProblem?.code === 'PHONE_UNCHANGED' ? t('account.phone.unchanged') : undefined;
  const passwordError = checked && !password ? t('account.passwordRequired') : passwordFieldError(requestProblem, t);
  const banner =
    requestProblem?.code === 'CUSTOMER_BANNED'
      ? t('account.phone.banned')
      : requestProblem?.code === 'VERIFICATION_SEND_LIMIT'
        ? tc('auth.verify.sendLimit', { time: localTime(String(requestProblem.details.retryAt)) })
        : requestProblem?.code === 'VERIFICATION_SEND_FAILED'
          ? tc('auth.verify.sendFailed')
          : requestProblem?.code === 'OFFLINE'
            ? tc('auth.offline')
            : requestProblem?.code === 'FAILED'
              ? tc('auth.failed')
              : null;

  const submit = () => {
    setChecked(true);
    request.reset();
    if (!phone || !password) return;
    request.mutate({ phone, password }, { onSuccess: (sent) => setAsked({ phone, sent }) });
  };

  return (
    <FormScreen title={t('account.phone.title')} body={t('account.phone.body')}>
      {banner && <FormBanner tone="problem" message={banner} />}
      <TextField
        label={t('account.phone.newLabel')}
        prefix={tc('auth.phonePrefix')}
        placeholder={tc('auth.phonePlaceholder')}
        value={typed}
        onChangeText={setTyped}
        error={phoneError}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
      />
      <TextField
        label={t('account.currentPasswordLabel')}
        value={password}
        onChangeText={setPassword}
        error={passwordError}
        helper={t('account.phone.passwordHelper')}
        secure
        showSecureLabel={tc('auth.showPassword')}
        hideSecureLabel={tc('auth.hidePassword')}
        autoComplete="current-password"
        textContentType="password"
      />
      <Button label={t('account.phone.submit')} onPress={submit} loading={request.isPending} />
    </FormScreen>
  );
}
