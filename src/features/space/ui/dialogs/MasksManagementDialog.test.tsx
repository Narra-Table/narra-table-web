/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MasksManagementDialog } from './MasksManagementDialog';

const createMaskMutate = vi.hoisted(() => vi.fn());
const deleteMaskMutate = vi.hoisted(() => vi.fn());
const addMaskAvatarMutate = vi.hoisted(() => vi.fn());
const deleteMaskAvatarMutate = vi.hoisted(() => vi.fn());
const addRoomMaskMutate = vi.hoisted(() => vi.fn());
const removeRoomMaskMutate = vi.hoisted(() => vi.fn());
const grantRoomMaskMutate = vi.hoisted(() => vi.fn());
const revokeRoomMaskMutate = vi.hoisted(() => vi.fn());

vi.mock('@/features/resources', () => ({
  uploadMediaFile: vi.fn(),
  useMediaSource: () => ({ url: undefined, loading: false, failed: false }),
}));

vi.mock('@/api', () => ({
  getListMasksQueryKey: () => ['masks'],
  getRoomCharactersQueryKey: (roomId: string) => ['roomChars', roomId],
  getRoomMasksQueryKey: (roomId: string) => ['roomMasks', roomId],
  useListMasks: () => ({
    data: {
      status: 200,
      data: [
        {
          maskId: 'm-self',
          name: '社老师',
          kind: 'self',
          isOwner: true,
          revision: '1',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [],
        },
        {
          maskId: 'm-npc',
          name: '旅店老板',
          kind: 'role',
          isOwner: true,
          revision: '2',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [
            {
              avatarId: 'av-normal',
              label: '常态',
              source: { kind: 'external', url: 'https://example.com/npc.png' },
            },
          ],
        },
        {
          maskId: 'm-unmounted',
          name: '神秘人',
          kind: 'role',
          isOwner: true,
          revision: '1',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [],
        },
      ],
    },
  }),
  useRoomMasks: () => ({
    data: {
      status: 200,
      data: [
        {
          maskId: 'm-npc',
          name: '旅店老板',
          kind: 'role',
          isOwner: true,
          canUse: true,
          grantedUserIds: ['u-pl2'],
          revision: '2',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [],
        },
      ],
    },
  }),
  useSpaceMembers: () => ({
    data: {
      status: 200,
      data: [
        { userId: 'u-kp', name: '守密人', isOwner: true, role: 'owner', joined: true },
        { userId: 'u-pl1', name: '林夏', isOwner: false, role: 'member', joined: true },
        { userId: 'u-pl2', name: '陈墨', isOwner: false, role: 'member', joined: true },
      ],
    },
  }),
  useCreateMask: () => ({ mutateAsync: createMaskMutate, isPending: false }),
  useUpdateMask: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteMask: () => ({ mutateAsync: deleteMaskMutate, isPending: false }),
  useAddMaskAvatar: () => ({ mutateAsync: addMaskAvatarMutate, isPending: false }),
  useDeleteMaskAvatar: () => ({ mutateAsync: deleteMaskAvatarMutate, isPending: false }),
  useAddRoomMask: () => ({ mutateAsync: addRoomMaskMutate, isPending: false }),
  useRemoveRoomMask: () => ({ mutateAsync: removeRoomMaskMutate, isPending: false }),
  useGrantRoomMask: () => ({ mutateAsync: grantRoomMaskMutate, isPending: false }),
  useRevokeRoomMask: () => ({ mutateAsync: revokeRoomMaskMutate, isPending: false }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(cleanup);

describe('MasksManagementDialog', () => {
  it('creates role mask, adds external expression avatar, mounts to room, and manages grants', async () => {
    createMaskMutate.mockResolvedValue({ status: 201, data: { maskId: 'm-new' } });
    addMaskAvatarMutate.mockResolvedValue({ status: 201, data: { avatarId: 'av-1' } });
    addRoomMaskMutate.mockResolvedValue({ status: 200, data: { ok: true } });
    grantRoomMaskMutate.mockResolvedValue({ status: 200, data: { ok: true } });
    revokeRoomMaskMutate.mockResolvedValue({ status: 200, data: { ok: true } });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MasksManagementDialog
          spaceId="space-1"
          spaceOwnerId="u-kp"
          currentUserId="u-kp"
          rooms={[
            {
              roomId: 'room-1',
              spaceId: 'space-1',
              name: '大厅',
              description: '',
              visibility: 'space',
              unreadCount: 0,
              orderRevision: '1',
              joined: true,
            },
          ]}
          initialRoomId="room-1"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    // Create new role mask
    fireEvent.change(screen.getByLabelText('新角色面具名称'), { target: { value: '酒保' } });
    fireEvent.click(screen.getByRole('button', { name: '创建角色面具' }));
    await waitFor(() => {
      expect(createMaskMutate).toHaveBeenCalledWith({ data: { name: '酒保' } });
    });

    // Switch to Room Masks & Grants tab
    fireEvent.click(screen.getByRole('tab', { name: '房间面具与授权' }));

    // Add unmounted role mask to room (with importMatchingCharacters enabled by default)
    fireEvent.click(screen.getByRole('button', { name: '加入房间' }));
    await waitFor(() => {
      expect(addRoomMaskMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        data: { maskId: 'm-unmounted', importMatchingCharacters: true },
      });
    });

    // Grant room mask usage to 林夏
    fireEvent.click(screen.getByRole('button', { name: '授权使用' }));
    await waitFor(() => {
      expect(grantRoomMaskMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        maskId: 'm-npc',
        userId: 'u-pl1',
      });
    });

    // Revoke grant from 陈墨 and verify granted chip has visible border/surface styling
    const revokeBtn = screen.getByRole('button', { name: '撤销 陈墨 的面具使用权' });
    expect(revokeBtn.parentElement?.className).toContain('border-border-subtle');
    expect(revokeBtn.parentElement?.className).toContain('bg-surface-muted/70');
    fireEvent.click(revokeBtn);
    await waitFor(() => {
      expect(revokeRoomMaskMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        maskId: 'm-npc',
        userId: 'u-pl2',
      });
    });
  });

  it('requires ConfirmDialog for deleting mask, deleting expression avatar, and removing room mask', async () => {
    deleteMaskMutate.mockResolvedValue({ status: 200, data: { ok: true } });
    deleteMaskAvatarMutate.mockResolvedValue({ status: 200, data: { ok: true } });
    removeRoomMaskMutate.mockResolvedValue({ status: 200, data: { ok: true } });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MasksManagementDialog
          spaceId="space-1"
          spaceOwnerId="u-kp"
          currentUserId="u-kp"
          rooms={[
            {
              roomId: 'room-1',
              spaceId: 'space-1',
              name: '大厅',
              description: '',
              visibility: 'space',
              unreadCount: 0,
              orderRevision: '1',
              joined: true,
            },
          ]}
          initialRoomId="room-1"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    // Delete avatar requires ConfirmDialog
    const manageButtons = screen.getAllByRole('button', { name: '管理差分' });
    fireEvent.click(manageButtons[1]!);
    fireEvent.click(screen.getByRole('button', { name: '删除差分 常态' }));
    expect(deleteMaskAvatarMutate).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '删除表情差分' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(deleteMaskAvatarMutate).toHaveBeenCalledWith({
        maskId: 'm-npc',
        avatarId: 'av-normal',
      });
    });

    // Delete mask requires ConfirmDialog (cancel leaves it intact)
    fireEvent.click(screen.getByRole('button', { name: '删除面具 旅店老板' }));
    expect(deleteMaskMutate).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '删除角色面具' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(deleteMaskMutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '删除面具 旅店老板' }));
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(deleteMaskMutate).toHaveBeenCalledWith({ maskId: 'm-npc' });
    });

    // Remove mask from room requires ConfirmDialog
    fireEvent.click(screen.getByRole('tab', { name: '房间面具与授权' }));
    fireEvent.click(screen.getByRole('button', { name: '移出房间' }));
    expect(removeRoomMaskMutate).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '移出房间面具' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '确认移出' }));
    await waitFor(() => {
      expect(removeRoomMaskMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        maskId: 'm-npc',
      });
    });
  });
});
