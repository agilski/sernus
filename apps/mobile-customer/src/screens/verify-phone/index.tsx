import type { VerificationChannel, VerificationSent } from '@sernus/contracts';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';

import { PhoneCodeForm } from '@/components/phone-code-form';
import { useResendCode, useVerifyPhone } from '@/hooks/use-sign-up';
import { problemOf } from '@/utils/problem';
import { signUpAttempt } from '@/utils/sign-up-attempt';

/** C08 Sign up / Verify phone: the code for the sign-up attempt kept in memory. */
export function VerifyPhoneScreen() {
  const router = useRouter();
  const [attempt] = useState(() => signUpAttempt.get());
  const [sent, setSent] = useState<VerificationSent | undefined>(attempt?.verification);
  const verify = useVerifyPhone();
  const resend = useResendCode();
  if (!attempt || !sent) return <Redirect href="/sign-up" />;

  const sendAgain = async (channel?: VerificationChannel) => {
    try {
      const next = await resend.mutateAsync({ verificationToken: attempt.verificationToken, ...(channel && { channel }) });
      signUpAttempt.resent(next);
      setSent(next);
      verify.reset();
    } catch (error) {
      const problem = problemOf(error);
      if (problem?.code === 'VERIFICATION_RESEND_TOO_SOON') setSent((s) => s && { ...s, resendAvailableAt: String(problem.details.retryAt) });
      throw error;
    }
  };

  return (
    <PhoneCodeForm
      band="regular"
      phone={attempt.phone}
      sent={sent}
      onVerify={(code) => verify.mutate({ verificationToken: attempt.verificationToken, code }, { onSuccess: () => signUpAttempt.clear() })}
      verifying={verify.isPending}
      verifyError={verify.error}
      onCodeEdited={() => verify.reset()}
      onResend={sendAgain}
      resending={resend.isPending}
      resendError={resend.error}
      onChangeNumber={() => router.back()}
    />
  );
}
