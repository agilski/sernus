import { useAuth } from '@sernus/mobile-core';
import type {
  ChangeEmailRequest,
  ChangePasswordRequest,
  ChangePhoneRequest,
  ConfirmPhoneChangeRequest,
  NotificationChannel,
  NotificationPreferences,
  UpdateProfileRequest,
} from '@sernus/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { authMutationOptions } from '@/hooks/auth-mutation-options';
import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { notificationKeys, sessionKeys } from '@/utils/query-keys';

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

/** Save the name (Account details); the session shows it at once. */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (changes: UpdateProfileRequest) => unwrap(await api.PATCH('/user', { body: changes })),
    onSuccess: (profile) => queryClient.setQueryData(sessionKeys.me, profile),
  });
}

/**
 * Change the email with the password (CA-21): a link goes to the new address. Refusals:
 * `WRONG_PASSWORD`, `LOG_IN_LOCKED`, `EMAIL_RESEND_TOO_SOON`, `EMAIL_SEND_LIMIT`.
 */
export function useChangeEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    ...authMutationOptions,
    mutationFn: async (body: ChangeEmailRequest) => {
      unwrap(await api.POST('/user/email', { body }));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sessionKeys.me }),
  });
}

/** Change the password (CA-22); the API logs out every other device. Refusals: `WRONG_PASSWORD`, `LOG_IN_LOCKED`. */
export function useChangePassword() {
  return useMutation({
    ...authMutationOptions,
    mutationFn: async (body: ChangePasswordRequest) => {
      unwrap(await api.POST('/user/password', { body }));
    },
  });
}

/**
 * Change the phone, step 1 (CA-15): the password, then a code to the new number. Refusals:
 * `PHONE_UNCHANGED`, `PHONE_TAKEN`, `WRONG_PASSWORD`, `LOG_IN_LOCKED`, `CUSTOMER_BANNED`,
 * `VERIFICATION_RESEND_TOO_SOON`, `VERIFICATION_SEND_LIMIT`.
 */
export function useRequestPhoneChange() {
  return useMutation({
    ...authMutationOptions,
    mutationFn: async (body: ChangePhoneRequest) => unwrap(await api.POST('/user/phone', { body })),
  });
}

/** Change the phone, step 2: the code switches the number and logs out every other device. */
export function useConfirmPhoneChange() {
  const queryClient = useQueryClient();
  return useMutation({
    ...authMutationOptions,
    mutationFn: async (body: ConfirmPhoneChangeRequest) => unwrap(await api.POST('/user/phone/verify', { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sessionKeys.me }),
  });
}
