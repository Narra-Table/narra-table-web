/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/apiClient';
import { CreateSpaceDialog } from './CreateSpaceDialog';

const api = vi.hoisted(() => ({
  createSpace: vi.fn(),
  useCapabilities: vi.fn(),
}));
const navigate = vi.hoisted(() => vi.fn());

vi.mock('@/api', () => ({ ...api, getSpacesQueryKey: () => ['/api/v2/spaces'] }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

beforeEach(() => {
  vi.resetAllMocks();
  api.useCapabilities.mockReturnValue({
    data: {
      status: 200,
      data: {
        plugins: [{ pluginId: 'coc7', implementationVersion: '0.1.0' }],
      },
    },
  });
  api.createSpace.mockResolvedValue({
    status: 200,
    data: { spaceId: 'space-1', firstRoomId: 'room-1' },
  });
});

afterEach(cleanup);

describe('CreateSpaceDialog v2 atomic creation', () => {
  it('creates space atomically with selected rule plugin and navigates into it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={client}>
        <CreateSpaceDialog onClose={onClose} />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText('空间名称'), { target: { value: '新空间' } });
    fireEvent.click(screen.getByRole('button', { name: '创建并进入' }));

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({
        to: '/spaces/$spaceId',
        params: { spaceId: 'space-1' },
      }),
    );
    expect(api.createSpace).toHaveBeenCalledWith({ name: '新空间', pluginId: 'coc7' });
    expect(invalidate).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('displays server error when creation fails and preserves form for retry', async () => {
    api.createSpace.mockRejectedValueOnce(new ApiError('rule_unavailable', 422));
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <CreateSpaceDialog onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText('空间名称'), { target: { value: '异常空间' } });
    fireEvent.click(screen.getByRole('button', { name: '创建并进入' }));

    await screen.findByText('rule_unavailable');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps keyboard focus in the dialog and restores it on close', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const client = new QueryClient();
    const view = render(
      <QueryClientProvider client={client}>
        <CreateSpaceDialog onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    const first = screen.getByRole('button', { name: '关闭' });
    const last = screen.getByRole('button', { name: '创建并进入' });

    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    view.unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
