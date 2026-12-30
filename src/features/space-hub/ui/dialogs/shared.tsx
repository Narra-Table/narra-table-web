import type { ReactNode } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

export function DialogShell({
  label,
  title,
  description,
  footer,
  pending,
  onClose,
  children,
}: {
  label?: string;
  title?: string;
  description?: ReactNode;
  footer?: ReactNode;
  pending: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      label={label}
      title={title}
      description={description}
      footer={footer}
      closeDisabled={pending}
      onClose={onClose}
      className="max-w-md"
    >
      {children}
    </Dialog>
  );
}

export function SpaceNameField({
  name,
  onName,
  disabled,
  autoFocus,
}: {
  name: string;
  onName: (value: string) => void;
  disabled: boolean;
  autoFocus?: boolean;
}) {
  return (
    <div>
      <FieldLabel htmlFor="space-name-input">空间名称</FieldLabel>
      <Input
        id="space-name-input"
        value={name}
        onChange={(event) => onName(event.target.value)}
        placeholder="例如：阿卡姆雨夜档案"
        maxLength={100}
        disabled={disabled}
        autoFocus={autoFocus}
        required
      />
    </div>
  );
}
