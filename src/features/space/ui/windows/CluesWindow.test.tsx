/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClueFolder, Room, Space, SpaceClue } from '@/api/model';
import { CluesWindow } from './CluesWindow';

const createSpaceClueMutate = vi.hoisted(() => vi.fn());
const updateSpaceClueMutate = vi.hoisted(() => vi.fn());
const deleteSpaceClueMutate = vi.hoisted(() => vi.fn());
const publishSpaceClueMutate = vi.hoisted(() => vi.fn());
const createFolderMutate = vi.hoisted(() => vi.fn());
const updateFolderMutate = vi.hoisted(() => vi.fn());
const deleteFolderMutate = vi.hoisted(() => vi.fn());
const createSavedClueMutate = vi.hoisted(() => vi.fn());
const updateSavedClueMutate = vi.hoisted(() => vi.fn());
const deleteSavedClueMutate = vi.hoisted(() => vi.fn());

let mockUserId = 'u-kp';
let mockSpaceClues: SpaceClue[] = [];
let mockClueFolders: ClueFolder[] = [];

vi.mock('@/features/resources', () => ({
  uploadMediaFile: vi.fn(async () => ({ assetId: 'asset-img-1' })),
  useMediaSource: (source?: { kind: string; assetId?: string; url?: string }) => ({
    url: source ? 'blob:clue-image' : undefined,
    loading: false,
    failed: false,
  }),
}));

vi.mock('@/api', () => ({
  getListSpaceCluesQueryKey: (spaceId: string) => ['spaceClues', spaceId],
  getListClueFoldersQueryKey: (spaceId: string) => ['clueFolders', spaceId],
  useMe: () => ({
    data: { status: 200, data: { userId: mockUserId, username: 'user', name: '测试用户' } },
  }),
  useListSpaceClues: () => ({
    data: { status: 200, data: mockSpaceClues },
  }),
  useListClueFolders: () => ({
    data: { status: 200, data: mockClueFolders },
  }),
  useSpaceMembers: () => ({
    data: {
      status: 200,
      data: [
        { userId: 'u-kp', name: '守密人', isOwner: true, role: 'owner', joined: true },
        { userId: 'u-pl', name: '林夏', isOwner: false, role: 'member', joined: true },
      ],
    },
  }),
  useCreateSpaceClue: () => ({ mutateAsync: createSpaceClueMutate, isPending: false }),
  useUpdateSpaceClue: () => ({ mutateAsync: updateSpaceClueMutate, isPending: false }),
  useDeleteSpaceClue: () => ({ mutateAsync: deleteSpaceClueMutate, isPending: false }),
  usePublishSpaceClue: () => ({ mutateAsync: publishSpaceClueMutate, isPending: false }),
  useCreateClueFolder: () => ({ mutateAsync: createFolderMutate, isPending: false }),
  useUpdateClueFolder: () => ({ mutateAsync: updateFolderMutate, isPending: false }),
  useDeleteClueFolder: () => ({ mutateAsync: deleteFolderMutate, isPending: false }),
  useCreateSavedClue: () => ({ mutateAsync: createSavedClueMutate, isPending: false }),
  useUpdateSavedClue: () => ({ mutateAsync: updateSavedClueMutate, isPending: false }),
  useDeleteSavedClue: () => ({ mutateAsync: deleteSavedClueMutate, isPending: false }),
}));

const sampleSpace: Space = {
  spaceId: 'space-1',
  name: '阿卡姆迷案',
  description: '',
  ownerId: 'u-kp',
  firstRoomId: 'room-1',
  pluginId: 'coc7',
  pluginVersion: '0.1.0',
  allowCustomBotMask: false,
  frozen: false,
  archived: false,
  myRole: 'owner',
};

