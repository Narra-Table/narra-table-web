import type { ReactNode } from 'react';
import { cn } from '@/lib/classNames';
import type { PendingRoomOperation } from '@/lib/realtimeClient';
import type { MessageGroup, RoomMessage, StreamItem } from '../../model/types';
import { BlockList } from './Blocks';
import { MetaLine, QuoteBanner, SenderAvatar, TileActions } from './MessageChrome';
import { usePressReveal } from './usePressReveal';

function sameSpeakerAndAudience(left: RoomMessage, right: RoomMessage): boolean {
  if (left.senderSnapshot.name !== right.senderSnapshot.name) return false;
  if (left.senderSnapshot.avatar !== right.senderSnapshot.avatar) return false;
  if (
    JSON.stringify(left.senderSnapshot.avatarMedia) !==
    JSON.stringify(right.senderSnapshot.avatarMedia)
  ) {
    return false;
  }
  if (JSON.stringify(left.audience) !== JSON.stringify(right.audience)) return false;
  const leftMs = Date.parse(left.createdAt);
  const rightMs = Date.parse(right.createdAt);
  if (
    Number.isFinite(leftMs) &&
    Number.isFinite(rightMs) &&
    Math.abs(rightMs - leftMs) > 5 * 60_000
  ) {
    return false;
  }
  return true;
}

export function buildStreamItems(
  messages: readonly RoomMessage[],
  pendings: readonly PendingRoomOperation[],
): StreamItem[] {
  const items: StreamItem[] = [];
  for (const message of messages) {
    const prev = items.at(-1);
    if (
      prev &&
      prev.kind === 'group' &&
      !message.quote &&
      !message.invocationId &&
      prev.group.messages.length < 6
    ) {
      const tail = prev.group.messages.at(-1);
      if (tail && !tail.invocationId && sameSpeakerAndAudience(tail, message)) {
        prev.group.messages.push(message);
        continue;
      }
    }
    items.push({
      kind: 'group',
      group: { kind: 'speech', messages: [message] },
    });
  }
  for (const pending of pendings) {
    items.push({ kind: 'pending', pending });
  }
  return items;
}

export function ReadingGroups({
  items,
  canSend,
  frozen,
  highlightId,
  freshId,
  memberNames,
  mentionLabels,
  onReply,
  onEdit,
  onDelete,
  onJump,
  onRetryPending,
  onDismissPending,
}: {
  items: readonly StreamItem[];
  canSend: boolean;
  frozen: boolean;
  highlightId?: string | null;
  freshId?: string | null;
  memberNames?: ReadonlyMap<string, string>;
  mentionLabels?: ReadonlyMap<string, string>;
  onReply: (message: RoomMessage) => void;
  onEdit: (message: RoomMessage) => void;
  onDelete: (message: RoomMessage) => void;
  onJump: (messageId: string) => void;
  onRetryPending: (clientOperationId: string) => void;
  onDismissPending: (clientOperationId: string) => void;
}) {
  return (
    <>
      {items.map((item) =>
        item.kind === 'pending' ? (
          <PendingOperationTile
            key={`pending-${item.pending.clientOperationId}`}
            pending={item.pending}
            fresh={freshId === item.pending.clientOperationId}
            mentionLabels={mentionLabels}
            onRetry={onRetryPending}
            onDismiss={onDismissPending}
          />
        ) : (
          <SpeechGroupView
            key={`group-${item.group.messages[0]?.messageId ?? 'empty'}`}
            group={item.group}
            canSend={canSend}
            frozen={frozen}
            highlightId={highlightId}
            freshId={freshId}
            memberNames={memberNames}
            mentionLabels={mentionLabels}
            onReply={onReply}
            onEdit={onEdit}
            onDelete={onDelete}
            onJump={onJump}
          />
        ),
      )}
    </>
  );
}

