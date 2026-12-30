import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/classNames';
import { Button } from './button';

const focusableSelector =
  'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface DialogStackEntry {
  id: symbol;
  kind: 'dialog' | 'overlay';
  depth: number;
  seq: number;
  onEscape?: () => void;
}

const dialogStack: DialogStackEntry[] = [];
let dialogSeq = 0;
let overlayListenerAttached = false;

function getTopStackEntry(): DialogStackEntry | null {
  if (dialogStack.length === 0) return null;
  let top = dialogStack[0];
  for (let i = 1; i < dialogStack.length; i += 1) {
    const entry = dialogStack[i];
    if (entry.kind !== top.kind) {
      if (entry.kind === 'overlay') top = entry;
      continue;
    }
    if (entry.depth > top.depth || (entry.depth === top.depth && entry.seq > top.seq)) {
      top = entry;
    }
  }
  return top;
}

function isTopDialog(id: symbol | null): boolean {
  if (!id) return false;
  return getTopStackEntry()?.id === id;
}

function handleOverlayKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.isComposing) return;
  const top = getTopStackEntry();
  if (!top || top.kind !== 'overlay') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  top.onEscape?.();
}

function syncOverlayKeyListener() {
  const hasOverlay = dialogStack.some((entry) => entry.kind === 'overlay');
  if (hasOverlay && !overlayListenerAttached) {
    document.addEventListener('keydown', handleOverlayKeyDown);
    overlayListenerAttached = true;
  } else if (!hasOverlay && overlayListenerAttached) {
    document.removeEventListener('keydown', handleOverlayKeyDown);
    overlayListenerAttached = false;
  }
}

export function registerTopOverlay(onEscape: () => void): () => void {
  const id = Symbol('overlay');
  dialogSeq += 1;
  dialogStack.push({ id, kind: 'overlay', depth: 0, seq: dialogSeq, onEscape });
  syncOverlayKeyListener();

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const idx = dialogStack.findIndex((entry) => entry.id === id);
    if (idx !== -1) dialogStack.splice(idx, 1);
    syncOverlayKeyListener();
  };
}

const DialogDepthContext = createContext(0);

export interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onClose?: () => void;
  label?: string;
  title?: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  closeDisabled?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
  bodyClassName?: string;
}

function DialogPortal({
  label,
  title,
  description,
  children,
  footer,
  onClose,
  onOpenChange,
  closeDisabled = false,
  initialFocusRef,
  className,
  bodyClassName,
}: Omit<DialogProps, 'open'>) {
  const parentDepth = useContext(DialogDepthContext);
  const depth = parentDepth + 1;
  const dialogRef = useRef<HTMLDivElement>(null);
  const stackIdRef = useRef<symbol | null>(null);
  const [opener] = useState(() => document.activeElement);

  const handleClose = useCallback(() => {
    if (closeDisabled) return;
    onClose?.();
    onOpenChange?.(false);
  }, [closeDisabled, onClose, onOpenChange]);

  useEffect(() => {
    const id = Symbol('dialog');
    stackIdRef.current = id;
    dialogSeq += 1;
    dialogStack.push({ id, kind: 'dialog', depth, seq: dialogSeq });
    return () => {
      const idx = dialogStack.findIndex((entry) => entry.id === id);
      if (idx !== -1) dialogStack.splice(idx, 1);
      if (stackIdRef.current === id) stackIdRef.current = null;
    };
  }, [depth]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const preferred = initialFocusRef?.current;
    if (preferred && dialog?.contains(preferred)) {
      preferred.focus();
    } else if (dialog && !dialog.contains(document.activeElement)) {
      dialog.focus();
    }
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [initialFocusRef, opener]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!isTopDialog(stackIdRef.current)) return;
      if (event.key === 'Escape') {
        if (event.isComposing) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        handleClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const controls = dialog.querySelectorAll<HTMLElement>(focusableSelector);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first) {
        event.preventDefault();
        dialog.focus();
      } else if (!dialog.contains(document.activeElement) || document.activeElement === dialog) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [handleClose]);

  const root = document.getElementById('modal-root') ?? document.body;
  return createPortal(
    <DialogDepthContext value={depth}>
      <div
        className="fixed inset-0 z-50 grid place-items-center bg-backdrop p-4 backdrop-blur-xs"
        onClick={handleClose}
        role="presentation"
      >
        <div
          ref={dialogRef}
          role="dialog"
          tabIndex={-1}
          aria-modal="true"
          aria-label={label ?? title}
          className={cn(
            'flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-overlay border border-border bg-surface shadow-md outline-none',
            className,
          )}
          onClick={(event) => event.stopPropagation()}
        >
          {title || description ? (
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border-subtle px-6 py-4">
              <div className="min-w-0 flex-1">
                {title ? <h2 className="text-xl font-semibold text-text">{title}</h2> : null}
                {description ? (
                  <div className={cn('text-sm text-text-muted', title && 'mt-1')}>
                    {description}
                  </div>
                ) : null}
              </div>
              <Button variant="ghost" size="sm" onClick={handleClose} disabled={closeDisabled}>
                关闭
              </Button>
            </div>
          ) : null}
          <div
            className={cn('scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-5', bodyClassName)}
          >
            {children}
          </div>
          {footer ? (
            <div className="shrink-0 border-t border-border-subtle px-6 py-3.5">{footer}</div>
          ) : null}
        </div>
      </div>
    </DialogDepthContext>,
    root,
  );
}

export function Dialog({ open = true, ...props }: DialogProps) {
  if (!open) return null;
  return <DialogPortal {...props} />;
}
