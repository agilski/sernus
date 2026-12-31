import { SignUpRequest } from '@sernus/contracts';
import { Button, FormBanner, Text, TextField } from '@sernus/mobile-ui';
import { spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Checkbox } from '@/components/checkbox';
import { FormScreen } from '@/components/form-screen';
import { TextLink } from '@/components/text-link';
import { useSignUp } from '@/hooks/use-sign-up';
import { localTime } from '@/utils/clock';
import { phoneFromField } from '@/utils/phone';
import { problemOf, type Problem } from '@/utils/problem';
import { signUpAttempt } from '@/utils/sign-up-attempt';

type Field = 'name' | 'phone' | 'email' | 'password' | 'acceptTerms';

/** C08 Sign up / Create account: name, phone, email, password and terms; then the phone code. */
export function SignUpScreen() {
  const { t } = useTranslation();
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const signUp = useSignUp();
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '', acceptTerms: false });
  const [wrong, setWrong] = useState<Partial<Record<Field, true>>>({});
  const set = (field: keyof typeof form) => (value: string | boolean) => {
    setForm((f) => ({ ...f, [field]: value }));
    setWrong((w) => ({ ...w, [field]: undefined }));
  };

  const problem = problemOf(signUp.error);
  const phoneTaken = problem?.code === 'PHONE_TAKEN' && !wrong.phone;
  const banner = bannerFor(problem, tc);
  const errors: Record<Field, string | undefined> = {
    name: wrong.name && t('signUp.nameRequired'),
    phone: wrong.phone ? tc('auth.phoneInvalid') : phoneTaken ? t('signUp.phoneTaken') : undefined,
    email: wrong.email && t('signUp.emailInvalid'),
    password: wrong.password && t('signUp.passwordShort'),
    acceptTerms: wrong.acceptTerms && t('signUp.termsRequired'),
  };

  const submit = () => {
    const phone = phoneFromField(form.phone);
    const parsed = SignUpRequest.safeParse({ ...form, phone: phone ?? '', acceptTerms: form.acceptTerms || undefined });
    if (!parsed.success) {
      setWrong(Object.fromEntries(parsed.error.issues.map((issue) => [issue.path[0], true])));
      return;
    }
    signUp.reset();
    signUp.mutate(
      { name: form.name.trim(), phone: parsed.data.phone, email: form.email.trim(), password: form.password, acceptTerms: true },
      {
        onSuccess: ({ verificationToken, verification }) => {
          signUpAttempt.set({ verificationToken, phone: parsed.data.phone, verification });
          router.push('/verify-phone');
        },
        onError: (error) => {
          const issues = problemOf(error)?.issues ?? [];
          if (issues.length) setWrong(Object.fromEntries(issues.map((issue) => [issue.path.split('.')[0], true])));
        },
      },
    );
  };

  return (
    <FormScreen band="regular" title={t('signUp.title')} body={t('signUp.body')}>
      {banner && <FormBanner tone="problem" message={banner} />}
      <TextField
        label={t('signUp.nameLabel')}
        value={form.name}
        onChangeText={set('name')}
        error={errors.name}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
      />
      <TextField
        label={tc('auth.phoneLabel')}
        prefix={tc('auth.phonePrefix')}
        placeholder={tc('auth.phonePlaceholder')}
        value={form.phone}
        onChangeText={set('phone')}
        helper={t('signUp.phoneHelper')}
        error={errors.phone}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
      />
      <TextField
        label={t('signUp.emailLabel')}
        value={form.email}
        onChangeText={set('email')}
        helper={t('signUp.emailHelper')}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
      />
      <TextField
        label={tc('auth.passwordLabel')}
        value={form.password}
        onChangeText={set('password')}
        helper={t('signUp.passwordHelper')}
        error={errors.password}
        secure
        showSecureLabel={tc('auth.showPassword')}
        hideSecureLabel={tc('auth.hidePassword')}
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <Checkbox label={t('signUp.terms')} checked={form.acceptTerms} onChange={set('acceptTerms')} error={errors.acceptTerms} />
      <Button label={t('signUp.submit')} onPress={submit} loading={signUp.isPending} />
      <View style={styles.switch}>
        <Text tone="muted">{t('signUp.haveAccount')} </Text>
        <TextLink label={t('signUp.logIn')} onPress={() => router.replace('/log-in')} />
      </View>
    </FormScreen>
  );
}

type T = ReturnType<typeof useTranslation<'common'>>['t'];

/** Problems that aren't about one field: shown above the form. */
function bannerFor(problem: Problem | null, t: T): string | null {
  if (!problem || problem.code === 'PHONE_TAKEN' || problem.code === 'VALIDATION_FAILED') return null;
  switch (problem.code) {
    case 'VERIFICATION_SEND_FAILED':
      return t('auth.verify.sendFailed');
    case 'VERIFICATION_SEND_LIMIT':
      return t('auth.verify.sendLimit', { time: localTime(String(problem.details.retryAt)) });
    case 'OFFLINE':
      return t('auth.offline');
    default:
      return t('auth.failed');
  }
}

const styles = StyleSheet.create({
  switch: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: spacing[1] },
});
