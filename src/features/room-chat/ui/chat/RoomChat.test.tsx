/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandMeta, Message, RoomMaskView } from '@/api/model';
import { ApiError } from '@/lib/apiClient';
import type * as RealtimeClientModule from '@/lib/realtimeClient';
import type { PresenceMember } from '@/lib/realtimeClient';
import { installGlobalShortcutListener, setActiveWindowInstance } from '@/lib/shortcuts';
import { saveAutoBracketOoc } from '@/lib/windowBehaviorSettings';
import { roomDraftStore } from '../../model/roomDraftStore';
import { RoomChat } from './RoomChat';

const apiMocks = vi.hoisted(() => ({
  editMessage: vi.fn(),
  deleteMessage: vi.fn(),
  recallMessage: vi.fn(),
  restoreMessage: vi.fn(),
  messages: vi.fn(),
  reorderMessages: vi.fn(),
  markRoomRead: vi.fn(),
  setPersonaPreference: vi.fn(),
  deletePersonaPreference: vi.fn(),
  setRoomMaskActiveCharacter: vi.fn(),
  createClueFolder: vi.fn(),
  createSavedClue: vi.fn(),
  uploadMediaFile: vi.fn(),
  useMe: vi.fn(),
  useRoomMembers: vi.fn(),
  useRoomMasks: vi.fn(),
  useSearchMessages: vi.fn(),
  useCapabilities: vi.fn(),
  useListClueFolders: vi.fn(),
}));

const realtimeMocks = vi.hoisted(() => ({
  submitMessage: vi.fn(),
  resubscribe: vi.fn(),
  loadOlder: vi.fn(async () => {}),
  retryOperation: vi.fn(),
  dismissOperation: vi.fn(),
  sendPresence: vi.fn(),
  upsertLocalRoomState: vi.fn(),
  insertMention: vi.fn(),
  focusRichField: vi.fn(),
  messages: [] as Message[],
  presenceMembers: [] as PresenceMember[],
  orderRevision: '1' as string | null,
  changeVersion: 1,
}));

vi.mock('@/features/resources', () => ({
  uploadMediaFile: apiMocks.uploadMediaFile,
  useMediaSource: (source?: { kind: string; url?: string; assetId?: string }) => ({
    url:
      source?.kind === 'external'
        ? source.url
        : source?.kind === 'asset'
          ? `blob:mock-${source.assetId}`
          : undefined,
    loading: false,
    failed: false,
  }),
}));

vi.mock('@/api', () => ({
  editMessage: apiMocks.editMessage,
  deleteMessage: apiMocks.deleteMessage,
  recallMessage: apiMocks.recallMessage,
  restoreMessage: apiMocks.restoreMessage,
  messages: apiMocks.messages,
  reorderMessages: apiMocks.reorderMessages,
  markRoomRead: apiMocks.markRoomRead,
  setPersonaPreference: apiMocks.setPersonaPreference,
  deletePersonaPreference: apiMocks.deletePersonaPreference,
  setRoomMaskActiveCharacter: apiMocks.setRoomMaskActiveCharacter,
  createClueFolder: apiMocks.createClueFolder,
  createSavedClue: apiMocks.createSavedClue,
  getRoomsQueryKey: (spaceId: string) => [`/api/v2/spaces/${spaceId}/rooms`] as const,
  getRoomMasksQueryKey: (roomId: string) => [`/api/v2/rooms/${roomId}/masks`] as const,
  getListClueFoldersQueryKey: (spaceId: string) =>
    [`/api/v2/spaces/${spaceId}/clue-folders`] as const,
  useMe: apiMocks.useMe,
  useRoomMembers: apiMocks.useRoomMembers,
  useRoomMasks: apiMocks.useRoomMasks,
  useSearchMessages: apiMocks.useSearchMessages,
  useCapabilities: apiMocks.useCapabilities,
  useListClueFolders: apiMocks.useListClueFolders,
}));

vi.mock('@/lib/realtimeClient', async (importOriginal) => {
  const actual = await importOriginal<typeof RealtimeClientModule>();
  return {
    ...actual,
    useRoomRealtime: () => ({
      state: {
        roomId: 'room-1',
        syncId: 'sync-1',
        checkpoint: '1:1',
        orderRevision: realtimeMocks.orderRevision,
        synced: true,
        revokedReason: null,
        messages: realtimeMocks.messages,
        characters: [],
        roomStates: [],
        presenceMembers: realtimeMocks.presenceMembers,
        hasMoreHistory: false,
        loadingHistory: false,
        pendingOperations: [],
        changeVersion: realtimeMocks.changeVersion,
      },
      connection: 'connected' as const,
      presenceMembers: realtimeMocks.presenceMembers,
      loadOlder: realtimeMocks.loadOlder,
      resubscribe: realtimeMocks.resubscribe,
      submitMessage: realtimeMocks.submitMessage,
      retryOperation: realtimeMocks.retryOperation,
      dismissOperation: realtimeMocks.dismissOperation,
      sendPresence: realtimeMocks.sendPresence,
      upsertLocalRoomState: realtimeMocks.upsertLocalRoomState,
    }),
    useInvocationStatus: () => undefined,
  };
});

// Lightweight RichField mock so jsdom tests don't depend on ProseMirror layout measurements
vi.mock('../composer/RichField', () => ({
  RichField: forwardRef(function MockRichField(
    props: {
      sessionKey: string;
      initialDoc: { content?: Array<{ content?: Array<{ text?: string }> }> } | null;
      isEditing?: boolean;
      disabled: boolean;
      placeholder: string;
      onDocument: (
        sessionKey: string,
        doc: { type: string; content: unknown[] },
        exported: { plain: string; rawPlain: string; nodes: unknown[]; command: boolean },
      ) => void;
      onSubmit: (
        sessionKey: string,
        exported: { plain: string; rawPlain: string; nodes: unknown[]; command: boolean },
      ) => void;
      onKeyDown?: (event: KeyboardEvent) => boolean;
    },
    ref,
  ) {
    const extractText = (
      doc: { content?: Array<{ content?: Array<{ text?: string }> }> } | null,
    ): string =>
      (doc?.content ?? [])
        .map((p) => (p.content ?? []).map((n) => n.text ?? '').join(''))
        .join('\n');

    const [value, setValue] = useState(() => extractText(props.initialDoc));
    const prevSessionKeyRef = useRef<string>(props.sessionKey);

    const buildRawDoc = (text: string) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }],
    });

    const buildExport = (text: string) => {
      const trimmed = text.trim();
      return {
        plain: trimmed,
        rawPlain: text,
        nodes: trimmed ? [{ type: 'text' as const, text: trimmed }] : [],
        command: trimmed.startsWith('.') || trimmed.startsWith('。'),
      };
    };

    useEffect(() => {
      if (prevSessionKeyRef.current === props.sessionKey) return;
      prevSessionKeyRef.current = props.sessionKey;
      setValue(extractText(props.initialDoc));
    }, [props.initialDoc, props.sessionKey]);

    useImperativeHandle(ref, () => ({
      focus: () => {
        realtimeMocks.focusRichField();
      },
      submit: () => {
        props.onSubmit(props.sessionKey, buildExport(value));
        if (!props.isEditing) {
          setValue('');
        }
      },
      insertText: (t: string) =>
        setValue((prev) => {
          const next = prev + t;
          props.onDocument(props.sessionKey, buildRawDoc(next), buildExport(next));
          return next;
        }),
      setText: (t: string) => {
        setValue(t);
        props.onDocument(props.sessionKey, buildRawDoc(t), buildExport(t));
      },
      insertMention: (targetId: string, label: string, targetKind?: string) => {
        realtimeMocks.insertMention(targetId, label, targetKind);
      },
      toggleOocBrackets: () =>
        setValue((prev) => {
          const next =
            prev.startsWith('（') && prev.endsWith('）') ? prev.slice(1, -1) : `（${prev}）`;
          props.onDocument(props.sessionKey, buildRawDoc(next), buildExport(next));
          return next;
        }),
      clear: () => setValue(''),
    }));

    return (
      <input
        aria-label="发言输入框"
        disabled={props.disabled}
        placeholder={props.placeholder}
        value={value}
        onKeyDown={(e) => {
          props.onKeyDown?.(e.nativeEvent);
        }}
        onChange={(e) => {
          const next = e.target.value;
          setValue(next);
          props.onDocument(props.sessionKey, buildRawDoc(next), buildExport(next));
        }}
      />
    );
  }),
}));

const sampleMessage: Message = {
  messageId: 'msg-1',
  roomId: 'room-1',
  revision: '1',
  position: 1024,
  source: 'user',
  createdAt: '2026-01-01T12:00:00Z',
  canEdit: true,
  canDelete: true,
  canRecall: true,
  canRestore: false,
  audience: { kind: 'room' },
  senderSnapshot: { name: '林默', avatar: '' },
  blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '原始发言内容' }] }],
};

const sampleMask: RoomMaskView = {
  maskId: 'mask-1',
  name: '侦探周',
  kind: 'role',
  canUse: true,
  isOwner: true,
  revision: '1',
  createdAt: '2026-01-01T00:00:00Z',
  defaultAvatarId: 'av-normal',
  characters: [],
  avatars: [
    {
      avatarId: 'av-normal',
      maskId: 'mask-1',
      label: '常态',
      sortOrder: 0,
      createdAt: '2026-01-01T00:00:00Z',
      source: { kind: 'external', url: 'https://example.com/normal.png' },
    },
    {
      avatarId: 'av-shock',
      maskId: 'mask-1',
      label: '震惊',
      sortOrder: 1,
      createdAt: '2026-01-01T00:00:00Z',
      source: { kind: 'external', url: 'https://example.com/shock.png' },
    },
  ],
};

const sampleCommands: CommandMeta[] = [
  {
    name: '.r',
    aliases: ['.roll'],
    summary: '基础掷骰指令',
    usage: '.r <表达式> [原因]',
    examples: ['.r 1d100', '.r 2d6+3 伤害'],
    action: 'dice.roll',
  },
  {
    name: '.ra',
    aliases: ['.rc'],
    summary: '技能检定',
    usage: '.ra <技能名> [技能值]',
    examples: ['.ra 侦查 60'],
    action: 'coc.check',
  },
];