const sampleRooms: Room[] = [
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
];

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
  mockUserId = 'u-kp';
  mockSpaceClues = [
    {
      clueId: 'clue-1',
      spaceId: 'space-1',
      title: '带血的怀表',
      description: '指针停在午夜两点半。',
      kpNote: '困难侦查可见内部刻字 1924。',
      revealed: false,
      revision: '1',
      createdBy: 'u-kp',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      clueId: 'clue-2',
      spaceId: 'space-1',
      title: '教堂邀请函',
      description: '署名未知的漆封信件。',
      revealed: true,
      revision: '2',
      createdBy: 'u-kp',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];
  mockClueFolders = [
    {
      folderId: 'folder-1',
      spaceId: 'space-1',
      name: '关键物证',
      sortOrder: 0,
      createdAt: '2026-01-01T00:00:00Z',
      clues: [
        {
          savedClueId: 'saved-1',
          spaceId: 'space-1',
          folderId: 'folder-1',
          title: '图书馆借阅卡',
          description: '借书人是老管家。',
          note: '怀疑管家提前翻阅过禁书。',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
    },
  ];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CluesWindow', () => {
  it('allows KP to create, toggle reveal, publish to room, and delete space clues', async () => {
    createSpaceClueMutate.mockResolvedValue({ status: 200, data: mockSpaceClues[0] });
    updateSpaceClueMutate.mockResolvedValue({
      status: 200,
      data: { ...mockSpaceClues[0], revealed: true },
    });
    publishSpaceClueMutate.mockResolvedValue({
      status: 200,
      data: { clue: mockSpaceClues[0], receipt: { status: 'accepted' } },
    });
    deleteSpaceClueMutate.mockResolvedValue({ status: 200, data: { ok: true } });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CluesWindow
          spaceId="space-1"
          space={sampleSpace}
          rooms={sampleRooms}
          activeRoomId="room-1"
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText('带血的怀表')).toBeDefined();
    expect(screen.getByText('仅守密人可见')).toBeDefined();
    expect(screen.getByText('困难侦查可见内部刻字 1924。')).toBeDefined();
    expect(screen.getByText('已揭示')).toBeDefined();

    // Create a new clue
    fireEvent.click(screen.getByRole('button', { name: '新建线索' }));
    fireEvent.change(screen.getByLabelText('线索标题'), { target: { value: '地下室钥匙' } });
    fireEvent.change(screen.getByLabelText('线索描述'), {
      target: { value: '生锈的黄铜钥匙' },
    });
    fireEvent.change(screen.getByLabelText('仅守密人可见备注'), {
      target: { value: '可打开祭坛暗门' },
    });
    fireEvent.click(screen.getByRole('button', { name: '创建线索' }));

    await waitFor(() => {
      expect(createSpaceClueMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        data: {
          title: '地下室钥匙',
          description: '生锈的黄铜钥匙',
          kpNote: '可打开祭坛暗门',
          imageMedia: undefined,
          revealed: false,
        },
      });
    });

    // Reveal first clue
    fireEvent.click(screen.getByRole('button', { name: '揭示' }));
    await waitFor(() => {
      expect(updateSpaceClueMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        clueId: 'clue-1',
        data: { expectedRevision: '1', revealed: true },
      });
    });

    // Publish first clue to room
    const publishButtons = screen.getAllByRole('button', { name: '投放到房间' });
    fireEvent.click(publishButtons[0]!);
    fireEvent.click(screen.getByRole('button', { name: '确认投放' }));
    await waitFor(() => {
      expect(publishSpaceClueMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        clueId: 'clue-1',
        data: {
          roomId: 'room-1',
          audience: { kind: 'room' },
          revealClue: true,
        },
      });
    });

    // Delete first clue (2-step confirm)
    const deleteButtons = screen.getAllByRole('button', { name: '删除' });
    fireEvent.click(deleteButtons[0]!);
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(deleteSpaceClueMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        clueId: 'clue-1',
      });
    });
  });

  it('allows PL to bookmark revealed clues and manage personal clue folders & reasoning notes', async () => {
    mockUserId = 'u-pl';
    mockSpaceClues = [mockSpaceClues[1]!];
    createSavedClueMutate.mockResolvedValue({
      status: 200,
      data: { savedClueId: 'saved-new', folderId: 'folder-1', title: '教堂邀请函' },
    });
    createFolderMutate.mockResolvedValue({
      status: 200,
      data: { folderId: 'folder-2', spaceId: 'space-1', name: '人物关系', clues: [], sortOrder: 1 },
    });
    updateSavedClueMutate.mockResolvedValue({
      status: 200,
      data: { savedClueId: 'saved-1' },
    });
    deleteSavedClueMutate.mockResolvedValue({ status: 200, data: { ok: true } });

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CluesWindow
          spaceId="space-1"
          space={{ ...sampleSpace, myRole: 'member' }}
          rooms={sampleRooms}
          activeRoomId="room-1"
        />
      </QueryClientProvider>,
    );

    // Bookmark space clue
    fireEvent.click(screen.getByRole('button', { name: '收藏到我的线索夹' }));
    await waitFor(() => {
      expect(createSavedClueMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        data: {
          title: '教堂邀请函',
          description: '署名未知的漆封信件。',
          imageMedia: undefined,
          sourceClueId: 'clue-2',
          folderId: 'folder-1',
        },
      });
    });

    // Switch to personal folders tab
    fireEvent.click(screen.getByRole('tab', { name: /我的线索夹/ }));
    expect(screen.getByText('图书馆借阅卡')).toBeDefined();
    expect(screen.getByText('怀疑管家提前翻阅过禁书。')).toBeDefined();

    // Create new folder
    fireEvent.click(screen.getByRole('button', { name: '新建线索夹' }));
    fireEvent.change(screen.getByLabelText('新线索夹名称'), { target: { value: '人物关系' } });
    fireEvent.click(screen.getByRole('button', { name: '创建' }));
    await waitFor(() => {
      expect(createFolderMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        data: { name: '人物关系' },
      });
    });

    // Edit saved clue reasoning note
    fireEvent.click(screen.getByRole('button', { name: '全部 (1)' }));
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    fireEvent.change(screen.getByLabelText('推理笔记'), {
      target: { value: '管家与午夜失踪案直接相关' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存笔记' }));
    await waitFor(() => {
      expect(updateSavedClueMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        savedClueId: 'saved-1',
        data: {
          title: '图书馆借阅卡',
          description: '借书人是老管家。',
          note: '管家与午夜失踪案直接相关',
          folderId: 'folder-1',
        },
      });
    });

    // Delete saved clue requires ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    expect(deleteSavedClueMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(deleteSavedClueMutate).toHaveBeenCalledWith({
        spaceId: 'space-1',
        savedClueId: 'saved-1',
      });
    });
  });

  it('keeps observer read-only without bookmark or folder mutation controls', () => {
    mockUserId = 'u-ob';
    mockSpaceClues = [mockSpaceClues[1]!];
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CluesWindow
          spaceId="space-1"
          space={{ ...sampleSpace, myRole: 'observer' }}
          rooms={sampleRooms}
          activeRoomId="room-1"
        />
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('button', { name: '收藏到我的线索夹' })).toBeNull();
    expect(screen.queryByRole('button', { name: '新建线索' })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: /我的线索夹/ }));
    expect(screen.getByText('观战只读')).toBeDefined();
    expect(screen.queryByRole('button', { name: '新建线索夹' })).toBeNull();
  });

  it('disables already-bookmarked space clue button to prevent duplicates and opens note editor on direct click', () => {
    mockUserId = 'u-pl';
    mockSpaceClues = [mockSpaceClues[1]!];
    mockClueFolders = [
      {
        folderId: 'folder-1',
        spaceId: 'space-1',
        name: '关键物证',
        sortOrder: 0,
        createdAt: '2026-01-01T00:00:00Z',
        clues: [
          {
            savedClueId: 'saved-1',
            spaceId: 'space-1',
            folderId: 'folder-1',
            sourceClueId: 'clue-2',
            title: '教堂邀请函',
            description: '署名未知的漆封信件。',
            note: '',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
      },
    ];

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CluesWindow
          spaceId="space-1"
          space={{ ...sampleSpace, myRole: 'member' }}
          rooms={sampleRooms}
          activeRoomId="room-1"
        />
      </QueryClientProvider>,
    );

    const savedBtn = screen.getByRole('button', { name: '已收藏' }) as HTMLButtonElement;
    expect(savedBtn.disabled).toBe(true);
    fireEvent.click(savedBtn);
    expect(createSavedClueMutate).not.toHaveBeenCalled();

    // Direct click on reasoning note block opens inline edit
    fireEvent.click(screen.getByRole('tab', { name: /我的线索夹/ }));
    fireEvent.click(screen.getByRole('button', { name: '编辑推理笔记 教堂邀请函' }));
    expect(screen.getByLabelText('推理笔记')).toBeDefined();
  });
});
