import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { acceptInvite, getSpacesQueryKey } from '@/api';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { DialogShell } from './shared';

const FORM_ID = 'accept-invite-form';

function extractInviteToken(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/invites\/([^/?#\s]+)/);
  if (match) return decodeURIComponent(match[1]);
  return trimmed;
}

export function AcceptInviteDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [rawInput, setRawInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const token = extractInviteToken(rawInput);
    if (!token) {
      setError('请输入邀请链接或邀请码');
      return;
    }
    setPending(true);
    setError('');
    try {
      const data = unwrapApiResponse(await acceptInvite(token));
      await queryClient.invalidateQueries({ queryKey: getSpacesQueryKey() });
      onClose();
      await navigate({ to: '/spaces/$spaceId', params: { spaceId: data.spaceId } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setError('邀请链接无效、已过期或已被主持人撤销');
      } else {
        setError('加入空间失败，请核对邀请链接后重试');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <DialogShell
      label="接受空间邀请"
      title="加入跑团空间"
      pending={pending}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button type="submit" form={FORM_ID} disabled={pending}>
            {pending ? '加入中…' : '确认加入'}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <FieldLabel htmlFor="invite-token-input">邀请链接 / 邀请码</FieldLabel>
          <Input
            id="invite-token-input"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="粘贴链接或邀请码"
            disabled={pending}
            autoFocus
            required
          />
        </div>
        <p role={error ? 'alert' : undefined} className="min-h-5 text-xs text-danger">
          {error}
        </p>
      </form>
    </DialogShell>
  );
}
