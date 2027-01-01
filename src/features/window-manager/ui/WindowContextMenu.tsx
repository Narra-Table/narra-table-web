import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { registerTopOverlay } from '@/components/ui/dialog';
import { cn } from '@/lib/classNames';
import { snapWindowWidth, type WindowInstanceId, type WindowWidth } from '../model/window-manager';

export interface WindowContextMenuState {
  instanceId: WindowInstanceId;
  title: string;
  width: WindowWidth;
  x: number;
  y: number;
  align?: 'left' | 'right';
}

export interface WindowContextMenuProps {
  state: WindowContextMenuState;
  canMoveLeft?: boolean;
  canMoveRight?: boolean;
  onResize: (instanceId: WindowInstanceId, width: WindowWidth) => void;
  onMoveWindow?: (instanceId: WindowInstanceId, direction: 'left' | 'right') => void;
  onCloseWindow?: (instanceId: WindowInstanceId) => void;
  onClose: () => void;
}

const VIEWPORT_MARGIN = 8;

const WIDTH_PRESETS: ReadonlyArray<{ width: WindowWidth; label: string }> = [
  { width: 1 / 4, label: '1/4' },
  { width: 1 / 3, label: '1/3' },
  { width: 1 / 2, label: '1/2' },
  { width: 2 / 3, label: '2/3' },
  { width: 1, label: '全宽' },
];

export function WindowContextMenu({
  state,
  canMoveLeft = false,
  canMoveRight = false,
  onResize,
  onMoveWindow,
  onCloseWindow,
  onClose,
}: WindowContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const currentWidth = snapWindowWidth(state.width);
  const showMoveActions = Boolean(onMoveWindow) && (canMoveLeft || canMoveRight);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
    const desiredLeft = state.align === 'right' ? state.x - rect.width : state.x;
    const clampedLeft = Math.min(Math.max(VIEWPORT_MARGIN, desiredLeft), maxLeft);
    const clampedTop = Math.min(Math.max(VIEWPORT_MARGIN, state.y), maxTop);
    el.style.left = `${clampedLeft}px`;
    el.style.top = `${clampedTop}px`;
  }, [state.align, state.x, state.y]);

  useEffect(() => {
    const unregisterEscape = registerTopOverlay(onClose);
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest('[data-window-menu-trigger]')?.getAttribute('data-window-menu-trigger') ===
          state.instanceId
      ) {
        return;
      }
      onClose();
    };
    const handleViewportChange = () => {
      onClose();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      unregisterEscape();
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [onClose, state.instanceId]);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={`${state.title}窗口菜单`}
      className="scroll-thin fixed top-0 left-0 z-60 flex max-h-[calc(100dvh-1rem)] min-w-40 flex-col gap-0.5 overflow-y-auto rounded-overlay border border-border bg-surface p-1 shadow-md"
    >
      <div className="px-2.5 py-1 text-2xs font-medium text-text-muted">窗口宽度</div>
      {WIDTH_PRESETS.map((preset) => {
        const active = currentWidth === preset.width;
        return (
          <button
            key={preset.label}
            type="button"
            role="menuitemradio"
            aria-checked={active}
            className={cn(
              'focus-ring-inset flex w-full cursor-pointer items-center justify-between gap-3 rounded-control px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-surface-muted',
              active ? 'text-accent' : 'text-text',
            )}
            onClick={() => {
              onResize(state.instanceId, preset.width);
              onClose();
            }}
          >
            <span>{preset.label}</span>
            <Check
              aria-hidden="true"
              className={cn(
                'icon-stroke size-3.5 shrink-0 text-accent transition-opacity',
                active ? 'opacity-100' : 'opacity-0',
              )}
            />
          </button>
        );
      })}

      {showMoveActions && onMoveWindow ? (
        <div className="my-0.5 flex flex-col gap-0.5 border-t border-border-subtle pt-1">
          <button
            type="button"
            role="menuitem"
            disabled={!canMoveLeft}
            className="focus-ring-inset flex w-full cursor-pointer items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-xs font-medium text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => {
              onMoveWindow(state.instanceId, 'left');
              onClose();
            }}
          >
            <ArrowLeft
              aria-hidden="true"
              className="icon-stroke size-3.5 shrink-0 text-text-muted"
            />
            <span>向左移动</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!canMoveRight}
            className="focus-ring-inset flex w-full cursor-pointer items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-xs font-medium text-text transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => {
              onMoveWindow(state.instanceId, 'right');
              onClose();
            }}
          >
            <ArrowRight
              aria-hidden="true"
              className="icon-stroke size-3.5 shrink-0 text-text-muted"
            />
            <span>向右移动</span>
          </button>
        </div>
      ) : null}

      {onCloseWindow ? (
        <div className="my-0.5 border-t border-border-subtle pt-1">
          <button
            type="button"
            role="menuitem"
            className="focus-ring-inset flex w-full cursor-pointer items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-xs font-medium text-danger transition-colors hover:bg-danger/10"
            onClick={() => {
              onCloseWindow(state.instanceId);
              onClose();
            }}
          >
            <X aria-hidden="true" className="icon-stroke size-3.5 shrink-0" />
            <span>关闭窗口</span>
          </button>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
