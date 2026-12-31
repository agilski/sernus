import { useAuth } from '@sernus/mobile-core';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useMarkNotificationsRead } from '@/hooks/use-notifications';
import { pushTarget } from '@/utils/notifications';
import { createPushChannels, registerForPush, sendPushToken } from '@/utils/push';
import { pushDropSettled, retryPushDrop } from '@/utils/push-drop';
import { notificationKeys } from '@/utils/query-keys';

/**
 * Push for the logged-in customer (roadmap 15.7), run once from the root stack:
 * - asks for the permission right after log in or sign up, and on every start sends the token if allowed
 *   (logIns > 0 means someone logged in since the app started);
 * - a tapped push (or the one that started the app) opens its booking or chat and marks the line read;
 * - while logged out, a token drop that failed (offline log out) is retried on start and when back online;
 * - a push that arrives with the app open stays silent (product.md: nothing pushes to an open app), and the bell refreshes.
 */
export function usePush() {
  const { status, logIns } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation('customer');
  const { mutate: markRead } = useMarkNotificationsRead();
  const opened = useRef(new Set<string>());

  // Runs again on every log in, also over another session (forgetting that account dropped the token).
  useEffect(() => {
    if (status !== 'signedIn') return;
    const justLoggedIn = logIns > 0;
    // A drop of the last account's token (running, or failed and marked) finishes first, or it would
    // delete the new one. Without the Firebase file push is skipped; offline, it tries again once online.
    let busy = false;
    const register = (ask: boolean) => {
      if (busy) return;
      busy = true;
      void pushDropSettled()
        .then(() => retryPushDrop())
        .catch(() => undefined)
        .then(() => createPushChannels((channel) => t(`settings.channels.${channel}`)))
        .then(() => registerForPush({ ask }))
        .catch(() => undefined)
        .finally(() => (busy = false));
    };
    register(justLoggedIn);
    const backOnline = onlineManager.subscribe((online) => online && register(false));
    const tokenChanged = Notifications.addPushTokenListener(({ data }) => void sendPushToken(String(data)).catch(() => undefined));
    return () => {
      tokenChanged.remove();
      backOnline();
    };
  }, [status, logIns, t]);

  useEffect(() => {
    if (status !== 'signedOut') return;
    const retry = () => void retryPushDrop().catch(() => undefined);
    retry();
    return onlineManager.subscribe((online) => online && retry());
  }, [status]);

  useEffect(() => {
    if (status !== 'signedIn') return;
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }),
    });
    const open = (response: Notifications.NotificationResponse) => {
      const { identifier, content } = response.notification.request;
      if (opened.current.has(identifier)) return;
      opened.current.add(identifier);
      const target = pushTarget(content.data);
      if (!target) return;
      markRead([target.notificationId]);
      router.push(target.href);
    };
    void Notifications.getLastNotificationResponseAsync().then((response) => response && open(response));
    const tapped = Notifications.addNotificationResponseReceivedListener(open);
    const arrived = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.summary });
      void queryClient.invalidateQueries({ queryKey: notificationKeys.list });
    });
    return () => {
      tapped.remove();
      arrived.remove();
    };
  }, [status, router, queryClient, markRead]);
}
