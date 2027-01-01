import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/classNames';
import { Button } from './button';
import { Dialog } from './dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  consequence?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'destructive' | 'default';
  pending?: boolean;
  error?: string | null;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  consequence,
  confirmLabel = '确认',
  cancelLabel = '取消',
  variant = 'default',
  pending = false,
  error = null,
  onConfirm,
}: ConfirmDialogProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) cancelButtonRef.current?.focus();
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      closeDisabled={pending}
      initialFocusRef={cancelButtonRef}
      className="max-w-md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button
            ref={cancelButtonRef}
            autoFocus
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={variant === 'destructive' ? 'destructive' : 'primary'}
            onClick={() => void onConfirm()}
            disabled={pending}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {description ? <div className="text-sm/relaxed  text-text">{description}</div> : null}
        {consequence ? (
          <p
            className={cn(
              'rounded-control border px-3 py-2 text-xs/relaxed ',
              variant === 'destructive'
                ? 'border-danger/25 bg-danger/10 text-danger'
                : 'border-border-subtle bg-surface-muted text-text-muted',
            )}
          >
            {consequence}
          </p>
        ) : null}
        <p role={error ? 'alert' : undefined} className="min-h-5 text-xs text-danger">
          {error ?? ''}
        </p>
      </div>
    </Dialog>
  );
}
