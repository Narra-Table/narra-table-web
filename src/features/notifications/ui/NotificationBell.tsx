import { useNavigate } from '@tanstack/react-router';
import { Bell, CheckCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { NotificationView } from '@/api/model';
import { cn } from '@/lib/classNames';
import { useNotificationsFeed } from '../hooks/useNotificationsFeed';
import { formatNotificationTime, formatUnreadBadge, NOTIFICATION_KIND_META } from '../model/format';

export interface NotificationBellProps {
  variant?: 'toolbar' | 'topbar';
  placement?: 'up' | 'down';
  className?: string;
}

export function NotificationBell({
  variant = 'toolbar',
  placement,
  className,
}: NotificationBellProps) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { items, unreadCount, isLoading, isMarkingAll, markRead, markAllRead } =
    useNotificationsFeed();

  const resolvedPlacement = placement ?? (variant === 'toolbar' ? 'up' : 'down');
  const badgeText = formatUnreadBadge(unreadCount);
  const triggerLabel = badgeText ? `提醒（${badgeText} 条未读）` : '提醒';

  useEffect(() => {
    if (!open) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  function handleSelectNotification(item: NotificationView) {
    if (!item.readAt) {
      void markRead(item.notificationId);
    }
    setOpen(false);
    void navigate({
      to: '/spaces/$spaceId/rooms/$roomId',
      params: {
        spaceId: item.spaceId,
        roomId: item.roomId,
      },
      search: {
        ...(item.messageId ? { messageId: item.messageId } : {}),
        jump: Date.now(),
      },
    });
  }

  return (
    <div ref={containerRef} className={cn('relative shrink-0', className)}>
      <button
        type="button"
        aria-label={triggerLabel}
        title={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          variant === 'toolbar'
            ? 'relative grid size-10 shrink-0 cursor-pointer place-items-center text-text-muted transition-colors hover:bg-surface-muted hover:text-text'
            : 'relative inline-flex h-8 cursor-pointer touch-manipulation items-center gap-1.5 rounded-control px-2.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-text',
          open && 'bg-surface-muted text-text',
        )}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="relative inline-flex items-center justify-center">
          <Bell
            className={cn('icon-stroke', variant === 'toolbar' ? 'size-5' : 'size-4')}
            aria-hidden="true"
          />
          {badgeText && variant === 'toolbar' ? (
            <span
              data-testid="notification-unread-badge"
              className="absolute -top-1.5 -right-2 inline-flex min-w-4 items-center justify-center rounded-full bg-danger px-1 py-0.5 text-2xs leading-none font-semibold text-accent-text"
            >
              {badgeText}
            </span>
          ) : null}
        </span>
        {variant === 'topbar' ? <span className="hidden sm:inline">提醒</span> : null}
        {badgeText && variant === 'topbar' ? (
          <span
            data-testid="notification-unread-badge"
            className="inline-flex min-w-4 items-center justify-center rounded-full bg-danger px-1.5 py-0.5 text-2xs leading-none font-semibold text-accent-text"
          >
            {badgeText}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="通知提醒"
          className={cn(
            'absolute right-0 z-50 w-80 overflow-hidden rounded-overlay border border-border bg-surface shadow-md sm:w-96',
            resolvedPlacement === 'up' ? 'bottom-full mb-2' : 'top-full mt-1.5',
          )}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-text">通知提醒</span>
              {unreadCount > 0 ? (
                <span className="inline-flex items-center rounded-full bg-danger/15 px-1.5 py-0.5 text-2xs leading-none font-semibold text-danger">
                  {badgeText} 条未读
                </span>
              ) : null}
            </div>
            <button
              type="button"
              disabled={unreadCount === 0 || isMarkingAll}
              onClick={() => void markAllRead()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-control px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:text-text-muted disabled:opacity-50"
            >
              <CheckCheck className="icon-stroke size-3.5" aria-hidden="true" />
              <span>全部已读</span>
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {isLoading && items.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-text-muted">加载通知中…</div>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-text-muted">暂无通知提醒</div>
            ) : (
              <ul className="divide-y divide-border-subtle">
                {items.map((item) => {
                  const meta = NOTIFICATION_KIND_META[item.kind] ?? NOTIFICATION_KIND_META.mention;
                  const unread = !item.readAt;
                  return (
                    <li key={item.notificationId}>
                      <button
                        type="button"
                        onClick={() => handleSelectNotification(item)}
                        className="flex w-full cursor-pointer items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'mt-1.5 size-2 shrink-0 rounded-full',
                            unread ? 'bg-accent' : 'bg-transparent',
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-xs font-medium text-text">
                                {item.senderName}
                              </span>
                              <span
                                className={cn(
                                  'shrink-0 rounded-sm px-1.5 py-0.5 text-2xs font-medium',
                                  meta.badgeClassName,
                                )}
                              >
                                {meta.label}
                              </span>
                            </div>
                            <span className="shrink-0 text-2xs text-text-muted">
                              {formatNotificationTime(item.createdAt)}
                            </span>
                          </div>
                          <p
                            className={cn(
                              'mt-1 truncate text-xs',
                              unread ? 'text-text' : 'text-text-muted',
                            )}
                          >
                            {item.preview || '查看消息'}
                          </p>
                          <p className="mt-0.5 truncate text-2xs text-text-muted">
                            {item.spaceName} · {item.roomName}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
