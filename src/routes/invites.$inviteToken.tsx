import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { acceptInvite, getSpacesQueryKey } from '@/api';
import { Button, buttonClassName } from '@/components/ui/button';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { initTheme } from '@/lib/appTheme';
import { getAccessToken } from '@/lib/authSession';

export const Route = createFileRoute('/invites/$inviteToken')({
  beforeLoad: ({ params }) => {
    initTheme();
    if (!getAccessToken()) {
      throw redirect({
        to: '/login',
        search: { redirect: `/invites/${encodeURIComponent(params.inviteToken)}` },
      });
    }
  },
  component: InviteAcceptPage,
});

function InviteAcceptPage() {
  const { inviteToken } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function handleJoin() {
    setPending(true);
    setError('');
    try {
      const data = unwrapApiResponse(await acceptInvite(inviteToken));
      await queryClient.invalidateQueries({ queryKey: getSpacesQueryKey() });
      await navigate({ to: '/spaces/$spaceId', params: { spaceId: data.spaceId } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setError('该邀请链接已过期、已被主持人撤销或不存在');
      } else {
        setError('接受邀请失败，请稍后重试');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-surface-muted text-text">
      <div className="grid min-h-full place-items-center px-4 py-8">
        <div className="w-full max-w-md rounded-card border border-border-subtle bg-surface p-8">
          <div className="mb-4 flex size-12 items-center justify-center rounded-control border border-border bg-surface-muted text-accent">
            <KeyRound className="icon-stroke size-6" />
          </div>
          <h1 className="text-2xl font-bold text-text">跑团空间邀请</h1>
          <p className="mt-2 text-sm text-text-muted">
            接受邀请后将加入该空间，进入后可选择房间参与跑团。
          </p>

          {error ? (
            <p role="alert" className="mt-4 text-sm text-danger">
              {error}
            </p>
          ) : null}

          <div className="mt-6 flex items-center justify-end gap-3">
            <Link to="/" className={buttonClassName({ variant: 'secondary' })}>
              返回大厅
            </Link>
            <Button type="button" onClick={() => void handleJoin()} disabled={pending}>
              {pending ? '加入中...' : '接受邀请并进入'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
