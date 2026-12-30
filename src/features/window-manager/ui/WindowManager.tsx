import { Maximize2, Minimize2, SlidersHorizontal, X } from 'lucide-react';
import {
  Component,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { ActionTooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/classNames';
import { matchesMediaQuery, useMediaQuery } from '@/lib/responsive';
import type { WindowManagerStore } from '../model/store';
import {
  snapWindowWidth,
  WINDOW_DRAG_MIME,
  WINDOW_WIDTHS,
  type WindowInstance,
  type WindowManagerState,
  type WindowWidth,
} from '../model/window-manager';
import { useEdgeAutoScroll } from './useEdgeAutoScroll';
import { WindowContextMenu, type WindowContextMenuState } from './WindowContextMenu';

export interface WindowManagerProps {
  edgeAutoScroll?: boolean;
  onVisibleWindowsChange?: (instanceIds: readonly string[]) => void;
  store: WindowManagerStore;
  topbar?: ReactNode;
  renderWindow: (window: WindowInstance) => ReactNode;
  renderWindowOverlay?: (window: WindowInstance) => ReactNode;
}

export interface WindowManagerHandle {
  scrollWindowIntoView: (instanceId: string, options?: { behavior?: ScrollBehavior }) => void;
  centerWindow: (instanceId: string, options?: { behavior?: ScrollBehavior }) => void;
}

function clampScrollLeft(strip: HTMLDivElement, rawScrollLeft: number): number {
  const nonNegative = Math.max(0, rawScrollLeft);
  const containerWidth = strip.clientWidth || strip.getBoundingClientRect().width;
  if (strip.scrollWidth > 0 && containerWidth > 0) {
    const maxScrollLeft = Math.max(0, strip.scrollWidth - containerWidth);
    return Math.min(nonNegative, maxScrollLeft);
  }
  return nonNegative;
}

class WindowErrorBoundary extends Component<
  { children: ReactNode; title: string },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? (
      <div className="grid min-h-0 flex-1 place-items-center p-4 text-sm text-danger">
        {this.props.title}加载失败
      </div>
    ) : (
      this.props.children
    );
  }
}

function widthClass(width: WindowWidth): string {
  if (width === 1) return 'w-full';
  if (width === 2 / 3) return 'w-2/3';
  if (width === 1 / 2) return 'w-1/2';
  if (width === 1 / 3) return 'w-1/3';
  return 'w-1/4';
}

function widthLabel(width: WindowWidth): string {
  if (width === 1) return '全宽';
  if (width === 2 / 3) return '三分之二';
  if (width === 1 / 2) return '二分之一';
  if (width === 1 / 3) return '三分之一';
  return '四分之一';
}

function clampPreviewWidth(width: number): number {
  return Math.min(1, Math.max(1 / 4, width));
}

interface WindowResizeHandleProps {
  delayRightEdgeAutoExpand?: boolean;
  title: string;
  width: WindowWidth;
  getContainer: () => HTMLDivElement | null;
  getTrailingSpace: () => HTMLDivElement | null;
  onFocus: () => void;
  onResize: (width: WindowWidth) => void;
}

const AUTO_SCROLL_EDGE_SIZE = 48;
const AUTO_SCROLL_MAX_SPEED = 20;
const LAST_WINDOW_AUTO_EXPAND_DELAY = 300;

