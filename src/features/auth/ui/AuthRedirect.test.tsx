/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiModule from '@/api';
import { clearAuth } from '@/lib/authSession';
import { routeTree } from '@/routeTree.gen';
import { sanitizeRedirectPath } from '../model/redirect';

vi.mock('@/lib/appTheme', () => ({
  initTheme: vi.fn(),
}));

vi.mock('@/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>();
  return {
    ...actual,
    useCapabilities: () => ({
      isPending: false,
      isError: false,
      data: {
        status: 200,
        data: {
          version: '2.0.0-dev',
          features: [],
          bridgeMethods: [],
          plugins: [],
          limits: {},
        },
      },
    }),
    useRegister: ({
      mutation,
    }: {
      mutation?: { onSuccess?: (res: unknown) => void; onError?: (err: unknown) => void };
    }) => ({
      isPending: false,
      mutate: ({ data }: { data: { username: string; name?: string } }) => {
        mutation?.onSuccess?.({
          status: 200,
          data: {
            accessToken: 'reg-access-token',
            refreshToken: 'reg-refresh-token',
            user: {
              userId: 'u-new',
              username: data.username,
              name: data.name ?? data.username,
            },
          },
        });
      },
    }),
    useLogin: ({
      mutation,
    }: {
      mutation?: { onSuccess?: (res: unknown) => void; onError?: (err: unknown) => void };
    }) => ({
      isPending: false,
      mutate: ({ data }: { data: { username: string } }) => {
        mutation?.onSuccess?.({
          status: 200,
          data: {
            accessToken: 'login-access-token',
            refreshToken: 'login-refresh-token',
            user: {
              userId: 'u-existing',
              username: data.username,
              name: data.username,
            },
          },
        });
      },
    }),
  };
});

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  localStorage.clear();
  clearAuth();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('sanitizeRedirectPath', () => {
  it('accepts safe internal paths and rejects open redirects or auth loop targets', () => {
    expect(sanitizeRedirectPath('/invites/token-123')).toBe('/invites/token-123');
    expect(sanitizeRedirectPath('/spaces/space-1')).toBe('/spaces/space-1');
    expect(sanitizeRedirectPath('https://evil.example/phish')).toBeUndefined();
    expect(sanitizeRedirectPath('//evil.example/phish')).toBeUndefined();
    expect(sanitizeRedirectPath('/\\evil.example')).toBeUndefined();
    expect(sanitizeRedirectPath('/login?redirect=/invites/x')).toBeUndefined();
    expect(sanitizeRedirectPath('/register')).toBeUndefined();
  });
});

describe('invite -> login -> register redirect preservation', () => {
  it('returns a newly registered user back to the original invite page instead of lobby', async () => {
    const history = createMemoryHistory({
      initialEntries: ['/invites/invite-tok-99'],
    });
    const router = createRouter({ routeTree, history });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    // 1. Unauthenticated access to /invites/:token lands on Login
    await screen.findByRole('heading', { name: '登录故桌' });
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.searchStr).toContain('redirect=');

    // 2. Click "去注册" and verify redirect parameter is carried to /register
    fireEvent.click(screen.getByRole('link', { name: '去注册' }));
    await screen.findByRole('heading', { name: '注册故桌' });
    expect(router.state.location.pathname).toBe('/register');
    expect(router.state.location.searchStr).toContain('redirect=');

    // 3. Complete registration -> returns directly to /invites/invite-tok-99
    fireEvent.change(screen.getByPlaceholderText('3–64 位登录账号'), {
      target: { value: 'new_investigator' },
    });
    fireEvent.change(screen.getByPlaceholderText('至少 8 位密码'), {
      target: { value: 'Password123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: '注册' }));

    await screen.findByRole('heading', { name: '跑团空间邀请' });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/invites/invite-tok-99');
    });
  });

  it('preserves redirect parameter when switching from login to register and back to login', async () => {
    const history = createMemoryHistory({
      initialEntries: ['/invites/invite-tok-77'],
    });
    const router = createRouter({ routeTree, history });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await screen.findByRole('heading', { name: '登录故桌' });
    fireEvent.click(screen.getByRole('link', { name: '去注册' }));
    await screen.findByRole('heading', { name: '注册故桌' });
    fireEvent.click(screen.getByRole('link', { name: '去登录' }));
    await screen.findByRole('heading', { name: '登录故桌' });

    fireEvent.change(screen.getByPlaceholderText('请输入用户名'), {
      target: { value: 'existing_user' },
    });
    fireEvent.change(screen.getByPlaceholderText('请输入密码'), {
      target: { value: 'Password123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));

    await screen.findByRole('heading', { name: '跑团空间邀请' });
    expect(router.state.location.pathname).toBe('/invites/invite-tok-77');
  });
});
