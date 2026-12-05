import { AlertCircle, Loader2, Lock } from 'lucide-react';
import { useState } from 'react';
import type { SenderSnapshot } from '@/api/model';
import { useMediaSource } from '@/features/resources';
import { cn } from '@/lib/classNames';
import { useInvocationStatus } from '@/lib/realtimeClient';
import { audienceBadgeLabel, formatSendTime } from '../../model/text';
import type { RoomMessage } from '../../model/types';

export function SenderAvatar({
  sender,
  sizeClass = 'size-8',
}: {
  sender: SenderSnapshot;
  sizeClass?: string;
}) {
  const media = useMediaSource(
    sender.avatarMedia ?? (sender.avatar ? { kind: 'external', url: sender.avatar } : undefined),
  );
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden border border-border-subtle bg-surface-muted text-xs font-semibold text-text',
        sizeClass,
      )}
    >
      {media.url ? (
        <img src={media.url} alt="" className="size-full object-cover" />
      ) : (
        (sender.name || '匿').slice(0, 1)
      )}
    </div>
  );
}

function InvocationBadge({ invocationId }: { invocationId: string }) {
  const status = useInvocationStatus(invocationId);
  if (!status || status.status === 'completed') return null;
  if (status.status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 border border-danger/40 bg-danger/10 px-1.5 py-0.5 text-2xs text-danger">
        <AlertCircle className="icon-stroke size-3" />
        规则执行失败{status.safeReason ? `：${status.safeReason}` : ''}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 border border-border-subtle bg-surface-muted px-1.5 py-0.5 text-2xs text-accent">
      <Loader2 className="icon-stroke size-3 animate-spin" />
      {status.status === 'running' ? '规则结算中' : '排队执行中'}
    </span>
  );
}

export function MetaLine({
  message,
  highlightId,
  memberNames,
}: {
  message: RoomMessage;
  highlightId?: string | null;
  memberNames?: ReadonlyMap<string, string>;
}) {
  const audienceText = audienceBadgeLabel(message.audience, memberNames);
  return (
    <span
      className={cn(
        'flex flex-wrap items-center gap-2 text-xs text-text-muted',
        highlightId === message.messageId && 'bg-surface-muted px-2 py-0.5 text-accent',
      )}
    >
      <time dateTime={message.createdAt}>{formatSendTime(message.createdAt)}</time>
      {message.editedAt ? <span>已编辑</span> : null}
      {audienceText ? (
        <span className="inline-flex items-center gap-1 border border-border-subtle bg-surface-muted px-1.5 py-0.5 text-2xs text-warning">
          <Lock className="icon-stroke size-3" />
          {audienceText}
        </span>
      ) : null}
      {message.invocationId ? <InvocationBadge invocationId={message.invocationId} /> : null}
    </span>
  );
}

export function QuoteBanner({
  quote,
  onJump,
}: {
  quote: NonNullable<RoomMessage['quote']>;
  onJump: (messageId: string) => void;
}) {
  if (!quote.available) {
    return (
      <div className="mb-1.5 border-l-2 border-border bg-surface-muted/60 px-3 py-1.5 text-xs text-text-muted italic">
        原消息不可用
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onJump(quote.messageId)}
      className="mb-1.5 flex w-full cursor-pointer flex-col items-start border-l-2 border-accent bg-surface-muted px-3 py-1.5 text-left text-xs transition-colors hover:bg-surface"
    >
      <span className="font-semibold text-text">{quote.senderSnapshot?.name || '引用消息'}</span>
      <span className="line-clamp-2 text-text-muted">{quote.previewText || '…'}</span>
    </button>
  );
}

export function TileActions({
  message,
  canSend,
  frozen,
  revealed,
  onReply,
  onEdit,
  onDelete,
}: {
  message: RoomMessage;
  canSend: boolean;
  frozen: boolean;
  revealed?: boolean;
  onReply: (message: RoomMessage) => void;
  onEdit: (message: RoomMessage) => void;
  onDelete: (message: RoomMessage) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const allowReply = canSend && !frozen;
  const allowEdit = message.canEdit && canSend && !frozen;
  const allowDelete = message.canDelete && !frozen;

  if (!allowReply && !allowEdit && !allowDelete) return null;

  return (
    <div
      className={cn(
        'pointer-events-none flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100',
        (revealed || confirmDelete) && 'pointer-events-auto opacity-100',
      )}
    >
      {allowReply ? (
        <button
          type="button"
          className="cursor-pointer px-2 py-1 text-xs text-text-muted hover:bg-surface-muted hover:text-text"
          onClick={() => onReply(message)}
        >
          回复
        </button>
      ) : null}
      {allowEdit ? (
        <button
          type="button"
          className="cursor-pointer px-2 py-1 text-xs text-text-muted hover:bg-surface-muted hover:text-text"
          onClick={() => onEdit(message)}
        >
          编辑
        </button>
      ) : null}
      {allowDelete ? (
        confirmDelete ? (
          <>
            <button
              type="button"
              className="cursor-pointer bg-danger px-2 py-1 text-xs font-medium text-accent-text"
              onClick={() => {
                setConfirmDelete(false);
                onDelete(message);
              }}
            >
              确认删除
            </button>
            <button
              type="button"
              className="cursor-pointer px-2 py-1 text-xs text-text-muted hover:text-text"
              onClick={() => setConfirmDelete(false)}
            >
              取消
            </button>
          </>
        ) : (
          <button
            type="button"
            className="cursor-pointer px-2 py-1 text-xs text-text-muted hover:bg-surface-muted hover:text-danger"
            onClick={() => setConfirmDelete(true)}
          >
            删除
          </button>
        )
      ) : null}
    </div>
  );
}
