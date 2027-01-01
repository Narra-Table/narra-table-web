import { Dices, GripVertical } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ActionTooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/classNames';
import type { PendingRoomOperation } from '@/lib/realtimeClient';
import {
  audienceBadgeLabel,
  extractSimplePlainText,
  isMessageUnveiled,
  isOocMessage,
  isSimplePlainTextMessage,
} from '../../model/text';
import {
  MESSAGE_DRAG_MIME,
  type MentionMeta,
  type MessageGroup,
  type RoomMessage,
  type StreamItem,
} from '../../model/types';
import { BlockList } from './Blocks';
import { MetaLine, QuoteBanner, SenderAvatar, TileActions } from './MessageChrome';
import { usePressReveal } from './usePressReveal';

export { MESSAGE_DRAG_MIME };

export type ChatViewStyle = 'bubble' | 'classic';

type DropPlacement = 'before' | 'after';

interface DropIndicatorState {
  messageId: string;
  placement: DropPlacement;
}

interface QuickEditState {
  messageId: string;
  text: string;
  saving: boolean;
  error: string | null;
}

function hasMessageDragMime(dt: DataTransfer | null | undefined): boolean {
  const types = dt?.types;
  if (!types) return false;
  return Array.from(types).includes(MESSAGE_DRAG_MIME);
}

function parseDraggedMessageIds(raw: string): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