function installTestStorage() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    clear: () => {
      values.clear();
    },
  };
  vi.stubGlobal('localStorage', storage);
  return storage;
}

describe('RoomChat', () => {
  beforeEach(() => {
    installTestStorage();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.clearAllMocks();
    roomDraftStore.clearAll();
    realtimeMocks.messages = [sampleMessage];
    realtimeMocks.presenceMembers = [];
    realtimeMocks.orderRevision = '1';
    realtimeMocks.changeVersion = 1;
    apiMocks.useMe.mockReturnValue({
      data: { status: 200, data: { userId: 'u-1', username: 'linmo', name: '林默' } },
    });
    apiMocks.useRoomMembers.mockReturnValue({
      data: {
        status: 200,
        data: [
          { userId: 'u-1', name: '林默', isOwner: false, joined: true },
          { userId: 'u-2', name: '苏晚', isOwner: true, joined: true },
          { userId: 'u-3', name: '陆沉', isOwner: false, joined: true },
        ],
      },
    });
    apiMocks.useRoomMasks.mockReturnValue({
      data: { status: 200, data: [] },
      isPending: false,
    });
    apiMocks.useSearchMessages.mockReturnValue({
      data: { status: 200, data: { items: [] } },
      isFetching: false,
      isError: false,
    });
    apiMocks.useCapabilities.mockReturnValue({
      data: {
        status: 200,
        data: {
          version: '2.0',
          bridgeMethods: [],
          features: [],
          limits: {},
          plugins: [{ pluginId: 'coc7', commands: sampleCommands }],
        },
      },
    });
    apiMocks.markRoomRead.mockResolvedValue({
      status: 200,
      data: { roomId: 'room-1', unreadCount: 0 },
      headers: new Headers(),
    });
    apiMocks.recallMessage.mockResolvedValue({
      status: 200,
      data: { ...sampleMessage, recalled: true, canRecall: false, canRestore: true },
      headers: new Headers(),
    });
    apiMocks.restoreMessage.mockResolvedValue({
      status: 200,
      data: { ...sampleMessage, recalled: false, canRecall: true, canRestore: false },
      headers: new Headers(),
    });
    apiMocks.uploadMediaFile.mockResolvedValue({
      assetId: 'asset-uploaded-avatar',
      mimeType: 'image/png',
      size: 128,
    });
    apiMocks.reorderMessages.mockResolvedValue({
      status: 200,
      data: { roomId: 'room-1', orderRevision: '2', rebalanced: false },
      headers: new Headers(),
    });
    apiMocks.setPersonaPreference.mockResolvedValue({
      status: 200,
      data: { tempName: '伪装名' },
      headers: new Headers(),
    });
    apiMocks.deletePersonaPreference.mockResolvedValue({
      status: 204,
      data: undefined,
      headers: new Headers(),
    });
    apiMocks.setRoomMaskActiveCharacter.mockResolvedValue({
      status: 200,
      data: sampleMask,
      headers: new Headers(),
    });
    apiMocks.useListClueFolders.mockReturnValue({
      data: { status: 200, data: [] },
      isPending: false,
    });
    apiMocks.createClueFolder.mockResolvedValue({
      status: 200,
      data: {
        folderId: 'folder-new',
        spaceId: 'space-1',
        name: '地下室疑点',
        sortOrder: 1,
        createdAt: '2026-01-01T12:00:00Z',
        clues: [],
      },
      headers: new Headers(),
    });
    apiMocks.createSavedClue.mockResolvedValue({
      status: 200,
      data: {
        savedClueId: 'sc-1',
        spaceId: 'space-1',
        folderId: 'folder-new',
        title: '密室暗格里找到染血的黄铜钥匙，上面刻着奇怪的徽记',
        description: '',
        note: '',
        createdAt: '2026-01-01T12:00:00Z',
        updatedAt: '2026-01-01T12:00:00Z',
      },
      headers: new Headers(),
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does not sniff .rh regex to override audience — passes UI-selected audience directly', () => {
    render(<RoomChat roomId="room-1" joined />);

    const input = screen.getByLabelText('发言输入框');
    fireEvent.change(input, { target: { value: '.rh 1d100' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    expect(realtimeMocks.submitMessage).toHaveBeenCalledOnce();
    expect(realtimeMocks.submitMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        audience: { kind: 'room' },
      }),
    );
  });

  it('recovers from 409 invocation_pending and revision_conflict on edit while preserving user draft', async () => {
    // 1st save: 409 invocation_pending -> keeps draft & expectedRevision '1'
    // 2nd save: 409 revision_conflict -> pulls fresh snapshot (revision '2') & keeps draft
    // 3rd save: 200 OK with expectedRevision '2'
    apiMocks.editMessage
      .mockRejectedValueOnce(
        new ApiError('Invocation still running', 409, {
          code: 'invocation_pending',
          message: 'Invocation still running',
        }),
      )
      .mockRejectedValueOnce(
        new ApiError('Revision conflict', 409, {
          code: 'revision_conflict',
          message: 'Revision conflict',
        }),
      )
      .mockResolvedValueOnce({
        status: 200,
        data: { ...sampleMessage, revision: '3' },
        headers: new Headers(),
      });

    apiMocks.messages.mockResolvedValueOnce({
      status: 200,
      data: {
        items: [{ ...sampleMessage, revision: '2' }],
        hasMore: false,
      },
      headers: new Headers(),
    });

    render(<RoomChat roomId="room-1" joined />);

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));

    const input = screen.getByLabelText('发言输入框') as HTMLInputElement;
    expect(input.value).toBe('原始发言内容');

    fireEvent.change(input, { target: { value: '修改后的重要草稿' } });

    // Attempt 1 -> 409 invocation_pending
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText(/关联规则指令仍在结算中/);
    expect(input.value).toBe('修改后的重要草稿');

    // Attempt 2 -> 409 revision_conflict -> fetches latest messages and updates expectedRevision to '2'
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText(/消息已被更新，已同步最新版本并保留你的草稿/);
    expect(apiMocks.messages).toHaveBeenCalledWith('room-1', { limit: 100 });
    expect(input.value).toBe('修改后的重要草稿');

    // Attempt 3 -> uses updated expectedRevision '2' with preserved draft and succeeds!
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(apiMocks.editMessage).toHaveBeenCalledTimes(3);
    });
    expect(apiMocks.editMessage).toHaveBeenNthCalledWith(3, 'msg-1', {
      expectedRevision: '2',
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '修改后的重要草稿' }] }],
    });
    await waitFor(() => {
      expect(screen.queryByText('正在编辑消息')).toBeNull();
    });
  });

  it('opens message context menu for copy, reply, edit, single-click recall, and closes on ESC', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    realtimeMocks.messages = [
      {
        ...sampleMessage,
        blocks: [
          { type: 'paragraph', children: [{ type: 'text', text: '需要复制的段落文本' }] },
          { type: 'image', source: { kind: 'asset', assetId: 'img-1' }, alt: '图片说明' },
        ],
      },
    ];

    render(<RoomChat roomId="room-1" joined />);

    const msgText = screen.getByText('需要复制的段落文本');
    fireEvent.contextMenu(msgText, { clientX: 120, clientY: 160 });

    const menu = screen.getByRole('menu', { name: '消息操作菜单' });
    expect(menu).toBeDefined();
    expect(screen.queryByRole('menuitem', { name: '删除' })).toBeNull();

    // Copy paragraph text only (excludes image block)
    fireEvent.click(screen.getByRole('menuitem', { name: '复制文本' }));
    expect(writeText).toHaveBeenCalledWith('需要复制的段落文本');
    expect(screen.queryByRole('menu', { name: '消息操作菜单' })).toBeNull();

    // Re-open and close with Escape
    fireEvent.contextMenu(msgText, { clientX: 120, clientY: 160 });
    expect(screen.getByRole('menu', { name: '消息操作菜单' })).toBeDefined();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: '消息操作菜单' })).toBeNull();

    // Re-open and use single-click merged 撤回 action
    fireEvent.contextMenu(msgText, { clientX: 120, clientY: 160 });
    fireEvent.click(screen.getByRole('menuitem', { name: '撤回' }));
    await waitFor(() => {
      expect(apiMocks.recallMessage).toHaveBeenCalledWith('msg-1', { expectedRevision: '1' });
    });
  });

  it('visually distinguishes persisted OOC messages from IC and parenthesized IC messages', () => {
    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-ooc',
        ooc: true,
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '场外讨论一下路线' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'msg-ic-parens',
        ooc: false,
        createdAt: '2026-01-01T12:01:00Z',
        blocks: [
          { type: 'paragraph', children: [{ type: 'text', text: '（内心独白：不能打草惊蛇）' }] },
        ],
      },
      {
        ...sampleMessage,
        messageId: 'msg-ic',
        createdAt: '2026-01-01T12:02:00Z',
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '我推开了沉重的木门。' }] }],
      },
    ];

    const { container } = render(<RoomChat roomId="room-1" joined />);
    const oocNode = container.querySelector('[data-message-id="msg-ooc"][data-ooc="true"]');
    const icParensNode = container.querySelector(
      '[data-message-id="msg-ic-parens"][data-ooc="true"]',
    );
    const icNode = container.querySelector('[data-message-id="msg-ic"][data-ooc="true"]');
    expect(oocNode).not.toBeNull();
    expect(icParensNode).toBeNull();
    expect(icNode).toBeNull();
    expect(screen.getByText('OOC')).toBeDefined();
  });

  it('opens LogExportDialog from top action bar and exports loaded messages', () => {
    const createObjectUrl = vi.fn(() => 'blob:mock-log');
    const revokeObjectUrl = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectUrl,
      revokeObjectURL: revokeObjectUrl,
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<RoomChat roomId="room-1" roomName="深夜书房" joined />);
    fireEvent.click(screen.getByRole('button', { name: '导出记录' }));
    expect(screen.getByRole('dialog', { name: '导出跑团记录' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: '纯文本（.txt）' }));
    fireEvent.click(screen.getByRole('button', { name: '导出 .txt' }));

    expect(createObjectUrl).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:mock-log');
    clickSpy.mockRestore();
  });

  it('supports two-stage command autocomplete (Stage 1 completion and Stage 2 usage card)', () => {
    render(<RoomChat roomId="room-1" joined />);
    const input = screen.getByLabelText('发言输入框') as HTMLInputElement;

    // Stage 1: prefix without space shows matching candidates
    fireEvent.change(input, { target: { value: '.r' } });
    expect(screen.getByRole('listbox', { name: '指令补全' })).toBeDefined();
    expect(screen.getByText('基础掷骰指令')).toBeDefined();
    expect(screen.getByText('技能检定')).toBeDefined();

    // ArrowDown moves selection to .ra, Enter completes to '.ra '
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('.ra ');

    // Stage 2: with space, shows usage card for .ra
    expect(screen.getByRole('region', { name: '指令用法提示' })).toBeDefined();
    expect(screen.getByText('.ra <技能名> [技能值]')).toBeDefined();
    expect(screen.getByRole('button', { name: '.ra 侦查 60' })).toBeDefined();

    // Direct input of alias with trailing space '.rc ' immediately enters Stage 2 usage card
    fireEvent.change(input, { target: { value: '.rc ' } });
    expect(screen.getByRole('region', { name: '指令用法提示' })).toBeDefined();
    expect(screen.getByText('.ra <技能名> [技能值]')).toBeDefined();
  });

  it('renders clear KP visibility labels on secret roll and whisper audience badges', () => {
    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-secret',
        audience: { kind: 'members', memberIds: ['u-1'] },
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '暗骰检定' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'msg-whisper-no-kp',
        createdAt: '2026-01-01T12:01:00Z',
        audience: { kind: 'members', memberIds: ['u-1', 'u-3'] },
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '两人私语' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'msg-whisper-with-kp',
        createdAt: '2026-01-01T12:02:00Z',
        audience: { kind: 'members', memberIds: ['u-1', 'u-2'] },
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '包含守密人的私语' }] }],
      },
    ];

    render(<RoomChat roomId="room-1" joined />);
    expect(screen.getByText('暗骰：林默 与 KP')).toBeDefined();
    expect(screen.getByText('私语：林默、陆沉（含 KP）')).toBeDefined();
    expect(screen.getByText('私语：林默、苏晚')).toBeDefined();
  });

  it('supports mask + avatar variant quick-switch, localStorage memory, preference persistence, and 4-tier audience veil', async () => {
    apiMocks.useRoomMasks.mockReturnValue({
      data: { status: 200, data: [sampleMask] },
      isPending: false,
    });
    const onOpenMaskManager = vi.fn();

    render(<RoomChat roomId="room-1" joined onOpenMaskManager={onOpenMaskManager} />);

    // Open identity dual-column picker, select mask + shock avatar variant
    fireEvent.click(screen.getByRole('button', { name: '切换发言身份' }));
    fireEvent.click(screen.getByRole('button', { name: '侦探周' }));
    fireEvent.click(screen.getByRole('button', { name: /震惊/ }));

    expect(globalThis.localStorage.getItem('narratable:room-identity:room-1')).toBe('mask:mask-1');
    expect(globalThis.localStorage.getItem('narratable:mask-avatar:mask-1')).toBe('av-shock');

    // Open mask manager entry
    fireEvent.click(screen.getByRole('button', { name: '切换发言身份' }));
    fireEvent.click(screen.getByRole('button', { name: '管理面具' }));
    expect(onOpenMaskManager).toHaveBeenCalledOnce();

    // Save & clear persistent temp override for active mask
    fireEvent.click(screen.getByRole('button', { name: '临时覆写名字与头像' }));
    fireEvent.change(screen.getByLabelText('临时发言名称'), { target: { value: '伪装名' } });
    fireEvent.click(screen.getByRole('button', { name: '保存为房间偏好' }));
    await waitFor(() => {
      expect(apiMocks.setPersonaPreference).toHaveBeenCalledWith('room-1', 'mask-1', {
        tempName: '伪装名',
        tempAvatarId: 'av-shock',
      });
    });

    // Switch to secret roll (暗骰: 本人 + KP) -> { kind: 'members', memberIds: ['u-1'] }
    fireEvent.click(screen.getByRole('button', { name: '切换可见受众' }));
    fireEvent.click(screen.getByRole('button', { name: /暗骰（本人 \+ KP）/ }));

    const input = screen.getByLabelText('发言输入框');
    fireEvent.change(input, { target: { value: '调查书桌暗格' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    expect(realtimeMocks.submitMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        presentation: {
          kind: 'mask',
          maskId: 'mask-1',
          avatarId: 'av-shock',
          nameOverride: '伪装名',
        },
        audience: { kind: 'members', memberIds: ['u-1'] },
      }),
    );

    // Clear persistent preference
    fireEvent.click(screen.getByRole('button', { name: '临时覆写名字与头像' }));
    fireEvent.click(screen.getByRole('button', { name: '清除偏好' }));
    await waitFor(() => {
      expect(apiMocks.deletePersonaPreference).toHaveBeenCalledWith('room-1', 'mask-1');
    });

    // Switch to blind roll (盲骰: 仅 KP) -> { kind: 'kp' }
    fireEvent.click(screen.getByRole('button', { name: '切换可见受众' }));
    fireEvent.click(screen.getByRole('button', { name: /盲骰（仅 KP）/ }));
    fireEvent.change(input, { target: { value: '.r 1d100' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(realtimeMocks.submitMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        audience: { kind: 'kp' },
      }),
    );
  });

  it('edits post-send message mask/avatar via sender name click without touching blocks and handles 409', async () => {
    apiMocks.useRoomMasks.mockReturnValue({
      data: { status: 200, data: [sampleMask] },
      isPending: false,
    });
    apiMocks.editMessage.mockResolvedValueOnce({
      status: 200,
      data: { ...sampleMessage, revision: '2' },
      headers: new Headers(),
    });

    render(<RoomChat roomId="room-1" joined />);

    // Click editable message sender name directly
    fireEvent.click(screen.getByRole('button', { name: '林默' }));
    expect(screen.getByRole('dialog', { name: '更换消息面具与差分头像' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /震惊/ }));
    fireEvent.click(screen.getByRole('button', { name: '确认更换' }));

    await waitFor(() => {
      expect(apiMocks.editMessage).toHaveBeenCalledWith('msg-1', {
        expectedRevision: '1',
        presentation: {
          kind: 'mask',
          maskId: 'mask-1',
          avatarId: 'av-shock',
        },
        ooc: false,
      });
    });

    // 409 conflict displays notice and triggers resubscribe
    apiMocks.editMessage.mockRejectedValueOnce(
      new ApiError('Revision conflict', 409, { code: 'revision_conflict', message: 'conflict' }),
    );
    fireEvent.contextMenu(screen.getByText('原始发言内容'), { clientX: 50, clientY: 50 });
    fireEvent.click(screen.getByRole('menuitem', { name: '更换面具/差分' }));
    fireEvent.click(screen.getByRole('button', { name: '确认更换' }));
    await screen.findByText(/版本冲突/);
    expect(realtimeMocks.resubscribe).toHaveBeenCalledOnce();
  });

  it('supports single-step reorder and multi-select move after target message', async () => {
    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'm-1',
        position: 1024,
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '第一段' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'm-2',
        position: 2048,
        createdAt: '2026-01-01T12:01:00Z',
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '第二段' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'm-3',
        position: 3072,
        createdAt: '2026-01-01T12:02:00Z',
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '第三段' }] }],
      },
    ];

    render(<RoomChat roomId="room-1" joined />);

    // Single move up on m-2
    fireEvent.contextMenu(screen.getByText('第二段'), { clientX: 80, clientY: 80 });
    fireEvent.click(screen.getByRole('menuitem', { name: '上移一条' }));
    await waitFor(() => {
      expect(apiMocks.reorderMessages).toHaveBeenCalledWith('room-1', {
        messageIds: ['m-2'],
        beforeMessageId: 'm-1',
        expectedOrderRevision: '1',
      });
    });

    // Multi-select m-1 and m-2 via context menu + Ctrl+Click, then move after m-3
    fireEvent.contextMenu(screen.getByText('第一段'), { clientX: 80, clientY: 80 });
    fireEvent.click(screen.getByRole('menuitem', { name: '多选' }));
    expect(screen.getByRole('region', { name: '消息多选操作栏' })).toBeDefined();

    fireEvent.click(screen.getByText('第二段'), { ctrlKey: true });
    expect(screen.getByText(/已选 2 条消息/)).toBeDefined();

    fireEvent.contextMenu(screen.getByText('第三段'), { clientX: 80, clientY: 80 });
    fireEvent.click(screen.getByRole('menuitem', { name: '将选中消息移动到此消息下方' }));

    await waitFor(() => {
      expect(apiMocks.reorderMessages).toHaveBeenLastCalledWith('room-1', {
        messageIds: ['m-1', 'm-2'],
        afterMessageId: 'm-3',
        expectedOrderRevision: '1',
      });
    });
  });

  it('renders PresenceBar ordered by input > wait > leave, handles typing/idle/leave/manual transitions, and blocks presence for observers', () => {
    vi.useFakeTimers();
    realtimeMocks.presenceMembers = [
      { userId: 'u-3', status: 'leave' },
      { userId: 'u-2', status: 'input' },
    ];

    const { rerender } = render(<RoomChat roomId="room-1" joined />);
    const bar = screen.getByLabelText('房间在线状态');
    const text = bar.textContent ?? '';
    expect(text.indexOf('苏晚正在输入')).toBeGreaterThan(-1);
    expect(text.indexOf('陆沉暂离')).toBeGreaterThan(text.indexOf('苏晚正在输入'));

    // Typing debounces 300ms -> input; 10s -> idle; 5min -> leave
    const input = screen.getByLabelText('发言输入框');
    fireEvent.change(input, { target: { value: '正在思考动作' } });
    expect(realtimeMocks.sendPresence).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(realtimeMocks.sendPresence).toHaveBeenLastCalledWith('input', expect.any(String));

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(realtimeMocks.sendPresence).toHaveBeenLastCalledWith('idle', expect.any(String));

    act(() => {
      vi.advanceTimersByTime(5 * 60_000);
    });
    expect(realtimeMocks.sendPresence).toHaveBeenLastCalledWith('leave', expect.any(String));

    // Manual status dropdown -> wait; sending a message preserves manual wait status
    fireEvent.click(screen.getByRole('button', { name: '切换个人状态' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '等待扮演' }));
    expect(realtimeMocks.sendPresence).toHaveBeenLastCalledWith('wait', expect.any(String));

    realtimeMocks.sendPresence.mockClear();
    fireEvent.change(input, { target: { value: '我准备好了' } });
    act(() => {
      vi.advanceTimersByTime(350);
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(realtimeMocks.sendPresence).not.toHaveBeenCalledWith('idle', expect.any(String));
    expect(screen.getByRole('button', { name: '切换个人状态' }).textContent).toContain('等待扮演');

    // Manual status dropdown -> leave; sending a message preserves manual leave status
    fireEvent.click(screen.getByRole('button', { name: '切换个人状态' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '暂离' }));
    expect(realtimeMocks.sendPresence).toHaveBeenLastCalledWith('leave', expect.any(String));

    realtimeMocks.sendPresence.mockClear();
    fireEvent.change(input, { target: { value: '去倒杯水马上回来' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(realtimeMocks.sendPresence).not.toHaveBeenCalledWith('idle', expect.any(String));
    expect(screen.getByRole('button', { name: '切换个人状态' }).textContent).toContain('暂离');

    // Switching back to idle allows input -> idle reset on submit
    fireEvent.click(screen.getByRole('button', { name: '切换个人状态' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '空闲' }));
    realtimeMocks.sendPresence.mockClear();
    fireEvent.change(input, { target: { value: '回来了' } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(realtimeMocks.sendPresence).toHaveBeenLastCalledWith('input', expect.any(String));
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(realtimeMocks.sendPresence).toHaveBeenLastCalledWith('idle', expect.any(String));

    // Observer mode: read-only banner, disabled input, NEVER sends presence
    realtimeMocks.sendPresence.mockClear();
    rerender(<RoomChat roomId="room-1" joined isObserver />);
    expect(screen.getByText('你当前为观战（OB）身份，仅可阅读')).toBeDefined();
    expect((screen.getByLabelText('发言输入框') as HTMLInputElement).disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(realtimeMocks.sendPresence).not.toHaveBeenCalled();

    // Archived space banner
    rerender(<RoomChat roomId="room-1" joined spaceArchived />);
    expect(screen.getByText('空间已归档，当前仅供只读浏览')).toBeDefined();
  });

  it('debounces server-side search, renders collapsible results, and auto marks room read at bottom', async () => {
    vi.useFakeTimers();
    const matchedMsg: Message = {
      ...sampleMessage,
      messageId: 'msg-1',
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '密室钥匙藏在画后' }] }],
    };
    realtimeMocks.messages = [matchedMsg];
    apiMocks.useSearchMessages.mockReturnValue({
      data: { status: 200, data: { items: [matchedMsg] } },
      isFetching: false,
      isError: false,
    });

    const { rerender } = render(
      <RoomChat roomId="room-1" spaceId="space-1" unreadCount={1} joined query="钥匙" />,
    );
    expect(screen.getByRole('region', { name: '房间搜索结果' })).toBeDefined();

    // Advance past 300ms search debounce & 400ms mark-read debounce
    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(apiMocks.useSearchMessages).toHaveBeenLastCalledWith(
      'room-1',
      { q: '钥匙', limit: 50 },
      expect.objectContaining({ query: expect.objectContaining({ enabled: true }) }),
      expect.anything(),
    );
    expect(screen.getByText('共 1 条匹配')).toBeDefined();
    expect(apiMocks.markRoomRead).toHaveBeenCalledTimes(1);
    expect(apiMocks.markRoomRead).toHaveBeenLastCalledWith('room-1', {});

    // Dropping unreadCount to 0 does not trigger redundant markRoomRead
    rerender(<RoomChat roomId="room-1" spaceId="space-1" unreadCount={0} joined query="钥匙" />);
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(apiMocks.markRoomRead).toHaveBeenCalledTimes(1);

    // Reordering/adding a message advances changeVersion & orderRevision and re-marks read with {}
    realtimeMocks.messages = [{ ...matchedMsg, messageId: 'msg-2', position: 512 }, matchedMsg];
    realtimeMocks.orderRevision = '2';
    realtimeMocks.changeVersion = 2;
    rerender(<RoomChat roomId="room-1" spaceId="space-1" unreadCount={1} joined query="钥匙" />);
    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(apiMocks.markRoomRead).toHaveBeenCalledTimes(2);
    expect(apiMocks.markRoomRead).toHaveBeenLastCalledWith('room-1', {});

    // Returning tab to visible triggers a single markRoomRead
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    expect(apiMocks.markRoomRead).toHaveBeenCalledTimes(3);
    expect(apiMocks.markRoomRead).toHaveBeenLastCalledWith('room-1', {});
  });

  it('toggles between bubble and classic TRPG view styles with localStorage persistence and supports header search capsule', async () => {
    vi.useFakeTimers();
    const { container, unmount } = render(<RoomChat roomId="room-1" joined />);

    // Default view style is bubble
    expect(container.querySelector('[data-view-style="bubble"]')).not.toBeNull();
    const toggleBtn = screen.getByRole('button', { name: '切换聊天视图样式' });
    expect(toggleBtn.textContent).toContain('气泡流');

    // Toggle to classic TRPG flow
    fireEvent.click(toggleBtn);
    expect(container.querySelector('[data-view-style="classic"]')).not.toBeNull();
    expect(toggleBtn.textContent).toContain('跑团流');
    expect(globalThis.localStorage.getItem('narratable:chat-view-style')).toBe('classic');

    // Expand top-bar search capsule, type query, verify debounced search, then collapse
    fireEvent.click(screen.getByRole('button', { name: '搜索聊天记录' }));
    const searchInput = screen.getByRole('searchbox', { name: '搜索聊天记录' });
    fireEvent.change(searchInput, { target: { value: '原始' } });
    expect(screen.getByRole('region', { name: '房间搜索结果' })).toBeDefined();

    await act(async () => {
      vi.advanceTimersByTime(350);
    });
    expect(apiMocks.useSearchMessages).toHaveBeenLastCalledWith(
      'room-1',
      { q: '原始', limit: 50 },
      expect.objectContaining({ query: expect.objectContaining({ enabled: true }) }),
      expect.anything(),
    );

    fireEvent.click(screen.getByRole('button', { name: '收起搜索' }));
    expect(screen.queryByRole('region', { name: '房间搜索结果' })).toBeNull();

    // Remounting preserves persisted classic style
    unmount();
    const remounted = render(<RoomChat roomId="room-1" joined />);
    expect(remounted.container.querySelector('[data-view-style="classic"]')).not.toBeNull();
  });

  it('constrains identity/mask popover height with independent scrollable columns and pinned footer', () => {
    const manyMasks: RoomMaskView[] = Array.from({ length: 14 }, (_, idx) => ({
      ...sampleMask,
      maskId: `mask-${idx + 1}`,
      name: `面具角色 ${idx + 1}`,
    }));
    apiMocks.useRoomMasks.mockReturnValue({
      data: { status: 200, data: manyMasks },
      isPending: false,
    });

    render(<RoomChat roomId="room-1" joined onOpenMaskManager={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: '切换发言身份' }));
    const popover = screen.getByLabelText('切换面具与差分头像');
    expect(popover.className).toContain('h-[min(26rem,70dvh)]');
    expect(popover.className).toContain('sm:h-96');
    expect(popover.className).toContain('overflow-hidden');
    expect(popover.className).toContain('flex-col');

    const grid = popover.firstElementChild as HTMLElement;
    expect(grid.className).toContain('min-h-0');
    expect(grid.className).toContain('flex-1');
    expect(grid.className).toContain('overflow-hidden');

    const leftCol = grid.children[0] as HTMLElement;
    const rightCol = grid.children[1] as HTMLElement;
    expect(leftCol.className).toContain('min-h-0');
    expect(leftCol.className).toContain('overflow-y-auto');
    expect(leftCol.className).toContain('scroll-thin');
    expect(rightCol.className).toContain('min-h-0');
    expect(rightCol.className).toContain('overflow-y-auto');
    expect(rightCol.className).toContain('scroll-thin');

    const footer = popover.children[1] as HTMLElement;
    expect(footer.className).toContain('shrink-0');
    expect(screen.getByRole('button', { name: '管理面具' })).toBeDefined();
  });

  it('renders plugin dice/rule result messages as distinct emphasized cards separate from user speech', () => {
    realtimeMocks.messages = [
      sampleMessage,
      {
        ...sampleMessage,
        messageId: 'msg-result',
        source: 'result',
        canEdit: false,
        createdAt: '2026-01-01T12:00:10Z',
        blocks: [
          {
            type: 'paragraph',
            children: [{ type: 'text', text: '侦查检定：1D100 = 24 / 60（困难成功）' }],
          },
        ],
      },
    ];

    const { container } = render(<RoomChat roomId="room-1" joined />);
    const resultNode = container.querySelector(
      '[data-message-id="msg-result"][data-message-source="result"]',
    );
    expect(resultNode).not.toBeNull();
    expect(screen.getByText('规则判定结果')).toBeDefined();
    expect(screen.getByText('侦查检定：1D100 = 24 / 60（困难成功）')).toBeDefined();
    // Result message must not be merged into the preceding user speech group
    expect(container.querySelectorAll('article')).toHaveLength(2);
  });

  it('hides self mask from room mask picker, decouples IC/OOC via single-button toggle, supports bracket auto-OOC, and keeps self + OOC toggle in post-send popover', async () => {
    const selfMask: RoomMaskView = {
      maskId: 'mask-self',
      name: '林默',
      kind: 'self',
      canUse: true,
      isOwner: true,
      revision: '1',
      createdAt: '2026-01-01T00:00:00Z',
      characters: [],
      avatars: [],
    };
    const multiCardMask: RoomMaskView = {
      maskId: 'mask-orange',
      name: '池小橙',
      kind: 'role',
      canUse: true,
      isOwner: true,
      revision: '1',
      createdAt: '2026-01-01T00:01:00Z',
      defaultAvatarId: 'av-orange-1',
      activeRoomCharacterId: 'char-day1',
      avatars: [
        {
          avatarId: 'av-orange-1',
          maskId: 'mask-orange',
          label: '微笑',
          sortOrder: 0,
          createdAt: '2026-01-01T00:01:00Z',
          source: { kind: 'external', url: 'https://example.com/orange-smile.png' },
        },
        {
          avatarId: 'av-orange-2',
          maskId: 'mask-orange',
          label: '惊恐',
          sortOrder: 1,
          createdAt: '2026-01-01T00:01:00Z',
          source: { kind: 'external', url: 'https://example.com/orange-panic.png' },
        },
      ],
      characters: [
        {
          roomCharacterId: 'char-day1',
          kind: 'character',
          name: 'Day 1 初始',
          ruleId: 'coc7',
          revision: '1',
          canAct: true,
          isActive: true,
        },
        {
          roomCharacterId: 'char-day2',
          kind: 'character',
          name: 'Day 2 疯狂',
          ruleId: 'coc7',
          revision: '2',
          canAct: true,
          isActive: false,
        },
      ],
    };
    const unusableMask: RoomMaskView = {
      maskId: 'mask-locked',
      name: '不可用面具',
      kind: 'role',
      canUse: false,
      isOwner: false,
      revision: '1',
      createdAt: '2026-01-01T00:02:00Z',
      characters: [],
      avatars: [],
    };

    apiMocks.useRoomMasks.mockReturnValue({
      data: { status: 200, data: [selfMask, multiCardMask, unusableMask] },
      isPending: false,
    });
    apiMocks.setRoomMaskActiveCharacter.mockResolvedValueOnce({
      status: 200,
      data: {
        ...multiCardMask,
        activeRoomCharacterId: 'char-day2',
        characters: [
          { ...multiCardMask.characters![0]!, isActive: false },
          { ...multiCardMask.characters![1]!, isActive: true },
        ],
      },
      headers: new Headers(),
    });
    apiMocks.editMessage.mockResolvedValueOnce({
      status: 200,
      data: { ...sampleMessage, revision: '2', ooc: true },
      headers: new Headers(),
    });

    render(<RoomChat roomId="room-1" joined />);

    // Defaults to first role mask (IC mode), never self mask
    await waitFor(() => {
      expect(roomDraftStore.getDraft('room-1').selectedIdentity).toBe('mask:mask-orange');
    });

    const oocToggle = screen.getByRole('button', { name: '切换场内/场外' });
    expect(oocToggle.textContent).toBe('场内');
    expect(oocToggle.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('池小橙 · Day 1 初始')).toBeDefined();

    // Open identity picker -> ONLY role masks shown (self mask 林默 is hidden!)
    fireEvent.click(screen.getByRole('button', { name: '切换发言身份' }));
    const popover = screen.getByLabelText('切换面具与差分头像');
    expect(popover.textContent).toContain('房间面具');
    expect(popover.textContent).not.toContain('房间角色');
    expect(popover.textContent).not.toContain('账号身份');
    expect(popover.textContent).not.toContain('不可用面具');
    expect(popover.textContent).not.toContain('本人');

    const leftCol = popover.firstElementChild!.children[0] as HTMLElement;
    const maskButtons = Array.from(leftCol.querySelectorAll('button'));
    expect(maskButtons).toHaveLength(1);
    expect(maskButtons[0]?.textContent).toContain('池小橙');
    expect(maskButtons[0]?.textContent).toContain('coc7 · Day 1 初始');
    expect(maskButtons[0]?.textContent).toContain('2 张卡');

    const rightCol = popover.firstElementChild!.children[1] as HTMLElement;
    const day1Btn = within(rightCol).getByRole('button', { name: /Day 1 初始/ });
    const day2Btn = within(rightCol).getByRole('button', { name: /Day 2 疯狂/ });
    expect(day1Btn.getAttribute('aria-pressed')).toBe('true');
    expect(day2Btn.getAttribute('aria-pressed')).toBe('false');

    // Switch active character card to Day 2 疯狂
    fireEvent.click(day2Btn);
    await waitFor(() => {
      expect(apiMocks.setRoomMaskActiveCharacter).toHaveBeenCalledWith('room-1', 'mask-orange', {
        roomCharacterId: 'char-day2',
      });
    });
    expect(roomDraftStore.getDraft('room-1').selectedMaskCharacterId).toBe('char-day2');
    expect(day2Btn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('池小橙 · Day 2 疯狂')).toBeDefined();

    // Pick panic avatar variant and send a dice check command -> ooc: false + role mask + roomCharacterId
    fireEvent.click(screen.getByRole('button', { name: /惊恐/ }));
    const input = screen.getByLabelText('发言输入框');
    fireEvent.change(input, { target: { value: '.rc 侦查' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    expect(realtimeMocks.submitMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ooc: false,
        presentation: {
          kind: 'mask',
          maskId: 'mask-orange',
          avatarId: 'av-orange-2',
          roomCharacterId: 'char-day2',
        },
      }),
    );

    // Click single-button IC/OOC toggle -> switches to 场外, previews self mask, hides character card pill
    fireEvent.click(oocToggle);
    expect(oocToggle.textContent).toBe('场外');
    expect(oocToggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('池小橙 · Day 2 疯狂')).toBeNull();
    const identityBtn = screen.getByRole('button', { name: '切换发言身份' });
    expect(identityBtn.getAttribute('data-speaker-name')).toBe('林默');
    expect(identityBtn.getAttribute('title')).toBeNull();

    // Sending in manual OOC mode sends ooc: true with selfMask and preserves oocMode for subsequent messages
    fireEvent.change(input, { target: { value: '大家先喝口水' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(realtimeMocks.submitMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ooc: true,
        presentation: {
          kind: 'mask',
          maskId: 'mask-self',
        },
      }),
    );
    expect(oocToggle.textContent).toBe('场外');

    // Picking a role mask while in manual OOC automatically returns to IC (场内)
    fireEvent.click(screen.getByRole('button', { name: '切换发言身份' }));
    const popover2 = screen.getByLabelText('切换面具与差分头像');
    fireEvent.click(within(popover2).getByRole('button', { name: /池小橙/ }));
    expect(oocToggle.textContent).toBe('场内');
    expect(roomDraftStore.getDraft('room-1').oocMode).toBe(false);
    fireEvent.keyDown(document, { key: 'Escape' });

    // Auto bracket OOC (default enabled): typing leading bracket temporarily switches to 场外 and auto-returns to 场内 after send
    fireEvent.change(input, { target: { value: '（顺便问下检定难度' } });
    expect(oocToggle.textContent).toBe('场外');
    expect(screen.queryByText('池小橙 · Day 2 疯狂')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(realtimeMocks.submitMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ooc: true,
        presentation: {
          kind: 'mask',
          maskId: 'mask-self',
        },
      }),
    );
    expect(oocToggle.textContent).toBe('场内');

    // Disabling auto bracket OOC keeps parenthesized speech as IC (ooc: false + role mask)
    act(() => {
      saveAutoBracketOoc(false);
    });
    fireEvent.change(input, { target: { value: '（心想：这扇门不对劲）' } });
    expect(oocToggle.textContent).toBe('场内');
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(realtimeMocks.submitMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ooc: false,
        presentation: expect.objectContaining({
          kind: 'mask',
          maskId: 'mask-orange',
        }),
      }),
    );

    // Post-send presentation popover keeps 本人 option, auto-toggles OOC on mask pick, and submits ooc
    fireEvent.click(screen.getByRole('button', { name: '林默' }));
    const postDialog = screen.getByRole('dialog', { name: '更换消息面具与差分头像' });
    expect(postDialog.textContent).toContain('房间面具');
    expect(postDialog.textContent).toContain('本人');
    expect(postDialog.textContent).not.toContain('房间角色');
    expect(postDialog.textContent).not.toContain('账号身份');

    fireEvent.click(within(postDialog).getByRole('button', { name: /林默/ }));
    expect(
      within(postDialog).getByRole('button', { name: '场外' }).getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(within(postDialog).getByRole('button', { name: '确认更换' }));

    await waitFor(() => {
      expect(apiMocks.editMessage).toHaveBeenCalledWith('msg-1', {
        expectedRevision: '1',
        presentation: {
          kind: 'mask',
          maskId: 'mask-self',
        },
        ooc: true,
      });
    });
  });

  it('handles rooms without role masks gracefully and supports Alt+O/M/V/F global shortcuts', () => {
    const onOpenMaskManager = vi.fn();
    const disposeShortcuts = installGlobalShortcutListener();

    try {
      const { rerender } = render(
        <RoomChat roomId="room-1" joined onOpenMaskManager={onOpenMaskManager} />,
      );

      // No role masks -> defaults to 场外 (disabled) and shows empty role mask prompt + 管理面具
      const oocBtn = screen.getByRole('button', { name: '切换场内/场外' }) as HTMLButtonElement;
      expect(oocBtn.textContent).toBe('场外');
      expect(oocBtn.disabled).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: '切换发言身份' }));
      expect(screen.getAllByText('当前房间暂无角色面具').length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: '管理面具' })).toBeDefined();
      fireEvent.keyDown(document, { key: 'Escape' });

      // Provide a role mask and test keyboard shortcuts routed to active room scope
      apiMocks.useRoomMasks.mockReturnValue({
        data: { status: 200, data: [sampleMask] },
        isPending: false,
      });
      rerender(<RoomChat roomId="room-1" joined onOpenMaskManager={onOpenMaskManager} />);
      setActiveWindowInstance('room-1');

      expect(oocBtn.textContent).toBe('场内');
      fireEvent.keyDown(window, { key: 'o', code: 'KeyO', altKey: true });
      expect(oocBtn.textContent).toBe('场外');

      fireEvent.keyDown(window, { key: 'm', code: 'KeyM', altKey: true });
      expect(screen.getByLabelText('切换面具与差分头像')).toBeDefined();
      fireEvent.keyDown(window, { key: 'm', code: 'KeyM', altKey: true });
      expect(screen.queryByLabelText('切换面具与差分头像')).toBeNull();

      fireEvent.keyDown(window, { key: 'v', code: 'KeyV', altKey: true });
      expect(screen.getByText('公开（全房间）')).toBeDefined();
      fireEvent.keyDown(window, { key: 'v', code: 'KeyV', altKey: true });
      expect(screen.queryByText('公开（全房间）')).toBeNull();

      fireEvent.keyDown(window, { key: 'f', code: 'KeyF', ctrlKey: true });
      expect(screen.getByRole('searchbox', { name: '搜索聊天记录' })).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: '收起搜索' }));
      expect(screen.queryByRole('searchbox', { name: '搜索聊天记录' })).toBeNull();

      fireEvent.keyDown(window, { key: '/', code: 'Slash', altKey: true });
      expect(screen.getByRole('searchbox', { name: '搜索聊天记录' })).toBeDefined();
    } finally {
      disposeShortcuts();
      setActiveWindowInstance(null);
    }
  });

  it('distinguishes unveiled historical secrets from post-unveil secrets using spaceUnveiledAt', () => {
    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-unveiled-secret',
        createdAt: '2026-01-01T12:00:00Z',
        audience: { kind: 'members', memberIds: ['u-1'] },
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '历史暗骰记录' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'msg-still-secret',
        createdAt: '2026-01-01T12:05:00Z',
        audience: { kind: 'kp' },
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '重开后的新盲骰' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'msg-public',
        createdAt: '2026-01-01T11:59:00Z',
        audience: { kind: 'room' },
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '普通公开消息' }] }],
      },
    ];

    const { container } = render(
      <RoomChat roomId="room-1" joined spaceUnveiledAt="2026-01-01T12:02:00Z" />,
    );

    const unveiledBadge = container.querySelector('[data-unveiled="true"]');
    expect(unveiledBadge).not.toBeNull();
    expect(unveiledBadge?.textContent).toContain('已揭幕 · 原暗骰：林默 与 KP');
    expect(unveiledBadge?.className).toContain('bg-info/15');
    expect(unveiledBadge?.className).toContain('text-info');

    // Post-unveil secret remains locked and does NOT have 已揭幕 prefix
    expect(screen.getByText('仅 KP 可见')).toBeDefined();
    expect(screen.queryByText(/已揭幕 · 原仅 KP 可见/)).toBeNull();
  });

  it('saves a message as a personal clue via context menu dialog with folder creation and image extraction', async () => {
    apiMocks.useListClueFolders.mockReturnValue({
      data: {
        status: 200,
        data: [
          {
            folderId: 'folder-1',
            spaceId: 'space-1',
            name: '主线线索',
            sortOrder: 0,
            createdAt: '2026-01-01T00:00:00Z',
            clues: [],
          },
        ],
      },
      isPending: false,
    });

    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-clue-1',
        blocks: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'text',
                text: '书桌暗格里藏着一把染血的黄铜钥匙，手柄上刻着古老的太阳徽记与编号407。',
              },
            ],
          },
          {
            type: 'image',
            source: { kind: 'external', url: 'https://example.com/key.png' },
            alt: '黄铜钥匙照片',
          },
        ],
      },
    ];

    const { rerender } = render(<RoomChat roomId="room-1" spaceId="space-1" joined />);

    const msgNode = screen.getByText(/书桌暗格里藏着一把染血的黄铜钥匙/);
    fireEvent.contextMenu(msgNode, { clientX: 100, clientY: 120 });

    const saveMenuItem = screen.getByRole('menuitem', { name: '收藏为线索' });
    fireEvent.click(saveMenuItem);

    const dialog = screen.getByRole('dialog', { name: '收藏为线索' });
    const titleInput = within(dialog).getByLabelText('线索标题') as HTMLInputElement;
    expect(titleInput.value).toBe('书桌暗格里藏着一把染血的黄铜钥匙，手柄上刻着古老');
    expect(titleInput.value.length).toBe(24);

    const descInput = within(dialog).getByLabelText(/线索内容/) as HTMLTextAreaElement;
    expect(descInput.value).toContain('书桌暗格里藏着一把染血的黄铜钥匙');
    expect(descInput.value).toContain('[图片] 黄铜钥匙照片');
    expect(within(dialog).getByText('已提取消息附图')).toBeDefined();

    // Create a new folder inline
    fireEvent.change(within(dialog).getByLabelText('新建线索夹名称'), {
      target: { value: '地下室疑点' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '新建夹' }));
    await waitFor(() => {
      expect(apiMocks.createClueFolder).toHaveBeenCalledWith('space-1', { name: '地下室疑点' });
    });

    // Add personal note and submit
    fireEvent.change(within(dialog).getByLabelText('个人推理笔记'), {
      target: { value: '编号407可能对应四楼档案室' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '收藏线索' }));

    await waitFor(() => {
      expect(apiMocks.createSavedClue).toHaveBeenCalledWith('space-1', {
        folderId: 'folder-new',
        title: '书桌暗格里藏着一把染血的黄铜钥匙，手柄上刻着古老',
        description:
          '书桌暗格里藏着一把染血的黄铜钥匙，手柄上刻着古老的太阳徽记与编号407。\n[图片] 黄铜钥匙照片',
        note: '编号407可能对应四楼档案室',
        imageMedia: { kind: 'external', url: 'https://example.com/key.png' },
        sourceMessageId: 'msg-clue-1',
      });
    });

    await screen.findByText(/已收藏线索「书桌暗格里藏着一把染血的黄铜钥匙/);
    expect(screen.queryByRole('dialog', { name: '收藏为线索' })).toBeNull();

    // Observer, archived space, and missing spaceId must NOT show 收藏为线索 in context menu
    rerender(<RoomChat roomId="room-1" spaceId="space-1" joined isObserver />);
    fireEvent.contextMenu(screen.getByText(/编号407/), {
      clientX: 100,
      clientY: 120,
    });
    expect(screen.queryByRole('menuitem', { name: '收藏为线索' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });

    rerender(<RoomChat roomId="room-1" spaceId="space-1" joined spaceArchived />);
    fireEvent.contextMenu(screen.getByText(/编号407/), {
      clientX: 100,
      clientY: 120,
    });
    expect(screen.queryByRole('menuitem', { name: '收藏为线索' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });

    rerender(<RoomChat roomId="room-1" joined />);
    fireEvent.contextMenu(screen.getByText(/编号407/), {
      clientX: 100,
      clientY: 120,
    });
    expect(screen.queryByRole('menuitem', { name: '收藏为线索' })).toBeNull();
  });

  it('previews export content in LogExportDialog and exports standalone HTML report', () => {
    const createObjectUrl = vi.fn(() => 'blob:mock-html');
    const revokeObjectUrl = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectUrl,
      revokeObjectURL: revokeObjectUrl,
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-exp-1',
        createdAt: '2026-01-01T12:00:00Z',
        audience: { kind: 'kp' },
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '揭幕的秘密线索' }] }],
      },
    ];

    render(
      <RoomChat
        roomId="room-1"
        roomName="深夜书房"
        spaceUnveiledAt="2026-01-01T12:05:00Z"
        joined
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '导出记录' }));
    const dialog = screen.getByRole('dialog', { name: '导出跑团记录' });

    // Default Markdown live preview shows unveiled audience marker
    const mdPreview = within(dialog).getByLabelText('导出内容预览');
    expect(mdPreview.textContent).toContain('已揭幕 · 原仅 KP 可见');
    expect(mdPreview.textContent).toContain('揭幕的秘密线索');

    // Switch to standalone HTML report format
    fireEvent.click(within(dialog).getByRole('button', { name: '精排网页（.html）' }));
    const htmlPreview = within(dialog).getByLabelText('导出内容预览');
    expect(htmlPreview.textContent).toContain('深夜书房 · 跑团战报');
    expect(htmlPreview.textContent).toContain('已揭幕 · 原仅 KP 可见');

    fireEvent.click(within(dialog).getByRole('button', { name: '导出 .html' }));
    expect(createObjectUrl).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:mock-html');
    clickSpy.mockRestore();
  });

  it('renders grouped @mention picker aligned to roomMasks and visually distinguishes roleMask, other selfMask, and self-mention highlights', () => {
    const roleMask: RoomMaskView = {
      ...sampleMask,
      maskId: 'mask-role-yue',
      name: '月见璃',
      kind: 'role',
      activeRoomCharacterId: 'rc-yue',
      characters: [
        {
          roomCharacterId: 'rc-yue',
          kind: 'character',
          ruleId: 'coc7',
          name: '月见璃·主卡',
          revision: '1',
          isActive: true,
          canAct: true,
        },
      ],
    };
    const mySelfMask: RoomMaskView = {
      ...sampleMask,
      maskId: 'mask-self-linmo',
      name: '林默',
      kind: 'self',
      selfUserId: 'u-1',
      isOwner: true,
      characters: [],
      avatars: [],
    };
    const kpSelfMask: RoomMaskView = {
      ...sampleMask,
      maskId: 'mask-self-suwan',
      name: '苏晚',
      kind: 'self',
      selfUserId: 'u-2',
      isOwner: false,
      canUse: false,
      characters: [],
      avatars: [],
    };

    apiMocks.useRoomMasks.mockReturnValue({
      data: { status: 200, data: [roleMask, mySelfMask, kpSelfMask] },
      isPending: false,
    });

    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-mentions',
        blocks: [
          {
            type: 'paragraph',
            children: [
              { type: 'text', text: '场内呼叫 ' },
              { type: 'mention', targetId: 'mask-role-yue', targetKind: 'roleMask' },
              { type: 'text', text: '，场外提醒 ' },
              { type: 'mention', targetId: 'mask-self-suwan', targetKind: 'selfMask' },
              { type: 'text', text: ' 与 ' },
              { type: 'mention', targetId: 'mask-self-linmo', targetKind: 'selfMask' },
            ],
          },
        ],
      },
    ];

    const { container } = render(<RoomChat roomId="room-1" joined />);

    // 1. Distinct rendered chips in message stream
    const roleChip = container.querySelector('[data-mention-id="mask-role-yue"]');
    const otherSelfChip = container.querySelector('[data-mention-id="mask-self-suwan"]');
    const meSelfChip = container.querySelector('[data-mention-id="mask-self-linmo"]');

    expect(roleChip?.getAttribute('data-mention-kind')).toBe('roleMask');
    expect(roleChip?.getAttribute('data-mention-self')).toBeNull();
    expect(roleChip?.className).toContain('text-accent');
    expect(roleChip?.className).toContain('rounded-sm');
    expect(roleChip?.getAttribute('aria-label')).toContain('月见璃·主卡');
    expect(roleChip?.getAttribute('title')).toBeNull();

    expect(otherSelfChip?.getAttribute('data-mention-kind')).toBe('selfMask');
    expect(otherSelfChip?.getAttribute('data-mention-self')).toBeNull();
    expect(otherSelfChip?.className).toContain('text-info');
    expect(otherSelfChip?.className).toContain('rounded-sm');
    expect(otherSelfChip?.className).not.toContain('rounded-full');

    expect(meSelfChip?.getAttribute('data-mention-kind')).toBe('selfMask');
    expect(meSelfChip?.getAttribute('data-mention-self')).toBe('true');
    expect(meSelfChip?.className).toContain('text-warning');
    expect(meSelfChip?.className).toContain('font-medium');
    expect(meSelfChip?.className).toContain('rounded-sm');
    expect(meSelfChip?.className).not.toContain('rounded-full');

    // 2. Grouped @ picker shows both sections and forwards targetKind into insertMention
    fireEvent.click(screen.getByRole('button', { name: '提及成员或角色' }));
    const listbox = screen.getByRole('listbox', { name: '提及对象列表' });
    expect(within(listbox).getByText('角色面具（场内 / 代骰）')).toBeDefined();
    expect(within(listbox).getByText('成员本人（场外提醒）')).toBeDefined();

    fireEvent.click(within(listbox).getByRole('option', { name: /@月见璃/ }));
    expect(realtimeMocks.insertMention).toHaveBeenCalledWith('mask-role-yue', '月见璃', 'roleMask');

    fireEvent.click(screen.getByRole('button', { name: '提及成员或角色' }));
    const listbox2 = screen.getByRole('listbox', { name: '提及对象列表' });
    fireEvent.click(within(listbox2).getByRole('option', { name: /@苏晚/ }));
    expect(realtimeMocks.insertMention).toHaveBeenLastCalledWith(
      'mask-self-suwan',
      '苏晚',
      'selfMask',
    );
  });

  it('supports merged recall action, standalone recalled placeholder rows, restore, and KP clear placeholder', async () => {
    apiMocks.deleteMessage.mockResolvedValueOnce({
      status: 204,
      data: undefined,
      headers: new Headers(),
    });

    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-active',
        createdAt: '2026-01-01T12:00:00Z',
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '正常发言' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'msg-recalled-self',
        revision: '2',
        createdAt: '2026-01-01T12:00:10Z',
        recalled: true,
        recalledByOwner: false,
        canRecall: false,
        canRestore: true,
        canDelete: false,
        blocks: null,
      },
      {
        ...sampleMessage,
        messageId: 'msg-recalled-kp',
        revision: '3',
        createdAt: '2026-01-01T12:00:20Z',
        recalled: true,
        recalledByOwner: true,
        canRecall: false,
        canRestore: true,
        canDelete: true,
        blocks: null,
      },
    ];

    const { container } = render(<RoomChat roomId="room-1" joined />);

    // Recalled messages must stay standalone and never merge into adjacent speech group
    expect(container.querySelectorAll('article')).toHaveLength(3);
    const selfRow = container.querySelector(
      '[data-message-id="msg-recalled-self"][data-recalled="true"]',
    );
    const kpRow = container.querySelector(
      '[data-message-id="msg-recalled-kp"][data-recalled="true"]',
    );
    expect(selfRow).not.toBeNull();
    expect(kpRow).not.toBeNull();
    expect(selfRow?.textContent).toContain('林默 撤回了一条消息');
    expect(kpRow?.textContent).toContain('KP 撤回了一条 林默 的消息');

    // Tile action on normal message is merged 撤回 (no 删除 button)
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '撤回' }));
    await waitFor(() => {
      expect(apiMocks.recallMessage).toHaveBeenCalledWith('msg-active', { expectedRevision: '1' });
    });

    // Click 恢复 on self-recalled placeholder
    fireEvent.click(within(selfRow as HTMLElement).getByRole('button', { name: '恢复' }));
    await waitFor(() => {
      expect(apiMocks.restoreMessage).toHaveBeenCalledWith('msg-recalled-self', {
        expectedRevision: '2',
      });
    });

    // Non-KP row has no 清除占位; KP row opens ConfirmDialog with default focus on 取消 -> 确认清除 -> DELETE
    expect(within(selfRow as HTMLElement).queryByRole('button', { name: '清除占位' })).toBeNull();
    fireEvent.click(within(kpRow as HTMLElement).getByRole('button', { name: '清除占位' }));
    expect(apiMocks.deleteMessage).not.toHaveBeenCalled();
    const confirmDialog = screen.getByRole('dialog', { name: '永久清除撤回占位' });
    expect(document.activeElement).toBe(
      within(confirmDialog).getByRole('button', { name: '取消' }),
    );
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '确认清除' }));
    await waitFor(() => {
      expect(apiMocks.deleteMessage).toHaveBeenCalledWith('msg-recalled-kp', {
        expectedRevision: '3',
      });
    });
  });

  it('supports double-click inline quick edit for plain text (Enter saves, Esc cancels) and Composer edit for rich text', async () => {
    apiMocks.editMessage.mockResolvedValueOnce({
      status: 200,
      data: { ...sampleMessage, revision: '2' },
      headers: new Headers(),
    });

    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-plain',
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '普通纯文本消息' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'msg-rich',
        createdAt: '2026-01-01T12:10:00Z',
        blocks: [
          {
            type: 'paragraph',
            children: [{ type: 'text', text: '带加粗的富文本', marks: [{ type: 'bold' }] }],
          },
        ],
      },
    ];

    render(<RoomChat roomId="room-1" joined />);

    // Double-click plain text -> inline textarea; Esc cancels
    fireEvent.doubleClick(screen.getByText('普通纯文本消息'));
    const editor1 = screen.getByLabelText('快捷编辑消息') as HTMLTextAreaElement;
    expect(editor1.value).toBe('普通纯文本消息');
    fireEvent.keyDown(editor1, { key: 'Escape' });
    expect(screen.queryByLabelText('快捷编辑消息')).toBeNull();

    // Double-click again, edit text, press Enter -> saves via editMessageApi
    fireEvent.doubleClick(screen.getByText('普通纯文本消息'));
    const editor2 = screen.getByLabelText('快捷编辑消息') as HTMLTextAreaElement;
    fireEvent.change(editor2, { target: { value: '快捷修改后的纯文本' } });
    fireEvent.keyDown(editor2, { key: 'Enter' });

    await waitFor(() => {
      expect(apiMocks.editMessage).toHaveBeenCalledWith('msg-plain', {
        expectedRevision: '1',
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '快捷修改后的纯文本' }] }],
      });
    });
    await waitFor(() => {
      expect(screen.queryByLabelText('快捷编辑消息')).toBeNull();
    });

    // Double-click rich-text message -> opens full Composer edit mode & focuses RichField
    realtimeMocks.focusRichField.mockClear();
    fireEvent.doubleClick(screen.getByText('带加粗的富文本'));
    expect(screen.queryByLabelText('快捷编辑消息')).toBeNull();
    expect(screen.getByText('正在编辑消息')).toBeDefined();
    expect(realtimeMocks.focusRichField).toHaveBeenCalled();
  });

  it('supports drag-and-drop message reordering using MESSAGE_DRAG_MIME', async () => {
    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'm-1',
        position: 1024,
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '拖拽第一条' }] }],
      },
      {
        ...sampleMessage,
        messageId: 'm-2',
        position: 2048,
        createdAt: '2026-01-01T12:10:00Z',
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '拖拽第二条' }] }],
      },
    ];

    const { container } = render(<RoomChat roomId="room-1" joined />);
    const handles = screen.getAllByRole('button', { name: '拖动调整消息顺序' });
    expect(handles).toHaveLength(2);

    const transferStore = new Map<string, string>();
    const dataTransfer = {
      types: ['application/x-narratable-message-ids'],
      effectAllowed: 'none',
      dropEffect: 'none',
      setData: (mime: string, val: string) => {
        transferStore.set(mime, val);
      },
      getData: (mime: string) => transferStore.get(mime) ?? '',
    };

    fireEvent.dragStart(handles[0]!, { dataTransfer });
    expect(transferStore.get('application/x-narratable-message-ids')).toBe(JSON.stringify(['m-1']));

    const targetRow = container.querySelector('article[data-message-id="m-2"]') as HTMLElement;
    vi.spyOn(targetRow, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 400, 40));

    // Drop on bottom half -> absolute overlay indicator (zero CLS) & afterMessageId: 'm-2'
    fireEvent.dragOver(targetRow, { dataTransfer, clientY: 135 });
    expect(targetRow.querySelector('[data-drop-indicator="after"]')).not.toBeNull();
    expect(targetRow.className).not.toContain('border-b-2');
    fireEvent.drop(targetRow, { dataTransfer, clientY: 135 });

    await waitFor(() => {
      expect(apiMocks.reorderMessages).toHaveBeenCalledWith('room-1', {
        messageIds: ['m-1'],
        afterMessageId: 'm-2',
        expectedOrderRevision: '1',
      });
    });
  });

  it('sets draggable={false} on avatar images and allows KP to keep original self mask and upload custom avatar override', async () => {
    // Current user u-2 is KP (isOwner: true in roomMembers)
    apiMocks.useMe.mockReturnValue({
      data: { status: 200, data: { userId: 'u-2', username: 'suwan', name: '苏晚' } },
    });

    const playerSelfMask: RoomMaskView = {
      maskId: 'mask-player-self',
      name: '林默',
      kind: 'self',
      selfUserId: 'u-1',
      canUse: false,
      isOwner: false,
      revision: '1',
      createdAt: '2026-01-01T00:00:00Z',
      defaultAvatarId: 'av-p1',
      characters: [],
      avatars: [
        {
          avatarId: 'av-p1',
          maskId: 'mask-player-self',
          label: '常服',
          sortOrder: 0,
          createdAt: '2026-01-01T00:00:00Z',
          source: { kind: 'external', url: 'https://example.com/p1.png' },
        },
        {
          avatarId: 'av-p2',
          maskId: 'mask-player-self',
          label: '战损',
          sortOrder: 1,
          createdAt: '2026-01-01T00:00:00Z',
          source: { kind: 'external', url: 'https://example.com/p2.png' },
        },
      ],
    };
    const kpMask: RoomMaskView = {
      ...sampleMask,
      maskId: 'mask-kp',
      name: '守密人NPC',
      canUse: true,
    };

    apiMocks.useRoomMasks.mockReturnValue({
      data: { status: 200, data: [kpMask, playerSelfMask] },
      isPending: false,
    });
    apiMocks.editMessage.mockResolvedValueOnce({
      status: 200,
      data: { ...sampleMessage, revision: '2' },
      headers: new Headers(),
    });

    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-player',
        maskId: 'mask-player-self',
        senderSnapshot: {
          name: '林默',
          avatar: '',
          avatarMedia: { kind: 'external', url: 'https://example.com/p2.png' },
        },
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '玩家发言' }] }],
      },
    ];

    const { container } = render(<RoomChat roomId="room-1" joined />);

    // Avatar <img> in message stream must have draggable={false}
    const streamImg = container.querySelector('article img') as HTMLImageElement;
    expect(streamImg).not.toBeNull();
    expect(streamImg.getAttribute('draggable')).toBe('false');

    // KP clicks sender name -> popover keeps player's original self mask on top & pre-selects av-p2
    fireEvent.click(screen.getByRole('button', { name: '林默' }));
    const dialog = screen.getByRole('dialog', { name: '更换消息面具与差分头像' });
    expect(within(dialog).getByText('原发言')).toBeDefined();
    expect(within(dialog).getByRole('button', { name: /战损/ }).className).toContain(
      'border-accent',
    );

    // Every avatar <img> inside popover also has draggable={false}
    const popoverImgs = Array.from(dialog.querySelectorAll('img'));
    expect(popoverImgs.length).toBeGreaterThan(0);
    for (const img of popoverImgs) {
      expect(img.getAttribute('draggable')).toBe('false');
    }

    // Upload a custom temporary avatar override and confirm
    const fileInput = within(dialog).getByLabelText('上传临时立绘或头像文件') as HTMLInputElement;
    const avatarFile = new File([new Uint8Array([1, 2, 3])], 'custom.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [avatarFile] } });

    await within(dialog).findByRole('button', { name: '清除上传' });
    fireEvent.click(within(dialog).getByRole('button', { name: '确认更换' }));

    await waitFor(() => {
      expect(apiMocks.editMessage).toHaveBeenCalledWith('msg-player', {
        expectedRevision: '1',
        presentation: {
          kind: 'mask',
          maskId: 'mask-player-self',
          avatarId: 'av-p2',
          avatarMedia: { kind: 'asset', assetId: 'asset-uploaded-avatar' },
        },
        ooc: false,
      });
    });
  });

  it('opens full MessageContextMenu from TileActions More button and auto-dismisses long-press reveal', () => {
    vi.useFakeTimers();
    const { container } = render(<RoomChat roomId="room-1" spaceId="space-1" joined />);

    // Clicking the More button opens the full context menu without requiring right-click
    const moreBtn = screen.getByRole('button', { name: '更多操作' });
    fireEvent.click(moreBtn);
    const menu = screen.getByRole('menu', { name: '消息操作菜单' });
    expect(within(menu).getByRole('menuitem', { name: '收藏为线索' })).toBeDefined();
    expect(within(menu).getByRole('menuitem', { name: '复制文本' })).toBeDefined();
    expect(within(menu).getByRole('menuitem', { name: '更换面具/差分' })).toBeDefined();
    expect(within(menu).getByRole('menuitem', { name: '多选' })).toBeDefined();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: '消息操作菜单' })).toBeNull();

    // Long-press touch reveal sets opacity-100 and auto-dismisses on Escape / outside pointerdown / scroll / blur
    const article = container.querySelector('article[data-message-id="msg-1"]') as HTMLElement;
    const actionsBar = moreBtn.parentElement as HTMLElement;
    expect(actionsBar.className).not.toContain('pointer-events-auto opacity-100');

    fireEvent.pointerDown(article, { pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(actionsBar.className).toContain('pointer-events-auto opacity-100');

    // Escape dismisses revealed state
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(actionsBar.className).not.toContain('pointer-events-auto opacity-100');

    // Reveal again -> outside pointerdown dismisses
    fireEvent.pointerDown(article, { pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(actionsBar.className).toContain('pointer-events-auto opacity-100');
    fireEvent.pointerDown(document.body);
    expect(actionsBar.className).not.toContain('pointer-events-auto opacity-100');

    // Reveal again -> window blur dismisses
    fireEvent.pointerDown(article, { pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(actionsBar.className).toContain('pointer-events-auto opacity-100');
    fireEvent.blur(window);
    expect(actionsBar.className).not.toContain('pointer-events-auto opacity-100');
  });

  it('portals identity popover to document.body and collapses overflow PresenceBar inline items into +N', () => {
    apiMocks.useRoomMasks.mockReturnValue({
      data: { status: 200, data: [sampleMask] },
      isPending: false,
    });
    realtimeMocks.presenceMembers = [
      { userId: 'u-2', status: 'input' },
      { userId: 'u-3', status: 'wait' },
      { userId: 'u-4', status: 'leave' },
      { userId: 'u-5', status: 'leave' },
    ];

    const { container } = render(<RoomChat roomId="room-1" joined />);

    // PresenceBar inline collapses 4 active members into 2 visible + "+2" overflow badge
    const presenceBar = screen.getByLabelText('房间在线状态');
    expect(presenceBar.className).toContain('flex-nowrap');
    expect(within(presenceBar).getByText('+2')).toBeDefined();

    // Identity popover mounts directly in document.body (outside RoomChat overflow-hidden container)
    fireEvent.click(screen.getByRole('button', { name: '切换发言身份' }));
    const popover = screen.getByLabelText('切换面具与差分头像');
    expect(popover.parentElement).toBe(document.body);
    expect(container.contains(popover)).toBe(false);
  });

  it('portals PresenceBar status menu, CommandAutocomplete, and ZoomImage with Esc stack & fixed-height overlays', () => {
    realtimeMocks.messages = [
      {
        ...sampleMessage,
        messageId: 'msg-img-1',
        blocks: [
          {
            type: 'image',
            source: { kind: 'external', url: 'https://example.com/scene.png' },
            alt: '大厅线索图',
          },
        ],
      },
    ];

    const { container } = render(<RoomChat roomId="room-1" spaceId="space-1" joined />);

    // 1. PresenceBar status menu portals to document.body and closes on Escape
    fireEvent.click(screen.getByRole('button', { name: '切换个人状态' }));
    const presenceMenu = screen.getByRole('menu', { name: '手动状态选择' });
    expect(presenceMenu.parentElement).toBe(document.body);
    expect(container.contains(presenceMenu)).toBe(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: '手动状态选择' })).toBeNull();

    // 2. Audience popover uses fixed h-80 frame across mode switches
    fireEvent.click(screen.getByRole('button', { name: '切换可见受众' }));
    const audiencePop = screen.getByLabelText('切换可见受众', { selector: 'div' });
    expect(audiencePop.className).toContain('h-80');
    expect(audiencePop.className).toContain('overflow-hidden');
    fireEvent.click(within(audiencePop).getByText('私语（指定成员）'));
    expect(audiencePop.className).toContain('h-80');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('私语（指定成员）')).toBeNull();

    // 3. CommandAutocomplete portals to document.body without keyboard tutorial footer
    const input = screen.getByLabelText('发言输入框');
    fireEvent.change(input, { target: { value: '.' } });
    const cmdList = screen.getByRole('listbox', { name: '指令补全' });
    expect(cmdList.parentElement).toBe(document.body);
    expect(container.contains(cmdList)).toBe(false);
    expect(screen.queryByText(/Enter \/ Tab 补全/)).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: '指令补全' })).toBeNull();

    // 4. ZoomImage portals to document.body with bg-backdrop and closes on Escape
    fireEvent.click(screen.getByRole('button', { name: /大厅线索图/ }));
    const zoomOverlay = screen.getByRole('button', { name: '关闭大图' });
    expect(zoomOverlay.parentElement).toBe(document.body);
    expect(zoomOverlay.className).toContain('bg-backdrop');
    expect(zoomOverlay.className).not.toContain('bg-app-bg/95');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: '关闭大图' })).toBeNull();

    // 5. SaveClueFromMessageDialog uses custom Select (zero native <select>)
    fireEvent.contextMenu(screen.getByText('大厅线索图'), { clientX: 80, clientY: 90 });
    fireEvent.click(screen.getByRole('menuitem', { name: '收藏为线索' }));
    const clueDialog = screen.getByRole('dialog', { name: '收藏为线索' });
    expect(clueDialog.querySelector('select')).toBeNull();
    expect(within(clueDialog).getByRole('combobox', { name: '归属线索夹' })).toBeDefined();
  });
});
