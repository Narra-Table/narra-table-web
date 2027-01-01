/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { forwardRef, useImperativeHandle } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Character, Mask } from '@/api/model';
import type {
  NarratableDoormakerHostHandle,
  NarratableDoormakerHostProps,
} from '@/components/doormaker';
import { CharactersPage } from './CharactersPage';

const apiMocks = vi.hoisted(() => ({
  useCharacters: vi.fn(),
  useCapabilities: vi.fn(),
  useListMasks: vi.fn(),
  useCreateMask: vi.fn(),
  useUpdateMask: vi.fn(),
  useDeleteMask: vi.fn(),
  useAddMaskAvatar: vi.fn(),
  useDeleteMaskAvatar: vi.fn(),
  useBindMaskCharacter: vi.fn(),
  useUnbindMaskCharacter: vi.fn(),
  createCharacter: vi.fn(),
  updateCharacter: vi.fn(),
  deleteCharacter: vi.fn(),
  characters: vi.fn(),
  pluginWindowAsset: vi.fn(),
}));

const doormakerHostMock = vi.hoisted(() => ({
  latestProps: null as NarratableDoormakerHostProps | null,
  push: vi.fn(),
  renderCount: 0,
}));

const createMaskMutate = vi.hoisted(() => vi.fn());
const updateMaskMutate = vi.hoisted(() => vi.fn());
const deleteMaskMutate = vi.hoisted(() => vi.fn());
const addMaskAvatarMutate = vi.hoisted(() => vi.fn());
const deleteMaskAvatarMutate = vi.hoisted(() => vi.fn());
const bindMaskCharacterMutate = vi.hoisted(() => vi.fn());
const unbindMaskCharacterMutate = vi.hoisted(() => vi.fn());

vi.mock('@/features/resources', () => ({
  uploadMediaFile: vi.fn(),
  useMediaSource: () => ({ url: undefined, loading: false, failed: false }),
}));

vi.mock('@/api', () => ({
  ...apiMocks,
  getCharactersQueryKey: () => ['/api/v2/characters'],
  getListMasksQueryKey: () => ['/api/v2/masks'],
}));

vi.mock('@/components/doormaker', () => ({
  NarratableDoormakerHost: forwardRef<NarratableDoormakerHostHandle, NarratableDoormakerHostProps>(
    function MockNarratableDoormakerHost(props, ref) {
      doormakerHostMock.latestProps = props;
      doormakerHostMock.renderCount += 1;
      useImperativeHandle(
        ref,
        () => ({
          push: doormakerHostMock.push,
        }),
        [],
      );
      return (
        <div data-testid="mock-doormaker-host" data-script-length={props.scriptCode?.length ?? 0}>
          插件角色卡编辑器已挂载
        </div>
      );
    },
  ),
}));

const customRuleCharacter: Character = {
  characterId: 'char-blades-1',
  kind: 'character',
  ruleId: 'blades.v1',
  schemaVersion: '1',
  revision: '4',
  presentation: {
    name: '鸦羽',
    avatar: 'https://example.com/crow.png',
  },
  data: {
    playbook: 'Lurk',
    stress: [1, 0, 1, 0],
    customClock: { progress: 3, segments: 6 },
  },
};

const cocCharacter: Character = {
  characterId: 'char-coc-1',
  kind: 'character',
  ruleId: 'coc7',
  schemaVersion: '1',
  revision: '2',
  presentation: {
    name: '林夏·CoC',
    avatar: '',
  },
  data: {
    basic: { occupation: '记者', era: '1920s' },
    stats: { str: 50, con: 50, siz: 50, dex: 60, app: 60, int: 70, pow: 60, edu: 75, luck: 50 },
    status: { hp: 10, maxHp: 10, mp: 12, maxMp: 12, san: 60, maxSan: 99 },
    skills: { 侦查: 70 },
    cocRule: 0,
  },
};

