import { useAuth } from '@sernus/mobile-core';
import type { NotificationChannel, NotificationPreferences } from '@sernus/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { authMutationOptions } from '@/hooks/auth-mutation-options';
import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { notificationKeys } from '@/utils/query-keys';

/** Send the email confirmation link again (Profile / Email not confirmed). Refusals: `EMAIL_RESEND_TOO_SOON`, `EMAIL_SEND_LIMIT`, `EMAIL_ALREADY_CONFIRMED`. */
export function useResendEmailConfirmation() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      unwrap(await api.POST('/auth/email-confirmation/resend'));
    },
  });
}

/**
 * Delete the account with the password (CA-18, CA-19), then log this phone out. Refusals:
 * `WRONG_PASSWORD`, `LOG_IN_LOCKED`, `ACCOUNT_DELETION_BLOCKED` (`details.reason`).
 */
export function useDeleteAccount() {
  const { signOut } = useAuth();
  return useMutation({
    ...authMutationOptions,
    mutationFn: async ({ password }: { password: string }) => {
      unwrap(await api.POST('/user/delete', { body: { password } }));
      await signOut();
    },
  });
}

/** Which push channels are on (Settings); asked only while logged in. */
export function useNotificationPreferences() {
  const { status } = useAuth();
  return useQuery({
    queryKey: notificationKeys.preferences,
    enabled: status === 'signedIn',
    queryFn: async () => unwrap(await api.GET('/notifications/preferences')),
  });
}

/** Switch one push channel; the switch moves at once and goes back if saving fails. */
export function useSetNotificationChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ channel, on }: { channel: NotificationChannel; on: boolean }) =>
      unwrap(await api.PUT('/notifications/preferences', { body: { channels: { [channel]: on } } })),
    onMutate: async ({ channel, on }) => {
      await queryClient.cancelQueries({ queryKey: notificationKeys.preferences });
      const before = queryClient.getQueryData<NotificationPreferences>(notificationKeys.preferences);
      if (before) queryClient.setQueryData(notificationKeys.preferences, { channels: { ...before.channels, [channel]: on } });
      return { before };
    },
    onError: (_error, _input, context) => {
      if (context?.before) queryClient.setQueryData(notificationKeys.preferences, context.before);
    },
    onSuccess: (saved) => queryClient.setQueryData(notificationKeys.preferences, saved),
  });
}
