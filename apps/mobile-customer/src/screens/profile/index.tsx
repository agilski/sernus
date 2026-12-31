import { useAuth } from '@sernus/mobile-core';
import { Button, FormBanner, Text, TextField, TopBar } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Avatar } from '@/components/avatar';
import { MenuCard, MenuRow } from '@/components/menu-card';
import { Sheet } from '@/components/sheet';
import { TextLink } from '@/components/text-link';
import { useDeleteAccount, useResendEmailConfirmation } from '@/hooks/use-account';
import { useSession } from '@/hooks/use-session';
import { localTime } from '@/utils/clock';
import { formatPhone } from '@/utils/phone';
import { problemOf } from '@/utils/problem';

type OpenSheet = 'logOut' | 'delete' | 'blocked' | null;

/**
 * C08 Profile, opened from the avatar on Home: logged out (Log in, Create account, language) or the
 * account menu. Rows for screens not built yet come with them (Help, Terms).
 */
export function ProfileScreen() {
  const { t } = useTranslation('customer');
  const { t: tc, i18n } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { status } = useAuth();
  const session = useSession();
  const language = tc(`languageName.${i18n.language === 'id' ? 'id' : 'en'}`);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={t('profile.title')} backLabel={tc('auth.back')} onBack={() => router.back()} />
      <KeyboardAwareScrollView bottomOffset={spacing[6]} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[6] }]}>
        {status === 'signedOut' ? (
          <LoggedOut language={language} />
        ) : session.data ? (
          <Account profile={session.data} language={language} />
        ) : session.isError ? (
          <>
            <FormBanner tone="problem" message={tc('auth.failed')} />
            <Button label={tc('auth.reset.tryAgain')} onPress={() => void session.refetch()} loading={session.isFetching} />
          </>
        ) : (
          <ActivityIndicator color={colors.brand.primary} />
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

function LoggedOut({ language }: { language: string }) {
  const { t } = useTranslation('customer');
  const router = useRouter();
  return (
    <>
      <View style={styles.card}>
        <Text variant="bodyLg" weight="bold">
          {t('profile.loggedOut.title')}
        </Text>
        <Text tone="muted">{t('profile.loggedOut.body')}</Text>
        <View style={styles.buttons}>
          <Button label={t('profile.loggedOut.logIn')} size="md" onPress={() => router.push('/log-in')} />
          <Button label={t('profile.loggedOut.createAccount')} size="md" variant="secondary" onPress={() => router.push('/sign-up')} />
        </View>
      </View>
      <MenuCard>
        <MenuRow icon="settings" label={t('profile.language')} value={language} onPress={() => router.push('/settings')} />
      </MenuCard>
    </>
  );
}

type Profile = NonNullable<ReturnType<typeof useSession>['data']>;

function Account({ profile, language }: { profile: Profile; language: string }) {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const { signOut, unsentWrites } = useAuth();
  const resend = useResendEmailConfirmation();
  const deleteAccount = useDeleteAccount();
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const confirmEmail = !profile.emailConfirmed || profile.pendingEmail !== null;
  const resendProblem = problemOf(resend.error);
  const deleteProblem = problemOf(deleteAccount.error);

  const passwordError = checked && !password ? t('profile.deleteSheet.passwordRequired') : deleteFieldError(deleteProblem, t, tc);
  const deleteBanner = deleteProblem && !deleteFieldError(deleteProblem, t, tc) && deleteProblem.code !== 'ACCOUNT_DELETION_BLOCKED' ? (deleteProblem.code === 'OFFLINE' ? tc('auth.offline') : tc('auth.failed')) : null;

  const openDelete = () => {
    deleteAccount.reset();
    setPassword('');
    setChecked(false);
    setSheet('delete');
  };

  const confirmDelete = () => {
    setChecked(true);
    if (!password) return;
    deleteAccount.mutate(
      { password },
      {
        onSuccess: () => setSheet(null),
        onError: (error) => {
          const problem = problemOf(error);
          if (problem?.code !== 'ACCOUNT_DELETION_BLOCKED') return;
          setBlockedReason(String(problem.details.reason ?? ''));
          setSheet('blocked');
        },
      },
    );
  };

  const logOut = async () => {
    setLoggingOut(true);
    try {
      await signOut();
    } finally {
      setLoggingOut(false);
      setSheet(null);
    }
  };

  return (
    <>
      <View style={[styles.card, styles.header]}>
        <Avatar name={profile.name} />
        <View style={styles.headerText}>
          <Text variant="titleLg" weight="bold">
            {profile.name}
          </Text>
          <Text variant="label" tone="muted">
            {formatPhone(profile.phone)}
          </Text>
        </View>
      </View>

      {confirmEmail && (
        <View style={styles.confirm}>
          <Text variant="button" weight="bold">
            {t('profile.confirmEmail.title')}
          </Text>
          <Text variant="label">{t('profile.confirmEmail.body', { email: profile.pendingEmail ?? profile.email })}</Text>
          <View style={styles.links}>
            <TextLink label={t('profile.confirmEmail.resend')} variant="label" onPress={() => resend.mutate()} />
          </View>
        </View>
      )}
      {resend.isSuccess && <FormBanner tone="info" message={t('profile.confirmEmail.resent')} />}
      {resendProblem && (
        <FormBanner
          tone="problem"
          message={
            resendProblem.code === 'EMAIL_RESEND_TOO_SOON'
              ? t('profile.confirmEmail.tooSoon')
              : resendProblem.code === 'OFFLINE'
                ? tc('auth.offline')
                : tc('auth.failed')
          }
        />
      )}

      <MenuCard>
        <MenuRow icon="account" label={t('profile.accountDetails')} onPress={() => router.push('/account')} />
        <MenuRow icon="address" label={t('profile.savedAddresses')} onPress={() => router.push('/addresses')} />
        <MenuRow icon="heart" label={t('profile.savedProviders')} onPress={() => router.push('/saved-providers')} />
        <MenuRow icon="settings" label={t('profile.settings')} value={language} onPress={() => router.push('/settings')} />
      </MenuCard>
      <MenuCard>
        <MenuRow icon="logOut" label={t('profile.logOut')} onPress={() => setSheet('logOut')} />
      </MenuCard>
      <MenuCard>
        <MenuRow icon="delete" label={t('profile.deleteAccount')} onPress={openDelete} />
      </MenuCard>

      <Sheet
        open={sheet === 'logOut'}
        onClose={() => setSheet(null)}
        title={unsentWrites > 0 ? t('profile.logOutSheet.unsentTitle', { count: unsentWrites }) : t('profile.logOutSheet.title')}
        body={unsentWrites > 0 ? t('profile.logOutSheet.unsentBody', { count: unsentWrites }) : t('profile.logOutSheet.body')}
        main={{
          label: unsentWrites > 0 ? t('profile.logOutSheet.unsentConfirm') : t('profile.logOutSheet.confirm'),
          variant: 'danger',
          onPress: () => void logOut(),
          loading: loggingOut,
        }}
        other={{ label: tc('cancel') }}
      />
      <Sheet
        open={sheet === 'delete'}
        onClose={() => setSheet(null)}
        title={t('profile.deleteSheet.title')}
        body={t('profile.deleteSheet.body')}
        main={{ label: t('profile.deleteSheet.confirm'), variant: 'danger', onPress: confirmDelete, loading: deleteAccount.isPending }}
        other={{ label: tc('cancel') }}
      >
        {deleteBanner && <FormBanner tone="problem" message={deleteBanner} />}
        <TextField
          label={t('profile.deleteSheet.passwordLabel')}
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
      <Sheet
        open={sheet === 'blocked'}
        onClose={() => setSheet(null)}
        title={t('profile.deleteSheet.blockedTitle')}
        body={blockedReason === 'banned' ? t('profile.deleteSheet.blockedBanned') : t('profile.deleteSheet.blockedOngoing')}
        other={{ label: tc('close') }}
      />
    </>
  );
}

type T = ReturnType<typeof useTranslation<'customer'>>['t'];
type TC = ReturnType<typeof useTranslation<'common'>>['t'];

/** The line under the password field for a refused delete, or null when the refusal isn't about the password. */
function deleteFieldError(problem: ReturnType<typeof problemOf>, t: T, tc: TC): string | undefined {
  if (problem?.code === 'WRONG_PASSWORD') return t('profile.deleteSheet.wrongPassword');
  if (problem?.code === 'LOG_IN_LOCKED') return tc('auth.logIn.locked', { time: localTime(String(problem.details.retryAt)) });
  return undefined;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  content: { padding: spacing[4], gap: spacing[4] },
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[2] },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  headerText: { flex: 1, gap: spacing[1] },
  buttons: { marginTop: spacing[3], gap: spacing[2] },
  confirm: { backgroundColor: colors.blue.bg, borderRadius: radius.card, padding: spacing[4], gap: spacing[2] },
  links: { flexDirection: 'row', gap: spacing[5], marginTop: spacing[1] },
});
