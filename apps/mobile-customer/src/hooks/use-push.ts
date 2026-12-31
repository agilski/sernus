import { useAuth } from '@sernus/mobile-core';
import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useMarkNotificationsRead } from '@/hooks/use-notifications';
import { pushTarget } from '@/utils/notifications';
import { createPushChannels, registerForPush, sendPushToken } from '@/utils/push';
import { notificationKeys } from '@/utils/query-keys';

/**
 * Push for the logged-in customer (roadmap 15.7), run once from the root stack:
 * - asks for the permission right after log in or sign up, and on every start sends the token if allowed;
 * - a tapped push (or the one that started the app) opens its booking or chat and marks the line read;
 * - a push that arrives with the app open stays silent (product.md: nothing pushes to an open app), and the bell refreshes.
 */
export function usePush() {
  const { status } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation('customer');
  const { mutate: markRead } = useMarkNotificationsRead();
  const lastStatus = useRef(status);
  const opened = useRef(new Set<string>());

  useEffect(() => {
    const justLoggedIn = lastStatus.current === 'signedOut';
    lastStatus.current = status;
    if (status !== 'signedIn') return;
    // Without the Firebase file in the build, or offline, push is skipped; the next start tries again.
    void createPushChannels((channel) => t(`settings.channels.${channel}`))
      .then(() => registerForPush({ ask: justLoggedIn }))
      .catch(() => undefined);
    const tokenChanged = Notifications.addPushTokenListener(({ data }) => void sendPushToken(String(data)).catch(() => undefined));
    return () => tokenChanged.remove();
  }, [status, t]);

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