const dicemaidCharacter: Character = {
  characterId: 'char-dicemaid-1',
  kind: 'dicemaid',
  ruleId: 'dnd5e',
  schemaVersion: '1',
  revision: '1',
  presentation: {
    name: '月无·DND文案',
    avatar: '',
  },
  data: {
    description: '温柔的猫娘骰娘',
    copywriting: {
      'roll.nat20': ['::3::#高兴# 自然二十，势不可挡！'],
    },
  },
};

const mockMasks: Mask[] = [
  {
    maskId: 'mask-self',
    name: '社老师',
    kind: 'self',
    isOwner: true,
    revision: '1',
    createdAt: '2026-01-01T00:00:00Z',
    avatars: [],
    characters: [],
  },
  {
    maskId: 'mask-role-1',
    name: '林夏',
    kind: 'role',
    isOwner: true,
    revision: '3',
    createdAt: '2026-01-02T00:00:00Z',
    defaultAvatarId: 'av-1',
    avatars: [
      {
        avatarId: 'av-1',
        maskId: 'mask-role-1',
        createdAt: '2026-01-02T00:00:00Z',
        label: '常态',
        sortOrder: 0,
        source: { kind: 'external', url: 'https://example.com/normal.png' },
      },
      {
        avatarId: 'av-2',
        maskId: 'mask-role-1',
        createdAt: '2026-01-02T00:00:00Z',
        label: '微笑',
        sortOrder: 1,
        source: { kind: 'external', url: 'https://example.com/smile.png' },
      },
    ],
    characters: [
      {
        characterId: 'char-coc-1',
        kind: 'character',
        name: '林夏·CoC',
        ruleId: 'coc7',
        isDefault: true,
      },
    ],
  },
  {
    maskId: 'mask-bot-1',
    name: '月无',
    kind: 'role',
    isOwner: true,
    revision: '1',
    createdAt: '2026-01-03T00:00:00Z',
    avatars: [],
    characters: [
      {
        characterId: 'char-dicemaid-1',
        kind: 'dicemaid',
        name: '月无·DND文案',
        ruleId: 'dnd5e',
        isDefault: true,
      },
    ],
  },
];

