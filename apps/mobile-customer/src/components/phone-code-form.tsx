import type { VerificationChannel, VerificationSent } from '@sernus/contracts';
import { Button, CodeInput, CODE_LENGTH, FormBanner, Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { FormScreen, type FormScreenProps } from '@/components/form-screen';
import { TextLink } from '@/components/text-link';
import { useNow } from '@/hooks/use-now';
import { localTime } from '@/utils/clock';
import { formatCountdown, secondsUntil } from '@/utils/countdown';
import { formatPhone } from '@/utils/phone';
import { problemOf } from '@/utils/problem';

export interface PhoneCodeFormProps {
  /** The account brand band, for Verify phone at sign-up; Change phone leaves it out. */
  band?: FormScreenProps['band'];
  /** The number the code went to (E.164). */
  phone: string;
  sent: VerificationSent;
  onVerify: (code: string) => void;
  verifying: boolean;
  verifyError: unknown;
  /** Clears the last verify error (a wrong code is being retyped). */
  onCodeEdited: () => void;
  /** Sends a new code; resolves once it went out, rejects if refused. */
  onResend: (channel?: VerificationChannel) => Promise<unknown>;
  resending: boolean;
  resendError: unknown;
  onChangeNumber: () => void;
  onBack?: () => void;
}

/** The 6-digit code by WhatsApp (or SMS), resend, Send by SMS, change number: sign-up (C08 Verify phone) and phone change. */
export function PhoneCodeForm({ phone, sent, onVerify, verifying, verifyError, onCodeEdited, onResend, resending, resendError, onChangeNumber, onBack, band }: PhoneCodeFormProps) {
  const { t } = useTranslation('common');
  const [smsChosen, setSmsChosen] = useState(false);
  const [code, setCode] = useState('');
  const now = useNow(true);
  const waitSeconds = secondsUntil(sent.resendAvailableAt, now);

  const verifyProblem = problemOf(verifyError)?.code;
  const resendProblem = problemOf(resendError);
  const expired = verifyProblem === 'VERIFICATION_CODE_EXPIRED';
  const locked = verifyProblem === 'VERIFICATION_LOCKED';
  const codeMessage = verifyProblem === 'VERIFICATION_CODE_INVALID' ? t('auth.verify.wrongCode') : expired ? t('auth.verify.expired') : null;

  const sendAgain = (channel?: VerificationChannel) =>
    onResend(channel).then(
      () => {
        if (channel === 'sms') setSmsChosen(true);
        setCode('');
      },
      () => {},
    );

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
    <FormScreen title={t('auth.verify.title')} body={t('auth.verify.body', { channel: sent.channel, phone: formatPhone(phone) })} onBack={onBack} band={band}>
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
            if (verifyProblem === 'VERIFICATION_CODE_INVALID') onCodeEdited();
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
            !expired && <TextLink variant="label" label={t('auth.verify.resend')} onPress={() => void sendAgain()} />
          )}
        </View>
        {sent.channel === 'whatsapp' && !expired && !locked && (
          <View style={styles.sms}>
            <Text variant="label" tone="muted">
              {t('auth.verify.didntGetIt')}{' '}
            </Text>
            <TextLink variant="label" label={t('auth.verify.sendBySms')} onPress={() => void sendAgain('sms')} />
          </View>
        )}
      </View>
      {expired ? (
        <Button label={t('auth.verify.sendNewCode')} onPress={() => void sendAgain()} loading={resending} disabled={waitSeconds > 0} />
      ) : (
        <Button label={t('auth.verify.submit')} onPress={() => onVerify(code)} loading={verifying} disabled={locked || code.length < CODE_LENGTH} />
      )}
      {!expired && !locked && (
        <View style={styles.center}>
          <TextLink label={t('auth.verify.changeNumber')} onPress={onChangeNumber} />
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
