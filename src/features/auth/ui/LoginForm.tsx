import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { useLogin, type loginResponseSuccess } from '@/api';
import { Button } from '@/components/ui/button';
import { FieldError, TextField } from '@/components/ui/field';
import { setAuthSession } from '@/lib/authSession';
import { sanitizeRedirectPath } from '../model/redirect';

export function LoginForm({ redirectTo }: { redirectTo?: string } = {}) {
  const navigate = useNavigate();
  const router = useRouter();
  const safeRedirect = sanitizeRedirectPath(redirectTo);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const { mutate: login, isPending } = useLogin({
    mutation: {
      onSuccess: (res) => {
        setAuthSession((res as loginResponseSuccess).data);
        if (safeRedirect) {
          router.history.replace(safeRedirect);
          return;
        }
        void navigate({ to: '/' });
      },
      onError: () => {
        setError('用户名或密码错误');
      },
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    login({ data: { username: username.trim(), password } });
  }

  return (
    <div className="h-full overflow-y-auto bg-surface-muted">
      <div className="grid min-h-full place-items-center px-4 py-8">
        <div className="w-full max-w-sm rounded-card border border-border-subtle bg-surface px-8 py-10">
          <h1 className="mb-8 text-2xl font-bold text-text">登录故桌</h1>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <TextField
              label="用户名"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="请输入用户名"
              autoComplete="username"
              required
            />
            <TextField
              label="密码"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入密码"
              autoComplete="current-password"
              required
            />
            {error ? <FieldError>{error}</FieldError> : null}
            <Button type="submit" disabled={isPending} className="mt-2">
              {isPending ? '登录中...' : '登录'}
            </Button>
          </form>
          <p className="mt-6 text-center text-sm text-text-muted">
            没有账号？{' '}
            <Link
              to="/register"
              search={safeRedirect ? { redirect: safeRedirect } : undefined}
              className="text-accent hover:underline"
            >
              去注册
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