describe('CharactersPage Mask Studio, Normal Cards & Dice Maid Cards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    doormakerHostMock.latestProps = null;
    doormakerHostMock.renderCount = 0;
    apiMocks.useCapabilities.mockReturnValue({
      data: {
        status: 200,
        data: {
          plugins: [
            { pluginId: 'builtin.chat', implementationVersion: '1.0.0' },
            {
              pluginId: 'dnd5e',
              implementationVersion: '0.2.0',
              copywritingKeys: [
                {
                  key: 'roll.nat20',
                  label: '自然 20（大成功）',
                  description: 'D20 掷出 20 时触发',
                  defaultLines: ['#高兴# 命中要害！'],
                },
                {
                  key: 'roll.nat1',
                  label: '自然 1（大失败）',
                  description: 'D20 掷出 1 时触发',
                  defaultLines: ['#嘲笑# 哎呀，脚滑了。'],
                },
              ],
            },
            { pluginId: 'blades.v1', implementationVersion: '1.1.0' },
          ],
        },
      },
    });
    apiMocks.useCharacters.mockReturnValue({
      data: [customRuleCharacter, cocCharacter, dicemaidCharacter],
      isLoading: false,
    });
    apiMocks.useListMasks.mockReturnValue({
      data: { status: 200, data: mockMasks },
      isLoading: false,
    });
    apiMocks.useCreateMask.mockReturnValue({ mutateAsync: createMaskMutate, isPending: false });
    apiMocks.useUpdateMask.mockReturnValue({ mutateAsync: updateMaskMutate, isPending: false });
    apiMocks.useDeleteMask.mockReturnValue({ mutateAsync: deleteMaskMutate, isPending: false });
    apiMocks.useAddMaskAvatar.mockReturnValue({
      mutateAsync: addMaskAvatarMutate,
      isPending: false,
    });
    apiMocks.useDeleteMaskAvatar.mockReturnValue({
      mutateAsync: deleteMaskAvatarMutate,
      isPending: false,
    });
    apiMocks.useBindMaskCharacter.mockReturnValue({
      mutateAsync: bindMaskCharacterMutate,
      isPending: false,
    });
    apiMocks.useUnbindMaskCharacter.mockReturnValue({
      mutateAsync: unbindMaskCharacterMutate,
      isPending: false,
    });

    apiMocks.createCharacter.mockResolvedValue({
      status: 200,
      data: customRuleCharacter,
      headers: new Headers(),
    });
    apiMocks.updateCharacter.mockResolvedValue({
      status: 200,
      data: customRuleCharacter,
      headers: new Headers(),
    });
    apiMocks.deleteCharacter.mockResolvedValue({
      status: 200,
      data: { ok: true },
      headers: new Headers(),
    });
    apiMocks.pluginWindowAsset.mockResolvedValue({
      status: 200,
      data: '/* plugin editor worker */',
      headers: new Headers(),
    });
    createMaskMutate.mockResolvedValue({ status: 201, data: { maskId: 'mask-new' } });
    updateMaskMutate.mockResolvedValue({ status: 200, data: mockMasks[1] });
    deleteMaskMutate.mockResolvedValue({ status: 200, data: { ok: true } });
    addMaskAvatarMutate.mockResolvedValue({ status: 201, data: { avatarId: 'av-3' } });
    deleteMaskAvatarMutate.mockResolvedValue({ status: 200, data: { ok: true } });
    bindMaskCharacterMutate.mockResolvedValue({ status: 200, data: mockMasks[1] });
    unbindMaskCharacterMutate.mockResolvedValue({ status: 200, data: { ok: true } });
  });

  afterEach(cleanup);

  it('defaults to My Masks studio, separates normal vs dicemaid cards, supports preferredBotMaskId and create+bind', async () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    // 3 separated top tabs
    expect(screen.getByRole('tab', { name: '我的面具' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByRole('tab', { name: '角色卡（2）' })).toBeDefined();
    expect(screen.getByRole('tab', { name: '骰娘文案卡（1）' })).toBeDefined();

    // Left mask list badges differentiate normal vs dicemaid cards
    expect(screen.getByText(/1 角色卡/)).toBeDefined();
    expect(screen.getAllByText(/1 骰娘文案卡/).length).toBeGreaterThan(0);

    expect(screen.getByText('林夏·CoC')).toBeDefined();
    expect(screen.getByText('默认卡')).toBeDefined();

    // Set preferredBotMaskId on role mask
    fireEvent.click(screen.getByRole('combobox', { name: '专属骰娘面具' }));
    fireEvent.click(screen.getByRole('option', { name: /月无/ }));
    fireEvent.click(screen.getByRole('button', { name: '保存专属骰娘' }));
    await waitFor(() => {
      expect(updateMaskMutate).toHaveBeenCalledWith({
        maskId: 'mask-role-1',
        data: {
          expectedRevision: '3',
          preferredBotMaskId: 'mask-bot-1',
        },
      });
    });

    // Create a new mask from left sidebar
    fireEvent.click(screen.getByRole('button', { name: '新建面具' }));
    fireEvent.change(screen.getByLabelText('新面具名称'), { target: { value: '侦探助手' } });
    fireEvent.click(screen.getByRole('button', { name: '创建面具' }));
    await waitFor(() => {
      expect(createMaskMutate).toHaveBeenCalledWith({ data: { name: '侦探助手' } });
    });

    // Add external expression avatar
    fireEvent.click(screen.getByRole('button', { name: '外部链接' }));
    fireEvent.change(screen.getByLabelText('差分表情标签'), { target: { value: '惊恐' } });
    fireEvent.change(screen.getByLabelText('差分图片外链'), {
      target: { value: 'https://example.com/shock.png' },
    });
    fireEvent.click(screen.getByRole('button', { name: '添加外链差分' }));
    await waitFor(() => {
      expect(addMaskAvatarMutate).toHaveBeenCalledWith({
        maskId: 'mask-role-1',
        data: {
          label: '惊恐',
          source: { kind: 'external', url: 'https://example.com/shock.png' },
        },
      });
    });

    // Bind an existing unbound normal card (鸦羽 blades.v1)
    fireEvent.click(screen.getByRole('button', { name: '挂载已有角色卡' }));
    await waitFor(() => {
      expect(bindMaskCharacterMutate).toHaveBeenCalledWith({
        maskId: 'mask-role-1',
        data: { characterId: 'char-blades-1', isDefault: false },
      });
    });

    // Bind an existing unbound dicemaid card (月无·DND文案) onto the same shared mask
    fireEvent.click(screen.getByRole('button', { name: '挂载已有骰娘文案卡' }));
    await waitFor(() => {
      expect(bindMaskCharacterMutate).toHaveBeenCalledWith({
        maskId: 'mask-role-1',
        data: { characterId: 'char-dicemaid-1', isDefault: true },
      });
    });

    // Unbind bound card
    fireEvent.click(screen.getByRole('button', { name: '解绑角色卡 林夏·CoC' }));
    await waitFor(() => {
      expect(unbindMaskCharacterMutate).toHaveBeenCalledWith({
        maskId: 'mask-role-1',
        characterId: 'char-coc-1',
      });
    });

    // Delete expression avatar requires ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: '删除差分 微笑' }));
    expect(deleteMaskAvatarMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(deleteMaskAvatarMutate).toHaveBeenCalledWith({
        maskId: 'mask-role-1',
        avatarId: 'av-2',
      });
    });

    // Delete mask requires ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: '删除面具' }));
    expect(deleteMaskMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(deleteMaskMutate).toHaveBeenCalledWith({ maskId: 'mask-role-1' });
    });

    // Create and auto-bind a new normal character card
    apiMocks.createCharacter.mockResolvedValueOnce({
      status: 200,
      data: { ...customRuleCharacter, characterId: 'char-created-9' },
      headers: new Headers(),
    });
    fireEvent.click(screen.getByRole('button', { name: '新建并挂载角色卡' }));
    fireEvent.change(screen.getByLabelText('角色名称'), { target: { value: '林夏·DND' } });
    fireEvent.click(screen.getByRole('button', { name: '创建角色卡' }));
    await waitFor(() => {
      expect(bindMaskCharacterMutate).toHaveBeenCalledWith({
        maskId: 'mask-role-1',
        data: { characterId: 'char-created-9', isDefault: false },
      });
    });
  });

  it('creates a rule-agnostic Dice Maid card driven by plugin.copywritingKeys and duplicates preserving kind', async () => {
    apiMocks.createCharacter.mockResolvedValue({
      status: 200,
      data: dicemaidCharacter,
      headers: new Headers(),
    });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    // Switch to Dice Maid cards tab — only dicemaid cards are shown
    fireEvent.click(screen.getByRole('tab', { name: /骰娘文案卡/ }));
    expect(screen.getByText('月无·DND文案')).toBeDefined();
    expect(screen.queryByText('鸦羽')).toBeNull();

    // Delete dicemaid card requires ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    expect(apiMocks.deleteCharacter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(apiMocks.deleteCharacter).toHaveBeenCalledWith('char-dicemaid-1');
    });

    // Duplicate dicemaid card preserves kind: 'dicemaid'
    fireEvent.click(screen.getByRole('button', { name: '复制' }));
    await waitFor(() => {
      expect(apiMocks.createCharacter).toHaveBeenCalledWith({
        kind: 'dicemaid',
        ruleId: 'dnd5e',
        presentation: dicemaidCharacter.presentation,
        data: dicemaidCharacter.data,
      });
    });

    apiMocks.createCharacter.mockClear();

    // Create a brand new Dice Maid card for dnd5e driven dynamically by copywritingKeys
    fireEvent.click(screen.getByRole('button', { name: '新建骰娘文案卡' }));
    fireEvent.change(screen.getByLabelText('骰娘文案卡名称'), {
      target: { value: '星野·DND骰娘' },
    });
    fireEvent.change(screen.getByLabelText('人设与风格备注'), {
      target: { value: '元气冒险者向导' },
    });

    // Click "一键填入全部默认示例" to populate all copywritingKeys
    fireEvent.click(screen.getByRole('button', { name: '一键填入全部默认示例' }));
    // Adjust weight of first line in roll.nat20 to 3
    fireEvent.change(screen.getByLabelText('自然 20（大成功） 第 1 条权重'), {
      target: { value: '3' },
    });

    fireEvent.click(screen.getByRole('button', { name: '创建骰娘文案卡' }));

    await waitFor(() => {
      expect(apiMocks.createCharacter).toHaveBeenCalledWith({
        kind: 'dicemaid',
        ruleId: 'dnd5e',
        presentation: { name: '星野·DND骰娘', avatar: '' },
        data: {
          description: '元气冒险者向导',
          copywriting: {
            'roll.nat20': ['::3::#高兴# 命中要害！'],
            'roll.nat1': ['#嘲笑# 哎呀，脚滑了。'],
          },
        },
      });
    });
  });

  it('creates a normal character with selected ruleId, kind=character, and validates optional JSON object', async () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: /^角色卡/ }));
    expect(screen.queryByText('月无·DND文案')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '新建角色卡' }));

    const ruleSelect = screen.getByRole('combobox', { name: '所属规则系统' });
    expect(ruleSelect.textContent).toContain('dnd5e');

    fireEvent.change(screen.getByLabelText('角色名称'), { target: { value: '艾拉' } });
    fireEvent.change(screen.getByLabelText('头像外链'), {
      target: { value: 'https://example.com/ella.png' },
    });

    // Expand advanced JSON and test validation against non-object JSON
    fireEvent.click(screen.getByRole('button', { name: /^高级规则数据/ }));
    const jsonField = screen.getByLabelText('高级规则数据');
    fireEvent.change(jsonField, { target: { value: '[1, 2, 3]' } });
    fireEvent.click(screen.getByRole('button', { name: '创建角色卡' }));

    expect((await screen.findByRole('alert')).textContent).toContain('必须是 JSON 对象');
    expect(apiMocks.createCharacter).not.toHaveBeenCalled();

    // Fix JSON to valid object and submit
    fireEvent.change(jsonField, { target: { value: '{"level": 3}' } });
    fireEvent.click(screen.getByRole('button', { name: '创建角色卡' }));

    await waitFor(() => {
      expect(apiMocks.createCharacter).toHaveBeenCalledWith({
        kind: 'character',
        ruleId: 'dnd5e',
        presentation: {
          name: '艾拉',
          avatar: 'https://example.com/ella.png',
        },
        data: { level: 3 },
      });
    });
  });

  it('preserves non-CoC7 initial.data verbatim when editing name/avatar without touching JSON', async () => {
    apiMocks.useCharacters.mockReturnValue({
      data: [customRuleCharacter],
      isLoading: false,
    });
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: /^角色卡/ }));
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));

    // Rule selector must not be editable in edit mode
    expect(screen.queryByLabelText('所属规则系统')).toBeNull();
    expect(screen.getAllByText('blades.v1').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('角色名称'), { target: { value: '鸦羽·改' } });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

    await waitFor(() => {
      expect(apiMocks.updateCharacter).toHaveBeenCalledWith('char-blades-1', {
        expectedRevision: '4',
        presentation: {
          name: '鸦羽·改',
          avatar: 'https://example.com/crow.png',
        },
        data: customRuleCharacter.data,
      });
    });
  });

  it('duplicates ruleId, kind, presentation, and data verbatim', async () => {
    apiMocks.useCharacters.mockReturnValue({
      data: [customRuleCharacter],
      isLoading: false,
    });
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: /^角色卡/ }));
    fireEvent.click(screen.getByRole('button', { name: '复制' }));

    await waitFor(() => {
      expect(apiMocks.createCharacter).toHaveBeenCalledWith({
        kind: 'character',
        ruleId: 'blades.v1',
        presentation: customRuleCharacter.presentation,
        data: customRuleCharacter.data,
      });
    });
  });

  it('dynamically discovers characterEditor doormaker window, loads script without roomId, validates RPC change, and submits', async () => {
    apiMocks.useCapabilities.mockReturnValue({
      data: {
        status: 200,
        data: {
          plugins: [
            { pluginId: 'builtin.chat', implementationVersion: '1.0.0' },
            {
              pluginId: 'coc7',
              implementationVersion: '0.1.0',
              contentDigest: 'sha256:coc7-digest',
              windows: [
                {
                  windowId: 'sheet',
                  slot: 'room',
                  mode: 'iframe',
                  entry: 'window/index.html',
                },
                {
                  windowId: 'character-editor',
                  slot: 'characterEditor',
                  mode: 'doormaker',
                  entry: 'window/character-editor.js',
                },
              ],
            },
            { pluginId: 'dnd5e', implementationVersion: '0.2.0' },
          ],
        },
      },
    });
    apiMocks.pluginWindowAsset.mockResolvedValueOnce({
      status: 200,
      data: 'self.postMessage({ kind: "ready" });',
      headers: new Headers(),
    });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: /^角色卡/ }));
    fireEvent.click(screen.getByRole('button', { name: '新建角色卡' }));

    await waitFor(() => {
      expect(apiMocks.pluginWindowAsset).toHaveBeenCalledWith(
        'coc7',
        'character-editor',
        'character-editor.js',
        { digest: 'sha256:coc7-digest' },
      );
    });
    expect(apiMocks.pluginWindowAsset.mock.calls[0]?.[3]).not.toHaveProperty('roomId');
    expect(await screen.findByTestId('mock-doormaker-host')).toBeDefined();
    expect(doormakerHostMock.latestProps?.scriptCode).toBe('self.postMessage({ kind: "ready" });');

    fireEvent.change(screen.getByLabelText('角色名称'), { target: { value: '哈维·沃尔特斯' } });

    // Invalid editor state blocks submission and shows validation error
    await act(async () => {
      await doormakerHostMock.latestProps?.onRpcRequest?.('characterEditor.change', {
        data: { stats: { str: -5 } },
        valid: false,
        errors: ['力量属性不能为负数'],
      });
    });

    fireEvent.click(screen.getByRole('button', { name: '创建角色卡' }));
    expect((await screen.findByRole('alert')).textContent).toContain('力量属性不能为负数');
    expect(apiMocks.createCharacter).not.toHaveBeenCalled();

    // Valid editor update clears top-level error and submits new data
    const nextSheetData = {
      basic: { occupation: '教授', era: '1920s' },
      stats: {
        str: 60,
        con: 55,
        siz: 65,
        dex: 70,
        app: 50,
        int: 75,
        pow: 60,
        edu: 80,
        luck: 50,
      },
      status: { hp: 12, maxHp: 12, mp: 12, maxMp: 12, san: 60, maxSan: 94 },
      skills: { 侦查: 65, 考古学: 55 },
      cocRule: 0,
    };
    await act(async () => {
      await doormakerHostMock.latestProps?.onRpcRequest?.('characterEditor.change', {
        data: nextSheetData,
        valid: true,
        errors: [],
      });
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: '创建角色卡' }));

    await waitFor(() => {
      expect(apiMocks.createCharacter).toHaveBeenCalledWith({
        kind: 'character',
        ruleId: 'coc7',
        presentation: { name: '哈维·沃尔特斯', avatar: '' },
        data: nextSheetData,
      });
    });
  });

  it('falls back gracefully to collapsible JSON editor when plugin declares no characterEditor window', async () => {
    apiMocks.useCapabilities.mockReturnValue({
      data: {
        status: 200,
        data: {
          plugins: [
            { pluginId: 'builtin.chat', implementationVersion: '1.0.0' },
            {
              pluginId: 'coc7',
              implementationVersion: '0.1.0',
              contentDigest: 'sha256:no-editor',
              windows: [
                {
                  windowId: 'sheet',
                  slot: 'room',
                  mode: 'iframe',
                  entry: 'window/index.html',
                },
              ],
            },
          ],
        },
      },
    });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CharactersPage />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: /^角色卡/ }));
    fireEvent.click(screen.getByRole('button', { name: '新建角色卡' }));

    expect(apiMocks.pluginWindowAsset).not.toHaveBeenCalled();
    expect(screen.queryByTestId('mock-doormaker-host')).toBeNull();
    expect(screen.getByRole('button', { name: /^高级规则数据/ })).toBeDefined();
  });
});
