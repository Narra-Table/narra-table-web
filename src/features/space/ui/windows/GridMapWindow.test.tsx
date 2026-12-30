/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Room, RoomState } from '@/api/model';
import { ApiError } from '@/lib/apiClient';
import { GridMapWindow } from './GridMapWindow';

const putRoomStateMutate = vi.hoisted(() => vi.fn());
let mockRoomStates: RoomState[] = [];

vi.mock('@/features/resources', () => ({
  uploadMediaFile: vi.fn(async () => ({ assetId: 'asset-map-1' })),
  useMediaSource: (source?: { kind: string; assetId?: string; url?: string }) => ({
    url: source ? 'blob:map-bg' : undefined,
    loading: false,
    failed: false,
  }),
}));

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
  mockRoomStates = [
    {
      roomId: 'room-1',
      namespace: 'tabletop',
      key: 'grid_map',
      revision: '3',
      updatedAt: '2026-01-01T00:00:00Z',
      updatedBy: 'u-kp',
      data: {
        rows: 4,
        cols: 4,
        imageMedia: { kind: 'asset', assetId: 'asset-bg-0' },
        tokens: [{ id: 'tok-1', label: '林夏', maskId: 'm-1', row: 0, col: 0 }],
      },
    },
  ];
});

afterEach(cleanup);