function WindowResizeHandle({
  delayRightEdgeAutoExpand = false,
  title,
  width,
  getContainer,
  getTrailingSpace,
  onFocus,
  onResize,
}: WindowResizeHandleProps) {
  const snappedWidth = snapWindowWidth(width);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startWidth: WindowWidth;
    previewWidth: number;
    pointerX: number;
    startScrollLeft: number;
    animationFrame: number | null;
    rightEdgeAutoExpandReady: boolean;
    rightEdgeHoldStartedAt: number | null;
    windowElement: HTMLElement;
    container: HTMLDivElement;
    trailingSpace: HTMLDivElement;
  } | null>(null);

  const applyPreviewWidth = (previewWidth: number, containerWidth: number) => {
    if (!drag.current) return;
    const { startWidth, trailingSpace, windowElement } = drag.current;
    if (previewWidth < startWidth) {
      trailingSpace.classList.remove('hidden');
      trailingSpace.style.width = `${(startWidth - previewWidth) * containerWidth}px`;
    } else {
      trailingSpace.style.width = '0px';
      trailingSpace.classList.add('hidden');
    }
    drag.current.previewWidth = previewWidth;
    windowElement.style.width = `${previewWidth * 100}%`;
  };

  const updatePreview = () => {
    if (!drag.current) return;
    const { container, pointerX, rightEdgeAutoExpandReady, startScrollLeft, startWidth, startX } =
      drag.current;
    const containerWidth = container.getBoundingClientRect().width;
    if (containerWidth <= 0) return;
    const bounds = container.getBoundingClientRect();
    const pointerWidth = startWidth + (pointerX - startX) / containerWidth;
    const scrollOffset = (container.scrollLeft - startScrollLeft) / containerWidth;
    const waitingAtRightEdge =
      delayRightEdgeAutoExpand &&
      !rightEdgeAutoExpandReady &&
      pointerX >= bounds.right - AUTO_SCROLL_EDGE_SIZE &&
      scrollOffset > 0;
    const previewWidth = clampPreviewWidth(pointerWidth + (waitingAtRightEdge ? 0 : scrollOffset));
    applyPreviewWidth(previewWidth, containerWidth);
  };

  const continueAutoScroll = (now: number) => {
    if (!drag.current) return;
    const { container, pointerX, previewWidth } = drag.current;
    const bounds = container.getBoundingClientRect();
    const distanceFromLeft = pointerX - bounds.left;
    const distanceFromRight = bounds.right - pointerX;
    const direction =
      distanceFromRight < AUTO_SCROLL_EDGE_SIZE && previewWidth < 1
        ? 1
        : distanceFromLeft < AUTO_SCROLL_EDGE_SIZE && previewWidth > 1 / 4
          ? -1
          : 0;

    if (direction !== 1) {
      drag.current.rightEdgeAutoExpandReady = false;
      drag.current.rightEdgeHoldStartedAt = null;
    }
    if (direction === 0) {
      drag.current.animationFrame = null;
      return;
    }

    if (direction === 1 && delayRightEdgeAutoExpand && !drag.current.rightEdgeAutoExpandReady) {
      drag.current.rightEdgeHoldStartedAt ??= now;
      if (now - drag.current.rightEdgeHoldStartedAt < LAST_WINDOW_AUTO_EXPAND_DELAY) {
        drag.current.animationFrame = requestAnimationFrame(continueAutoScroll);
        return;
      }
      drag.current.rightEdgeAutoExpandReady = true;
    }

    const edgeDistance = direction > 0 ? distanceFromRight : distanceFromLeft;
    const speed =
      direction *
      AUTO_SCROLL_MAX_SPEED *
      Math.min(1, Math.max(0, (AUTO_SCROLL_EDGE_SIZE - edgeDistance) / AUTO_SCROLL_EDGE_SIZE));

    if (direction > 0) {
      const containerWidth = container.getBoundingClientRect().width;
      if (containerWidth <= 0) {
        drag.current.animationFrame = null;
        return;
      }
      const nextPreviewWidth = clampPreviewWidth(previewWidth + speed / containerWidth);
      const addedWidth = (nextPreviewWidth - previewWidth) * containerWidth;
      if (addedWidth <= 0) {
        drag.current.animationFrame = null;
        return;
      }
      applyPreviewWidth(nextPreviewWidth, containerWidth);
      container.scrollLeft += addedWidth;
      drag.current.animationFrame = requestAnimationFrame(continueAutoScroll);
      return;
    }

    const previousScrollLeft = container.scrollLeft;
    container.scrollLeft += speed;
    if (container.scrollLeft === previousScrollLeft) {
      drag.current.animationFrame = null;
      return;
    }
    updatePreview();
    drag.current.animationFrame = requestAnimationFrame(continueAutoScroll);
  };

  const startAutoScroll = () => {
    if (!drag.current || drag.current.animationFrame !== null) return;
    drag.current.animationFrame = requestAnimationFrame(continueAutoScroll);
  };

  const finishDrag = (pointerId: number) => {
    if (!drag.current || drag.current.pointerId !== pointerId) return;
    const { animationFrame, previewWidth, trailingSpace, windowElement } = drag.current;
    const finalWidth = snapWindowWidth(previewWidth);
    if (animationFrame !== null) cancelAnimationFrame(animationFrame);
    drag.current = null;
    setDragging(false);
    windowElement.classList.remove('transition-none');
    void windowElement.offsetWidth;
    windowElement.style.width = `${finalWidth * 100}%`;
    onResize(finalWidth);

    const clearPreview = () => {
      windowElement.style.removeProperty('width');
      trailingSpace.style.width = '0px';
      trailingSpace.classList.add('hidden');
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(clearPreview);
    } else {
      setTimeout(clearPreview, 0);
    }
  };

  const resizeByStep = (direction: -1 | 1) => {
    const currentIndex = WINDOW_WIDTHS.indexOf(snappedWidth);
    const nextIndex = Math.min(WINDOW_WIDTHS.length - 1, Math.max(0, currentIndex + direction));
    onResize(WINDOW_WIDTHS[nextIndex] ?? snappedWidth);
  };

  const cycleWidth = () => {
    const currentIndex = WINDOW_WIDTHS.indexOf(snappedWidth);
    const nextIndex = (currentIndex + 1) % WINDOW_WIDTHS.length;
    onResize(WINDOW_WIDTHS[nextIndex] ?? WINDOW_WIDTHS[0]);
  };

  return (
    <ActionTooltip content="调整窗口宽度" side="left">
      <div
        role="separator"
        aria-label={`调整${title}窗口宽度`}
        aria-orientation="vertical"
        aria-valuemin={25}
        aria-valuemax={100}
        aria-valuenow={Math.round(snappedWidth * 100)}
        aria-valuetext={widthLabel(snappedWidth)}
        tabIndex={0}
        className={cn(
          'group absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize touch-none select-none outline-none transition-colors duration-150 hover:bg-accent/50 focus-visible:bg-accent/50',
          dragging && 'bg-accent/50',
        )}
        onDoubleClick={(event) => {
          if (drag.current) return;
          event.preventDefault();
          event.currentTarget.parentElement?.style.removeProperty('width');
          onFocus();
          cycleWidth();
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const windowElement = event.currentTarget.parentElement;
          const container = getContainer();
          const trailingSpace = getTrailingSpace();
          if (!windowElement || !container || !trailingSpace) return;
          event.preventDefault();
          onFocus();
          trailingSpace.style.width = '0px';
          trailingSpace.classList.add('hidden');
          windowElement.classList.add('transition-none');
          setDragging(true);
          drag.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startWidth: snappedWidth,
            previewWidth: snappedWidth,
            pointerX: event.clientX,
            startScrollLeft: container.scrollLeft,
            animationFrame: null,
            rightEdgeAutoExpandReady: false,
            rightEdgeHoldStartedAt: null,
            windowElement,
            container,
            trailingSpace,
          };
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drag.current || drag.current.pointerId !== event.pointerId) return;
          drag.current.pointerX = event.clientX;
          if (delayRightEdgeAutoExpand && !drag.current.rightEdgeAutoExpandReady) {
            drag.current.rightEdgeHoldStartedAt = null;
          }
          updatePreview();
          startAutoScroll();
        }}
        onPointerUp={(event) => {
          if (drag.current?.pointerId !== event.pointerId) return;
          finishDrag(event.pointerId);
          event.currentTarget.releasePointerCapture?.(event.pointerId);
        }}
        onPointerCancel={(event) => {
          finishDrag(event.pointerId);
        }}
        onLostPointerCapture={(event) => {
          finishDrag(event.pointerId);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault();
            onFocus();
            resizeByStep(-1);
          } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            onFocus();
            resizeByStep(1);
          } else if (event.key === 'Home') {
            event.preventDefault();
            onFocus();
            onResize(WINDOW_WIDTHS[0]);
          } else if (event.key === 'End') {
            event.preventDefault();
            onFocus();
            onResize(WINDOW_WIDTHS[WINDOW_WIDTHS.length - 1]);
          }
        }}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-0 right-0 w-0.5 bg-accent transition-opacity duration-150',
            dragging
              ? 'opacity-100'
              : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
          )}
        />
      </div>
    </ActionTooltip>
  );
}

