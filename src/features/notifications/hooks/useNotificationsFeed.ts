import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  getNotificationsQueryKey,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  type notificationsResponse,
} from '@/api';
import type { NotificationView } from '@/api/model';
import { getAccessToken, onAuthChange } from '@/lib/authSession';
import { realtimeCoordinator, type NotificationsChangedEvent } from '@/lib/realtimeClient';

const NOTIFICATIONS_LIST_PARAMS = { limit: 30 } as const;

function getIsAuthenticatedSnapshot(): boolean {
  return Boolean(getAccessToken());
}

export function useNotificationsFeed() {
  const queryClient = useQueryClient();
  const isAuthenticated = useSyncExternalStore(
    onAuthChange,
    getIsAuthenticatedSnapshot,
    () => false,
  );
  const [liveUnreadCount, setLiveUnreadCount] = useState<number | null>(null);

  const notificationsQuery = useNotifications(NOTIFICATIONS_LIST_PARAMS, {
    query: {
      enabled: isAuthenticated,
      staleTime: 30_000,
    },
  });

  const markReadMutation = useMarkNotificationRead();
  const markAllReadMutation = useMarkAllNotificationsRead();

  useEffect(() => {
    if (!isAuthenticated) {
      setLiveUnreadCount(null);
      return;
    }

    const queryKey = getNotificationsQueryKey(NOTIFICATIONS_LIST_PARAMS);
    const unsubscribe = realtimeCoordinator.onNotificationsChanged(
      (event: NotificationsChangedEvent) => {
        setLiveUnreadCount(event.unreadCount);
        queryClient.setQueryData<notificationsResponse>(queryKey, (previous) => {
          if (!previous || previous.status !== 200) return previous;
          const prevItems = previous.data.items ?? [];
          let nextItems = prevItems;
          if (event.latest) {
            const exists = prevItems.some(
              (item) => item.notificationId === event.latest!.notificationId,
            );
            nextItems = exists
              ? prevItems.map((item) =>
                  item.notificationId === event.latest!.notificationId ? event.latest! : item,
                )
              : [event.latest, ...prevItems].slice(0, NOTIFICATIONS_LIST_PARAMS.limit);
          }
          return {
            ...previous,
            data: {
              ...previous.data,
              unreadCount: event.unreadCount,
              items: nextItems,
            },
          };
        });
        void queryClient.invalidateQueries({ queryKey: getNotificationsQueryKey() });
      },
    );

    return unsubscribe;
  }, [isAuthenticated, queryClient]);

  const queryData =
    notificationsQuery.data?.status === 200 ? notificationsQuery.data.data : undefined;

  useEffect(() => {
    if (queryData) {
      setLiveUnreadCount(null);
    }
  }, [queryData]);

  const items: NotificationView[] = isAuthenticated ? (queryData?.items ?? []) : [];
  const unreadCount = isAuthenticated ? (queryData?.unreadCount ?? liveUnreadCount ?? 0) : 0;

  const markRead = useCallback(
    async (notificationId: string) => {
      if (!isAuthenticated || !notificationId) return;
      const queryKey = getNotificationsQueryKey(NOTIFICATIONS_LIST_PARAMS);
      const readAt = new Date().toISOString();

      queryClient.setQueryData<notificationsResponse>(queryKey, (previous) => {
        if (!previous || previous.status !== 200) return previous;
        let decremented = false;
        const nextItems = (previous.data.items ?? []).map((item) => {
          if (item.notificationId !== notificationId || item.readAt) return item;
          decremented = true;
          return { ...item, readAt };
        });
        return {
          ...previous,
          data: {
            ...previous.data,
            items: nextItems,
            unreadCount: decremented
              ? Math.max(0, previous.data.unreadCount - 1)
              : previous.data.unreadCount,
          },
        };
      });

      try {
        const res = await markReadMutation.mutateAsync({ notificationId });
        if (res.status === 200) {
          queryClient.setQueryData<notificationsResponse>(queryKey, (previous) => {
            if (!previous || previous.status !== 200) return previous;
            return {
              ...previous,
              data: {
                ...previous.data,
                unreadCount: res.data.unreadCount,
              },
            };
          });
        }
      } finally {
        void queryClient.invalidateQueries({ queryKey: getNotificationsQueryKey() });
      }
    },
    [isAuthenticated, markReadMutation, queryClient],
  );

  const markAllRead = useCallback(async () => {
    if (!isAuthenticated) return;
    const queryKey = getNotificationsQueryKey(NOTIFICATIONS_LIST_PARAMS);
    const readAt = new Date().toISOString();

    queryClient.setQueryData<notificationsResponse>(queryKey, (previous) => {
      if (!previous || previous.status !== 200) return previous;
      return {
        ...previous,
        data: {
          ...previous.data,
          unreadCount: 0,
          items: (previous.data.items ?? []).map((item) =>
            item.readAt ? item : { ...item, readAt },
          ),
        },
      };
    });

    try {
      await markAllReadMutation.mutateAsync();
    } finally {
      void queryClient.invalidateQueries({ queryKey: getNotificationsQueryKey() });
    }
  }, [isAuthenticated, markAllReadMutation, queryClient]);

  return {
    isAuthenticated,
    items,
    unreadCount,
    isLoading: notificationsQuery.isLoading,
    isMarkingAll: markAllReadMutation.isPending,
    markRead,
    markAllRead,
  };
}
