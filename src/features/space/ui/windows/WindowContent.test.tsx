/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WindowContent } from './WindowContent';

vi.mock('@/api', () => ({
  useMe: () => ({
    data: { status: 200, data: { userId: 'u-kp', username: 'keeper', name: '守密人' } },
  }),
  useSpaceMembers: () => ({
    data: {
      status: 200,
      data: [{ userId: 'u-kp', name: '守密人', isOwner: true, joined: true }],
    },
  }),
  useRoomMembers: () => ({
    data: { status: 200, data: [] },
  }),
  useCreateRoom: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useInvite: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRevokeInvite: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCharacters: () => ({ data: { status: 200, data: [] } }),
  useImportCharacter: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRemoveRoomCharacter: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WindowContent', () => {
  it('renders the MembersWindow with KP controls and room join actions', () => {
    const onJoinRoom = vi.fn(async () => {});
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <WindowContent
          kind="members"
          spaceId="space-1"
          space={{
            spaceId: 'space-1',
            name: '阿卡姆迷案',
            ownerId: 'u-kp',
            firstRoomId: 'room-1',
            pluginId: 'coc7',
            pluginVersion: '0.1.0',
            frozen: false,
          }}
          rooms={[
            {
              roomId: 'room-1',
              spaceId: 'space-1',
              name: '主剧场',
              joined: false,
            },
          ]}
          activeRoomId="room-1"
          onSelectRoom={() => {}}
          onJoinRoom={onJoinRoom}
          onLeaveRoom={async () => {}}
          onRoomsChanged={async () => {}}
          onOpenRuleWindow={() => {}}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText('主剧场')).toBeDefined();
    expect(screen.getByText('邀请调查员加入空间')).toBeDefined();
    expect(screen.getByText('守密人 KP')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '加入' }));
    expect(onJoinRoom).toHaveBeenCalledWith('room-1');
  });
});
