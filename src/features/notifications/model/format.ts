import type { NotificationViewKind } from '@/api/model';

export interface NotificationKindMeta {
  label: string;
  badgeClassName: string;
}

export const NOTIFICATION_KIND_META: Readonly<Record<NotificationViewKind, NotificationKindMeta>> =
  {
    mention: {
      label: '提及了你',
      badgeClassName: 'border border-border-subtle bg-surface-muted/60 text-text-muted',
    },
    whisper: {
      label: '私语',
      badgeClassName: 'border border-border-subtle bg-surface-muted/60 text-text-muted',
    },
  };

export function formatUnreadBadge(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}

export function formatNotificationTime(value: string, nowMs: number = Date.now()): string {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return '';

  const diffSeconds = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  if (diffSeconds < 60) return '刚刚';

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} 小时前`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} 天前`;

  const date = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