export function useWindowManagerStore(store: WindowManagerStore): WindowManagerState {
  return useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.getState(),
    () => store.getState(),
  );
}

export const WindowManager = forwardRef<WindowManagerHandle, WindowManagerProps>(
  function WindowManager(
    {
      edgeAutoScroll = false,
      onVisibleWindowsChange,
      store,
      topbar,
      renderWindow,
      renderWindowOverlay,
    },
    ref,
  ) {
    const state = useWindowManagerStore(store);
    const compactPortrait = useMediaQuery('compactPortrait');
    const windowStripRef = useRef<HTMLDivElement>(null);
    const windowElementsRef = useRef(new Map<string, HTMLDivElement>());
    const programmaticScrollTargetRef = useRef<number | null>(null);
    const previousCompactPortraitRef = useRef(compactPortrait);
    const previousFocusedWindowRef = useRef(state.focusedWindowId);
    const previousWindowsRef = useRef(state.windows);
    const trailingSpaceRef = useRef<HTMLDivElement>(null);
    const edgeAutoScrollDirection = useEdgeAutoScroll(
      windowStripRef,
      edgeAutoScroll && !compactPortrait,
    );
    const visibleWindowIdsRef = useRef<readonly string[]>([]);
    const [fullscreenWindowId, setFullscreenWindowId] = useState<string | null>(null);
    const draggingWindowIdRef = useRef<string | null>(null);
    const [draggingWindowId, setDraggingWindowId] = useState<string | null>(null);
    const [dropTarget, setDropTarget] = useState<{
      instanceId: string;
      side: 'before' | 'after';
    } | null>(null);
    const [contextMenu, setContextMenu] = useState<WindowContextMenuState | null>(null);
    const canReorder = !compactPortrait && state.windows.length > 1;

    const clearWindowDrag = () => {
      draggingWindowIdRef.current = null;
      setDraggingWindowId(null);
      setDropTarget(null);
    };

    const closeContextMenu = useCallback(() => {
      setContextMenu(null);
    }, []);

    const reportVisibleWindows = useCallback(() => {
      if (!onVisibleWindowsChange) return;
      const strip = windowStripRef.current;
      let instanceIds: string[] = [];

      if (compactPortrait) {
        if (state.focusedWindowId) instanceIds = [state.focusedWindowId];
      } else if (strip) {
        const stripBox = strip.getBoundingClientRect();
        instanceIds = state.windows
          .filter((window) => {
            const element = windowElementsRef.current.get(window.instanceId);
            if (!element) return false;
            const windowBox = element.getBoundingClientRect();
            return (
              Math.min(stripBox.right, windowBox.right) - Math.max(stripBox.left, windowBox.left) >
              1
            );
          })
          .map((window) => window.instanceId);
      }

      const previous = visibleWindowIdsRef.current;
      if (
        previous.length === instanceIds.length &&
        previous.every((instanceId, index) => instanceId === instanceIds[index])
      ) {
        return;
      }
      visibleWindowIdsRef.current = instanceIds;
      onVisibleWindowsChange(instanceIds);
    }, [compactPortrait, onVisibleWindowsChange, state.focusedWindowId, state.windows]);

    const applyScrollLeft = useCallback(
      (strip: HTMLDivElement, rawScrollLeft: number, behavior: ScrollBehavior) => {
        const nextScrollLeft = clampScrollLeft(strip, rawScrollLeft);
        if (Math.abs(nextScrollLeft - strip.scrollLeft) < 1) return;
        if (typeof strip.scrollTo === 'function') {
          programmaticScrollTargetRef.current = behavior === 'smooth' ? nextScrollLeft : null;
          strip.scrollTo({ left: nextScrollLeft, behavior });
        } else {
          programmaticScrollTargetRef.current = null;
          strip.scrollLeft = nextScrollLeft;
        }
        store.actions.setScrollLeft(nextScrollLeft);
      },
      [store],
    );

    const scrollWindowIntoView = useCallback(
      (instanceId: string, options?: { behavior?: ScrollBehavior }) => {
        if (compactPortrait) return;
        const strip = windowStripRef.current;
        const target = windowElementsRef.current.get(instanceId);
        if (!strip || !target) return;

        const stripBox = strip.getBoundingClientRect();
        const windowBox = target.getBoundingClientRect();
        let nextScrollLeft = strip.scrollLeft;

        if (windowBox.width >= stripBox.width || windowBox.left < stripBox.left) {
          nextScrollLeft += windowBox.left - stripBox.left;
        } else if (windowBox.right > stripBox.right) {
          nextScrollLeft += windowBox.right - stripBox.right;
        } else {
          return;
        }

        const behavior =
          options?.behavior ?? (matchesMediaQuery('reducedMotion') ? 'auto' : 'smooth');
        applyScrollLeft(strip, nextScrollLeft, behavior);
      },
      [applyScrollLeft, compactPortrait],
    );

    const centerWindow = useCallback(
      (instanceId: string, options?: { behavior?: ScrollBehavior }) => {
        if (compactPortrait) return;
        const strip = windowStripRef.current;
        const target = windowElementsRef.current.get(instanceId);
        if (!strip || !target) return;

        const stripBox = strip.getBoundingClientRect();
        const targetBox = target.getBoundingClientRect();
        const containerWidth = stripBox.width || strip.clientWidth;
        const targetWidth = targetBox.width || target.offsetWidth;
        if (containerWidth <= 0) return;

        const targetLeft = strip.scrollLeft + (targetBox.left - stripBox.left);
        const idealScrollLeft = targetLeft - (containerWidth - targetWidth) / 2;
        const behavior =
          options?.behavior ?? (matchesMediaQuery('reducedMotion') ? 'auto' : 'smooth');
        applyScrollLeft(strip, idealScrollLeft, behavior);
      },
      [applyScrollLeft, compactPortrait],
    );

    useImperativeHandle(
      ref,
      () => ({
        scrollWindowIntoView,
        centerWindow,
      }),
      [centerWindow, scrollWindowIntoView],
    );

    useLayoutEffect(() => {
      const strip = windowStripRef.current;
      if (!strip || compactPortrait) return;
      if (
        programmaticScrollTargetRef.current !== null &&
        Math.abs(programmaticScrollTargetRef.current - state.scrollLeft) < 1
      ) {
        programmaticScrollTargetRef.current = null;
        return;
      }
      programmaticScrollTargetRef.current = null;
      if (Math.abs(strip.scrollLeft - state.scrollLeft) < 1) return;
      strip.scrollLeft = state.scrollLeft;
    }, [compactPortrait, state.scrollLeft]);

    useEffect(() => {
      const focusChanged = previousFocusedWindowRef.current !== state.focusedWindowId;
      const windowsChanged = previousWindowsRef.current !== state.windows;
      const leftCompactPortrait = previousCompactPortraitRef.current && !compactPortrait;
      previousCompactPortraitRef.current = compactPortrait;
      previousFocusedWindowRef.current = state.focusedWindowId;
      previousWindowsRef.current = state.windows;
      if (compactPortrait || (!focusChanged && !windowsChanged && !leftCompactPortrait)) return;
      if (!state.focusedWindowId) return;

      scrollWindowIntoView(state.focusedWindowId, {
        behavior: leftCompactPortrait || matchesMediaQuery('reducedMotion') ? 'auto' : 'smooth',
      });
    }, [compactPortrait, scrollWindowIntoView, state.focusedWindowId, state.windows]);

    useLayoutEffect(() => {
      reportVisibleWindows();
      const strip = windowStripRef.current;
      if (!strip || !onVisibleWindowsChange) return;

      const observer =
        typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reportVisibleWindows);
      observer?.observe(strip);
      for (const element of windowElementsRef.current.values()) observer?.observe(element);
      window.addEventListener('resize', reportVisibleWindows);
      return () => {
        observer?.disconnect();
        window.removeEventListener('resize', reportVisibleWindows);
      };
    }, [onVisibleWindowsChange, reportVisibleWindows]);

    useEffect(() => {
      const handleFullscreenChange = () => {
        const fullscreenElement = document.fullscreenElement;
        setFullscreenWindowId(
          fullscreenElement instanceof HTMLElement
            ? (fullscreenElement.dataset.windowInstanceId ?? null)
            : null,
        );
      };
      document.addEventListener('fullscreenchange', handleFullscreenChange);
      return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
    }, []);

    const enterFullscreen = async (instanceId: string) => {
      const article = windowElementsRef.current.get(instanceId)?.querySelector('article');
      if (!(article instanceof HTMLElement)) return;
      try {
        if (document.fullscreenElement !== article) await article.requestFullscreen?.();
      } catch {
        // Browsers can reject fullscreen requests when user activation is unavailable.
      }
    };

    const exitFullscreen = async (instanceId: string) => {
      const article = windowElementsRef.current.get(instanceId)?.querySelector('article');
      if (!(article instanceof HTMLElement) || document.fullscreenElement !== article) return;
      try {
        await document.exitFullscreen?.();
      } catch {
        // Browsers can reject fullscreen requests when user activation is unavailable.
      }
    };

    const contextMenuWindowIndex = contextMenu
      ? state.windows.findIndex((window) => window.instanceId === contextMenu.instanceId)
      : -1;

    const moveWindowByOffset = (instanceId: string, direction: 'left' | 'right') => {
      const index = state.windows.findIndex((window) => window.instanceId === instanceId);
      const targetIndex = direction === 'left' ? index - 1 : index + 1;
      const target = state.windows[targetIndex];
      if (index < 0 || !target) return;
      store.actions.reorder(instanceId, target.instanceId);
      store.actions.focus(instanceId);
    };

    const renderWindowContent = (window: WindowInstance) => (
      <WindowErrorBoundary title={window.title}>{renderWindow(window)}</WindowErrorBoundary>
    );
    return (
      <section className="flex h-full min-h-0 flex-col bg-app-bg text-text">
        {topbar ? (
          <header className="relative z-40 flex h-11 shrink-0 items-center border-b border-border-subtle bg-surface px-2.5">
            {topbar}
          </header>
        ) : null}

        <div className="relative min-h-0 flex-1">
          <div
            ref={windowStripRef}
            className={cn(
              'flex h-full min-h-0',
              compactPortrait ? 'overflow-hidden' : 'scroll-subtle-native-hidden overflow-x-auto',
            )}
            onScroll={(event) => {
              store.actions.setScrollLeft(event.currentTarget.scrollLeft);
              reportVisibleWindows();
            }}
          >
            {state.windows.length === 0 ? (
              <div className="grid min-h-48 flex-1 place-items-center bg-surface p-6 text-sm text-text-muted">
                工作台是空的，请从顶部打开一个窗口。
              </div>
            ) : (
              state.windows.map((window, index) => {
                const focused = window.instanceId === state.focusedWindowId;
                const isFullscreen = fullscreenWindowId === window.instanceId;
                const isDragging = draggingWindowId === window.instanceId;
                const dropSide =
                  dropTarget?.instanceId === window.instanceId ? dropTarget.side : undefined;
                return (
                  <div
                    key={window.instanceId}
                    ref={(element) => {
                      if (element) windowElementsRef.current.set(window.instanceId, element);
                      else windowElementsRef.current.delete(window.instanceId);
                    }}
                    className={cn(
                      'relative h-full min-h-0 shrink-0 transition-[width] duration-150',
                      compactPortrait
                        ? focused
                          ? 'block w-full'
                          : 'hidden w-full'
                        : widthClass(window.width),
                    )}
                  >
                    <article
                      aria-label={window.title}
                      data-window-instance-id={window.instanceId}
                      data-focused={focused ? 'true' : undefined}
                      data-dragging={isDragging ? 'true' : undefined}
                      data-drop-position={dropSide}
                      className={cn(
                        'relative flex h-full min-h-0 flex-col overflow-hidden border-r border-border-subtle bg-surface transition-colors duration-150 fullscreen:h-screen fullscreen:w-screen fullscreen:border-0',
                        index === state.windows.length - 1 && 'border-r-0',
                      )}
                      onPointerDownCapture={() => store.actions.focus(window.instanceId)}
                      onFocusCapture={() => store.actions.focus(window.instanceId)}
                    >
                      {dropSide ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            'pointer-events-none absolute inset-y-0 z-30 w-0.5 bg-accent',
                            dropSide === 'before' ? 'left-0' : 'right-0',
                          )}
                        />
                      ) : null}
                      <div
                        className={cn(
                          'flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface px-3 transition-colors',
                          isDragging && 'opacity-60',
                          dropSide && 'bg-accent/10',
                        )}
                        onContextMenu={(event) => {
                          if (compactPortrait) return;
                          if (
                            event.target instanceof HTMLInputElement ||
                            event.target instanceof HTMLTextAreaElement
                          ) {
                            return;
                          }
                          event.preventDefault();
                          setContextMenu({
                            instanceId: window.instanceId,
                            title: window.title,
                            width: snapWindowWidth(window.width),
                            x: event.clientX,
                            y: event.clientY,
                          });
                        }}
                        onDragOver={(event) => {
                          if (!canReorder) return;
                          const sourceId = draggingWindowIdRef.current;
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
                            const fromIndex = state.windows.findIndex(
                              (item) => item.instanceId === sourceId,
                            );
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
                          if (event.currentTarget.contains(event.relatedTarget as Node | null))
                            return;
                          setDropTarget((current) =>
                            current?.instanceId === window.instanceId ? null : current,
                          );
                        }}
                        onDrop={(event) => {
                          if (!canReorder) return;
                          const sourceId =
                            draggingWindowIdRef.current ??
                            event.dataTransfer?.getData(WINDOW_DRAG_MIME) ??
                            '';
                          clearWindowDrag();
                          if (!sourceId || sourceId === window.instanceId) return;
                          event.preventDefault();
                          store.actions.reorder(sourceId, window.instanceId);
                          store.actions.focus(sourceId);
                        }}
                      >
                        <ActionTooltip content={window.title} side="bottom">
                          <div
                            draggable={canReorder}
                            data-window-drag-handle={window.instanceId}
                            className={cn(
                              'flex min-w-0 shrink-0 items-center gap-2 rounded-control px-1.5 py-1 -ml-1.5 transition-colors',
                              canReorder &&
                                'cursor-grab select-none hover:bg-surface-muted/70 active:cursor-grabbing',
                            )}
                            onDragStart={(event) => {
                              if (!canReorder) return;
                              setContextMenu(null);
                              draggingWindowIdRef.current = window.instanceId;
                              setDraggingWindowId(window.instanceId);
                              if (event.dataTransfer) {
                                event.dataTransfer.effectAllowed = 'move';
                                event.dataTransfer.setData(WINDOW_DRAG_MIME, window.instanceId);
                              }
                            }}
                            onDragEnd={clearWindowDrag}
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                'size-1.5 shrink-0 rounded-full transition-colors',
                                focused ? 'bg-accent' : 'bg-border',
                              )}
                            />
                            <span
                              className={cn(
                                'truncate text-xs font-semibold transition-colors',
                                focused ? 'text-text' : 'text-text-muted',
                              )}
                            >
                              {window.title}
                            </span>
                          </div>
                        </ActionTooltip>

                        {renderWindowOverlay ? (
                          <div className="flex min-w-0 flex-1 items-center justify-center">
                            {renderWindowOverlay(window)}
                          </div>
                        ) : null}

                        <div className="flex shrink-0 items-center gap-0.5">
                          {!compactPortrait ? (
                            <ActionTooltip content="窗口菜单" side="bottom">
                              <button
                                type="button"
                                data-window-menu-trigger={window.instanceId}
                                aria-label={`${window.title}窗口菜单`}
                                aria-haspopup="menu"
                                aria-expanded={contextMenu?.instanceId === window.instanceId}
                                className="focus-ring-inset grid size-7 cursor-pointer place-items-center rounded-control text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  if (contextMenu?.instanceId === window.instanceId) {
                                    setContextMenu(null);
                                    return;
                                  }
                                  const rect = event.currentTarget.getBoundingClientRect();
                                  setContextMenu({
                                    instanceId: window.instanceId,
                                    title: window.title,
                                    width: snapWindowWidth(window.width),
                                    x: rect.right,
                                    y: rect.bottom + 4,
                                    align: 'right',
                                  });
                                }}
                              >
                                <SlidersHorizontal
                                  aria-hidden="true"
                                  className="icon-stroke size-3.5"
                                />
                              </button>
                            </ActionTooltip>
                          ) : null}
                          <ActionTooltip content={isFullscreen ? '退出全屏' : '全屏'} side="bottom">
                            <button
                              type="button"
                              aria-label={
                                isFullscreen ? `退出${window.title}全屏` : `进入${window.title}全屏`
                              }
                              aria-pressed={isFullscreen}
                              className="focus-ring-inset grid size-7 cursor-pointer place-items-center rounded-control text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
                              onClick={() =>
                                void (isFullscreen
                                  ? exitFullscreen(window.instanceId)
                                  : enterFullscreen(window.instanceId))
                              }
                            >
                              {isFullscreen ? (
                                <Minimize2 aria-hidden="true" className="icon-stroke size-3.5" />
                              ) : (
                                <Maximize2 aria-hidden="true" className="icon-stroke size-3.5" />
                              )}
                            </button>
                          </ActionTooltip>
                          <ActionTooltip content="关闭窗口" side="bottom">
                            <button
                              type="button"
                              aria-label={`关闭${window.title}`}
                              className="focus-ring-inset grid size-7 cursor-pointer place-items-center rounded-control text-text-muted transition-colors hover:bg-danger/15 hover:text-danger"
                              onClick={() => store.actions.close(window.instanceId)}
                            >
                              <X aria-hidden="true" className="icon-stroke size-3.5" />
                            </button>
                          </ActionTooltip>
                        </div>
                      </div>
                      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                        {renderWindowContent(window)}
                      </div>
                    </article>
                    {!compactPortrait ? (
                      <WindowResizeHandle
                        delayRightEdgeAutoExpand={index === state.windows.length - 1}
                        title={window.title}
                        width={window.width}
                        getContainer={() => windowStripRef.current}
                        getTrailingSpace={() => trailingSpaceRef.current}
                        onFocus={() => store.actions.focus(window.instanceId)}
                        onResize={(width) => store.actions.resize(window.instanceId, width)}
                      />
                    ) : null}
                  </div>
                );
              })
            )}
            {!compactPortrait && state.windows.length > 0 ? (
              <div
                ref={trailingSpaceRef}
                aria-hidden="true"
                className="hidden h-full w-0 shrink-0"
              />
            ) : null}
          </div>
          <div
            data-edge-indicator="left"
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-y-0 left-0 z-30 w-2 bg-accent/15 opacity-0 transition-opacity duration-200',
              edgeAutoScrollDirection === 'left' && 'opacity-100',
            )}
          >
            <span className="absolute inset-y-0 left-0 w-0.5 bg-accent" />
          </div>
          <div
            data-edge-indicator="right"
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-y-0 right-0 z-30 w-2 bg-accent/15 opacity-0 transition-opacity duration-200',
              edgeAutoScrollDirection === 'right' && 'opacity-100',
            )}
          >
            <span className="absolute inset-y-0 right-0 w-0.5 bg-accent" />
          </div>
        </div>

        {contextMenu && !compactPortrait ? (
          <WindowContextMenu
            state={contextMenu}
            canMoveLeft={contextMenuWindowIndex > 0}
            canMoveRight={
              contextMenuWindowIndex >= 0 && contextMenuWindowIndex < state.windows.length - 1
            }
            onResize={(instanceId, width) => {
              store.actions.resize(instanceId, width);
              store.actions.focus(instanceId);
            }}
            onMoveWindow={moveWindowByOffset}
            onCloseWindow={(instanceId) => store.actions.close(instanceId)}
            onClose={closeContextMenu}
          />
        ) : null}
      </section>
    );
  },
);