function sameSpeakerAndAudience(left: RoomMessage, right: RoomMessage): boolean {
  if (left.source !== right.source) return false;
  if (Boolean(left.ooc) !== Boolean(right.ooc)) return false;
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
      !message.recalled &&
      message.source !== 'result' &&
      !message.quote &&
      !message.invocationId &&
      prev.group.messages.length < 6
    ) {
      const tail = prev.group.messages.at(-1);
      if (
        tail &&
        !tail.recalled &&
        tail.source !== 'result' &&
        !tail.invocationId &&
        sameSpeakerAndAudience(tail, message)
      ) {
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
  viewStyle = 'bubble',
  canSend,
  frozen,
  highlightId,
  freshId,
  memberNames,
  ownerId,
  spaceUnveiledAt,
  mentionLabels,
  mentionMeta,
  currentUserId,
  selectedMessageIds,
  multiSelectMode = false,
  onReply,
  onEdit,
  onRecall,
  onRestore,
  onDelete,
  onJump,
  onContextMenu,
  onChangePresentation,
  onToggleSelect,
  onDropReorder,
  onQuickSaveEdit,
  onRetryPending,
  onDismissPending,
}: {
  items: readonly StreamItem[];
  viewStyle?: ChatViewStyle;
  canSend: boolean;
  frozen: boolean;
  highlightId?: string | null;
  freshId?: string | null;
  memberNames?: ReadonlyMap<string, string>;
  ownerId?: string;
  spaceUnveiledAt?: string;
  mentionLabels?: ReadonlyMap<string, string>;
  mentionMeta?: ReadonlyMap<string, MentionMeta>;
  currentUserId?: string;
  selectedMessageIds?: ReadonlySet<string>;
  multiSelectMode?: boolean;
  onReply: (message: RoomMessage) => void;
  onEdit: (message: RoomMessage) => void;
  onRecall: (message: RoomMessage) => void;
  onRestore: (message: RoomMessage) => void;
  onDelete: (message: RoomMessage) => void;
  onJump: (messageId: string) => void;
  onContextMenu?: (message: RoomMessage, x: number, y: number) => void;
  onChangePresentation?: (message: RoomMessage) => void;
  onToggleSelect?: (message: RoomMessage) => void;
  onDropReorder?: (dragIds: string[], targetMessageId: string, placement: DropPlacement) => void;
  onQuickSaveEdit?: (message: RoomMessage, newText: string) => Promise<boolean>;
  onRetryPending: (clientOperationId: string) => void;
  onDismissPending: (clientOperationId: string) => void;
}) {
  const draggingIdsRef = useRef<string[]>([]);
  const [dropIndicator, setDropIndicator] = useState<DropIndicatorState | null>(null);
  const [quickEdit, setQuickEdit] = useState<QuickEditState | null>(null);

  const orderedMessageIds = useMemo(() => {
    const ids: string[] = [];
    for (const item of items) {
      if (item.kind !== 'group') continue;
      for (const msg of item.group.messages) {
        ids.push(msg.messageId);
      }
    }
    return ids;
  }, [items]);

  useEffect(() => {
    if (!quickEdit) return;
    if (!canSend || frozen) {
      setQuickEdit(null);
      return;
    }
    const stillEditable = items.some(
      (item) =>
        item.kind === 'group' &&
        item.group.messages.some(
          (m) => m.messageId === quickEdit.messageId && !m.recalled && m.canEdit,
        ),
    );
    if (!stillEditable) {
      setQuickEdit(null);
    }
  }, [canSend, frozen, items, quickEdit]);

  function isMessageReorderable(message: RoomMessage): boolean {
    return Boolean(onDropReorder) && canSend && !frozen && !message.recalled;
  }

  function handleDragStart(message: RoomMessage, event: DragEvent<HTMLElement>) {
    if (!isMessageReorderable(message)) {
      event.preventDefault();
      return;
    }
    const dragIds =
      selectedMessageIds?.has(message.messageId) && selectedMessageIds.size > 1
        ? orderedMessageIds.filter((id) => selectedMessageIds.has(id))
        : [message.messageId];
    draggingIdsRef.current = dragIds;
    event.dataTransfer.setData(MESSAGE_DRAG_MIME, JSON.stringify(dragIds));
    event.dataTransfer.effectAllowed = 'move';
  }

  function handleDragEnd() {
    draggingIdsRef.current = [];
    setDropIndicator(null);
  }

  function handleDragOver(targetMessage: RoomMessage, event: DragEvent<HTMLElement>) {
    if (
      targetMessage.recalled ||
      !canSend ||
      frozen ||
      !onDropReorder ||
      !hasMessageDragMime(event.dataTransfer)
    ) {
      return;
    }
    if (draggingIdsRef.current.includes(targetMessage.messageId)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const placement: DropPlacement =
      event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setDropIndicator((prev) =>
      prev?.messageId === targetMessage.messageId && prev.placement === placement
        ? prev
        : { messageId: targetMessage.messageId, placement },
    );
  }

  function handleDragLeave(targetMessage: RoomMessage, event: DragEvent<HTMLElement>) {
    if (!hasMessageDragMime(event.dataTransfer)) return;
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) return;
    setDropIndicator((prev) => (prev?.messageId === targetMessage.messageId ? null : prev));
  }

  function handleDrop(targetMessage: RoomMessage, event: DragEvent<HTMLElement>) {
    if (
      targetMessage.recalled ||
      !canSend ||
      frozen ||
      !onDropReorder ||
      !hasMessageDragMime(event.dataTransfer)
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const fromTransfer = parseDraggedMessageIds(
      event.dataTransfer?.getData(MESSAGE_DRAG_MIME) ?? '',
    );
    const dragIds = fromTransfer.length > 0 ? fromTransfer : draggingIdsRef.current;
    const rect = event.currentTarget.getBoundingClientRect();
    const placement: DropPlacement =
      event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    draggingIdsRef.current = [];
    setDropIndicator(null);
    if (dragIds.length === 0 || dragIds.includes(targetMessage.messageId)) return;
    onDropReorder(dragIds, targetMessage.messageId, placement);
  }

  function handleBeginQuickEdit(message: RoomMessage) {
    if (!canSend || frozen || !message.canEdit || message.recalled) return;
    if (isSimplePlainTextMessage(message) && onQuickSaveEdit) {
      setQuickEdit({
        messageId: message.messageId,
        text: extractSimplePlainText(message),
        saving: false,
        error: null,
      });
      return;
    }
    onEdit(message);
  }

  async function handleSubmitQuickEdit(message: RoomMessage) {
    if (!quickEdit || quickEdit.messageId !== message.messageId || quickEdit.saving) return;
    if (!onQuickSaveEdit) return;
    const trimmed = quickEdit.text.trim();
    if (!trimmed) {
      setQuickEdit((prev) => (prev ? { ...prev, error: '消息内容不能为空' } : prev));
      return;
    }
    if (quickEdit.text === extractSimplePlainText(message)) {
      setQuickEdit(null);
      return;
    }
    setQuickEdit((prev) => (prev ? { ...prev, saving: true, error: null } : prev));
    const ok = await onQuickSaveEdit(message, quickEdit.text);
    if (ok) {
      setQuickEdit((prev) => (prev?.messageId === message.messageId ? null : prev));
    } else {
      setQuickEdit((prev) =>
        prev?.messageId === message.messageId ? { ...prev, saving: false } : prev,
      );
    }
  }

  return (
    <>
      {items.map((item) => {
        if (item.kind === 'pending') {
          return (
            <PendingOperationTile
              key={`pending-${item.pending.clientOperationId}`}
              pending={item.pending}
              fresh={freshId === item.pending.clientOperationId}
              mentionLabels={mentionLabels}
              mentionMeta={mentionMeta}
              currentUserId={currentUserId}
              onRetry={onRetryPending}
              onDismiss={onDismissPending}
            />
          );
        }
        const head = item.group.messages[0];
        if (head?.recalled) {
          return (
            <RecalledMessageRow
              key={`recalled-${head.messageId}`}
              message={head}
              frozen={frozen}
              highlightId={highlightId}
              onRestore={onRestore}
              onDelete={onDelete}
            />
          );
        }
        return (
          <SpeechGroupView
            key={`group-${head?.messageId ?? 'empty'}`}
            group={item.group}
            viewStyle={viewStyle}
            canSend={canSend}
            frozen={frozen}
            highlightId={highlightId}
            freshId={freshId}
            memberNames={memberNames}
            ownerId={ownerId}
            spaceUnveiledAt={spaceUnveiledAt}
            mentionLabels={mentionLabels}
            mentionMeta={mentionMeta}
            currentUserId={currentUserId}
            selectedMessageIds={selectedMessageIds}
            multiSelectMode={multiSelectMode}
            dropIndicator={dropIndicator}
            quickEdit={quickEdit}
            canDragReorder={Boolean(onDropReorder)}
            onDragStartMessage={handleDragStart}
            onDragEndMessage={handleDragEnd}
            onDragOverMessage={handleDragOver}
            onDragLeaveMessage={handleDragLeave}
            onDropMessage={handleDrop}
            onBeginQuickEdit={handleBeginQuickEdit}
            onChangeQuickEditText={(text) =>
              setQuickEdit((prev) => (prev ? { ...prev, text, error: null } : prev))
            }
            onSubmitQuickEdit={(msg) => void handleSubmitQuickEdit(msg)}
            onCancelQuickEdit={() => setQuickEdit(null)}
            onReply={onReply}
            onEdit={onEdit}
            onRecall={onRecall}
            onJump={onJump}
            onContextMenu={onContextMenu}
            onChangePresentation={onChangePresentation}
            onToggleSelect={onToggleSelect}
          />
        );
      })}
    </>
  );
}

function RecalledMessageRow({
  message,
  frozen,
  highlightId,
  onRestore,
  onDelete,
}: {
  message: RoomMessage;
  frozen: boolean;
  highlightId?: string | null;
  onRestore: (message: RoomMessage) => void;
  onDelete: (message: RoomMessage) => void;
}) {
  const [confirmClear, setConfirmClear] = useState(false);

  const label = message.recalledByOwner
    ? `KP 撤回了一条 ${message.senderSnapshot.name} 的消息`
    : `${message.senderSnapshot.name} 撤回了一条消息`;

  return (
    <article
      data-message-id={message.messageId}
      data-recalled="true"
      className={cn(
        'flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-control py-1 pr-3 pl-7 text-xs text-text-muted',
        highlightId === message.messageId && 'bg-accent/10 ring-1 ring-accent/40',
      )}
    >
      <span>{label}</span>
      {message.canRestore && !frozen ? (
        <button
          type="button"
          onClick={() => onRestore(message)}
          className="cursor-pointer font-medium text-accent transition-colors hover:underline"
        >
          恢复
        </button>
      ) : null}
      {message.canDelete && !frozen ? (
        <>
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="cursor-pointer font-medium text-text-muted transition-colors hover:text-danger"
          >
            清除占位
          </button>
          <ConfirmDialog
            open={confirmClear}
            onOpenChange={setConfirmClear}
            title="永久清除撤回占位"
            description={`确定要永久清除「${message.senderSnapshot.name}」这条已撤回消息的占位记录吗？`}
            consequence="永久清除后将从消息流中彻底移除，无法恢复。"
            confirmLabel="确认清除"
            cancelLabel="取消"
            variant="destructive"
            onConfirm={() => {
              setConfirmClear(false);
              onDelete(message);
            }}
          />
        </>
      ) : null}
    </article>
  );
}

function InlineQuickEditor({
  value,
  saving,
  error,
  onChange,
  onSubmit,
  onCancel,
  onSwitchToRichEdit,
}: {
  value: string;
  saving: boolean;
  error: string | null;
  onChange: (next: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onSwitchToRichEdit: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
      return;
    }
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !composingRef.current &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      event.stopPropagation();
      onSubmit();
    }
  }

  const rows = Math.min(8, Math.max(2, value.split('\n').length));

  return (
    <div
      className="flex flex-col gap-1.5"
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <textarea
        ref={textareaRef}
        aria-label="快捷编辑消息"
        rows={rows}
        disabled={saving}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
        }}
        className="w-full resize-none rounded-control border border-accent bg-app-bg px-2.5 py-1.5 text-base/relaxed  text-text outline-none disabled:opacity-60"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={cn('text-2xs', error ? 'text-danger' : 'text-text-muted')}>
          {error || 'Enter 保存 · Esc 取消'}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={saving}
            onClick={onSwitchToRichEdit}
            className="cursor-pointer rounded-control px-2 py-0.5 text-2xs font-medium text-accent transition-colors hover:underline disabled:opacity-50"
          >
            富文本编辑
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="cursor-pointer rounded-control px-2 py-0.5 text-xs text-text-muted transition-colors hover:bg-surface-muted hover:text-text disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSubmit}
            className="cursor-pointer rounded-control bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-text transition hover:brightness-105 disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  );
}

