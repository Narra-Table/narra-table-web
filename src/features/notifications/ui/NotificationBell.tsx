import { useNavigate } from '@tanstack/react-router';
import { Bell, CheckCheck } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NotificationView } from '@/api/model';
import { registerTopOverlay } from '@/components/ui/dialog';
import { ActionTooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/classNames';
import { useNotificationsFeed } from '../hooks/useNotificationsFeed';
import { formatNotificationTime, formatUnreadBadge, NOTIFICATION_KIND_META } from '../model/format';

export interface NotificationBellProps {
  variant?: 'toolbar' | 'topbar';
  placement?: 'up' | 'down';
  className?: string;
}

interface PopoverPosition {
  left: number;
  side: 'up' | 'down';
  top?: number;
  bottom?: number;
}

const VIEWPORT_MARGIN = 8;
const MAX_POPOVER_WIDTH = 384;
const POPOVER_OFFSET = 8;

function computePopoverPosition(rect: DOMRect, preferred: 'up' | 'down'): PopoverPosition {
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const popoverWidth = Math.min(MAX_POPOVER_WIDTH, Math.max(0, vw - VIEWPORT_MARGIN * 2));
  const rawLeft = rect.right - popoverWidth;
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - popoverWidth - VIEWPORT_MARGIN);
  const left = Math.max(VIEWPORT_MARGIN, Math.min(rawLeft, maxLeft));

  const spaceAbove = rect.top;
  const spaceBelow = vh - rect.bottom;
  const side: 'up' | 'down' =
    preferred === 'up'
      ? spaceAbove >= 200 || spaceAbove >= spaceBelow
        ? 'up'
        : 'down'
      : spaceBelow >= 200 || spaceBelow >= spaceAbove
        ? 'down'
        : 'up';

  if (side === 'up') {
    return {
      left,
      side,
      bottom: Math.max(VIEWPORT_MARGIN, vh - rect.top + POPOVER_OFFSET),
    };
  }

  return {
    left,
    side,
    top: Math.max(VIEWPORT_MARGIN, rect.bottom + POPOVER_OFFSET),
  };
}

export function NotificationBell({
  variant = 'toolbar',
  placement,
  className,
}: NotificationBellProps) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const { items, unreadCount, isLoading, isMarkingAll, markRead, markAllRead } =
    useNotificationsFeed();

  const resolvedPlacement = placement ?? (variant === 'toolbar' ? 'up' : 'down');
  const badgeText = formatUnreadBadge(unreadCount);
  const triggerLabel = badgeText ? `通知（${badgeText} 条未读）` : '通知';

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    setPosition(computePopoverPosition(trigger.getBoundingClientRect(), resolvedPlacement));
  }, [resolvedPlacement]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const unregisterEscape = registerTopOverlay(() => {
      setOpen(false);
    });
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (
        !containerRef.current?.contains(event.target) &&
        !popoverRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const closeOnWindowBlur = () => {
      setOpen(false);
    };

    document.addEventListener('pointerdown', closeOnOutsidePointer);
    window.addEventListener('blur', closeOnWindowBlur);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      unregisterEscape();
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      window.removeEventListener('blur', closeOnWindowBlur);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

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
      <ActionTooltip content={triggerLabel}>
        <button
          ref={triggerRef}
          type="button"
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          className={cn(
            'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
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
                className="absolute -top-1.5 -right-2 inline-flex min-w-4 items-center justify-center rounded-full bg-danger px-1 py-0.5 text-2xs leading-none font-semibold text-surface"
              >
                {badgeText}
              </span>
            ) : null}
          </span>
          {variant === 'topbar' ? <span className="hidden sm:inline">通知</span> : null}
          {badgeText && variant === 'topbar' ? (
            <span
              data-testid="notification-unread-badge"
              className="inline-flex min-w-4 items-center justify-center rounded-full bg-danger px-1.5 py-0.5 text-2xs leading-none font-semibold text-surface"
            >
              {badgeText}
            </span>
          ) : null}
        </button>
      </ActionTooltip>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <>
              <div
                aria-hidden="true"
                data-testid="notification-backdrop"
                className="fixed inset-0 z-40"
                onPointerDown={() => setOpen(false)}
              />
              <div
                ref={popoverRef}
                role="dialog"
                aria-label="通知"
                style={
                  position
                    ? {
                        left: `${position.left}px`,
                        ...(position.side === 'up'
                          ? { bottom: `${position.bottom ?? VIEWPORT_MARGIN}px` }
                          : { top: `${position.top ?? VIEWPORT_MARGIN}px` }),
                      }
                    : undefined
                }
                className="fixed z-50 w-[min(24rem,calc(100vw-1rem))] overflow-hidden rounded-overlay border border-border bg-surface shadow-md"
              >
                <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-text">通知</span>
                    {unreadCount > 0 ? (
                      <span className="inline-flex items-center rounded-sm bg-danger/15 px-1.5 py-0.5 text-2xs leading-none font-semibold text-danger">
                        {badgeText} 条未读
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    disabled={unreadCount === 0 || isMarkingAll}
                    onClick={() => void markAllRead()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-control px-2 py-1 text-xs font-medium text-accent outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:text-text-muted disabled:opacity-50"
                  >
                    <CheckCheck className="icon-stroke size-3.5" aria-hidden="true" />
                    <span>全部已读</span>
                  </button>
                </div>

                <div className="scroll-thin max-h-[min(24rem,calc(100dvh-7rem))] overflow-y-auto py-1">
                  {isLoading && items.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-text-muted">加载通知中…</div>
                  ) : items.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-text-muted">暂无通知</div>
                  ) : (
                    <ul className="divide-y divide-border-subtle">
                      {items.map((item) => {
                        const meta =
                          NOTIFICATION_KIND_META[item.kind] ?? NOTIFICATION_KIND_META.mention;
                        const unread = !item.readAt;
                        return (
                          <li key={item.notificationId}>
                            <button
                              type="button"
                              onClick={() => handleSelectNotification(item)}
                              className="flex w-full cursor-pointer items-start gap-2.5 px-3.5 py-2.5 text-left outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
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
            </>,
            document.body,
          )
        : null}
    </div>
  );
}
