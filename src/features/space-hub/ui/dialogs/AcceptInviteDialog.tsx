import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { acceptInvite, getSpacesQueryKey } from '@/api';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { DialogShell } from './shared';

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
    <DialogShell label="接受空间邀请" pending={pending} onClose={onClose}>
      <h2 className="text-xl font-semibold text-text">加入跑团空间</h2>
      <p className="mt-1 text-sm text-text-muted">
        粘贴主持人分享的邀请链接或邀请凭证即可加入空间。
      </p>
      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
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
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? '加入中...' : '确认加入'}
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}
