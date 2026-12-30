/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Member, Room } from '@/api/model';
import { RoomSettingsDialog } from './RoomSettingsDialog';

const updateRoomMutate = vi.hoisted(() => vi.fn());
const deleteRoomMutate = vi.hoisted(() => vi.fn());
const addRoomMemberMutate = vi.hoisted(() => vi.fn());
const removeRoomMemberMutate = vi.hoisted(() => vi.fn());

vi.mock('@/features/resources', () => ({
  uploadMediaFile: vi.fn(),
  useMediaSource: () => ({ url: undefined, loading: false, failed: false }),
}));

vi.mock('@/api', () => ({
  getRoomsQueryKey: (spaceId: string) => ['rooms', spaceId],
  getRoomMembersQueryKey: (roomId: string) => ['roomMembers', roomId],
  useRoomMembers: () => ({
    data: {
      status: 200,
      data: [
        { userId: 'u-kp', name: '守密人', isOwner: true, role: 'owner', joined: true },
        { userId: 'u-pl1', name: '林夏', isOwner: false, role: 'member', joined: true },
      ],
    },
  }),
  useUpdateRoom: () => ({ mutateAsync: updateRoomMutate, isPending: false }),
  useDeleteRoom: () => ({ mutateAsync: deleteRoomMutate, isPending: false }),
  useAddRoomMember: () => ({ mutateAsync: addRoomMemberMutate, isPending: false }),
  useRemoveRoomMember: () => ({ mutateAsync: removeRoomMemberMutate, isPending: false }),
}));

const sampleRoom: Room = {
  roomId: 'room-2',
  spaceId: 'space-1',
  name: '密室',
  description: '地下室审讯间',
  visibility: 'private',
  unreadCount: 0,
  orderRevision: '1',
  joined: true,
};

const spaceMembers: Member[] = [
  { userId: 'u-kp', name: '守密人', isOwner: true, role: 'owner', joined: true },
  { userId: 'u-pl1', name: '林夏', isOwner: false, role: 'member', joined: true },
  { userId: 'u-ob1', name: '观战乙', isOwner: false, role: 'observer', joined: true },
];

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(cleanup);

describe('RoomSettingsDialog', () => {
  it('requires ConfirmDialog before removing room members or deleting the room', async () => {
    removeRoomMemberMutate.mockResolvedValue({ status: 200, data: { ok: true } });
    deleteRoomMutate.mockResolvedValue({ status: 200, data: { ok: true } });

    const onClose = vi.fn();
    const onRoomsChanged = vi.fn().mockResolvedValue(undefined);
    const onRoomDeleted = vi.fn();
    const qc = new QueryClient();

    render(
      <QueryClientProvider client={qc}>
        <RoomSettingsDialog
          spaceId="space-1"
          room={sampleRoom}
          isFirstRoom={false}
          spaceMembers={spaceMembers}
          onClose={onClose}
          onRoomsChanged={onRoomsChanged}
          onRoomDeleted={onRoomDeleted}
        />
      </QueryClientProvider>,
    );

    // Unified Chinese role wording in addable select and member list
    expect(screen.getByText('观战乙 · 观战')).toBeDefined();
    expect(screen.getByText('玩家')).toBeDefined();

    // Remove member opens ConfirmDialog; cancel aborts, confirm executes
    fireEvent.click(screen.getByRole('button', { name: '移出 林夏' }));
    expect(removeRoomMemberMutate).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '移出房间成员' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(removeRoomMemberMutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '移出 林夏' }));
    fireEvent.click(screen.getByRole('button', { name: '确认移出' }));
    await waitFor(() => {
      expect(removeRoomMemberMutate).toHaveBeenCalledWith({
        roomId: 'room-2',
        userId: 'u-pl1',
      });
    });

    // Delete room opens ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: '删除房间' }));
    expect(deleteRoomMutate).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '删除房间' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(deleteRoomMutate).toHaveBeenCalledWith({ roomId: 'room-2' });
      expect(onRoomDeleted).toHaveBeenCalledWith('room-2');
      expect(onClose).toHaveBeenCalledOnce();
    });
  });
});