describe('GridMapWindow', () => {
  it('renders grid map with tokens, places tray mask, moves token by click with auto-deselect, and supports KP destructive controls', async () => {
    putRoomStateMutate.mockResolvedValue({ status: 200, data: mockRoomStates[0] });
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <GridMapWindow room={sampleRoom} isOwner onJoinRoom={async () => {}} />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('grid', { name: '格子地图' })).toBeDefined();
    expect(screen.getByTestId('grid-col-ruler').textContent).toBe('ABCD');
    expect(screen.getByTestId('grid-row-ruler').textContent).toBe('1234');
    const bgImg = screen.getByAltText('地图底图');
    expect(bgImg.className).toContain('object-contain');
    expect(screen.getAllByRole('gridcell').length).toBe(16);
    expect(screen.getByRole('button', { name: '清空棋子' })).toBeDefined();
    expect(screen.getByRole('button', { name: '重置地图' })).toBeDefined();

    // Open collapsible map settings drawer
    fireEvent.click(screen.getByRole('button', { name: '地图设置 · 4×4 · 底图' }));
    expect(screen.getByRole('button', { name: '更换底图' })).toBeDefined();

    // Open collapsible token tray drawer and place 陈医生 onto cell 2-3 (row 1, col 2)
    fireEvent.click(screen.getByRole('button', { name: '棋子托盘 · 1' }));
    fireEvent.click(screen.getByRole('button', { name: /陈医生/ }));
    fireEvent.click(screen.getByRole('gridcell', { name: '格子 2-3' }));

    await waitFor(() => {
      const lastCall = putRoomStateMutate.mock.calls.at(-1)?.[0];
      expect(lastCall.namespace).toBe('tabletop');
      expect(lastCall.stateKey).toBe('grid_map');
      expect(lastCall.data.expectedRevision).toBe('3');
      expect(lastCall.data.data.tokens).toHaveLength(2);
      expect(lastCall.data.data.tokens[1]).toMatchObject({
        label: '陈医生',
        maskId: 'm-2',
        row: 1,
        col: 2,
      });
    });

    // Select existing token 林夏 at 1-1 and click 3-4 (row 2, col 3) to move it
    const cell11 = screen.getByRole('gridcell', { name: '格子 1-1' });
    fireEvent.click(cell11.querySelector('[data-token-label="林夏"]')!);
    expect(screen.getByRole('button', { name: '移回托盘 林夏' })).toBeDefined();
    fireEvent.click(screen.getByRole('gridcell', { name: '格子 3-4' }));

    await waitFor(() => {
      const lastCall = putRoomStateMutate.mock.calls.at(-1)?.[0];
      expect(lastCall.data.data.tokens[0]).toMatchObject({
        id: 'tok-1',
        row: 2,
        col: 3,
      });
    });

    // After moving, selection clears automatically so clicking another cell does not move again
    expect(screen.queryByRole('button', { name: '移回托盘 林夏' })).toBeNull();
    const callsAfterMove = putRoomStateMutate.mock.calls.length;
    fireEvent.click(screen.getByRole('gridcell', { name: '格子 4-4' }));
    expect(putRoomStateMutate).toHaveBeenCalledTimes(callsAfterMove);

    // Clear all tokens via ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: '清空棋子' }));
    fireEvent.click(screen.getByRole('button', { name: '确认清空' }));
    await waitFor(() => {
      const lastCall = putRoomStateMutate.mock.calls.at(-1)?.[0];
      expect(lastCall.data.data.tokens).toEqual([]);
    });
  });

  it('hides destructive map management buttons for non-KP players while allowing token placement and movement', async () => {
    putRoomStateMutate.mockResolvedValue({ status: 200, data: mockRoomStates[0] });
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <GridMapWindow room={sampleRoom} isOwner={false} onJoinRoom={async () => {}} />
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('button', { name: '更换底图' })).toBeNull();
    expect(screen.queryByRole('button', { name: '上传底图' })).toBeNull();
    expect(screen.queryByRole('button', { name: '清空棋子' })).toBeNull();
    expect(screen.queryByRole('button', { name: '重置地图' })).toBeNull();

    // PL can still place and move tokens collaboratively
    const cell11 = screen.getByRole('gridcell', { name: '格子 1-1' });
    fireEvent.click(cell11.querySelector('[data-token-label="林夏"]')!);
    fireEvent.click(screen.getByRole('gridcell', { name: '格子 2-2' }));

    await waitFor(() => {
      const lastCall = putRoomStateMutate.mock.calls.at(-1)?.[0];
      expect(lastCall.data.data.tokens[0]).toMatchObject({
        id: 'tok-1',
        row: 1,
        col: 1,
      });
    });
    expect(screen.queryByRole('button', { name: '移回托盘 林夏' })).toBeNull();
  });

  it('handles 409 conflicts and renders read-only view for observers', async () => {
    putRoomStateMutate.mockRejectedValue(new ApiError('Revision conflict', 409));
    const qc = new QueryClient();
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <GridMapWindow room={sampleRoom} isOwner onJoinRoom={async () => {}} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^地图设置/ }));
    fireEvent.click(screen.getByRole('button', { name: '10×10' }));
    await waitFor(() => {
      expect(
        screen.getByText('地图状态已被其他成员更新，已自动刷新最新棋局，请重试。'),
      ).toBeDefined();
    });

    rerender(
      <QueryClientProvider client={qc}>
        <GridMapWindow room={sampleRoom} readOnly isOwner={false} onJoinRoom={async () => {}} />
      </QueryClientProvider>,
    );

    expect(screen.getByText('只读观战')).toBeDefined();
    expect(screen.queryByRole('button', { name: '清空棋子' })).toBeNull();
    // Zoom and grid toggles remain available in read-only mode
    expect(screen.getByRole('button', { name: '125%' })).toBeDefined();
    expect(screen.getByRole('button', { name: '隐藏网格' })).toBeDefined();
  });

  it('switches cell layout to compact 2x2 grid when multiple tokens occupy the same cell', () => {
    mockRoomStates = [
      {
        roomId: 'room-1',
        namespace: 'tabletop',
        key: 'grid_map',
        revision: '4',
        updatedAt: '2026-01-01T00:00:00Z',
        updatedBy: 'u-kp',
        data: {
          rows: 4,
          cols: 4,
          tokens: [
            { id: 'tok-1', label: '林夏', maskId: 'm-1', row: 0, col: 0 },
            { id: 'tok-2', label: '陈医生', maskId: 'm-2', row: 0, col: 0 },
          ],
        },
      },
    ];
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <GridMapWindow room={sampleRoom} isOwner onJoinRoom={async () => {}} />
      </QueryClientProvider>,
    );

    const cell11 = screen.getByRole('gridcell', { name: '格子 1-1' });
    expect(cell11.getAttribute('data-token-layout')).toBe('multi');
    expect(cell11.className).toContain('grid-cols-2');
    expect(cell11.querySelector('[data-token-label="林夏"]')).not.toBeNull();
    expect(cell11.querySelector('[data-token-label="陈医生"]')).not.toBeNull();
  });
});
