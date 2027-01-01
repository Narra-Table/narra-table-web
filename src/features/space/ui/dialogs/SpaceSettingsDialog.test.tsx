/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Character, Space } from '@/api/model';
import { SpaceSettingsDialog } from './SpaceSettingsDialog';

const navigate = vi.hoisted(() => vi.fn());
const updateSpaceMutate = vi.hoisted(() => vi.fn());
const archiveSpaceMutate = vi.hoisted(() => vi.fn());
const unveilSpaceMutate = vi.hoisted(() => vi.fn());
const transferSpaceMutate = vi.hoisted(() => vi.fn());
const deleteSpaceMutate = vi.hoisted(() => vi.fn());
const removeSpaceMemberMutate = vi.hoisted(() => vi.fn());
const bindMaskCharacterMutate = vi.hoisted(() => vi.fn());
const createCharacterMock = vi.hoisted(() => vi.fn());
const updateCharacterMock = vi.hoisted(() => vi.fn());
const runRoomQueryMock = vi.hoisted(() => vi.fn());
const submitInvocationMutate = vi.hoisted(() => vi.fn());

const existingDicemaidCard: Character = {
  characterId: 'char-dm-1',
  kind: 'dicemaid',
  ruleId: 'coc7',
  schemaVersion: '1',
  revision: '2',
  presentation: { name: '月无 · coc7 骰娘文案', avatar: '' },
  data: {
    description: '温柔但腹黑的骰娘',
    copywriting: {
      'check.critical': ['::2::#高兴# 大成功！'],
    },
  },
};

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@/features/resources', () => ({
  uploadMediaFile: vi.fn(),
  useMediaSource: () => ({ url: undefined, loading: false, failed: false }),
}));
vi.mock('@/api', () => ({
  getSpaceQueryKey: (id: string) => ['space', id],
  getSpacesQueryKey: () => ['spaces'],
  getRoomsQueryKey: (id: string) => ['rooms', id],
  getSpaceMembersQueryKey: (id: string) => ['spaceMembers', id],
  getCharactersQueryKey: () => ['characters'],
  getListMasksQueryKey: () => ['masks'],
  useCapabilities: () => ({
    data: {
      status: 200,
      data: {
        plugins: [
          {
            pluginId: 'coc7',
            implementationVersion: '0.1.0',
            copywritingKeys: [
              {
                key: 'check.critical',
                label: '大成功',
                defaultLines: ['#高兴# 奇迹发生了！'],
              },
            ],
          },
          {
            pluginId: 'dnd5e',
            implementationVersion: '0.2.0',
            copywritingKeys: [
              {
                key: 'roll.nat20',
                label: '自然 20',
                defaultLines: ['#高兴# 暴击命中！'],
              },
            ],
          },
        ],
      },
    },
  }),
  useSpaceMembers: () => ({
    data: {
      status: 200,
      data: [
        { userId: 'u-kp', name: '守密人', isOwner: true, role: 'owner', joined: true },
        { userId: 'u-pl', name: '调查员甲', isOwner: false, role: 'member', joined: true },
      ],
    },
  }),
  useUpdateSpace: () => ({ mutateAsync: updateSpaceMutate, isPending: false }),
  useArchiveSpace: () => ({ mutateAsync: archiveSpaceMutate, isPending: false }),
  useUnveilSpace: () => ({ mutateAsync: unveilSpaceMutate, isPending: false }),
  useTransferSpace: () => ({ mutateAsync: transferSpaceMutate, isPending: false }),
  useDeleteSpace: () => ({ mutateAsync: deleteSpaceMutate, isPending: false }),
  useRemoveSpaceMember: () => ({ mutateAsync: removeSpaceMemberMutate, isPending: false }),
  useBindMaskCharacter: () => ({ mutateAsync: bindMaskCharacterMutate, isPending: false }),
  useCharacters: () => ({
    data: {
      status: 200,
      data: [existingDicemaidCard],
    },
  }),
  createCharacter: (...args: unknown[]) => createCharacterMock(...args),
  updateCharacter: (...args: unknown[]) => updateCharacterMock(...args),
  characters: vi.fn(),
  useListMasks: () => ({
    data: {
      status: 200,
      data: [
        {
          maskId: 'mask-kp-bot',
          name: '月无',
          kind: 'role',
          isOwner: true,
          revision: '1',
          createdAt: '2026-06-01T00:00:00Z',
          avatars: [
            {
              avatarId: 'a1',
              label: '常态',
              source: { kind: 'external', url: 'https://example.com/1.png' },
            },
            {
              avatarId: 'a2',
              label: '高兴',
              source: { kind: 'external', url: 'https://example.com/2.png' },
            },
            {
              avatarId: 'a3',
              label: '嘲笑',
              source: { kind: 'external', url: 'https://example.com/3.png' },
            },
          ],
          characters: [
            {
              characterId: 'char-dm-1',
              kind: 'dicemaid',
              name: '月无 · coc7 骰娘文案',
              ruleId: 'coc7',
              isDefault: true,
            },
          ],
        },
        {
          maskId: 'mask-kp-blank',
          name: '空白面具',
          kind: 'role',
          isOwner: true,
          revision: '1',
          createdAt: '2026-06-02T00:00:00Z',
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
          maskId: 'mask-room-npc',
          name: '守秘猫猫',
          kind: 'role',
          isOwner: false,
          canUse: true,
          revision: '1',
          createdAt: '2026-06-01T00:00:00Z',
          avatars: [
            {
              avatarId: 'a4',
              label: '常态',
              source: { kind: 'external', url: 'https://example.com/4.png' },
            },
          ],
          characters: [],
        },
      ],
    },
  }),
  runRoomQuery: (...args: unknown[]) => runRoomQueryMock(...args),
  useSubmitInvocation: () => ({ mutateAsync: submitInvocationMutate, isPending: false }),
}));

