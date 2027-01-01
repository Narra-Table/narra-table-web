/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Room, RoomState } from '@/api/model';
import { ApiError } from '@/lib/apiClient';
import { InitiativeWindow } from './InitiativeWindow';

const putRoomStateMutate = vi.hoisted(() => vi.fn());
let mockRoomStates: RoomState[] = [];

vi.mock('@/lib/realtimeClient', () => ({
  useRoomRealtime: () => ({
    state: {
      roomStates: mockRoomStates,
    },
  }),
}));

vi.mock('@/api', () => ({
  getListRoomStatesQueryKey: (roomId: string) => ['roomStates', roomId],
  useListRoomStates: () => ({
    data: { status: 200, data: mockRoomStates },
  }),
  useRoomMasks: () => ({
    data: {
      status: 200,
      data: [
        {
          maskId: 'm-1',
          name: '林夏',
          kind: 'role',
          isOwner: true,
          canUse: true,
          revision: '1',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [],
          characters: [],
        },
        {
          maskId: 'm-2',
          name: '陈医生',
          kind: 'role',
          isOwner: false,
          canUse: false,
          revision: '1',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [],
          characters: [],
        },
      ],
    },
  }),
  usePutRoomState: () => ({ mutateAsync: putRoomStateMutate, isPending: false }),
}));

const sampleRoom: Room = {
  roomId: 'room-1',
  spaceId: 'space-1',
  name: '主剧场',
  description: '',
  visibility: 'space',
  unreadCount: 0,
  orderRevision: '1',
  joined: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  mockRoomStates = [
    {
      roomId: 'room-1',
      namespace: 'tabletop',
      key: 'initiative',
      revision: '5',
      updatedAt: '2026-01-01T00:00:00Z',
      updatedBy: 'u-kp',
      data: {
        round: 1,
        activeIndex: 1,
        entries: [
          { id: 'e-1', name: '林夏', value: 75, maskId: 'm-1', note: '持左轮' },
          { id: 'e-2', name: '深潜者', value: 50 },
        ],
      },
    },
  ];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('InitiativeWindow', () => {
  it('renders descending initiative list, advances rounds on wrap-around, imports masks without duplicates, and adds entries', async () => {
    putRoomStateMutate.mockResolvedValue({ status: 200, data: mockRoomStates[0] });
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <InitiativeWindow room={sampleRoom} onJoinRoom={async () => {}} />
      </QueryClientProvider>,
    );

    expect(screen.getByText('第 1 轮')).toBeDefined();
    expect(screen.getByText('当前行动')).toBeDefined();

    // Next turn from index 1 (last entry) wraps to index 0 and increments round to 2
    fireEvent.click(screen.getByRole('button', { name: '下一位行动' }));
    await waitFor(() => {
      expect(putRoomStateMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        namespace: 'tabletop',
        stateKey: 'initiative',
        data: {
          expectedRevision: '5',
          data: {
            round: 2,
            activeIndex: 0,
            entries: [
              { id: 'e-1', name: '林夏', value: 75, maskId: 'm-1', note: '持左轮' },
              { id: 'e-2', name: '深潜者', value: 50 },
            ],
          },
        },
      });
    });

    // Add form starts collapsed when entries already exist; click 添加 to expand
    expect(screen.queryByLabelText('参战者名称')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '添加' }));

    // Import room masks only imports 陈医生 (林夏 already exists via maskId m-1)
    fireEvent.click(screen.getByRole('button', { name: '导入房间面具' }));
    await waitFor(() => {
      const lastCall = putRoomStateMutate.mock.calls.at(-1)?.[0];
      expect(lastCall.data.data.entries.map((e: { name: string }) => e.name)).toEqual([
        '林夏',
        '深潜者',
        '陈医生',
      ]);
    });

    // Add a new high-initiative entry and verify descending sort
    fireEvent.change(screen.getByLabelText('参战者名称'), { target: { value: '星之彩' } });
    fireEvent.change(screen.getByLabelText('先攻数值'), { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: '确认添加' }));
    await waitFor(() => {
      const lastCall = putRoomStateMutate.mock.calls.at(-1)?.[0];
      expect(lastCall.data.data.entries[0].name).toBe('星之彩');
      expect(lastCall.data.data.entries[0].value).toBe(90);
    });

    // Direct click on participant name opens inline edit
    fireEvent.click(screen.getByRole('button', { name: '林夏' }));
    expect(screen.getByLabelText('编辑名称 林夏')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    // Deleting an entry requires ConfirmDialog
    const callsBeforeDelete = putRoomStateMutate.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: '删除 深潜者' }));
    expect(putRoomStateMutate).toHaveBeenCalledTimes(callsBeforeDelete);
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      const lastCall = putRoomStateMutate.mock.calls.at(-1)?.[0];
      expect(lastCall.data.data.entries.map((e: { id: string }) => e.id)).toEqual(['e-1']);
    });
  });

  it('shows conflict notice on HTTP 409 and hides controls when readOnly', async () => {
    putRoomStateMutate.mockRejectedValue(new ApiError('Revision conflict', 409));
    const qc = new QueryClient();
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <InitiativeWindow room={sampleRoom} onJoinRoom={async () => {}} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '提高先攻 深潜者' }));
    await waitFor(() => {
      expect(
        screen.getByText('先攻表已被其他成员更新，已自动刷新最新状态，请重试。'),
      ).toBeDefined();
    });

    rerender(
      <QueryClientProvider client={qc}>
        <InitiativeWindow room={sampleRoom} readOnly onJoinRoom={async () => {}} />
      </QueryClientProvider>,
    );

    expect(screen.getByText('只读')).toBeDefined();
    expect(screen.queryByRole('button', { name: '下一位行动' })).toBeNull();
  });
});
