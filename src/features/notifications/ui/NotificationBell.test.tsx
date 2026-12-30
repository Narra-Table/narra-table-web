/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider, queryOptions, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiModule from '@/api';
import type { NotificationList, NotificationView } from '@/api/model';
import { Dialog } from '@/components/ui/dialog';
import type { NotificationsChangedEvent } from '@/lib/realtimeClient';
import { NotificationBell } from './NotificationBell';

const navigate = vi.hoisted(() => vi.fn());
const fetchNotificationsMock = vi.hoisted(() => vi.fn());
const markReadMutateAsync = vi.hoisted(() => vi.fn());
const markAllReadMutateAsync = vi.hoisted(() => vi.fn());
const notificationListeners = vi.hoisted(
  () => new Set<(event: NotificationsChangedEvent) => void>(),
);

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
}));

vi.mock('@/lib/authSession', () => ({
  getAccessToken: () => 'test-access-token',
  onAuthChange: () => () => {},
}));

vi.mock('@/lib/realtimeClient', () => ({
  realtimeCoordinator: {
    onNotificationsChanged: (listener: (event: NotificationsChangedEvent) => void) => {
      notificationListeners.add(listener);
      return () => {
        notificationListeners.delete(listener);
      };
    },
  },
}));

vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof ApiModule>('@/api');
  return {
    ...actual,
    useNotifications: (
      params?: Parameters<typeof actual.useNotifications>[0],
      options?: Parameters<typeof actual.useNotifications>[1],
    ) => {
      const queryKey = actual.getNotificationsQueryKey(params);
      const query = useQuery(
        queryOptions({
          queryKey,
          queryFn: () => fetchNotificationsMock(params),
          enabled: options?.query?.enabled,
          staleTime: options?.query?.staleTime,
        }),
      );
      return { ...query, queryKey };
    },
    useMarkNotificationRead: () => ({
      mutateAsync: markReadMutateAsync,
      isPending: false,
    }),
    useMarkAllNotificationsRead: () => ({
      mutateAsync: markAllReadMutateAsync,
      isPending: false,
    }),
  };
});

function sampleNotification(overrides: Partial<NotificationView> = {}): NotificationView {
  return {
    notificationId: 'notif-1',
    kind: 'mention',
    spaceId: 'space-1',
    spaceName: '阿卡姆雨夜',
    roomId: 'room-1',
    roomName: '主大厅',
    messageId: 'msg-1',
    senderName: '守密人',
    preview: '@调查员 请过一个侦查检定',
    createdAt: new Date(Date.now() - 120_000).toISOString(),
    ...overrides,
  };
}

function renderBell(queryClient: QueryClient, variant: 'toolbar' | 'topbar' = 'toolbar') {
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationBell variant={variant} />
    </QueryClientProvider>,
  );
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  notificationListeners.clear();
});

afterEach(() => {
  cleanup();
});