function SpeechGroupView({
  group,
  canSend,
  frozen,
  highlightId,
  freshId,
  memberNames,
  mentionLabels,
  onReply,
  onEdit,
  onDelete,
  onJump,
}: {
  group: MessageGroup;
  canSend: boolean;
  frozen: boolean;
  highlightId?: string | null;
  freshId?: string | null;
  memberNames?: ReadonlyMap<string, string>;
  mentionLabels?: ReadonlyMap<string, string>;
  onReply: (message: RoomMessage) => void;
  onEdit: (message: RoomMessage) => void;
  onDelete: (message: RoomMessage) => void;
  onJump: (messageId: string) => void;
}) {
  const head = group.messages[0];
  if (!head) return null;

  return (
    <Pressable
      messageId={head.messageId}
      className={cn(
        'border border-transparent px-2 py-1.5 transition-colors hover:border-border-subtle hover:bg-surface/40',
        freshId === group.messages.at(-1)?.messageId && 'animate-in fade-in duration-300',
        group.messages.some((m) => m.messageId === highlightId) &&
          'border-accent/50 bg-surface-muted/50',
      )}
    >
      {(revealed) => (
        <>
          <div className="flex items-start gap-3">
            <SenderAvatar sender={head.senderSnapshot} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-sm font-semibold text-text">{head.senderSnapshot.name}</span>
                <MetaLine message={head} highlightId={highlightId} memberNames={memberNames} />
              </div>
            </div>
            <TileActions
              message={head}
              canSend={canSend}
              frozen={frozen}
              revealed={revealed}
              onReply={onReply}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          </div>
          <div className="mt-1.5 flex flex-col gap-2.5 pl-11">
            {group.messages.map((message, index) => (
              <div key={message.messageId} data-message-id={message.messageId}>
                {index > 0 ? (
                  <div className="mb-1 flex items-center justify-between gap-3">
                    <MetaLine
                      message={message}
                      highlightId={highlightId}
                      memberNames={memberNames}
                    />
                    <TileActions
                      message={message}
                      canSend={canSend}
                      frozen={frozen}
                      revealed={revealed}
                      onReply={onReply}
                      onEdit={onEdit}
                      onDelete={onDelete}
                    />
                  </div>
                ) : null}
                {message.quote ? <QuoteBanner quote={message.quote} onJump={onJump} /> : null}
                <BlockList
                  blocks={message.blocks}
                  messageId={message.messageId}
                  mentionLabels={mentionLabels}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </Pressable>
  );
}

function PendingOperationTile({
  pending,
  fresh,
  mentionLabels,
  onRetry,
  onDismiss,
}: {
  pending: PendingRoomOperation;
  fresh: boolean;
  mentionLabels?: ReadonlyMap<string, string>;
  onRetry: (clientOperationId: string) => void;
  onDismiss: (clientOperationId: string) => void;
}) {
  const statusLabel =
    pending.status === 'pending'
      ? '发送中…'
      : pending.status === 'unconfirmed'
        ? '连接中断，尚未确认送达（点击重试保持同一幂等键）'
        : `发送失败：${pending.error || '请求被拒绝'}`;

  return (
    <article
      className={cn(
        'border border-dashed border-border bg-surface/60 px-4 py-3 text-base text-text opacity-85',
        fresh && 'animate-in fade-in duration-300',
      )}
    >
      <BlockList
        blocks={pending.body.blocks}
        messageId={pending.clientOperationId}
        mentionLabels={mentionLabels}
      />
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        <span className={pending.status === 'failed' ? 'text-danger' : 'text-text-muted'}>
          {statusLabel}
        </span>
        {pending.status !== 'pending' ? (
          <>
            <button
              type="button"
              className="cursor-pointer font-medium text-accent hover:underline"
              onClick={() => onRetry(pending.clientOperationId)}
            >
              重试发送
            </button>
            <button
              type="button"
              className="cursor-pointer text-text-muted hover:text-text"
              onClick={() => onDismiss(pending.clientOperationId)}
            >
              取消
            </button>
          </>
        ) : null}
      </div>
    </article>
  );
}

function Pressable({
  messageId,
  className,
  children,
}: {
  messageId?: string;
  className?: string;
  children: (revealed: boolean) => ReactNode;
}) {
  const press = usePressReveal();
  return (
    <article
      data-message-id={messageId}
      className={cn('group relative', className)}
      {...press.bind}
    >
      {children(press.revealed)}
    </article>
  );
}
