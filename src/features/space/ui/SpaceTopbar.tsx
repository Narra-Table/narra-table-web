import {
  AppWindow,
  ArrowLeft,
  Drama,
  FileSearch,
  FileSpreadsheet,
  Map as MapIcon,
  MessageSquare,
  Plus,
  Settings,
  Swords,
  UserRound,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { registerTopOverlay } from '@/components/ui/dialog';
import { ActionTooltip } from '@/components/ui/tooltip';
import { NotificationBell } from '@/features/notifications';
import {
  snapWindowWidth,
  WINDOW_DRAG_MIME,
  WindowContextMenu,
  type WindowContextMenuState,
  type WindowWidth,
} from '@/features/window-manager';
import { cn } from '@/lib/classNames';
import { useMediaQuery } from '@/lib/responsive';
import { WINDOW_INFO, WINDOW_KINDS, type WindowKind } from '../model/window';

const ADD_MENU_VIEWPORT_MARGIN = 8;
const ADD_MENU_OFFSET = 6;
const ADD_MENU_DEFAULT_WIDTH = 176;

interface AddMenuPosition {
  left: number;
  top: number;
}

function computeAddMenuPosition(trigger: HTMLElement, menu: HTMLElement | null): AddMenuPosition {
  const triggerRect = trigger.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const maxAllowedWidth = Math.max(0, viewportWidth - ADD_MENU_VIEWPORT_MARGIN * 2);
  const measuredWidth = menu?.offsetWidth || ADD_MENU_DEFAULT_WIDTH;
  const effectiveWidth = Math.min(measuredWidth, maxAllowedWidth);
  const desiredLeft = triggerRect.right - effectiveWidth;
  const maxLeft = Math.max(
    ADD_MENU_VIEWPORT_MARGIN,
    viewportWidth - ADD_MENU_VIEWPORT_MARGIN - effectiveWidth,
  );
  const left = Math.min(Math.max(desiredLeft, ADD_MENU_VIEWPORT_MARGIN), maxLeft);

  const measuredHeight = menu?.offsetHeight || 0;
  const maxTop =
    measuredHeight > 0
      ? Math.max(
          ADD_MENU_VIEWPORT_MARGIN,
          viewportHeight - ADD_MENU_VIEWPORT_MARGIN - measuredHeight,
        )
      : Math.max(ADD_MENU_VIEWPORT_MARGIN, viewportHeight - ADD_MENU_VIEWPORT_MARGIN);
  const top = Math.min(
    Math.max(triggerRect.bottom + ADD_MENU_OFFSET, ADD_MENU_VIEWPORT_MARGIN),
    maxTop,
  );
  return { left, top };
}

function resolveWindowIcon(windowTypeId?: string, title?: string) {
  if (windowTypeId === 'chat' || title === '聊天') return MessageSquare;
  if (windowTypeId === 'clues' || title === '线索板' || title === '线索') return FileSearch;
  if (windowTypeId === 'initiative' || title === '先攻表') return Swords;
  if (windowTypeId === 'map' || title === '格子地图' || title === '地图') return MapIcon;
  if (windowTypeId === 'characters' || title === '面具与卡' || title === '角色') return UserRound;
  if (windowTypeId === 'members' || title === '房间与成员') return Users;
  if (windowTypeId === 'rule' || title === '规则窗口') return FileSpreadsheet;
  return AppWindow;
}

export function SpaceTopbar({
  windows,
  focusedWindowId,
  visibleWindowIds,
  onBack,
  onAddWindow,
  onFocusWindow,
  onReorderWindow,
  onResizeWindow,
  onCloseWindow,
  onOpenMasks,
  onOpenSpaceSettings,
}: {
  windows: ReadonlyArray<{
    instanceId: string;
    title: string;
    windowTypeId?: string;
    width?: WindowWidth;
  }>;
  focusedWindowId: string | null;
  visibleWindowIds: readonly string[];
  onBack: () => void;
  onAddWindow: (kind: WindowKind) => void;
  onFocusWindow: (instanceId: string) => void;
  onReorderWindow?: (fromInstanceId: string, toInstanceId: string) => void;
  onResizeWindow?: (instanceId: string, width: WindowWidth) => void;
  onCloseWindow?: (instanceId: string) => void;
  onOpenMasks?: () => void;
  onOpenSpaceSettings?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<AddMenuPosition | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    instanceId: string;
    side: 'before' | 'after';
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<WindowContextMenuState | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const compactPortrait = useMediaQuery('compactPortrait');
  const visibleWindows = new Set(visibleWindowIds);
  const canReorder = Boolean(onReorderWindow) && windows.length > 1;

  const clearDrag = () => {
    draggingIdRef.current = null;
    setDraggingId(null);
    setDropTarget(null);
  };

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const updateAddMenuPosition = useCallback(() => {
    if (!addButtonRef.current) return;
    setMenuPosition(computeAddMenuPosition(addButtonRef.current, menuRef.current));
  }, []);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    updateAddMenuPosition();
  }, [menuOpen, updateAddMenuPosition]);

  useEffect(() => {
    if (!menuOpen) return;

    const unregisterEscape = registerTopOverlay(() => {
      setMenuOpen(false);
      addButtonRef.current?.focus();
    });

    const closeFromOutside = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        (addButtonRef.current?.contains(target) || menuRef.current?.contains(target))
      ) {
        return;
      }
      setMenuOpen(false);
    };

    const handleViewportChange = () => {
      updateAddMenuPosition();
    };

    document.addEventListener('pointerdown', closeFromOutside);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      unregisterEscape();
      document.removeEventListener('pointerdown', closeFromOutside);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [menuOpen, updateAddMenuPosition]);

  const contextMenuWindowIndex = contextMenu
    ? windows.findIndex((window) => window.instanceId === contextMenu.instanceId)
    : -1;

  const handleMoveContextWindow = (instanceId: string, direction: 'left' | 'right') => {
    if (!onReorderWindow) return;
    const index = windows.findIndex((window) => window.instanceId === instanceId);
    const target = windows[direction === 'left' ? index - 1 : index + 1];
    if (index < 0 || !target) return;
    onReorderWindow(instanceId, target.instanceId);
  };

  return (
    <div className="grid h-11 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
      <ActionTooltip content="返回空间列表" side="bottom">
        <button
          type="button"
          aria-label="返回空间列表"
          className="focus-ring-inset inline-flex h-8 shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 justify-self-start whitespace-nowrap rounded-control px-2.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
          onClick={onBack}
        >
          <ArrowLeft className="icon-stroke size-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">返回</span>
        </button>
      </ActionTooltip>

      <div className="flex min-w-0 items-center justify-center">
        {compactPortrait ? (
          windows.length > 0 && (
            <div
              role="group"
              aria-label="切换窗口"
              className="scroll-subtle-native-hidden flex w-full items-center gap-1 overflow-x-auto"
            >
              {windows.map((window) => {
                const Icon = resolveWindowIcon(window.windowTypeId, window.title);
                return (
                  <button
                    key={window.instanceId}
                    type="button"
                    aria-pressed={window.instanceId === focusedWindowId}
                    className="focus-ring-inset inline-flex h-8 shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 rounded-control px-2.5 text-xs font-medium whitespace-nowrap text-text-muted transition-colors hover:bg-surface-muted hover:text-text aria-pressed:bg-accent/15 aria-pressed:text-accent"
                    onClick={() => onFocusWindow(window.instanceId)}
                  >
                    <Icon className="icon-stroke size-3.5 shrink-0" aria-hidden="true" />
                    <span>{window.title}</span>
                  </button>
                );
              })}
            </div>
          )
        ) : windows.length > 0 ? (
          <div
            role="tablist"
            aria-label="窗口"
            className="scroll-subtle-native-hidden flex max-w-full items-center gap-0.5 overflow-x-auto"
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setDropTarget(null);
              }
            }}
          >
            {windows.map((window, index) => {
              const focused = window.instanceId === focusedWindowId;
              const visible = visibleWindows.has(window.instanceId);
              const isDragging = draggingId === window.instanceId;
              const dropSide =
                dropTarget?.instanceId === window.instanceId ? dropTarget.side : undefined;
              const Icon = resolveWindowIcon(window.windowTypeId, window.title);
              return (
                <ActionTooltip key={window.instanceId} content={window.title} side="bottom">
                  <button
                    type="button"
                    role="tab"
                    draggable={canReorder}
                    aria-label={window.title}
                    aria-selected={focused}
                    data-dragging={isDragging ? 'true' : undefined}
                    data-drop-position={dropSide}
                    className={cn(
                      'focus-ring-inset relative inline-flex h-7 shrink-0 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
                      canReorder ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                      focused
                        ? 'bg-accent/15 text-accent'
                        : visible
                          ? 'text-text hover:bg-surface-muted/70'
                          : 'text-text-muted hover:bg-surface-muted/70 hover:text-text',
                      isDragging && 'opacity-50',
                    )}
                    onClick={() => onFocusWindow(window.instanceId)}
                    onContextMenu={(event) => {
                      if (!onResizeWindow) return;
                      event.preventDefault();
                      setMenuOpen(false);
                      setContextMenu({
                        instanceId: window.instanceId,
                        title: window.title,
                        width: snapWindowWidth(window.width),
                        x: event.clientX,
                        y: event.clientY,
                      });
                    }}
                    onDragStart={(event) => {
                      if (!canReorder) return;
                      setContextMenu(null);
                      draggingIdRef.current = window.instanceId;
                      setDraggingId(window.instanceId);
                      if (event.dataTransfer) {
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData(WINDOW_DRAG_MIME, window.instanceId);
                      }
                    }}
                    onDragOver={(event) => {
                      if (!canReorder) return;
                      const sourceId = draggingIdRef.current;
                      const hasWindowMime = Boolean(
                        event.dataTransfer?.types?.includes(WINDOW_DRAG_MIME),
                      );
                      if (sourceId === null && !hasWindowMime) return;
                      if (sourceId === window.instanceId) {
                        setDropTarget(null);
                        return;
                      }
                      event.preventDefault();
                      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
                      let side: 'before' | 'after' = 'before';
                      if (sourceId !== null) {
                        const fromIndex = windows.findIndex((item) => item.instanceId === sourceId);
                        side = fromIndex >= 0 && fromIndex < index ? 'after' : 'before';
                      } else {
                        const rect = event.currentTarget.getBoundingClientRect();
                        side = event.clientX >= rect.left + rect.width / 2 ? 'after' : 'before';
                      }
                      setDropTarget((current) =>
                        current?.instanceId === window.instanceId && current.side === side
                          ? current
                          : { instanceId: window.instanceId, side },
                      );
                    }}
                    onDragLeave={(event) => {
                      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                      setDropTarget((current) =>
                        current?.instanceId === window.instanceId ? null : current,
                      );
                    }}
                    onDrop={(event) => {
                      if (!canReorder) return;
                      const sourceId =
                        draggingIdRef.current ??
                        event.dataTransfer?.getData(WINDOW_DRAG_MIME) ??
                        '';
                      clearDrag();
                      if (!sourceId || sourceId === window.instanceId) return;
                      event.preventDefault();
                      onReorderWindow?.(sourceId, window.instanceId);
                    }}
                    onDragEnd={clearDrag}
                  >
                    {dropSide ? (
                      <span
                        aria-hidden="true"
                        data-drop-indicator={dropSide}
                        className={cn(
                          'pointer-events-none absolute inset-y-1 w-0.5 bg-accent',
                          dropSide === 'before' ? 'left-0' : 'right-0',
                        )}
                      />
                    ) : null}
                    <Icon className="icon-stroke size-3.5 shrink-0" aria-hidden="true" />
                    <span>{window.title}</span>
                  </button>
                </ActionTooltip>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1 justify-self-end">
        <NotificationBell variant="topbar" />

        {onOpenMasks ? (
          <ActionTooltip content="面具管理" side="bottom">
            <button
              type="button"
              aria-label="面具管理"
              className="focus-ring-inset inline-flex h-8 shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-control px-2.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
              onClick={onOpenMasks}
            >
              <Drama className="icon-stroke size-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">面具</span>
            </button>
          </ActionTooltip>
        ) : null}

        {onOpenSpaceSettings ? (
          <ActionTooltip content="空间设置" side="bottom">
            <button
              type="button"
              aria-label="空间设置"
              className="focus-ring-inset inline-flex h-8 shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-control px-2.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
              onClick={onOpenSpaceSettings}
            >
              <Settings className="icon-stroke size-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">空间设置</span>
            </button>
          </ActionTooltip>
        ) : null}

        <div className="relative shrink-0">
          <ActionTooltip content="添加窗口" side="bottom">
            <button
              ref={addButtonRef}
              type="button"
              aria-label="添加窗口"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="focus-ring-inset inline-flex h-8 shrink-0 cursor-pointer touch-manipulation items-center gap-1 whitespace-nowrap rounded-control px-2.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted hover:text-accent"
              onClick={() => {
                if (menuOpen) {
                  setMenuOpen(false);
                  return;
                }
                if (addButtonRef.current) {
                  setMenuPosition(computeAddMenuPosition(addButtonRef.current, menuRef.current));
                }
                setMenuOpen(true);
              }}
            >
              <Plus className="icon-stroke size-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">添加窗口</span>
            </button>
          </ActionTooltip>

          {menuOpen && menuPosition
            ? createPortal(
                <div
                  ref={menuRef}
                  role="menu"
                  aria-label="新增窗口"
                  style={{
                    left: menuPosition.left,
                    top: menuPosition.top,
                    maxWidth: 'calc(100vw - 1rem)',
                  }}
                  className="scroll-thin fixed z-60 max-h-[calc(100dvh-1rem)] w-44 overflow-y-auto rounded-overlay border border-border bg-surface p-1 shadow-md"
                >
                  {WINDOW_KINDS.map((kind) => {
                    const Icon = resolveWindowIcon(kind, WINDOW_INFO[kind].title);
                    return (
                      <button
                        key={kind}
                        type="button"
                        role="menuitem"
                        className="focus-ring-inset flex w-full cursor-pointer items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-sm text-text transition-colors hover:bg-surface-muted hover:text-accent"
                        onClick={() => {
                          onAddWindow(kind);
                          setMenuOpen(false);
                        }}
                      >
                        <Icon className="icon-stroke size-4 text-text-muted" aria-hidden="true" />
                        <span>{WINDOW_INFO[kind].title}</span>
                      </button>
                    );
                  })}
                </div>,
                document.body,
              )
            : null}
        </div>
      </div>

      {contextMenu && onResizeWindow && !compactPortrait ? (
        <WindowContextMenu
          state={contextMenu}
          canMoveLeft={canReorder && contextMenuWindowIndex > 0}
          canMoveRight={
            canReorder && contextMenuWindowIndex >= 0 && contextMenuWindowIndex < windows.length - 1
          }
          onResize={onResizeWindow}
          onMoveWindow={canReorder ? handleMoveContextWindow : undefined}
          onCloseWindow={onCloseWindow}
          onClose={closeContextMenu}
        />
      ) : null}
    </div>
  );
}
