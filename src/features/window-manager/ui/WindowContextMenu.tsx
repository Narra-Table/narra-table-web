import { Check, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/classNames';
import { snapWindowWidth, type WindowInstanceId, type WindowWidth } from '../model/window-manager';

export interface WindowContextMenuState {
  instanceId: WindowInstanceId;
  title: string;
  width: WindowWidth;
  x: number;
  y: number;
}

export interface WindowContextMenuProps {
  state: WindowContextMenuState;
  onResize: (instanceId: WindowInstanceId, width: WindowWidth) => void;
  onCloseWindow?: (instanceId: WindowInstanceId) => void;
  onClose: () => void;
}

const VIEWPORT_MARGIN = 8;

const WIDTH_PRESETS: ReadonlyArray<{ width: WindowWidth; label: string }> = [
  { width: 1 / 4, label: '1/4' },
  { width: 1 / 3, label: '1/3' },
  { width: 1 / 2, label: '1/2' },
  { width: 2 / 3, label: '2/3' },
  { width: 1, label: '满屏 (100%)' },
];

export function WindowContextMenu({
  state,
  onResize,
  onCloseWindow,
  onClose,
}: WindowContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const currentWidth = snapWindowWidth(state.width);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
    const clampedLeft = Math.min(Math.max(VIEWPORT_MARGIN, state.x), maxLeft);
    const clampedTop = Math.min(Math.max(VIEWPORT_MARGIN, state.y), maxTop);
    el.style.left = `${clampedLeft}px`;
    el.style.top = `${clampedTop}px`;
  }, [state.x, state.y]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    const handleViewportChange = () => {
      onClose();
    };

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
      aria-label={`${state.title}窗口菜单`}
      className="fixed top-0 left-0 z-50 flex min-w-40 flex-col gap-0.5 rounded-overlay border border-border bg-surface p-1 shadow-md"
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
              'flex w-full cursor-pointer items-center justify-between gap-3 rounded-control px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-muted',
              active ? 'font-medium text-accent' : 'text-text',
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

      {onCloseWindow ? (
        <div className="my-0.5 border-t border-border-subtle pt-1">
          <button
            type="button"
            role="menuitem"
            className="flex w-full cursor-pointer items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-xs text-danger transition-colors hover:bg-danger/10"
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
