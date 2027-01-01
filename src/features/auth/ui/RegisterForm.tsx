import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { useCapabilities, useRegister, type registerResponseSuccess } from '@/api';
import { Button } from '@/components/ui/button';
import { FieldError, TextField } from '@/components/ui/field';
import { ApiError } from '@/lib/apiClient';
import { setAuthSession } from '@/lib/authSession';
import { sanitizeRedirectPath } from '../model/redirect';

function registerErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 409) return '该用户名已被注册';
    if (err.status === 429) return '尝试过于频繁，请稍后再试';
    if (err.status === 422) return '用户名需为 3–64 位，密码长度需为 8–72 位';
  }
  return '注册失败，请检查填写的信息';
}

export function RegisterForm({ redirectTo }: { redirectTo?: string } = {}) {
  const navigate = useNavigate();
  const router = useRouter();
  const safeRedirect = sanitizeRedirectPath(redirectTo);
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const { isPending: isCapabilitiesPending, isError: isCapabilitiesError } = useCapabilities();

  const { mutate: register, isPending } = useRegister({
    mutation: {
      onSuccess: (res) => {
        setAuthSession((res as registerResponseSuccess).data);
        if (safeRedirect) {
          router.history.replace(safeRedirect);
          return;
        }
        void navigate({ to: '/' });
      },
      onError: (err: unknown) => {
        setError(registerErrorMessage(err));
      },
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const cleanUsername = username.trim();
    const cleanName = name.trim();
    register({
      data: {
        username: cleanUsername,
        password,
        ...(cleanName ? { name: cleanName } : {}),
      },
    });
  }

  if (isCapabilitiesPending) {
    return (
      <div className="h-full overflow-y-auto bg-surface-muted">
        <div className="grid min-h-full place-items-center px-4 py-8">
          <p className="text-sm text-text-muted">正在连接服务...</p>
        </div>
      </div>
    );
  }

  if (isCapabilitiesError) {
    return (
      <div className="h-full overflow-y-auto bg-surface-muted">
        <div className="grid min-h-full place-items-center px-4 py-8">
          <div className="w-full max-w-sm rounded-card border border-border-subtle bg-surface px-8 py-10">
            <h1 className="mb-3 text-2xl font-bold text-text">暂时无法注册</h1>
            <p className="text-sm text-text-muted">
              无法连接到故桌服务，请确认后端已启动后刷新页面。
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-surface-muted">
      <div className="grid min-h-full place-items-center px-4 py-8">
        <div className="w-full max-w-sm rounded-card border border-border-subtle bg-surface px-8 py-10">
          <h1 className="mb-8 text-2xl font-bold text-text">注册故桌</h1>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <TextField
              label="用户名"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="3–64 位登录账号"
              autoComplete="username"
              minLength={3}
              maxLength={64}
              required
            />
            <TextField
              label="显示昵称（选填）"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="默认与用户名一致"
              autoComplete="nickname"
              maxLength={80}
            />
            <TextField
              label="密码"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 8 位密码"
              autoComplete="new-password"
              minLength={8}
              maxLength={72}
              required
            />
            {error ? <FieldError>{error}</FieldError> : null}
            <Button type="submit" disabled={isPending} className="mt-2">
              {isPending ? '注册中...' : '注册'}
            </Button>
          </form>
          <p className="mt-6 text-center text-sm text-text-muted">
            已有账号？{' '}
            <Link
              to="/login"
              search={safeRedirect ? { redirect: safeRedirect } : undefined}
              className="text-accent hover:underline"
            >
              去登录
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
