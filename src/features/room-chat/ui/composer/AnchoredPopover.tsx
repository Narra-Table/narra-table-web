import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { registerTopOverlay } from '@/components/ui/dialog';
import { cn } from '@/lib/classNames';

const VIEWPORT_MARGIN = 8;

export interface AnchoredPopoverProps {
  anchorRef: RefObject<HTMLElement | null>;
  popoverRef?: RefObject<HTMLDivElement | null>;
  align?: 'left' | 'right';
  matchAnchorWidth?: boolean;
  gap?: number;
  role?: string;
  ariaLabel?: string;
  onEscape?: () => void;
  className?: string;
  children: ReactNode;
}

export function AnchoredPopover({
  anchorRef,
  popoverRef,
  align = 'left',
  matchAnchorWidth = false,
  gap = 8,
  role,
  ariaLabel,
  onEscape,
  className,
  children,
}: AnchoredPopoverProps) {
  const internalRef = useRef<HTMLDivElement>(null);
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  const hasEscapeHandler = Boolean(onEscape);
  useEffect(() => {
    if (!hasEscapeHandler) return;
    return registerTopOverlay(() => {
      onEscapeRef.current?.();
    });
  }, [hasEscapeHandler]);

  useLayoutEffect(() => {
    const pop = internalRef.current;
    if (popoverRef) {
      popoverRef.current = pop;
    }

    const updatePosition = () => {
      const anchor = anchorRef.current;
      const el = internalRef.current;
      if (!anchor || !el) return;

      const anchorRect = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      if (matchAnchorWidth) {
        const maxWidth = Math.max(0, vw - VIEWPORT_MARGIN * 2);
        el.style.width = `${Math.min(anchorRect.width, maxWidth)}px`;
      }

      const popRect = el.getBoundingClientRect();

      const desiredLeft = align === 'right' ? anchorRect.right - popRect.width : anchorRect.left;
      const maxLeft = Math.max(VIEWPORT_MARGIN, vw - popRect.width - VIEWPORT_MARGIN);
      const left = Math.min(Math.max(VIEWPORT_MARGIN, desiredLeft), maxLeft);

      const spaceAbove = anchorRect.top - gap - VIEWPORT_MARGIN;
      const spaceBelow = vh - anchorRect.bottom - gap - VIEWPORT_MARGIN;
      let top: number;
      if (popRect.height <= spaceAbove || spaceAbove >= spaceBelow) {
        top = Math.max(VIEWPORT_MARGIN, anchorRect.top - popRect.height - gap);
      } else {
        top = Math.min(
          Math.max(VIEWPORT_MARGIN, anchorRect.bottom + gap),
          Math.max(VIEWPORT_MARGIN, vh - popRect.height - VIEWPORT_MARGIN),
        );
      }

      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && pop) {
      observer = new ResizeObserver(updatePosition);
      observer.observe(pop);
      if (matchAnchorWidth && anchorRef.current) {
        observer.observe(anchorRef.current);
      }
    }

    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      observer?.disconnect();
      if (popoverRef && popoverRef.current === pop) {
        popoverRef.current = null;
      }
    };
  }, [align, anchorRef, gap, matchAnchorWidth, popoverRef]);

  return createPortal(
    <div
      ref={internalRef}
      role={role}
      aria-label={ariaLabel}
      className={cn(
        'fixed top-0 left-0 z-50 rounded-overlay border border-border bg-surface shadow-md',
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  );
}
