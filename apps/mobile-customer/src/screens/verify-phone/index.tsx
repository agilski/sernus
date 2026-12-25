import type { VerificationChannel, VerificationSent } from '@sernus/contracts';
import { Button, CodeInput, CODE_LENGTH, FormBanner, Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { FormScreen } from '@/components/form-screen';
import { TextLink } from '@/components/text-link';
import { useNow } from '@/hooks/use-now';
import { useResendCode, useVerifyPhone } from '@/hooks/use-sign-up';
import { localTime } from '@/utils/clock';
import { formatCountdown, secondsUntil } from '@/utils/countdown';
import { formatPhone } from '@/utils/phone';
import { problemOf } from '@/utils/problem';
import { signUpAttempt } from '@/utils/sign-up-attempt';

/** C08 Sign up / Verify phone: the 6-digit code by WhatsApp (or SMS), resend, Send by SMS, change number. */
export function VerifyPhoneScreen() {
  const { t } = useTranslation('common');
  const router = useRouter();
  const [attempt] = useState(() => signUpAttempt.get());
  const [sent, setSent] = useState<VerificationSent | undefined>(attempt?.verification);
  const [smsChosen, setSmsChosen] = useState(false);
  const [code, setCode] = useState('');
  const verify = useVerifyPhone();
  const resend = useResendCode();

  const now = useNow(true);
  const waitSeconds = sent ? secondsUntil(sent.resendAvailableAt, now) : 0;
  if (!attempt || !sent) return <Redirect href="/sign-up" />;

  const verifyProblem = problemOf(verify.error)?.code;
  const resendProblem = problemOf(resend.error);
  const expired = verifyProblem === 'VERIFICATION_CODE_EXPIRED';
  const locked = verifyProblem === 'VERIFICATION_LOCKED';
  const codeMessage = verifyProblem === 'VERIFICATION_CODE_INVALID' ? t('auth.verify.wrongCode') : expired ? t('auth.verify.expired') : null;

  const sendAgain = (channel?: VerificationChannel) =>
    resend.mutate(
      { verificationToken: attempt.verificationToken, ...(channel && { channel }) },
      {
        onSuccess: (next) => {
          signUpAttempt.resent(next);
          setSent(next);
          if (channel === 'sms') setSmsChosen(true);
          setCode('');
          verify.reset();
        },
        onError: (error) => {
          const problem = problemOf(error);
          if (problem?.code === 'VERIFICATION_RESEND_TOO_SOON') setSent((s) => s && { ...s, resendAvailableAt: String(problem.details.retryAt) });
        },
      },
    );

  const submit = () =>
    verify.mutate({ verificationToken: attempt.verificationToken, code }, { onSuccess: () => signUpAttempt.clear() });

  const banner = locked
    ? t('auth.verify.locked')
    : resendProblem?.code === 'VERIFICATION_SEND_LIMIT'
      ? t('auth.verify.sendLimit', { time: localTime(String(resendProblem.details.retryAt)) })
      : resendProblem?.code === 'VERIFICATION_SEND_FAILED'
        ? t('auth.verify.sendFailed')
        : [verifyProblem, resendProblem?.code].includes('OFFLINE')
          ? t('auth.offline')
          : verifyProblem === 'FAILED' || resendProblem?.code === 'FAILED'
            ? t('auth.failed')
            : null;

  return (
    <FormScreen title={t('auth.verify.title')} body={t('auth.verify.body', { channel: sent.channel, phone: formatPhone(attempt.phone) })}>
      {banner ? (
        <FormBanner tone="problem" message={banner} />
      ) : sent.channel === 'sms' && !smsChosen ? (
        <FormBanner tone="info" message={t('auth.verify.sentBySmsInstead')} />
      ) : null}
      <View style={styles.codeBlock}>
        <CodeInput
          label={t('auth.verify.codeLabel')}
          value={code}
          onChangeText={(next) => {
            setCode(next);
            if (verifyProblem === 'VERIFICATION_CODE_INVALID') verify.reset();
          }}
          error={!!codeMessage}
          editable={!locked}
          autoFocus
        />
        {codeMessage && (
          <Text variant="caption" weight="medium" style={styles.codeError}>
            {codeMessage}
          </Text>
        )}
        <View style={styles.resend}>
          {waitSeconds > 0 ? (
            <Text variant="label" weight="medium" tone="muted">
              {t('auth.verify.resendIn', { time: formatCountdown(waitSeconds) })}
            </Text>
          ) : (
            !expired && <TextLink variant="label" label={t('auth.verify.resend')} onPress={() => sendAgain()} />
          )}
        </View>
        {sent.channel === 'whatsapp' && !expired && !locked && (
          <View style={styles.sms}>
            <Text variant="label" tone="muted">
              {t('auth.verify.didntGetIt')}{' '}
            </Text>
            <TextLink variant="label" label={t('auth.verify.sendBySms')} onPress={() => sendAgain('sms')} />
          </View>
        )}
      </View>
      {expired ? (
        <Button label={t('auth.verify.sendNewCode')} onPress={() => sendAgain()} loading={resend.isPending} disabled={waitSeconds > 0} />
      ) : (
        <Button label={t('auth.verify.submit')} onPress={submit} loading={verify.isPending} disabled={locked || code.length < CODE_LENGTH} />
      )}
      {!expired && !locked && (
        <View style={styles.center}>
          <TextLink label={t('auth.verify.changeNumber')} onPress={() => router.back()} />
        </View>
      )}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  codeBlock: { gap: spacing[3] },
  codeError: { color: colors.red.solid },
  resend: { minHeight: 18 },
  sms: { flexDirection: 'row', alignItems: 'center' },
  center: { alignItems: 'center' },
});
