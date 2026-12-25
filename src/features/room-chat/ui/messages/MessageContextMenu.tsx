import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  CheckSquare,
  Copy,
  MoveDown,
  Pencil,
  Reply,
  Undo2,
  UserRoundPen,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { messageParagraphText } from '../../model/text';
import type { RoomMessage } from '../../model/types';

export interface MessageContextMenuState {
  message: RoomMessage;
  x: number;
  y: number;
}

export interface MessageContextMenuProps {
  state: MessageContextMenuState;
  canSend: boolean;
  frozen: boolean;
  mentionLabels?: ReadonlyMap<string, string>;
  selectedCount?: number;
  isSelected?: boolean;
  canReorder?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onReply: (message: RoomMessage) => void;
  onCopyText: (text: string) => void;
  onSaveAsClue?: (message: RoomMessage) => void;
  onEdit: (message: RoomMessage) => void;
  onChangePresentation?: (message: RoomMessage) => void;
  onToggleSelect?: (message: RoomMessage) => void;
  onMoveSelectedAfter?: (targetMessage: RoomMessage) => void;
  onMoveUp?: (message: RoomMessage) => void;
  onMoveDown?: (message: RoomMessage) => void;
  onRecall: (message: RoomMessage) => void;
  onClose: () => void;
}

const VIEWPORT_MARGIN = 8;

export function MessageContextMenu({
  state,
  canSend,
  frozen,
  mentionLabels,
  selectedCount = 0,
  isSelected = false,
  canReorder,
  canMoveUp = false,
  canMoveDown = false,
  onReply,
  onCopyText,
  onSaveAsClue,
  onEdit,
  onChangePresentation,
  onToggleSelect,
  onMoveSelectedAfter,
  onMoveUp,
  onMoveDown,
  onRecall,
  onClose,
}: MessageContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  const { message, x, y } = state;
  const allowReply = canSend && !frozen && !message.recalled;
  const allowEdit = message.canEdit && canSend && !frozen && !message.recalled;
  const allowReorder = (canReorder ?? true) && canSend && !frozen && !message.recalled;
  const allowChangePresentation =
    allowEdit && message.source !== 'result' && Boolean(onChangePresentation);
  const allowRecall = message.canRecall && !frozen && !message.recalled;
  const allowMultiMove = selectedCount > 0 && canSend && !frozen && Boolean(onMoveSelectedAfter);
  const canExecuteMultiMove = allowMultiMove && !(isSelected && selectedCount === 1);
  const paragraphText = messageParagraphText(message.blocks, mentionLabels);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
    const clampedLeft = Math.min(Math.max(VIEWPORT_MARGIN, x), maxLeft);
    const clampedTop = Math.min(Math.max(VIEWPORT_MARGIN, y), maxTop);
    el.style.left = `${clampedLeft}px`;
    el.style.top = `${clampedTop}px`;
  }, [x, y]);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (menuRef.current?.contains(event.target as Node)) return;
      onClose();
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    function handleViewportChange() {
      onClose();
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="消息操作菜单"
      className="fixed top-0 left-0 z-50 flex min-w-44 flex-col gap-0.5 rounded-overlay border border-border bg-surface p-1 shadow-md"
    >
      {allowReply ? (
        <button
          type="button"
          role="menuitem"
          className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs text-text transition-colors hover:bg-surface-muted"
          onClick={() => {
            onReply(message);
            onClose();
          }}
        >
          <Reply className="icon-stroke size-3.5 text-text-muted" />
          <span>回复</span>
        </button>
      ) : null}

      <button
        type="button"
        role="menuitem"
        disabled={!paragraphText}
        className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
        onClick={() => {
          if (!paragraphText) return;
          onCopyText(paragraphText);
          onClose();
        }}
      >
        <Copy className="icon-stroke size-3.5 text-text-muted" />
        <span>复制文本</span>
      </button>

      {onSaveAsClue ? (
        <button
          type="button"
          role="menuitem"
          className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs text-text transition-colors hover:bg-surface-muted"
          onClick={() => {
            onSaveAsClue(message);
            onClose();
          }}
        >
          <BookmarkPlus className="icon-stroke size-3.5 text-accent" />
          <span>收藏为线索</span>
        </button>
      ) : null}

      {allowEdit ? (
        <button
          type="button"
          role="menuitem"
          className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs text-text transition-colors hover:bg-surface-muted"
          onClick={() => {
            onEdit(message);
            onClose();
          }}
        >
          <Pencil className="icon-stroke size-3.5 text-text-muted" />
          <span>编辑</span>
        </button>
      ) : null}

      {allowChangePresentation ? (
        <button
          type="button"
          role="menuitem"
          className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs text-text transition-colors hover:bg-surface-muted"
          onClick={() => {
            onChangePresentation?.(message);
            onClose();
          }}
        >
          <UserRoundPen className="icon-stroke size-3.5 text-text-muted" />
          <span>更换面具/差分</span>
        </button>
      ) : null}

      {allowReorder && onToggleSelect ? (
        <button
          type="button"
          role="menuitem"
          className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs text-text transition-colors hover:bg-surface-muted"
          onClick={() => {
            onToggleSelect(message);
            onClose();
          }}
        >
          <CheckSquare className="icon-stroke size-3.5 text-text-muted" />
          <span>{isSelected ? '取消多选此消息' : '多选'}</span>
        </button>
      ) : null}

      {allowMultiMove ? (
        <div className="my-0.5 border-t border-border-subtle/70 pt-1">
          <button
            type="button"
            role="menuitem"
            disabled={!canExecuteMultiMove}
            className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs font-medium text-accent transition-colors hover:bg-accent/12 disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => {
              if (!canExecuteMultiMove) return;
              onMoveSelectedAfter?.(message);
              onClose();
            }}
          >
            <MoveDown className="icon-stroke size-3.5" />
            <span>将选中消息移动到此消息下方</span>
          </button>
        </div>
      ) : null}

      {selectedCount === 0 && allowReorder && (onMoveUp || onMoveDown) ? (
        <div className="my-0.5 flex flex-col gap-0.5 border-t border-border-subtle/70 pt-1">
          {onMoveUp ? (
            <button
              type="button"
              role="menuitem"
              disabled={!canMoveUp}
              className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => {
                if (!canMoveUp) return;
                onMoveUp(message);
                onClose();
              }}
            >
              <ArrowUp className="icon-stroke size-3.5 text-text-muted" />
              <span>上移一条</span>
            </button>
          ) : null}
          {onMoveDown ? (
            <button
              type="button"
              role="menuitem"
              disabled={!canMoveDown}
              className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => {
                if (!canMoveDown) return;
                onMoveDown(message);
                onClose();
              }}
            >
              <ArrowDown className="icon-stroke size-3.5 text-text-muted" />
              <span>下移一条</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {allowRecall ? (
        <div className="my-0.5 border-t border-border-subtle/70 pt-1">
          <button
            type="button"
            role="menuitem"
            className="flex w-full cursor-pointer items-center gap-2 rounded-control px-3 py-1.5 text-left text-xs text-danger transition-colors hover:bg-danger/10"
            onClick={() => {
              onRecall(message);
              onClose();
            }}
          >
            <Undo2 className="icon-stroke size-3.5" />
            <span>撤回</span>
          </button>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
