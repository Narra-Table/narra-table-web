import { AlertCircle, Loader2, MoreHorizontal, Undo2 } from 'lucide-react';
import type { SenderSnapshot } from '@/api/model';
import { ActionTooltip } from '@/components/ui/tooltip';
import { useMediaSource } from '@/features/resources';
import { cn } from '@/lib/classNames';
import { formatOperationError, useInvocationStatus } from '@/lib/realtimeClient';
import {
  audienceBadgeLabel,
  formatSendTime,
  isMessageUnveiled,
  isOocMessage,
} from '../../model/text';
import type { RoomMessage } from '../../model/types';

export function SenderAvatar({
  sender,
  sizeClass = 'size-10 rounded-full',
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
        'flex shrink-0 select-none items-center justify-center overflow-hidden border border-border-subtle/70 bg-surface-muted text-sm font-semibold text-text',
        sizeClass,
      )}
    >
      {media.url ? (
        <img
          src={media.url}
          alt=""
          draggable={false}
          onDragStart={(event) => event.preventDefault()}
          className="size-full select-none object-cover"
        />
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
    const reason = status.safeReason
      ? formatOperationError({ code: status.safeReason, message: status.safeReason })
      : '';
    return (
      <span className="inline-flex items-center gap-1 rounded-sm bg-danger/15 px-1.5 py-0.5 text-2xs font-medium text-danger">
        <AlertCircle className="icon-stroke size-3" />
        规则执行失败{reason ? `：${reason}` : ''}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-accent/15 px-1.5 py-0.5 text-2xs font-medium text-accent">
      <Loader2 className="icon-stroke size-3 animate-spin" />
      {status.status === 'running' ? '规则结算中' : '排队执行中'}
    </span>
  );
}

export function MetaLine({
  message,
  highlightId,
  memberNames,
  ownerId,
  spaceUnveiledAt,
  ooc,
}: {
  message: RoomMessage;
  highlightId?: string | null;
  memberNames?: ReadonlyMap<string, string>;
  ownerId?: string;
  spaceUnveiledAt?: string;
  ooc?: boolean;
}) {
  const effectiveOoc = ooc ?? isOocMessage(message);
  const audienceText = audienceBadgeLabel(message.audience, memberNames, ownerId);
  const unveiled = Boolean(audienceText) && isMessageUnveiled(message, spaceUnveiledAt);
  return (
    <span
      className={cn(
        'flex flex-wrap items-center gap-1.5 rounded-sm px-1 py-0.5 text-xs transition-colors',
        highlightId === message.messageId ? 'bg-accent/15 text-accent' : 'text-text-muted',
      )}
    >
      <time dateTime={message.createdAt}>{formatSendTime(message.createdAt)}</time>
      {effectiveOoc ? (
        <span className="rounded-sm bg-surface-muted px-1.5 py-0.5 text-2xs font-medium text-text-muted">
          OOC
        </span>
      ) : null}
      {message.editedAt ? <span className="text-2xs opacity-80">已编辑</span> : null}
      {audienceText ? (
        unveiled ? (
          <span
            data-unveiled="true"
            className="inline-flex items-center rounded-sm bg-info/15 px-1.5 py-0.5 text-2xs font-medium text-info"
          >
            已揭幕 · 原{audienceText}
          </span>
        ) : (
          <span className="inline-flex items-center rounded-sm bg-warning/15 px-1.5 py-0.5 text-2xs font-medium text-warning">
            {audienceText}
          </span>
        )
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
      <div className="mb-1.5 rounded-r-control border-l-2 border-border bg-surface-muted/35 px-2.5 py-1 text-xs text-text-muted italic">
        原消息不可用
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onJump(quote.messageId)}
      className="mb-1.5 flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-r-control border-l-2 border-accent/70 bg-surface-muted/35 px-2.5 py-1 text-left text-xs transition-colors hover:bg-surface-muted/60"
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
  onRecall,
  onOpenMenu,
}: {
  message: RoomMessage;
  canSend: boolean;
  frozen: boolean;
  revealed?: boolean;
  onReply: (message: RoomMessage) => void;
  onEdit: (message: RoomMessage) => void;
  onRecall: (message: RoomMessage) => void;
  onOpenMenu?: (message: RoomMessage, x: number, y: number) => void;
}) {
  const allowReply = canSend && !frozen && !message.recalled;
  const allowEdit = message.canEdit && canSend && !frozen && !message.recalled;
  const allowRecall = message.canRecall && !frozen && !message.recalled;
  const allowMenu = Boolean(onOpenMenu) && !message.recalled;

  if (!allowReply && !allowEdit && !allowRecall && !allowMenu) return null;

  return (
    <div
      className={cn(
        'pointer-events-none absolute -top-1 right-0 z-10 flex shrink-0 items-center gap-0.5 rounded-control border border-border-subtle bg-surface/95 p-0.5 opacity-0 shadow-xs transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100',
        revealed && 'pointer-events-auto opacity-100',
      )}
    >
      {allowReply ? (
        <button
          type="button"
          className="cursor-pointer rounded-control px-2 py-0.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
          onClick={(event) => {
            event.stopPropagation();
            onReply(message);
          }}
        >
          回复
        </button>
      ) : null}
      {allowEdit ? (
        <button
          type="button"
          className="cursor-pointer rounded-control px-2 py-0.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
          onClick={(event) => {
            event.stopPropagation();
            onEdit(message);
          }}
        >
          编辑
        </button>
      ) : null}
      {allowRecall ? (
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1 rounded-control px-2 py-0.5 text-xs font-medium text-text-muted transition-colors hover:bg-danger/10 hover:text-danger"
          onClick={(event) => {
            event.stopPropagation();
            onRecall(message);
          }}
        >
          <Undo2 aria-hidden="true" className="icon-stroke size-3" />
          <span>撤回</span>
        </button>
      ) : null}
      {allowMenu ? (
        <ActionTooltip content="更多操作">
          <button
            type="button"
            aria-label="更多操作"
            className="grid size-6 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            onClick={(event) => {
              event.stopPropagation();
              const rect = event.currentTarget.getBoundingClientRect();
              onOpenMenu?.(message, rect.left, rect.bottom + 4);
            }}
          >
            <MoreHorizontal aria-hidden="true" className="icon-stroke size-3.5" />
          </button>
        </ActionTooltip>
      ) : null}
    </div>
  );
}
