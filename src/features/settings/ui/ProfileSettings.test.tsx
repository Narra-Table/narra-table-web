/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileSettings } from './ProfileSettings';

const updateMeMutate = vi.hoisted(() => vi.fn());
const changePasswordMutate = vi.hoisted(() => vi.fn());
const logoutMutate = vi.hoisted(() => vi.fn());

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/features/resources', () => ({
  uploadMediaFile: vi.fn(),
  useMediaSource: () => ({ url: undefined, loading: false, failed: false }),
}));
vi.mock('@/api', () => ({
  getMeQueryKey: () => ['me'],
  useMe: () => ({
    data: {
      userId: 'u-1',
      username: 'investigator',
      name: '社老师',
    },
  }),
  useUpdateMe: () => ({ mutateAsync: updateMeMutate, isPending: false }),
  useChangePassword: () => ({ mutateAsync: changePasswordMutate, isPending: false }),
  useLogout: () => ({ mutate: logoutMutate, isPending: false }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(cleanup);

describe('ProfileSettings', () => {
  it('updates nickname and validates/submits password change without hardcoded avatar.webp', async () => {
    updateMeMutate.mockResolvedValue({
      status: 200,
      data: { userId: 'u-1', username: 'investigator', name: '新昵称' },
    });
    changePasswordMutate.mockResolvedValue({ status: 200, data: { ok: true } });

    const qc = new QueryClient();
    const view = render(
      <QueryClientProvider client={qc}>
        <ProfileSettings />
      </QueryClientProvider>,
    );

    expect(view.container.innerHTML).not.toContain('/avatar.webp');

    const nicknameInput = screen.getByLabelText('昵称');
    fireEvent.change(nicknameInput, { target: { value: '新昵称' } });
    fireEvent.click(screen.getByRole('button', { name: '保存昵称' }));

    await waitFor(() => {
      expect(updateMeMutate).toHaveBeenCalledWith({ data: { name: '新昵称' } });
    });

    // Mismatched confirm password shows error and does not call API
    fireEvent.change(screen.getByLabelText('当前密码'), { target: { value: 'oldpass123' } });
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'newpass1234' } });
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'mismatch123' } });
    fireEvent.click(screen.getByRole('button', { name: '更新密码' }));

    expect(screen.getByRole('alert').textContent).toContain('两次输入的新密码不一致');
    expect(changePasswordMutate).not.toHaveBeenCalled();

    // Matching password submits properly
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'newpass1234' } });
    fireEvent.click(screen.getByRole('button', { name: '更新密码' }));

    await waitFor(() => {
      expect(changePasswordMutate).toHaveBeenCalledWith({
        data: {
          oldPassword: 'oldpass123',
          newPassword: 'newpass1234',
          revokeOtherSessions: false,
        },
      });
    });

    // Logout requires confirmation via ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: '登出' }));
    expect(logoutMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认登出' }));
    expect(logoutMutate).toHaveBeenCalledOnce();
  });
});