const sampleSpace: Space = {
  spaceId: 'space-1',
  name: '阿卡姆雨夜',
  description: '经典 CoC7 模组',
  ownerId: 'u-kp',
  firstRoomId: 'room-1',
  pluginId: 'coc7',
  pluginVersion: '0.1.0',
  allowCustomBotMask: false,
  frozen: false,
  archived: false,
  myRole: 'owner',
};

beforeEach(() => {
  vi.clearAllMocks();
  bindMaskCharacterMutate.mockResolvedValue({ status: 200, data: { ok: true } });
  createCharacterMock.mockResolvedValue({
    status: 200,
    data: {
      ...existingDicemaidCard,
      characterId: 'char-dm-new',
      ruleId: 'dnd5e',
      presentation: { name: '空白面具 · dnd5e 骰娘文案', avatar: '' },
    },
  });
  updateCharacterMock.mockResolvedValue({ status: 200, data: existingDicemaidCard });
});

afterEach(cleanup);

describe('SpaceSettingsDialog', () => {
  it('allows KP to update info, archive (with or without unveil), transfer KP, and dissolve space', async () => {
    updateSpaceMutate.mockResolvedValue({ status: 200, data: sampleSpace });
    archiveSpaceMutate.mockResolvedValue({ status: 200, data: { ...sampleSpace, archived: true } });
    transferSpaceMutate.mockResolvedValue({
      status: 200,
      data: { ...sampleSpace, ownerId: 'u-pl' },
    });
    deleteSpaceMutate.mockResolvedValue({ status: 200, data: { ok: true } });

    const onClose = vi.fn();
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <SpaceSettingsDialog space={sampleSpace} currentUserId="u-kp" onClose={onClose} />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText('空间名称'), { target: { value: '阿卡姆续篇' } });
    fireEvent.click(screen.getByRole('button', { name: '保存基本信息' }));
    await waitFor(() => {
      expect(updateSpaceMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        data: { name: '阿卡姆续篇', description: '经典 CoC7 模组' },
      });
    });

    // Archive only requires confirmation dialog
    fireEvent.click(screen.getByRole('button', { name: '仅归档空间' }));
    expect(archiveSpaceMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认归档' }));
    await waitFor(() => {
      expect(archiveSpaceMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        data: { archived: true },
      });
    });

    // Archive + unveil requires confirmation dialog
    const callsBeforeUnveilClick = archiveSpaceMutate.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: '归档并揭开历史帷幕' }));
    expect(archiveSpaceMutate).toHaveBeenCalledTimes(callsBeforeUnveilClick);
    expect(screen.getByRole('dialog', { name: '归档并揭开历史帷幕' })).toBeDefined();

    // Cancel closes confirmation without submitting
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(archiveSpaceMutate).toHaveBeenCalledTimes(callsBeforeUnveilClick);

    // Re-open and confirm submits { archived: true, unveil: true }
    fireEvent.click(screen.getByRole('button', { name: '归档并揭开历史帷幕' }));
    fireEvent.click(screen.getByRole('button', { name: '确认归档并揭幕' }));
    await waitFor(() => {
      expect(archiveSpaceMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        data: { archived: true, unveil: true },
      });
    });

    // Transfer owner requires confirmation dialog (no single-click transfer)
    fireEvent.click(screen.getByRole('button', { name: '转让守密人' }));
    expect(transferSpaceMutate).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '转让守密人权限' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '确认转让' }));
    await waitFor(() => {
      expect(transferSpaceMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        data: { newOwnerUserId: 'u-pl' },
      });
    });

    fireEvent.click(screen.getByRole('button', { name: '解散空间' }));
    expect(screen.getByRole('dialog', { name: '解散空间' })).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '取消' }));
    fireEvent.change(screen.getByLabelText('确认空间名称'), { target: { value: '阿卡姆雨夜' } });
    fireEvent.click(screen.getByRole('button', { name: '确认永久解散' }));

    await waitFor(() => {
      expect(deleteSpaceMutate).toHaveBeenCalledWith({ spaceId: 'space-1' });
      expect(navigate).toHaveBeenCalledWith({ to: '/' });
    });
  });

  it('allows KP to unveil an archived space with confirmation and shows unveiled badge after unveil', async () => {
    unveilSpaceMutate.mockResolvedValue({
      status: 200,
      data: { ...sampleSpace, archived: true, unveiledAt: '2026-06-15T14:30:00Z' },
    });
    const qc = new QueryClient();
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <SpaceSettingsDialog
          space={{ ...sampleSpace, archived: true }}
          currentUserId="u-kp"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '揭开历史帷幕' }));
    expect(screen.getByRole('dialog', { name: '揭开历史帷幕' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '确认揭开历史帷幕' }));

    await waitFor(() => {
      expect(unveilSpaceMutate).toHaveBeenCalledWith({ spaceId: 'space-1' });
    });

    rerender(
      <QueryClientProvider client={qc}>
        <SpaceSettingsDialog
          space={{ ...sampleSpace, archived: true, unveiledAt: '2026-06-15T14:30:00Z' }}
          currentUserId="u-kp"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText('已揭幕')).toBeDefined();
    expect(screen.getByText(/向全员揭开历史帷幕，重开后新产生的暗骰仍受帷幕保护/)).toBeDefined();
    expect(screen.queryByRole('button', { name: '揭开历史帷幕' })).toBeNull();
  });

  it('shows read-only info and leave space action for non-KP members', async () => {
    removeSpaceMemberMutate.mockResolvedValue({ status: 200, data: { ok: true } });
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <SpaceSettingsDialog
          space={{ ...sampleSpace, myRole: 'member' }}
          currentUserId="u-pl"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('button', { name: '解散空间' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '退出空间' }));
    expect(screen.getByRole('dialog', { name: '退出空间' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '确认退出空间' }));

    await waitFor(() => {
      expect(removeSpaceMemberMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        userId: 'u-pl',
      });
      expect(navigate).toHaveBeenCalledWith({ to: '/' });
    });
  });

  it('binds space Dice Maid mask + allowCustomBotMask generically with zero coc7.getDiceMaid/configureDiceMaid calls and supports quick editing & creation', async () => {
    updateSpaceMutate.mockResolvedValue({
      status: 200,
      data: { ...sampleSpace, botMaskId: 'mask-kp-bot', allowCustomBotMask: true },
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qc}>
        <SpaceSettingsDialog
          space={sampleSpace}
          currentUserId="u-kp"
          activeRoomId="room-1"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    // Zero legacy coc7 plugin query/invocation calls and no hardcoded .setcoc copy
    expect(runRoomQueryMock).not.toHaveBeenCalled();
    expect(submitInvocationMutate).not.toHaveBeenCalled();
    expect(screen.queryByText(/\.setcoc/)).toBeNull();

    // Dropdown shows mask with matching dicemaid card clearly tagged
    const maskSelect = screen.getByRole('combobox', { name: '空间默认骰娘面具' });
    expect(screen.getByText('默认（使用插件名，不绑定面具）')).toBeDefined();
    fireEvent.click(maskSelect);
    expect(screen.getByRole('option', { name: '月无 · 3 差分 · 已配 coc7 骰娘卡' })).toBeDefined();
    expect(screen.getByRole('option', { name: '守秘猫猫 · 1 差分' })).toBeDefined();

    // Select mask with existing coc7 dicemaid card & toggle allowCustomBotMask
    fireEvent.click(screen.getByRole('option', { name: '月无 · 3 差分 · 已配 coc7 骰娘卡' }));
    fireEvent.click(screen.getByLabelText(/允许角色面具使用专属骰娘/));
    fireEvent.click(screen.getByRole('button', { name: '保存骰娘设置' }));

    await waitFor(() => {
      expect(updateSpaceMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        data: { botMaskId: 'mask-kp-bot', allowCustomBotMask: true },
      });
    });

    // Shows bound dicemaid card status and quick edit button
    expect(screen.getByText(/月无 · coc7 骰娘文案/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '编辑骰娘文案卡' }));
    expect(screen.getByRole('dialog', { name: '编辑骰娘文案卡' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await waitFor(() => {
      expect(updateCharacterMock).toHaveBeenCalledWith(
        'char-dm-1',
        expect.objectContaining({
          expectedRevision: '2',
        }),
      );
    });

    // Switch to mask without matching dicemaid card -> offers create & auto-bind
    fireEvent.click(maskSelect);
    fireEvent.click(screen.getByRole('option', { name: '空白面具 · 0 差分' }));
    fireEvent.click(screen.getByRole('button', { name: '为此面具新建本规则骰娘卡' }));
    expect(screen.getByRole('dialog', { name: '新建骰娘文案卡' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '创建骰娘文案卡' }));
    await waitFor(() => {
      expect(createCharacterMock).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'dicemaid',
          ruleId: 'coc7',
        }),
      );
      expect(bindMaskCharacterMutate).toHaveBeenCalledWith({
        maskId: 'mask-kp-blank',
        data: { characterId: 'char-dm-new', isDefault: true },
      });
    });

    expect(runRoomQueryMock).not.toHaveBeenCalled();
    expect(submitInvocationMutate).not.toHaveBeenCalled();
  });

  it('shows read-only Dice Maid summary (mask + allowCustomBotMask) for non-KP members', () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qc}>
        <SpaceSettingsDialog
          space={{
            ...sampleSpace,
            pluginId: 'dnd5e',
            myRole: 'member',
            botMaskId: 'mask-room-npc',
            allowCustomBotMask: true,
          }}
          currentUserId="u-pl"
          activeRoomId="room-1"
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText('骰娘设置')).toBeDefined();
    expect(screen.getByText('守秘猫猫')).toBeDefined();
    expect(screen.getByText(/允许（角色面具可覆盖空间默认骰娘）/)).toBeDefined();
    expect(screen.queryByRole('button', { name: '保存骰娘设置' })).toBeNull();
    expect(runRoomQueryMock).not.toHaveBeenCalled();
  });
});