describe('NotificationBell', () => {
  it('renders unread badge (capped at 99+), portals popover to body, and closes on Escape / outside click / window blur', async () => {
    const payload: NotificationList = {
      unreadCount: 128,
      items: [
        sampleNotification({ notificationId: 'n-1', kind: 'mention' }),
        sampleNotification({
          notificationId: 'n-2',
          kind: 'whisper',
          senderName: '林医生',
          preview: '我发现日记里夹着一把钥匙',
          readAt: '2026-12-23T10:00:00Z',
        }),
      ],
    };
    fetchNotificationsMock.mockResolvedValue({ status: 200, data: payload });

    renderBell(makeQueryClient(), 'topbar');

    const badge = await screen.findByTestId('notification-unread-badge');
    expect(badge.textContent).toBe('99+');

    const trigger = screen.getByRole('button', { name: '通知（99+ 条未读）' });
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: '通知' });
    expect(dialog.parentElement).toBe(document.body);
    expect(screen.getByText('提及了你')).toBeDefined();
    expect(screen.getByText('私语')).toBeDefined();
    expect(screen.getByText('守密人')).toBeDefined();
    expect(screen.getAllByText('阿卡姆雨夜 · 主大厅')).toHaveLength(2);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '通知' })).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: '通知' })).toBeDefined();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog', { name: '通知' })).toBeNull();

    // Window blur (e.g., clicking into a sandboxed PluginWindow iframe) closes popover
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: '通知' })).toBeDefined();
    fireEvent.blur(window);
    expect(screen.queryByRole('dialog', { name: '通知' })).toBeNull();
  });

  it('marks unread item read and navigates to the target room on click', async () => {
    const unreadItem = sampleNotification({
      notificationId: 'n-unread',
      spaceId: 'sp-42',
      roomId: 'rm-7',
    });
    const readItem = sampleNotification({
      notificationId: 'n-read',
      spaceId: 'sp-42',
      roomId: 'rm-8',
      senderName: '路人甲',
      preview: '已读历史提醒',
      readAt: '2026-12-23T09:00:00Z',
    });
    fetchNotificationsMock
      .mockResolvedValueOnce({
        status: 200,
        data: { unreadCount: 1, items: [unreadItem, readItem] },
      })
      .mockResolvedValue({
        status: 200,
        data: {
          unreadCount: 0,
          items: [{ ...unreadItem, readAt: '2026-12-23T12:00:00Z' }, readItem],
        },
      });
    markReadMutateAsync.mockResolvedValue({ status: 200, data: { unreadCount: 0 } });

    renderBell(makeQueryClient());

    await screen.findByTestId('notification-unread-badge');
    fireEvent.click(screen.getByRole('button', { name: '通知（1 条未读）' }));

    fireEvent.click(screen.getByText('@调查员 请过一个侦查检定'));

    await waitFor(() => {
      expect(markReadMutateAsync).toHaveBeenCalledWith({ notificationId: 'n-unread' });
      expect(navigate).toHaveBeenCalledWith({
        to: '/spaces/$spaceId/rooms/$roomId',
        params: { spaceId: 'sp-42', roomId: 'rm-7' },
        search: { messageId: 'msg-1', jump: expect.any(Number) },
      });
    });
    expect(screen.queryByRole('dialog', { name: '通知' })).toBeNull();

    // Clicking an already-read item navigates without re-marking read.
    markReadMutateAsync.mockClear();
    navigate.mockClear();
    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    fireEvent.click(screen.getByText('已读历史提醒'));
    expect(markReadMutateAsync).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith({
      to: '/spaces/$spaceId/rooms/$roomId',
      params: { spaceId: 'sp-42', roomId: 'rm-8' },
      search: { messageId: 'msg-1', jump: expect.any(Number) },
    });
  });

  it('marks all notifications read and disables the button when unreadCount is 0', async () => {
    const n1 = sampleNotification({ notificationId: 'n-1' });
    const n2 = sampleNotification({ notificationId: 'n-2', kind: 'whisper' });
    fetchNotificationsMock
      .mockResolvedValueOnce({
        status: 200,
        data: { unreadCount: 2, items: [n1, n2] },
      })
      .mockResolvedValue({
        status: 200,
        data: {
          unreadCount: 0,
          items: [
            { ...n1, readAt: '2026-12-23T12:00:00Z' },
            { ...n2, readAt: '2026-12-23T12:00:00Z' },
          ],
        },
      });
    markAllReadMutateAsync.mockResolvedValue({ status: 200, data: { unreadCount: 0 } });

    renderBell(makeQueryClient());
    await screen.findByTestId('notification-unread-badge');
    fireEvent.click(screen.getByRole('button', { name: '通知（2 条未读）' }));

    const markAllButton = screen.getByRole('button', { name: '全部已读' }) as HTMLButtonElement;
    expect(markAllButton.disabled).toBe(false);
    fireEvent.click(markAllButton);

    await waitFor(() => {
      expect(markAllReadMutateAsync).toHaveBeenCalledOnce();
    });
    expect(screen.queryByTestId('notification-unread-badge')).toBeNull();
  });

  it('renders empty state and reacts immediately to live WS notifications.changed push', async () => {
    fetchNotificationsMock.mockResolvedValueOnce({
      status: 200,
      data: { unreadCount: 0, items: [] },
    });

    const latest = sampleNotification({
      notificationId: 'n-live',
      kind: 'whisper',
      senderName: '神秘访客',
      preview: '午夜钟声响起了',
    });
    fetchNotificationsMock.mockResolvedValue({
      status: 200,
      data: { unreadCount: 1, items: [latest] },
    });

    renderBell(makeQueryClient());

    const trigger = screen.getByRole('button', { name: '通知' });
    fireEvent.click(trigger);
    expect(await screen.findByText('暂无通知')).toBeDefined();
    expect((screen.getByRole('button', { name: '全部已读' }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    act(() => {
      for (const listener of notificationListeners) {
        listener({ unreadCount: 1, latest });
      }
    });

    expect((await screen.findByTestId('notification-unread-badge')).textContent).toBe('1');
    expect(await screen.findByText('神秘访客')).toBeDefined();
    expect(screen.getByText('午夜钟声响起了')).toBeDefined();
    expect(screen.getByText('私语')).toBeDefined();
  });

  it('coordinates Escape via top overlay stack without closing an underlying Dialog', async () => {
    fetchNotificationsMock.mockResolvedValue({
      status: 200,
      data: { unreadCount: 0, items: [] },
    });
    const onDialogClose = vi.fn();

    render(
      <QueryClientProvider client={makeQueryClient()}>
        <Dialog title="背景弹窗" onClose={onDialogClose}>
          <p>弹窗正文</p>
        </Dialog>
        <NotificationBell />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    expect(screen.getByRole('dialog', { name: '通知' })).toBeDefined();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '通知' })).toBeNull();
    expect(onDialogClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDialogClose).toHaveBeenCalledOnce();
  });
});
