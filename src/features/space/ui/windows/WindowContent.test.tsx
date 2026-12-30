/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WindowContent } from './WindowContent';

const navigate = vi.hoisted(() => vi.fn());
const updateMemberRoleMutate = vi.hoisted(() => vi.fn());
const revokeInviteMutate = vi.hoisted(() => vi.fn());
const createRoomMutate = vi.hoisted(() => vi.fn());
const addRoomMaskMutate = vi.hoisted(() => vi.fn());
const removeRoomMaskMutate = vi.hoisted(() => vi.fn());
const grantRoomMaskMutate = vi.hoisted(() => vi.fn());
const revokeRoomMaskMutate = vi.hoisted(() => vi.fn());
const setActiveCharacterMutate = vi.hoisted(() => vi.fn());
const bindRoomMaskCharacterMutate = vi.hoisted(() => vi.fn());
const unbindRoomMaskCharacterMutate = vi.hoisted(() => vi.fn());

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  Link: ({ children }: { children: unknown }) => children,
}));

vi.mock('@/features/resources', () => ({
  uploadMediaFile: vi.fn(),
  useMediaSource: () => ({ url: undefined, loading: false, failed: false }),
}));

vi.mock('@/lib/realtimeClient', () => ({
  useRoomRealtime: () => ({
    state: {
      characters: [
        {
          roomCharacterId: 'rc-1',
          kind: 'character',
          ruleId: 'coc7',
          schemaVersion: '1',
          revision: '1',
          canPresent: true,
          canAct: true,
          presentation: { name: '林夏·调查员', avatar: '' },
          data: {},
        },
        {
          roomCharacterId: 'rc-2',
          kind: 'character',
          ruleId: 'coc7',
          schemaVersion: '1',
          revision: '1',
          canPresent: true,
          canAct: true,
          presentation: { name: '林夏·伪装', avatar: '' },
          data: {},
        },
        {
          roomCharacterId: 'rc-unbound',
          kind: 'character',
          ruleId: 'coc7',
          schemaVersion: '1',
          revision: '1',
          canPresent: true,
          canAct: true,
          presentation: { name: '散落旧卡', avatar: '' },
          data: {},
        },
        {
          roomCharacterId: 'rc-dicemaid-hidden',
          kind: 'dicemaid',
          ruleId: 'coc7',
          schemaVersion: '1',
          revision: '1',
          canPresent: false,
          canAct: false,
          presentation: { name: '月无·隐藏骰娘卡', avatar: '' },
          data: { copywriting: {} },
        },
      ],
    },
  }),
}));