function MessageDragHandle({
  visible,
  onDragStart,
  onDragEnd,
}: {
  visible: boolean;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}) {
  return (
    <ActionTooltip content="拖动排序">
      <button
        type="button"
        draggable
        aria-label="拖动调整消息顺序"
        onClick={(event) => event.stopPropagation()}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        className={cn(
          'grid size-5 shrink-0 cursor-grab place-items-center rounded-sm text-text-muted outline-none transition-opacity hover:bg-surface-muted hover:text-text focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent active:cursor-grabbing',
          visible ? 'opacity-70' : 'opacity-0 group-hover:opacity-70',
        )}
      >
        <GripVertical aria-hidden="true" className="icon-stroke size-3.5" />
      </button>
    </ActionTooltip>
  );
}

function SpeechGroupView({
  group,
  viewStyle,
  canSend,
  frozen,
  highlightId,
  freshId,
  memberNames,
  ownerId,
  spaceUnveiledAt,
  mentionLabels,
  mentionMeta,
  currentUserId,
  selectedMessageIds,
  multiSelectMode = false,
  dropIndicator,
  quickEdit,
  canDragReorder,
  onDragStartMessage,
  onDragEndMessage,
  onDragOverMessage,
  onDragLeaveMessage,
  onDropMessage,
  onBeginQuickEdit,
  onChangeQuickEditText,
  onSubmitQuickEdit,
  onCancelQuickEdit,
  onReply,
  onEdit,
  onRecall,
  onJump,
  onContextMenu,
  onChangePresentation,
  onToggleSelect,
}: {
  group: MessageGroup;
  viewStyle: ChatViewStyle;
  canSend: boolean;
  frozen: boolean;
  highlightId?: string | null;
  freshId?: string | null;
  memberNames?: ReadonlyMap<string, string>;
  ownerId?: string;
  spaceUnveiledAt?: string;
  mentionLabels?: ReadonlyMap<string, string>;
  mentionMeta?: ReadonlyMap<string, MentionMeta>;
  currentUserId?: string;
  selectedMessageIds?: ReadonlySet<string>;
  multiSelectMode?: boolean;
  dropIndicator: DropIndicatorState | null;
  quickEdit: QuickEditState | null;
  canDragReorder: boolean;
  onDragStartMessage: (message: RoomMessage, event: DragEvent<HTMLElement>) => void;
  onDragEndMessage: () => void;
  onDragOverMessage: (message: RoomMessage, event: DragEvent<HTMLElement>) => void;
  onDragLeaveMessage: (message: RoomMessage, event: DragEvent<HTMLElement>) => void;
  onDropMessage: (message: RoomMessage, event: DragEvent<HTMLElement>) => void;
  onBeginQuickEdit: (message: RoomMessage) => void;
  onChangeQuickEditText: (text: string) => void;
  onSubmitQuickEdit: (message: RoomMessage) => void;
  onCancelQuickEdit: () => void;
  onReply: (message: RoomMessage) => void;
  onEdit: (message: RoomMessage) => void;
  onRecall: (message: RoomMessage) => void;
  onJump: (messageId: string) => void;
  onContextMenu?: (message: RoomMessage, x: number, y: number) => void;
  onChangePresentation?: (message: RoomMessage) => void;
  onToggleSelect?: (message: RoomMessage) => void;
}) {
  const head = group.messages[0];
  if (!head) return null;

  const canReorderMsg = (message: RoomMessage) => canSend && !frozen && !message.recalled;

  const isBubble = viewStyle === 'bubble';
  const headOoc = isOocMessage(head);
  const canEditHeadPresentation =
    canSend && !frozen && head.canEdit && head.source !== 'result' && Boolean(onChangePresentation);
  const isSingleMessage = group.messages.length === 1;
  const headReorderable = canDragReorder && canReorderMsg(head);
  const headDropPlacement =
    isSingleMessage && dropIndicator?.messageId === head.messageId ? dropIndicator.placement : null;

  function handleContextMenu(message: RoomMessage, event: MouseEvent) {
    if (!onContextMenu) return;
    event.preventDefault();
    event.stopPropagation();
    onContextMenu(message, event.clientX, event.clientY);
  }

  function handleSelectClick(message: RoomMessage, event: MouseEvent) {
    if (!onToggleSelect || !canReorderMsg(message)) return;
    const isModifierClick = event.ctrlKey || event.metaKey;
    if (!isModifierClick && !multiSelectMode) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('button, a, input, textarea, audio, video')
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onToggleSelect(message);
  }

  function handleBodyDoubleClick(message: RoomMessage, event: MouseEvent) {
    if (!canSend || frozen || !message.canEdit || message.recalled) return;
    if (quickEdit?.messageId === message.messageId) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('button, a, input, textarea, audio, video, img, [data-mention-id]')
    ) {
      return;
    }
    event.stopPropagation();
    onBeginQuickEdit(message);
  }

  const headSelected = Boolean(selectedMessageIds?.has(head.messageId));
  const avatarSizeClass = isBubble ? 'size-9 rounded-full' : 'size-10 rounded-control';

  const senderNameNode = canEditHeadPresentation ? (
    <ActionTooltip content="更换面具与差分">
      <button
        type="button"
        onClick={() => onChangePresentation?.(head)}
        className="cursor-pointer rounded-sm text-left text-sm font-semibold text-text outline-none transition-colors hover:text-accent hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      >
        {head.senderSnapshot.name}
      </button>
    </ActionTooltip>
  ) : (
    <span className="text-sm font-semibold text-text">{head.senderSnapshot.name}</span>
  );

  return (
    <Pressable
      messageId={head.messageId}
      onDragOver={isSingleMessage ? (event) => onDragOverMessage(head, event) : undefined}
      onDragLeave={isSingleMessage ? (event) => onDragLeaveMessage(head, event) : undefined}
      onDrop={isSingleMessage ? (event) => onDropMessage(head, event) : undefined}
      className={cn(
        'relative rounded-control pr-3 pl-7 transition-colors hover:bg-surface-muted/35',
        isBubble ? 'py-2' : 'py-1.5',
        freshId === group.messages.at(-1)?.messageId && 'animate-in fade-in duration-300',
        group.messages.some((m) => m.messageId === highlightId) &&
          'bg-accent/10 ring-1 ring-accent/40',
        headSelected && isSingleMessage && 'bg-accent/12 ring-1 ring-accent/50',
      )}
    >
      {(revealed) => (
        <>
          {headDropPlacement ? (
            <div
              aria-hidden="true"
              data-drop-indicator={headDropPlacement}
              className={cn(
                'pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-accent',
                headDropPlacement === 'before' ? 'top-0' : 'bottom-0',
              )}
            />
          ) : null}
          <div className="flex items-start gap-3">
            {headReorderable ? (
              <div className="absolute top-3.5 left-1">
                <MessageDragHandle
                  visible={multiSelectMode || revealed}
                  onDragStart={(event) => onDragStartMessage(head, event)}
                  onDragEnd={onDragEndMessage}
                />
              </div>
            ) : null}

            {multiSelectMode && canReorderMsg(head) ? (
              <input
                type="checkbox"
                aria-label={`选择消息 ${head.senderSnapshot.name}`}
                checked={headSelected}
                onChange={() => onToggleSelect?.(head)}
                className="mt-3 shrink-0 cursor-pointer accent-accent"
              />
            ) : null}

            <div
              className="shrink-0 pt-0.5"
              onClick={(event) => handleSelectClick(head, event)}
              onContextMenu={(event) => handleContextMenu(head, event)}
            >
              {canEditHeadPresentation ? (
                <ActionTooltip content="更换面具与差分">
                  <button
                    type="button"
                    aria-label={`更换 ${head.senderSnapshot.name} 的面具或差分头像`}
                    onClick={() => onChangePresentation?.(head)}
                    className="block shrink-0 cursor-pointer rounded-control outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                  >
                    <SenderAvatar sender={head.senderSnapshot} sizeClass={avatarSizeClass} />
                  </button>
                </ActionTooltip>
              ) : (
                <SenderAvatar sender={head.senderSnapshot} sizeClass={avatarSizeClass} />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div
                className="relative flex items-start"
                onClick={(event) => handleSelectClick(head, event)}
                onContextMenu={(event) => handleContextMenu(head, event)}
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-1">
                  {isBubble ? (
                    senderNameNode
                  ) : (
                    <span className="inline-flex items-baseline">
                      <span aria-hidden="true" className="text-sm font-medium text-text-muted">
                        【
                      </span>
                      {senderNameNode}
                      <span aria-hidden="true" className="text-sm font-medium text-text-muted">
                        】
                      </span>
                    </span>
                  )}
                  <MetaLine
                    message={head}
                    highlightId={highlightId}
                    memberNames={memberNames}
                    ownerId={ownerId}
                    spaceUnveiledAt={spaceUnveiledAt}
                    ooc={headOoc}
                  />
                </div>
                <TileActions
                  message={head}
                  canSend={canSend}
                  frozen={frozen}
                  revealed={revealed}
                  onReply={onReply}
                  onEdit={onEdit}
                  onRecall={onRecall}
                  onOpenMenu={onContextMenu}
                />
              </div>

              <div className={cn('mt-1 flex flex-col', isBubble ? 'gap-1.5' : 'gap-1')}>
                {group.messages.map((message, index) => {
                  const messageOoc = isOocMessage(message);
                  const isResult = message.source === 'result';
                  const isSelected = Boolean(selectedMessageIds?.has(message.messageId));
                  const hasVeil = Boolean(
                    audienceBadgeLabel(message.audience, memberNames, ownerId),
                  );
                  const unveiled = hasVeil && isMessageUnveiled(message, spaceUnveiledAt);
                  const msgReorderable = canDragReorder && canReorderMsg(message);
                  const msgDropPlacement =
                    !isSingleMessage && dropIndicator?.messageId === message.messageId
                      ? dropIndicator.placement
                      : null;
                  const isQuickEditing = quickEdit?.messageId === message.messageId;

                  return (
                    <div
                      key={message.messageId}
                      data-message-id={message.messageId}
                      data-message-source={message.source}
                      data-ooc={messageOoc ? 'true' : undefined}
                      data-selected={isSelected ? 'true' : undefined}
                      onClick={(event) => handleSelectClick(message, event)}
                      onDoubleClick={(event) => handleBodyDoubleClick(message, event)}
                      onContextMenu={(event) => handleContextMenu(message, event)}
                      onDragOver={(event) => onDragOverMessage(message, event)}
                      onDragLeave={(event) => onDragLeaveMessage(message, event)}
                      onDrop={(event) => onDropMessage(message, event)}
                      className={cn(
                        'relative -mx-2 rounded-control px-2 py-1 transition-colors',
                        isSelected && !isSingleMessage && 'bg-accent/12 ring-1 ring-accent/50',
                      )}
                    >
                      {msgDropPlacement ? (
                        <div
                          aria-hidden="true"
                          data-drop-indicator={msgDropPlacement}
                          className={cn(
                            'pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-accent',
                            msgDropPlacement === 'before' ? 'top-0' : 'bottom-0',
                          )}
                        />
                      ) : null}
                      {index > 0 ? (
                        <div className="relative mb-0.5 flex items-center gap-1.5">
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                            {msgReorderable ? (
                              <MessageDragHandle
                                visible={multiSelectMode || revealed}
                                onDragStart={(event) => onDragStartMessage(message, event)}
                                onDragEnd={onDragEndMessage}
                              />
                            ) : null}
                            {multiSelectMode && canReorderMsg(message) ? (
                              <input
                                type="checkbox"
                                aria-label={`选择消息 ${message.messageId}`}
                                checked={isSelected}
                                onChange={() => onToggleSelect?.(message)}
                                className="shrink-0 cursor-pointer accent-accent"
                              />
                            ) : null}
                            <MetaLine
                              message={message}
                              highlightId={highlightId}
                              memberNames={memberNames}
                              ownerId={ownerId}
                              spaceUnveiledAt={spaceUnveiledAt}
                              ooc={messageOoc}
                            />
                          </div>
                          <TileActions
                            message={message}
                            canSend={canSend}
                            frozen={frozen}
                            revealed={revealed}
                            onReply={onReply}
                            onEdit={onEdit}
                            onRecall={onRecall}
                            onOpenMenu={onContextMenu}
                          />
                        </div>
                      ) : null}

                      {isQuickEditing && quickEdit ? (
                        <InlineQuickEditor
                          value={quickEdit.text}
                          saving={quickEdit.saving}
                          error={quickEdit.error}
                          onChange={onChangeQuickEditText}
                          onSubmit={() => onSubmitQuickEdit(message)}
                          onCancel={onCancelQuickEdit}
                          onSwitchToRichEdit={() => {
                            onCancelQuickEdit();
                            onEdit(message);
                          }}
                        />
                      ) : isResult ? (
                        <div
                          className={cn(
                            'w-full rounded-r-control border-l-2 bg-surface-muted/40 px-3 py-2',
                            hasVeil
                              ? unveiled
                                ? 'border-info/70'
                                : 'border-warning/80'
                              : 'border-accent',
                          )}
                        >
                          <div className="mb-1 flex items-center gap-1.5 text-2xs font-semibold text-accent">
                            <Dices aria-hidden="true" className="icon-stroke size-3.5" />
                            <span>规则判定结果</span>
                          </div>
                          {message.quote ? (
                            <QuoteBanner quote={message.quote} onJump={onJump} />
                          ) : null}
                          <BlockList
                            blocks={message.blocks}
                            messageId={message.messageId}
                            mentionLabels={mentionLabels}
                            mentionMeta={mentionMeta}
                            currentUserId={currentUserId}
                          />
                        </div>
                      ) : hasVeil ? (
                        <div
                          className={cn(
                            'min-w-0 border-l-2 py-0.5 pl-3',
                            unveiled ? 'border-info/60' : 'border-warning/70',
                          )}
                        >
                          {message.quote ? (
                            <QuoteBanner quote={message.quote} onJump={onJump} />
                          ) : null}
                          <BlockList
                            blocks={message.blocks}
                            messageId={message.messageId}
                            mentionLabels={mentionLabels}
                            mentionMeta={mentionMeta}
                            currentUserId={currentUserId}
                            ooc={messageOoc}
                          />
                        </div>
                      ) : messageOoc ? (
                        <div className="min-w-0 border-l-2 border-border-subtle py-0.5 pl-3 text-sm text-text-muted">
                          {message.quote ? (
                            <QuoteBanner quote={message.quote} onJump={onJump} />
                          ) : null}
                          <BlockList
                            blocks={message.blocks}
                            messageId={message.messageId}
                            mentionLabels={mentionLabels}
                            mentionMeta={mentionMeta}
                            currentUserId={currentUserId}
                            ooc
                          />
                        </div>
                      ) : (
                        <div className="min-w-0">
                          {message.quote ? (
                            <QuoteBanner quote={message.quote} onJump={onJump} />
                          ) : null}
                          <BlockList
                            blocks={message.blocks}
                            messageId={message.messageId}
                            mentionLabels={mentionLabels}
                            mentionMeta={mentionMeta}
                            currentUserId={currentUserId}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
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
  mentionMeta,
  currentUserId,
  onRetry,
  onDismiss,
}: {
  pending: PendingRoomOperation;
  fresh: boolean;
  mentionLabels?: ReadonlyMap<string, string>;
  mentionMeta?: ReadonlyMap<string, MentionMeta>;
  currentUserId?: string;
  onRetry: (clientOperationId: string) => void;
  onDismiss: (clientOperationId: string) => void;
}) {
  const pendingOoc = Boolean(pending.body.ooc);
  const statusLabel =
    pending.status === 'pending'
      ? '发送中…'
      : pending.status === 'unconfirmed'
        ? '连接中断，尚未送达'
        : `发送失败：${pending.error || '请求被拒绝'}`;

  return (
    <article
      data-ooc={pendingOoc ? 'true' : undefined}
      className={cn(
        'ml-7 rounded-r-control border-l-2 border-dashed border-border bg-surface-muted/25 px-3.5 py-2.5 text-base text-text opacity-85',
        fresh && 'animate-in fade-in duration-300',
      )}
    >
      {pendingOoc ? (
        <div className="mb-1">
          <span className="rounded-sm bg-surface-muted px-1.5 py-0.5 text-2xs font-medium text-text-muted">
            OOC
          </span>
        </div>
      ) : null}
      <BlockList
        blocks={pending.body.blocks}
        messageId={pending.clientOperationId}
        mentionLabels={mentionLabels}
        mentionMeta={mentionMeta}
        currentUserId={currentUserId}
        ooc={pendingOoc}
      />
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        <span className={pending.status === 'failed' ? 'text-danger' : 'text-text-muted'}>
          {statusLabel}
        </span>
        {pending.status !== 'pending' ? (
          <>
            <button
              type="button"
              className="cursor-pointer rounded-control font-medium text-accent hover:underline"
              onClick={() => onRetry(pending.clientOperationId)}
            >
              重试发送
            </button>
            <button
              type="button"
              className="cursor-pointer rounded-control text-text-muted hover:text-text"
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
  onDragOver,
  onDragLeave,
  onDrop,
  children,
}: {
  messageId?: string;
  className?: string;
  onDragOver?: (event: DragEvent<HTMLElement>) => void;
  onDragLeave?: (event: DragEvent<HTMLElement>) => void;
  onDrop?: (event: DragEvent<HTMLElement>) => void;
  children: (revealed: boolean) => ReactNode;
}) {
  const press = usePressReveal();
  return (
    <article
      data-message-id={messageId}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn('group relative', className)}
      {...press.bind}
    >
      {children(press.revealed)}
    </article>
  );
}
