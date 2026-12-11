import { useNavigate } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import { useLogout, useMe, type meResponseSuccess } from '@/api';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { clearAuth } from '@/lib/authSession';
import { queryClient } from '@/lib/queryClient';

export function ProfileSettings() {
  const navigate = useNavigate();
  const { data: user } = useMe({
    query: { select: (res) => (res as meResponseSuccess).data },
  });

  const { mutate: logout, isPending } = useLogout({
    mutation: {
      onSettled: () => {
        clearAuth();
        queryClient.clear();
        void navigate({ to: '/login' });
      },
    },
  });

  const displayName = user?.name || user?.username || '调查员';

  return (
    <section className="grid gap-8">
      <div className="flex items-center gap-4">
        <Avatar className="size-16 border border-border">
          <AvatarImage src="/avatar.webp" alt="用户头像" />
          <AvatarFallback className="text-lg font-semibold">
            {displayName.slice(0, 1)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold">{displayName}</p>
          <p className="mt-2 text-sm text-text-muted">@{user?.username}</p>
          {user?.userId ? (
            <p className="mt-1 truncate text-xs text-text-muted">ID: {user.userId}</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => logout()}
          disabled={isPending}
          className="flex shrink-0 cursor-pointer items-center gap-2 rounded-control border border-danger/40 px-4 py-2 text-sm text-danger transition-colors hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <LogOut className="icon-stroke size-4" aria-hidden="true" />
          登出
        </button>
      </div>
    </section>
  );
}