vi.mock('@/api', () => ({
  getCharactersQueryKey: () => ['chars'],
  getListClueFoldersQueryKey: (id: string) => ['clueFolders', id],
  getListInvitesQueryKey: (id: string) => ['invites', id],
  getListMasksQueryKey: () => ['masks'],
  getListRoomStatesQueryKey: (id: string) => ['roomStates', id],
  getListSpaceCluesQueryKey: (id: string) => ['spaceClues', id],
  getRoomCharactersQueryKey: (id: string) => ['roomChars', id],
  getRoomMasksQueryKey: (id: string) => ['roomMasks', id],
  getRoomMembersQueryKey: (id: string) => ['roomMembers', id],
  getRoomsQueryKey: (id: string) => ['rooms', id],
  getSpaceMembersQueryKey: (id: string) => ['spaceMembers', id],
  getSpacesQueryKey: () => ['spaces'],
  useMe: () => ({
    data: { status: 200, data: { userId: 'u-kp', username: 'keeper', name: '守密人' } },
  }),
  useSpaceMembers: () => ({
    data: {
      status: 200,
      data: [
        { userId: 'u-kp', name: '守密人', isOwner: true, role: 'owner', joined: true },
        { userId: 'u-pl', name: '林夏', isOwner: false, role: 'member', joined: true },
        { userId: 'u-ob', name: '观战客', isOwner: false, role: 'observer', joined: true },
      ],
    },
  }),
  useRoomMembers: () => ({
    data: { status: 200, data: [] },
  }),
  useListInvites: () => ({
    data: {
      status: 200,
      data: [
        {
          inviteId: 'inv-1',
          createdBy: 'u-kp',
          defaultRole: 'observer',
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
        },
      ],
    },
  }),
  useListMasks: () => ({
    data: {
      status: 200,
      data: [
        {
          maskId: 'm-1',
          name: '林夏面具',
          kind: 'role',
          isOwner: true,
          revision: '1',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [],
          characters: [],
        },
        {
          maskId: 'm-pull',
          name: '旅店老板',
          kind: 'role',
          isOwner: true,
          revision: '1',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [],
          characters: [
            {
              characterId: 'c-1',
              kind: 'character',
              name: '老板数据卡',
              ruleId: 'coc7',
              isDefault: true,
            },
          ],
        },
        {
          maskId: 'm-bot',
          name: '月无骰娘',
          kind: 'role',
          isOwner: true,
          revision: '1',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [],
          characters: [],
        },
      ],
    },
  }),
  useRoomMasks: () => ({
    data: {
      status: 200,
      data: [
        {
          maskId: 'm-1',
          name: '林夏面具',
          kind: 'role',
          isOwner: true,
          canUse: true,
          grantedUserIds: [],
          activeRoomCharacterId: 'rc-1',
          revision: '1',
          createdAt: '2026-01-01T00:00:00Z',
          avatars: [],
          characters: [
            {
              roomCharacterId: 'rc-1',
              kind: 'character',
              name: '林夏·调查员',
              ruleId: 'coc7',
              revision: '1',
              isActive: true,
              canAct: true,
            },
            {
              roomCharacterId: 'rc-2',
              kind: 'character',
              name: '林夏·伪装',
              ruleId: 'coc7',
              revision: '1',
              isActive: false,
              canAct: true,
            },
          ],
        },
      ],
    },
  }),
  useCreateRoom: () => ({ mutateAsync: createRoomMutate, isPending: false }),
  useUpdateRoom: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteRoom: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAddRoomMember: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRemoveRoomMember: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useInvite: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRevokeInvite: () => ({ mutateAsync: revokeInviteMutate, isPending: false }),
  useUpdateSpaceMemberRole: () => ({ mutateAsync: updateMemberRoleMutate, isPending: false }),
  useRemoveSpaceMember: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCharacters: () => ({ data: { status: 200, data: [] } }),
  useImportCharacter: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRemoveRoomCharacter: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateRoomCharacterPresentation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAddRoomMask: () => ({ mutateAsync: addRoomMaskMutate, isPending: false }),
  useRemoveRoomMask: () => ({ mutateAsync: removeRoomMaskMutate, isPending: false }),
  useGrantRoomMask: () => ({ mutateAsync: grantRoomMaskMutate, isPending: false }),
  useRevokeRoomMask: () => ({ mutateAsync: revokeRoomMaskMutate, isPending: false }),
  useSetRoomMaskActiveCharacter: () => ({
    mutateAsync: setActiveCharacterMutate,
    isPending: false,
  }),
  useBindRoomMaskCharacter: () => ({
    mutateAsync: bindRoomMaskCharacterMutate,
    isPending: false,
  }),
  useUnbindRoomMaskCharacter: () => ({
    mutateAsync: unbindRoomMaskCharacterMutate,
    isPending: false,
  }),
  useListSpaceClues: () => ({ data: { status: 200, data: [] } }),
  useListClueFolders: () => ({ data: { status: 200, data: [] } }),
  useCreateSpaceClue: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateSpaceClue: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteSpaceClue: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePublishSpaceClue: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateClueFolder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateClueFolder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteClueFolder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateSavedClue: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateSavedClue: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteSavedClue: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useListRoomStates: () => ({ data: { status: 200, data: [] } }),
  usePutRoomState: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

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
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WindowContent', () => {
  it('renders MembersWindow with KP controls, role badges, private lock, unread badge, and invites', async () => {
    const onJoinRoom = vi.fn(async () => {});
    updateMemberRoleMutate.mockResolvedValue({
      status: 200,
      data: { userId: 'u-pl', name: '林夏', isOwner: false, role: 'observer', joined: true },
    });
    revokeInviteMutate.mockResolvedValue({ status: 200, data: { ok: true } });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <WindowContent
          kind="members"
          spaceId="space-1"
          space={{
            spaceId: 'space-1',
            name: '阿卡姆迷案',
            description: '雨夜调查',
            ownerId: 'u-kp',
            firstRoomId: 'room-1',
            pluginId: 'coc7',
            pluginVersion: '0.1.0',
            allowCustomBotMask: false,
            frozen: false,
            archived: false,
            myRole: 'owner',
          }}
          rooms={[
            {
              roomId: 'room-1',
              spaceId: 'space-1',
              name: '主剧场',
              description: '',
              visibility: 'space',
              unreadCount: 3,
              orderRevision: '1',
              joined: false,
            },
            {
              roomId: 'room-2',
              spaceId: 'space-1',
              name: '密室密谈',
              description: '',
              visibility: 'private',
              unreadCount: 0,
              orderRevision: '1',
              joined: true,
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
    expect(screen.getByText('密室密谈')).toBeDefined();
    expect(screen.getByText('私密')).toBeDefined();
    expect(screen.getByLabelText('3 条未读')).toBeDefined();
    expect(screen.getByText('邀请成员加入空间')).toBeDefined();
    expect(screen.getAllByText('守密人').length).toBeGreaterThan(0);
    expect(screen.getAllByText('玩家').length).toBeGreaterThan(0);
    expect(screen.getAllByText('观战').length).toBeGreaterThan(0);
    expect(screen.getByText('当前有效邀请（1）')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: '加入' }));
    expect(onJoinRoom).toHaveBeenCalledWith('room-1');

    fireEvent.click(screen.getByRole('button', { name: '设为观战' }));
    await waitFor(() => {
      expect(updateMemberRoleMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        userId: 'u-pl',
        data: { role: 'observer' },
      });
    });

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(revokeInviteMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认撤销' }));
    await waitFor(() => {
      expect(revokeInviteMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        inviteId: 'inv-1',
      });
    });
  });

  it('renders mask-first CharactersWindow with pull-in mask, active card switching, grants, and unbound cards binding', async () => {
    const onOpenRuleWindow = vi.fn();
    addRoomMaskMutate.mockResolvedValue({ status: 200, data: { maskId: 'm-pull' } });
    setActiveCharacterMutate.mockResolvedValue({ status: 200, data: { maskId: 'm-1' } });
    grantRoomMaskMutate.mockResolvedValue({ status: 200, data: { ok: true } });
    bindRoomMaskCharacterMutate.mockResolvedValue({ status: 200, data: { maskId: 'm-1' } });
    unbindRoomMaskCharacterMutate.mockResolvedValue({ status: 200, data: { ok: true } });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <WindowContent
          kind="characters"
          spaceId="space-1"
          space={{
            spaceId: 'space-1',
            name: '阿卡姆迷案',
            description: '雨夜调查',
            ownerId: 'u-kp',
            firstRoomId: 'room-1',
            pluginId: 'coc7',
            pluginVersion: '0.1.0',
            botMaskId: 'm-bot',
            allowCustomBotMask: true,
            frozen: false,
            archived: false,
            myRole: 'owner',
          }}
          rooms={[
            {
              roomId: 'room-1',
              spaceId: 'space-1',
              name: '主剧场',
              description: '',
              visibility: 'space',
              unreadCount: 0,
              orderRevision: '1',
              joined: true,
            },
          ]}
          activeRoomId="room-1"
          onSelectRoom={() => {}}
          onJoinRoom={async () => {}}
          onLeaveRoom={async () => {}}
          onRoomsChanged={async () => {}}
          onOpenRuleWindow={onOpenRuleWindow}
        />
      </QueryClientProvider>,
    );

    // Space Dice Maid read-only info strip is shown and dicemaid cards are excluded from investigator list
    expect(screen.getByText('当前空间骰娘')).toBeDefined();
    expect(screen.getByText('月无骰娘')).toBeDefined();
    expect(screen.getByText('允许角色专属骰娘')).toBeDefined();
    expect(screen.queryByText('月无·隐藏骰娘卡')).toBeNull();

    // Mask card & bound cards are displayed
    expect(screen.getAllByText('林夏面具').length).toBeGreaterThan(0);
    expect(screen.getByText('林夏·调查员')).toBeDefined();
    expect(screen.getByText('当前使用')).toBeDefined();
    expect(screen.getByText('林夏·伪装')).toBeDefined();

    // Open rule window for active card
    const sheetButtons = screen.getAllByRole('button', { name: '角色卡' });
    fireEvent.click(sheetButtons[0]!);
    expect(onOpenRuleWindow).toHaveBeenCalledWith('rc-1');

    // Switch active card to rc-2
    fireEvent.click(screen.getByRole('button', { name: '切为当前卡' }));
    await waitFor(() => {
      expect(setActiveCharacterMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        maskId: 'm-1',
        data: { roomCharacterId: 'rc-2' },
      });
    });

    // Pull in a new mask with importMatchingCharacters checked by default
    fireEvent.click(screen.getByRole('button', { name: '拉入面具' }));
    fireEvent.click(screen.getByRole('button', { name: '确认拉入' }));
    await waitFor(() => {
      expect(addRoomMaskMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        data: { maskId: 'm-pull', importMatchingCharacters: true },
      });
    });

    // Toggle member grant checkbox
    fireEvent.click(screen.getByRole('button', { name: '授权成员 · 0' }));
    fireEvent.click(screen.getByLabelText('授权 林夏 使用 林夏面具'));
    await waitFor(() => {
      expect(grantRoomMaskMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        maskId: 'm-1',
        userId: 'u-pl',
      });
    });

    // Unbound room character section & bind to mask
    expect(screen.getByText('未挂面具的房间角色卡（1）')).toBeDefined();
    expect(screen.getByText('散落旧卡')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '挂到面具' }));
    await waitFor(() => {
      expect(bindRoomMaskCharacterMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        maskId: 'm-1',
        data: { roomCharacterId: 'rc-unbound', setActive: false },
      });
    });

    // Unbind card from mask requires ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: '解绑角色卡 林夏·伪装' }));
    expect(unbindRoomMaskCharacterMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认解绑' }));
    await waitFor(() => {
      expect(unbindRoomMaskCharacterMutate).toHaveBeenCalledWith({
        roomId: 'room-1',
        maskId: 'm-1',
        roomCharacterId: 'rc-2',
      });
    });
  });

  it('routes clues, initiative, and map window kinds to their respective tabletop windows', () => {
    const qc = new QueryClient();
    const space = {
      spaceId: 'space-1',
      name: '阿卡姆迷案',
      description: '雨夜调查',
      ownerId: 'u-kp',
      firstRoomId: 'room-1',
      pluginId: 'coc7',
      pluginVersion: '0.1.0',
      allowCustomBotMask: false,
      frozen: false,
      archived: false,
      myRole: 'owner',
    };
    const rooms = [
      {
        roomId: 'room-1',
        spaceId: 'space-1',
        name: '主剧场',
        description: '',
        visibility: 'space' as const,
        unreadCount: 0,
        orderRevision: '1',
        joined: true,
      },
    ];

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <WindowContent
          kind="clues"
          spaceId="space-1"
          space={space}
          rooms={rooms}
          activeRoomId="room-1"
          onSelectRoom={() => {}}
          onJoinRoom={async () => {}}
          onLeaveRoom={async () => {}}
          onRoomsChanged={async () => {}}
          onOpenRuleWindow={() => {}}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('tab', { name: /空间线索/ })).toBeDefined();
    expect(screen.getByRole('tab', { name: /我的线索夹/ })).toBeDefined();

    rerender(
      <QueryClientProvider client={qc}>
        <WindowContent
          kind="initiative"
          spaceId="space-1"
          space={space}
          rooms={rooms}
          activeRoomId="room-1"
          onSelectRoom={() => {}}
          onJoinRoom={async () => {}}
          onLeaveRoom={async () => {}}
          onRoomsChanged={async () => {}}
          onOpenRuleWindow={() => {}}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText('第 1 轮')).toBeDefined();
    expect(screen.getByRole('button', { name: '下一位行动' })).toBeDefined();

    rerender(
      <QueryClientProvider client={qc}>
        <WindowContent
          kind="map"
          spaceId="space-1"
          space={space}
          rooms={rooms}
          activeRoomId="room-1"
          onSelectRoom={() => {}}
          onJoinRoom={async () => {}}
          onLeaveRoom={async () => {}}
          onRoomsChanged={async () => {}}
          onOpenRuleWindow={() => {}}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('grid', { name: '格子地图' })).toBeDefined();
  });
});
