import { useQueryClient } from '@tanstack/react-query';
import {
  BookmarkCheck,
  BookmarkPlus,
  Eye,
  EyeOff,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  Lock,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  getListClueFoldersQueryKey,
  getListSpaceCluesQueryKey,
  useCreateClueFolder,
  useCreateSavedClue,
  useCreateSpaceClue,
  useDeleteClueFolder,
  useDeleteSavedClue,
  useDeleteSpaceClue,
  useListClueFolders,
  useListSpaceClues,
  useMe,
  usePublishSpaceClue,
  useSpaceMembers,
  useUpdateClueFolder,
  useUpdateSavedClue,
  useUpdateSpaceClue,
} from '@/api';
import type {
  Member,
  PublishSpaceClueAudience,
  Room,
  SavedClue,
  Space,
  SpaceClue,
} from '@/api/model';
import { AutoHideScrollArea } from '@/components/ui/auto-hide-scroll-area';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { uploadMediaFile, useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';

type CluesTab = 'space' | 'folders';
type Notice = { kind: 'success' | 'error'; text: string };
type ImagePreviewState = { title: string; source: MediaSource };

function ClueImageThumb({
  source,
  title,
  onPreview,
}: {
  source?: MediaSource;
  title: string;
  onPreview: (preview: ImagePreviewState) => void;
}) {
  const media = useMediaSource(source);
  if (!source) return null;

  return (
    <button
      type="button"
      aria-label={`查看大图 ${title}`}
      onClick={() => onPreview({ title, source })}
      className="group relative block h-36 w-full max-w-64 cursor-pointer overflow-hidden rounded-thumb border border-border-subtle bg-surface-muted text-left transition-opacity hover:opacity-95 focus-visible:ring-2 focus-visible:ring-accent"
    >
      {media.url ? (
        <img src={media.url} alt={title} className="size-full object-cover" />
      ) : (
        <div className="grid size-full place-items-center text-xs text-text-muted">
          {media.failed ? '图片加载失败' : '图片加载中…'}
        </div>
      )}
    </button>
  );
}

function ClueImagePreviewDialog({
  preview,
  onClose,
}: {
  preview: ImagePreviewState;
  onClose: () => void;
}) {
  const media = useMediaSource(preview.source);
  return (
    <Dialog title={preview.title} onClose={onClose} className="max-w-3xl">
      <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-card bg-app-bg p-2">
        {media.url ? (
          <img
            src={media.url}
            alt={preview.title}
            className="max-h-[65vh] max-w-full rounded-thumb object-contain"
          />
        ) : (
          <p className="py-12 text-sm text-text-muted">
            {media.failed ? '图片加载失败' : '图片加载中…'}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function PublishClueDialog({
  spaceId,
  clue,
  rooms,
  defaultRoomId,
  members,
  onClose,
  onPublished,
}: {
  spaceId: string;
  clue: SpaceClue;
  rooms: Room[];
  defaultRoomId?: string;
  members: Member[];
  onClose: () => void;
  onPublished: (text: string) => void;
}) {
  const queryClient = useQueryClient();
  const publishMutation = usePublishSpaceClue();
  const [targetRoomId, setTargetRoomId] = useState(defaultRoomId ?? rooms[0]?.roomId ?? '');
  const [audienceKind, setAudienceKind] = useState<'room' | 'kp' | 'members'>('room');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [revealClue, setRevealClue] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function toggleMember(userId: string) {
    setSelectedMemberIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!targetRoomId) {
      setError('请选择目标房间');
      return;
    }
    if (audienceKind === 'members' && selectedMemberIds.length === 0) {
      setError('请至少选择一名目标成员');
      return;
    }
    setError(null);
    const audience: PublishSpaceClueAudience =
      audienceKind === 'members'
        ? { kind: 'members', memberIds: selectedMemberIds }
        : { kind: audienceKind };
    try {
      unwrapApiResponse(
        await publishMutation.mutateAsync({
          spaceId,
          clueId: clue.clueId,
          data: {
            roomId: targetRoomId,
            audience,
            revealClue,
          },
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getListSpaceCluesQueryKey(spaceId) });
      const targetRoomName = rooms.find((r) => r.roomId === targetRoomId)?.name ?? '目标房间';
      onPublished(`已将线索「${clue.title}」投放到 ${targetRoomName}。`);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '投放线索失败');
    }
  }

  return (
    <Dialog
      title={`投放到房间：${clue.title}`}
      onClose={onClose}
      closeDisabled={publishMutation.isPending}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
        {error ? (
          <p role="alert" className="rounded-control bg-danger/10 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        ) : null}

        <Field>
          <FieldLabel htmlFor="publish-clue-room">目标房间</FieldLabel>
          <select
            id="publish-clue-room"
            aria-label="目标房间"
            value={targetRoomId}
            onChange={(e) => setTargetRoomId(e.target.value)}
            disabled={publishMutation.isPending}
            className="w-full cursor-pointer rounded-control border border-border bg-surface px-3 py-2 text-sm text-text outline-none focus:border-accent"
          >
            {rooms.map((room) => (
              <option key={room.roomId} value={room.roomId}>
                {room.name}
                {room.visibility === 'private' ? ' [私密]' : ''}
              </option>
            ))}
          </select>
        </Field>

        <Field>
          <FieldLabel>可见受众</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { value: 'room', label: '公开（房间全员）' },
                { value: 'kp', label: '仅 KP' },
                { value: 'members', label: '指定成员' },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={audienceKind === option.value}
                onClick={() => setAudienceKind(option.value)}
                className={cn(
                  'cursor-pointer rounded-control border px-3 py-1.5 text-xs font-medium transition-colors',
                  audienceKind === option.value
                    ? 'border-accent bg-accent/15 text-accent'
                    : 'border-border-subtle bg-surface-muted/60 text-text-muted hover:text-text',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </Field>

        {audienceKind === 'members' ? (
          <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto rounded-control border border-border-subtle bg-surface-muted/40 p-2.5">
            {members.length === 0 ? (
              <p className="text-xs text-text-muted">暂无空间成员可选。</p>
            ) : (
              members.map((member) => (
                <label
                  key={member.userId}
                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-xs text-text hover:bg-surface-muted"
                >
                  <input
                    type="checkbox"
                    checked={selectedMemberIds.includes(member.userId)}
                    onChange={() => toggleMember(member.userId)}
                  />
                  <span>{member.name}</span>
                  <span className="text-text-muted">
                    ({member.isOwner ? 'KP' : member.role === 'observer' ? 'OB' : 'PL'})
                  </span>
                </label>
              ))
            )}
          </div>
        ) : null}

        <label className="flex cursor-pointer items-center gap-2 text-xs text-text">
          <input
            type="checkbox"
            checked={revealClue}
            onChange={(e) => setRevealClue(e.target.checked)}
            disabled={publishMutation.isPending}
          />
          <span>同时设为已揭示（让玩家在线索板中也能看到）</span>
        </label>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={publishMutation.isPending}>
            取消
          </Button>
          <Button type="submit" size="sm" disabled={publishMutation.isPending || !targetRoomId}>
            <Send className="icon-stroke size-3.5" aria-hidden="true" />
            {publishMutation.isPending ? '投放中…' : '确认投放'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function CluesWindow({
  spaceId,
  space,
  rooms,
  activeRoomId,
}: {
  spaceId: string;
  space?: Space;
  rooms: Room[];
  activeRoomId?: string;
}) {
  const queryClient = useQueryClient();
  const meQuery = useMe();
  const currentUserId = meQuery.data?.status === 200 ? meQuery.data.data.userId : '';

  const isOwner =
    Boolean(currentUserId && space?.ownerId === currentUserId) || space?.myRole === 'owner';
  const isObserver = space?.myRole === 'observer';
  const spaceArchived = Boolean(space?.archived);
  const canManageSpaceClues = isOwner && !spaceArchived;
  const canManageFolders = !isObserver && !spaceArchived;

  const spaceCluesQuery = useListSpaceClues(spaceId);
  const clueFoldersQuery = useListClueFolders(spaceId);
  const spaceMembersQuery = useSpaceMembers(spaceId, {
    query: { enabled: isOwner },
  });

  const spaceClues = useMemo(
    () => (spaceCluesQuery.data?.status === 200 ? (spaceCluesQuery.data.data ?? []) : []),
    [spaceCluesQuery.data],
  );
  const clueFolders = useMemo(
    () => (clueFoldersQuery.data?.status === 200 ? (clueFoldersQuery.data.data ?? []) : []),
    [clueFoldersQuery.data],
  );
  const members = useMemo(
    () => (spaceMembersQuery.data?.status === 200 ? (spaceMembersQuery.data.data ?? []) : []),
    [spaceMembersQuery.data],
  );

  const createSpaceClueMutation = useCreateSpaceClue();
  const updateSpaceClueMutation = useUpdateSpaceClue();
  const deleteSpaceClueMutation = useDeleteSpaceClue();
  const createFolderMutation = useCreateClueFolder();
  const updateFolderMutation = useUpdateClueFolder();
  const deleteFolderMutation = useDeleteClueFolder();
  const createSavedClueMutation = useCreateSavedClue();
  const updateSavedClueMutation = useUpdateSavedClue();
  const deleteSavedClueMutation = useDeleteSavedClue();

  const [activeTab, setActiveTab] = useState<CluesTab>('space');
  const [searchText, setSearchText] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [imagePreview, setImagePreview] = useState<ImagePreviewState | null>(null);

  // Space clue create state
  const [createClueOpen, setCreateClueOpen] = useState(false);
  const [newClueTitle, setNewClueTitle] = useState('');
  const [newClueDesc, setNewClueDesc] = useState('');
  const [newClueKpNote, setNewClueKpNote] = useState('');
  const [newClueRevealed, setNewClueRevealed] = useState(false);
  const [newClueImage, setNewClueImage] = useState<MediaSource | undefined>(undefined);
  const [uploadingClueImage, setUploadingClueImage] = useState(false);
  const newClueFileRef = useRef<HTMLInputElement>(null);

  // Space clue edit state
  const [editingClueId, setEditingClueId] = useState<string | null>(null);
  const [editClueTitle, setEditClueTitle] = useState('');
  const [editClueDesc, setEditClueDesc] = useState('');
  const [editClueKpNote, setEditClueKpNote] = useState('');
  const [editClueImage, setEditClueImage] = useState<MediaSource | undefined>(undefined);
  const [editClueClearImage, setEditClueClearImage] = useState(false);
  const editClueFileRef = useRef<HTMLInputElement>(null);
  const [confirmDeleteClueId, setConfirmDeleteClueId] = useState<string | null>(null);
  const [publishingClue, setPublishingClue] = useState<SpaceClue | null>(null);

  // Folders tab state
  const [selectedFolderId, setSelectedFolderId] = useState<string>('all');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderName, setRenameFolderName] = useState('');
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);

  // Manual saved clue creation
  const [creatingSavedOpen, setCreatingSavedOpen] = useState(false);
  const [newSavedTitle, setNewSavedTitle] = useState('');
  const [newSavedDesc, setNewSavedDesc] = useState('');
  const [newSavedNote, setNewSavedNote] = useState('');
  const [newSavedFolderId, setNewSavedFolderId] = useState('');
  const [newSavedImage, setNewSavedImage] = useState<MediaSource | undefined>(undefined);
  const newSavedFileRef = useRef<HTMLInputElement>(null);

  // Saved clue inline edit
  const [editingSavedId, setEditingSavedId] = useState<string | null>(null);
  const [editSavedTitle, setEditSavedTitle] = useState('');
  const [editSavedDesc, setEditSavedDesc] = useState('');
  const [editSavedNote, setEditSavedNote] = useState('');
  const [editSavedFolderId, setEditSavedFolderId] = useState('');

  const allSavedClues = useMemo(() => {
    const list: Array<SavedClue & { folderName: string }> = [];
    for (const folder of clueFolders) {
      for (const clue of folder.clues ?? []) {
        list.push({ ...clue, folderName: folder.name });
      }
    }
    return list;
  }, [clueFolders]);

  const savedSourceClueIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of allSavedClues) {
      if (item.sourceClueId) ids.add(item.sourceClueId);
    }
    return ids;
  }, [allSavedClues]);

  const normalizedQuery = searchText.trim().toLowerCase();

  const filteredSpaceClues = useMemo(() => {
    if (!normalizedQuery) return spaceClues;
    return spaceClues.filter((clue) => {
      const hay = `${clue.title} ${clue.description} ${clue.kpNote ?? ''}`.toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [normalizedQuery, spaceClues]);

  const selectedFolder = useMemo(
    () => clueFolders.find((f) => f.folderId === selectedFolderId),
    [clueFolders, selectedFolderId],
  );

  const visibleSavedClues = useMemo(() => {
    const base =
      selectedFolderId === 'all' || !selectedFolder
        ? allSavedClues
        : (selectedFolder.clues ?? []).map((clue) => ({
            ...clue,
            folderName: selectedFolder.name,
          }));
    if (!normalizedQuery) return base;
    return base.filter((clue) => {
      const hay = `${clue.title} ${clue.description} ${clue.note}`.toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [allSavedClues, normalizedQuery, selectedFolder, selectedFolderId]);

  const busy =
    createSpaceClueMutation.isPending ||
    updateSpaceClueMutation.isPending ||
    deleteSpaceClueMutation.isPending ||
    createFolderMutation.isPending ||
    updateFolderMutation.isPending ||
    deleteFolderMutation.isPending ||
    createSavedClueMutation.isPending ||
    updateSavedClueMutation.isPending ||
    deleteSavedClueMutation.isPending ||
    uploadingClueImage;

  async function invalidateSpaceClues() {
    await queryClient.invalidateQueries({ queryKey: getListSpaceCluesQueryKey(spaceId) });
  }

  async function invalidateFolders() {
    await queryClient.invalidateQueries({ queryKey: getListClueFoldersQueryKey(spaceId) });
  }

  async function handleUploadImage(
    event: ChangeEvent<HTMLInputElement>,
    onUploaded: (media: MediaSource) => void,
  ) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingClueImage(true);
    setNotice(null);
    try {
      const asset = await uploadMediaFile(file);
      onUploaded({ kind: 'asset', assetId: asset.assetId });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '上传线索图片失败',
      });
    } finally {
      setUploadingClueImage(false);
    }
  }

  async function handleCreateSpaceClue(event: FormEvent) {
    event.preventDefault();
    const title = newClueTitle.trim();
    if (!title) {
      setNotice({ kind: 'error', text: '线索标题不能为空' });
      return;
    }
    setNotice(null);
    try {
      unwrapApiResponse(
        await createSpaceClueMutation.mutateAsync({
          spaceId,
          data: {
            title,
            description: newClueDesc.trim() || undefined,
            kpNote: newClueKpNote.trim() || undefined,
            imageMedia: newClueImage,
            revealed: newClueRevealed,
          },
        }),
      );
      await invalidateSpaceClues();
      setNewClueTitle('');
      setNewClueDesc('');
      setNewClueKpNote('');
      setNewClueRevealed(false);
      setNewClueImage(undefined);
      setCreateClueOpen(false);
      setNotice({ kind: 'success', text: `已创建线索「${title}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '创建线索失败',
      });
    }
  }

  function startEditSpaceClue(clue: SpaceClue) {
    setEditingClueId(clue.clueId);
    setEditClueTitle(clue.title);
    setEditClueDesc(clue.description);
    setEditClueKpNote(clue.kpNote ?? '');
    setEditClueImage(clue.imageMedia);
    setEditClueClearImage(false);
    setConfirmDeleteClueId(null);
  }

  async function handleSaveSpaceClueEdit(clue: SpaceClue) {
    const title = editClueTitle.trim();
    if (!title) {
      setNotice({ kind: 'error', text: '线索标题不能为空' });
      return;
    }
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateSpaceClueMutation.mutateAsync({
          spaceId,
          clueId: clue.clueId,
          data: {
            expectedRevision: clue.revision,
            title,
            description: editClueDesc.trim(),
            kpNote: editClueKpNote.trim(),
            ...(editClueClearImage
              ? { clearImageMedia: true }
              : editClueImage
                ? { imageMedia: editClueImage }
                : {}),
          },
        }),
      );
      await invalidateSpaceClues();
      setEditingClueId(null);
      setNotice({ kind: 'success', text: `已更新线索「${title}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '更新线索失败',
      });
    }
  }

  async function handleToggleReveal(clue: SpaceClue) {
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateSpaceClueMutation.mutateAsync({
          spaceId,
          clueId: clue.clueId,
          data: {
            expectedRevision: clue.revision,
            revealed: !clue.revealed,
          },
        }),
      );
      await invalidateSpaceClues();
      setNotice({
        kind: 'success',
        text: clue.revealed ? `已隐藏线索「${clue.title}」。` : `已向玩家揭示「${clue.title}」。`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '切换揭示状态失败',
      });
    }
  }

  async function handleDeleteSpaceClue(clue: SpaceClue) {
    setNotice(null);
    try {
      unwrapApiResponse(
        await deleteSpaceClueMutation.mutateAsync({
          spaceId,
          clueId: clue.clueId,
        }),
      );
      await invalidateSpaceClues();
      setConfirmDeleteClueId(null);
      setNotice({ kind: 'success', text: `已删除线索「${clue.title}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '删除线索失败',
      });
    }
  }

  async function handleBookmarkClue(clue: SpaceClue) {
    setNotice(null);
    try {
      const targetFolderId =
        selectedFolderId !== 'all' && selectedFolder
          ? selectedFolder.folderId
          : clueFolders[0]?.folderId;
      unwrapApiResponse(
        await createSavedClueMutation.mutateAsync({
          spaceId,
          data: {
            title: clue.title,
            description: clue.description,
            imageMedia: clue.imageMedia,
            sourceClueId: clue.clueId,
            ...(targetFolderId ? { folderId: targetFolderId } : {}),
          },
        }),
      );
      await invalidateFolders();
      setNotice({ kind: 'success', text: `已收藏「${clue.title}」到我的线索夹。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '收藏线索失败',
      });
    }
  }

  async function handleCreateFolder(event: FormEvent) {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    setNotice(null);
    try {
      const created = unwrapApiResponse(
        await createFolderMutation.mutateAsync({
          spaceId,
          data: { name },
        }),
      );
      await invalidateFolders();
      setNewFolderName('');
      setCreatingFolder(false);
      setSelectedFolderId(created.folderId);
      setNotice({ kind: 'success', text: `已创建线索夹「${name}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '创建线索夹失败',
      });
    }
  }

  async function handleRenameFolder(folderId: string) {
    const name = renameFolderName.trim();
    if (!name) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateFolderMutation.mutateAsync({
          spaceId,
          folderId,
          data: { name },
        }),
      );
      await invalidateFolders();
      setRenamingFolderId(null);
      setNotice({ kind: 'success', text: `已重命名线索夹为「${name}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '重命名线索夹失败',
      });
    }
  }

  async function handleDeleteFolder(folderId: string) {
    setNotice(null);
    try {
      unwrapApiResponse(
        await deleteFolderMutation.mutateAsync({
          spaceId,
          folderId,
        }),
      );
      await invalidateFolders();
      setConfirmDeleteFolderId(null);
      if (selectedFolderId === folderId) {
        setSelectedFolderId('all');
      }
      setNotice({ kind: 'success', text: '已删除线索夹。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '删除线索夹失败',
      });
    }
  }

  async function handleCreateManualSavedClue(event: FormEvent) {
    event.preventDefault();
    const title = newSavedTitle.trim();
    if (!title) {
      setNotice({ kind: 'error', text: '线索标题不能为空' });
      return;
    }
    setNotice(null);
    const targetFolderId =
      newSavedFolderId || (selectedFolderId !== 'all' ? selectedFolderId : undefined);
    try {
      unwrapApiResponse(
        await createSavedClueMutation.mutateAsync({
          spaceId,
          data: {
            title,
            description: newSavedDesc.trim() || undefined,
            note: newSavedNote.trim() || undefined,
            imageMedia: newSavedImage,
            ...(targetFolderId ? { folderId: targetFolderId } : {}),
          },
        }),
      );
      await invalidateFolders();
      setNewSavedTitle('');
      setNewSavedDesc('');
      setNewSavedNote('');
      setNewSavedImage(undefined);
      setCreatingSavedOpen(false);
      setNotice({ kind: 'success', text: `已记录个人线索「${title}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '保存个人线索失败',
      });
    }
  }

  function startEditSavedClue(item: SavedClue) {
    setEditingSavedId(item.savedClueId);
    setEditSavedTitle(item.title);
    setEditSavedDesc(item.description);
    setEditSavedNote(item.note);
    setEditSavedFolderId(item.folderId);
  }

  async function handleSaveSavedClueEdit(savedClueId: string) {
    const title = editSavedTitle.trim();
    if (!title) {
      setNotice({ kind: 'error', text: '线索标题不能为空' });
      return;
    }
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateSavedClueMutation.mutateAsync({
          spaceId,
          savedClueId,
          data: {
            title,
            description: editSavedDesc.trim(),
            note: editSavedNote.trim(),
            folderId: editSavedFolderId || undefined,
          },
        }),
      );
      await invalidateFolders();
      setEditingSavedId(null);
      setNotice({ kind: 'success', text: '个人线索与推理笔记已保存。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '更新个人线索失败',
      });
    }
  }

  async function handleDeleteSavedClue(savedClueId: string) {
    setNotice(null);
    try {
      unwrapApiResponse(
        await deleteSavedClueMutation.mutateAsync({
          spaceId,
          savedClueId,
        }),
      );
      await invalidateFolders();
      setNotice({ kind: 'success', text: '已移除收藏线索。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '删除收藏线索失败',
      });
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-surface">
      {/* Header tabs & search */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5">
        <div
          role="tablist"
          aria-label="线索视图切换"
          className="inline-flex items-center gap-0.5 rounded-control bg-surface-muted/60 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'space'}
            onClick={() => setActiveTab('space')}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-3 py-1 text-xs font-medium transition-colors',
              activeTab === 'space'
                ? 'bg-accent/15 text-accent'
                : 'text-text-muted hover:text-text',
            )}
          >
            <span>空间线索</span>
            <span className="rounded-full bg-surface px-1.5 text-2xs text-text-muted">
              {spaceClues.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'folders'}
            onClick={() => setActiveTab('folders')}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-3 py-1 text-xs font-medium transition-colors',
              activeTab === 'folders'
                ? 'bg-accent/15 text-accent'
                : 'text-text-muted hover:text-text',
            )}
          >
            <span>我的线索夹</span>
            <span className="rounded-full bg-surface px-1.5 text-2xs text-text-muted">
              {allSavedClues.length}
            </span>
          </button>
        </div>

        <div className="relative min-w-44 flex-1 sm:max-w-56">
          <Search
            className="icon-stroke pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-text-muted"
            aria-hidden="true"
          />
          <Input
            aria-label="搜索线索"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="搜索线索或笔记…"
            className="h-8 py-1 pr-7 pl-8 text-xs"
          />
          {searchText ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setSearchText('')}
              className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-text-muted hover:text-text"
            >
              <X className="icon-stroke size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {notice ? (
        <div className="px-4 pt-3">
          <p
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={cn(
              'rounded-control px-3 py-2 text-xs',
              notice.kind === 'error' ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success',
            )}
          >
            {notice.text}
          </p>
        </div>
      ) : null}

      <AutoHideScrollArea className="flex-1">
        <div className="flex flex-col gap-4 p-4">
          {activeTab === 'space' ? (
            <>
              {canManageSpaceClues ? (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-text-muted">
                      KP 可集中筹备空间线索，并按需揭示或投放到任意房间。
                    </p>
                    <Button
                      size="sm"
                      variant={createClueOpen ? 'secondary' : 'primary'}
                      onClick={() => setCreateClueOpen((open) => !open)}
                    >
                      <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                      {createClueOpen ? '收起表单' : '新建线索'}
                    </Button>
                  </div>

                  {createClueOpen ? (
                    <form
                      onSubmit={(e) => void handleCreateSpaceClue(e)}
                      className="flex flex-col gap-3 rounded-control border border-border-subtle bg-surface-muted/25 p-3.5"
                    >
                      <Field>
                        <FieldLabel htmlFor="new-space-clue-title">线索标题</FieldLabel>
                        <Input
                          id="new-space-clue-title"
                          value={newClueTitle}
                          onChange={(e) => setNewClueTitle(e.target.value)}
                          placeholder="例如：带血的怀表、古籍残页…"
                          maxLength={160}
                          required
                          disabled={busy}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="new-space-clue-desc">线索描述（玩家可见）</FieldLabel>
                        <Textarea
                          id="new-space-clue-desc"
                          value={newClueDesc}
                          onChange={(e) => setNewClueDesc(e.target.value)}
                          placeholder="描述调查员发现的细节内容…"
                          maxLength={8000}
                          disabled={busy}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="new-space-clue-kpnote">
                          仅 KP 可见备注（真意 / 触发条件）
                        </FieldLabel>
                        <Textarea
                          id="new-space-clue-kpnote"
                          value={newClueKpNote}
                          onChange={(e) => setNewClueKpNote(e.target.value)}
                          placeholder="例如：侦查困难成功时额外提示刻字日期…"
                          maxLength={4000}
                          disabled={busy}
                        />
                      </Field>

                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          ref={newClueFileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          aria-label="上传线索图片"
                          onChange={(e) => void handleUploadImage(e, setNewClueImage)}
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => newClueFileRef.current?.click()}
                        >
                          <ImagePlus className="icon-stroke size-3.5" aria-hidden="true" />
                          {uploadingClueImage ? '上传中…' : newClueImage ? '更换图片' : '上传图片'}
                        </Button>
                        {newClueImage ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => setNewClueImage(undefined)}
                          >
                            移除图片
                          </Button>
                        ) : null}

                        <label className="ml-auto flex cursor-pointer items-center gap-2 text-xs text-text">
                          <input
                            type="checkbox"
                            checked={newClueRevealed}
                            onChange={(e) => setNewClueRevealed(e.target.checked)}
                            disabled={busy}
                          />
                          <span>立即向玩家揭示</span>
                        </label>
                      </div>

                      {newClueImage ? (
                        <ClueImageThumb
                          source={newClueImage}
                          title={newClueTitle || '新线索配图'}
                          onPreview={setImagePreview}
                        />
                      ) : null}

                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => setCreateClueOpen(false)}
                        >
                          取消
                        </Button>
                        <Button type="submit" size="sm" disabled={busy || !newClueTitle.trim()}>
                          {createSpaceClueMutation.isPending ? '创建中…' : '创建线索'}
                        </Button>
                      </div>
                    </form>
                  ) : null}
                </div>
              ) : null}

              {filteredSpaceClues.length === 0 ? (
                <div className="py-10 text-center text-sm text-text-muted">
                  {normalizedQuery
                    ? '未找到匹配的空间线索。'
                    : isOwner
                      ? '还没有空间线索，点击上方「新建线索」开始整理模组资料吧。'
                      : '守密人暂未向玩家揭示任何线索。'}
                </div>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {filteredSpaceClues.map((clue) => {
                    const isEditing = editingClueId === clue.clueId;
                    const alreadySaved = savedSourceClueIds.has(clue.clueId);

                    return (
                      <article key={clue.clueId} className="flex flex-col gap-2.5 py-4 first:pt-1">
                        {isEditing ? (
                          <div className="flex flex-col gap-3">
                            <Field>
                              <FieldLabel htmlFor={`edit-clue-title-${clue.clueId}`}>
                                线索标题
                              </FieldLabel>
                              <Input
                                id={`edit-clue-title-${clue.clueId}`}
                                value={editClueTitle}
                                onChange={(e) => setEditClueTitle(e.target.value)}
                                maxLength={160}
                                disabled={busy}
                              />
                            </Field>
                            <Field>
                              <FieldLabel htmlFor={`edit-clue-desc-${clue.clueId}`}>
                                线索描述
                              </FieldLabel>
                              <Textarea
                                id={`edit-clue-desc-${clue.clueId}`}
                                value={editClueDesc}
                                onChange={(e) => setEditClueDesc(e.target.value)}
                                maxLength={8000}
                                disabled={busy}
                              />
                            </Field>
                            <Field>
                              <FieldLabel htmlFor={`edit-clue-kp-${clue.clueId}`}>
                                仅 KP 可见备注
                              </FieldLabel>
                              <Textarea
                                id={`edit-clue-kp-${clue.clueId}`}
                                value={editClueKpNote}
                                onChange={(e) => setEditClueKpNote(e.target.value)}
                                maxLength={4000}
                                disabled={busy}
                              />
                            </Field>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                ref={editClueFileRef}
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                className="hidden"
                                aria-label="更换线索图片"
                                onChange={(e) =>
                                  void handleUploadImage(e, (media) => {
                                    setEditClueImage(media);
                                    setEditClueClearImage(false);
                                  })
                                }
                              />
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={busy}
                                onClick={() => editClueFileRef.current?.click()}
                              >
                                <ImagePlus className="icon-stroke size-3.5" aria-hidden="true" />
                                {editClueImage ? '更换图片' : '上传图片'}
                              </Button>
                              {editClueImage ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  onClick={() => {
                                    setEditClueImage(undefined);
                                    setEditClueClearImage(true);
                                  }}
                                >
                                  移除图片
                                </Button>
                              ) : null}
                            </div>
                            <div className="flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => setEditingClueId(null)}
                              >
                                取消
                              </Button>
                              <Button
                                size="sm"
                                disabled={busy || !editClueTitle.trim()}
                                onClick={() => void handleSaveSpaceClueEdit(clue)}
                              >
                                保存修改
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <h3 className="text-base font-semibold text-text">{clue.title}</h3>
                                {isOwner ? (
                                  clue.revealed ? (
                                    <Badge variant="success">已揭示</Badge>
                                  ) : (
                                    <Badge variant="warning" className="items-center gap-1">
                                      <Lock className="icon-stroke size-3" aria-hidden="true" />
                                      仅 KP 可见
                                    </Badge>
                                  )
                                ) : null}
                              </div>

                              {!isOwner && canManageFolders ? (
                                <Button
                                  size="sm"
                                  variant={alreadySaved ? 'secondary' : 'primary'}
                                  disabled={busy}
                                  onClick={() => void handleBookmarkClue(clue)}
                                >
                                  {alreadySaved ? (
                                    <BookmarkCheck
                                      className="icon-stroke size-3.5"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <BookmarkPlus
                                      className="icon-stroke size-3.5"
                                      aria-hidden="true"
                                    />
                                  )}
                                  {alreadySaved ? '已收藏' : '收藏到我的线索夹'}
                                </Button>
                              ) : null}
                            </div>

                            {clue.description ? (
                              <p className="whitespace-pre-wrap text-sm text-text">
                                {clue.description}
                              </p>
                            ) : null}

                            {clue.imageMedia ? (
                              <ClueImageThumb
                                source={clue.imageMedia}
                                title={clue.title}
                                onPreview={setImagePreview}
                              />
                            ) : null}

                            {isOwner && clue.kpNote ? (
                              <div className="rounded-r-control border-l-2 border-warning bg-warning/8 px-3 py-2 text-xs">
                                <p className="mb-1 flex items-center gap-1 font-semibold text-warning">
                                  <Lock className="icon-stroke size-3" aria-hidden="true" />
                                  仅 KP 可见备注
                                </p>
                                <p className="whitespace-pre-wrap text-text">{clue.kpNote}</p>
                              </div>
                            ) : null}

                            {canManageSpaceClues ? (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => void handleToggleReveal(clue)}
                                >
                                  {clue.revealed ? (
                                    <>
                                      <EyeOff className="icon-stroke size-3.5" aria-hidden="true" />
                                      隐藏
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="icon-stroke size-3.5" aria-hidden="true" />
                                      揭示
                                    </>
                                  )}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy}
                                  onClick={() => startEditSpaceClue(clue)}
                                >
                                  <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
                                  编辑
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busy || rooms.length === 0}
                                  onClick={() => setPublishingClue(clue)}
                                >
                                  <Send className="icon-stroke size-3.5" aria-hidden="true" />
                                  投放到房间
                                </Button>

                                {confirmDeleteClueId === clue.clueId ? (
                                  <div className="ml-auto flex items-center gap-1.5">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={busy}
                                      onClick={() => setConfirmDeleteClueId(null)}
                                    >
                                      取消
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="destructive"
                                      disabled={busy}
                                      onClick={() => void handleDeleteSpaceClue(clue)}
                                    >
                                      确认删除
                                    </Button>
                                  </div>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="ml-auto text-danger hover:text-danger"
                                    disabled={busy}
                                    onClick={() => setConfirmDeleteClueId(clue.clueId)}
                                  >
                                    <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                                    删除
                                  </Button>
                                )}
                              </div>
                            ) : null}
                          </>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            /* My Clue Folders Tab */
            <div className="flex flex-col gap-4">
              {/* Folder pill bar */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={selectedFolderId === 'all'}
                  onClick={() => {
                    setSelectedFolderId('all');
                    setRenamingFolderId(null);
                    setConfirmDeleteFolderId(null);
                  }}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-control px-3 py-1.5 text-xs font-medium transition-colors',
                    selectedFolderId === 'all'
                      ? 'bg-accent/15 text-accent'
                      : 'bg-surface-muted/70 text-text-muted hover:text-text',
                  )}
                >
                  <FolderOpen className="icon-stroke size-3.5" aria-hidden="true" />
                  <span>全部</span>
                  <span className="text-2xs opacity-80">({allSavedClues.length})</span>
                </button>

                {clueFolders.map((folder) => {
                  const active = selectedFolderId === folder.folderId;
                  return (
                    <button
                      key={folder.folderId}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedFolderId(folder.folderId);
                        setRenamingFolderId(null);
                        setConfirmDeleteFolderId(null);
                      }}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-control px-3 py-1.5 text-xs font-medium transition-colors',
                        active
                          ? 'bg-accent/15 text-accent'
                          : 'bg-surface-muted/70 text-text-muted hover:text-text',
                      )}
                    >
                      <span>{folder.name}</span>
                      <span className="text-2xs opacity-80">({(folder.clues ?? []).length})</span>
                    </button>
                  );
                })}

                {canManageFolders ? (
                  creatingFolder ? (
                    <form
                      onSubmit={(e) => void handleCreateFolder(e)}
                      className="flex items-center gap-1.5"
                    >
                      <Input
                        aria-label="新线索夹名称"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder="线索夹名称…"
                        maxLength={80}
                        className="h-8 w-36 py-1 text-xs"
                        disabled={busy}
                      />
                      <Button type="submit" size="sm" disabled={busy || !newFolderName.trim()}>
                        创建
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setCreatingFolder(false);
                          setNewFolderName('');
                        }}
                      >
                        取消
                      </Button>
                    </form>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setCreatingFolder(true)}
                      disabled={busy}
                    >
                      <FolderPlus className="icon-stroke size-3.5" aria-hidden="true" />
                      新建线索夹
                    </Button>
                  )
                ) : (
                  <Badge variant="neutral" className="ml-auto">
                    {spaceArchived ? '空间已归档（只读）' : '观战只读'}
                  </Badge>
                )}
              </div>

              {/* Selected folder actions (rename / delete) */}
              {canManageFolders && selectedFolder ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-surface-muted/40 px-3 py-2 text-xs">
                  {renamingFolderId === selectedFolder.folderId ? (
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      <Input
                        aria-label="重命名线索夹"
                        value={renameFolderName}
                        onChange={(e) => setRenameFolderName(e.target.value)}
                        maxLength={80}
                        className="h-8 max-w-52 py-1 text-xs"
                        disabled={busy}
                      />
                      <Button
                        size="sm"
                        disabled={busy || !renameFolderName.trim()}
                        onClick={() => void handleRenameFolder(selectedFolder.folderId)}
                      >
                        保存名称
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRenamingFolderId(null)}>
                        取消
                      </Button>
                    </div>
                  ) : (
                    <>
                      <span className="font-medium text-text">
                        当前线索夹：{selectedFolder.name}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => {
                            setRenamingFolderId(selectedFolder.folderId);
                            setRenameFolderName(selectedFolder.name);
                          }}
                        >
                          <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
                          重命名
                        </Button>
                        {confirmDeleteFolderId === selectedFolder.folderId ? (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDeleteFolderId(null)}
                            >
                              取消
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={busy}
                              onClick={() => void handleDeleteFolder(selectedFolder.folderId)}
                            >
                              确认删除夹
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-danger hover:text-danger"
                            disabled={busy}
                            onClick={() => setConfirmDeleteFolderId(selectedFolder.folderId)}
                          >
                            <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                            删除线索夹
                          </Button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ) : null}

              {/* Add manual saved clue */}
              {canManageFolders ? (
                <div className="flex flex-col gap-3">
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant={creatingSavedOpen ? 'secondary' : 'primary'}
                      onClick={() => {
                        setCreatingSavedOpen((open) => !open);
                        if (!creatingSavedOpen) {
                          setNewSavedFolderId(
                            selectedFolderId !== 'all'
                              ? selectedFolderId
                              : (clueFolders[0]?.folderId ?? ''),
                          );
                        }
                      }}
                    >
                      <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                      {creatingSavedOpen ? '收起记录表单' : '手动记一条线索'}
                    </Button>
                  </div>

                  {creatingSavedOpen ? (
                    <form
                      onSubmit={(e) => void handleCreateManualSavedClue(e)}
                      className="flex flex-col gap-3 rounded-control border border-border-subtle bg-surface-muted/25 p-3.5"
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field>
                          <FieldLabel htmlFor="new-saved-title">线索标题</FieldLabel>
                          <Input
                            id="new-saved-title"
                            value={newSavedTitle}
                            onChange={(e) => setNewSavedTitle(e.target.value)}
                            placeholder="记录关键疑点或物证…"
                            maxLength={160}
                            required
                            disabled={busy}
                          />
                        </Field>
                        {clueFolders.length > 0 ? (
                          <Field>
                            <FieldLabel htmlFor="new-saved-folder">归属线索夹</FieldLabel>
                            <select
                              id="new-saved-folder"
                              aria-label="归属线索夹"
                              value={newSavedFolderId}
                              onChange={(e) => setNewSavedFolderId(e.target.value)}
                              disabled={busy}
                              className="h-9 w-full cursor-pointer rounded-control border border-border bg-surface px-3 text-sm text-text outline-none focus:border-accent"
                            >
                              {clueFolders.map((folder) => (
                                <option key={folder.folderId} value={folder.folderId}>
                                  {folder.name}
                                </option>
                              ))}
                            </select>
                          </Field>
                        ) : null}
                      </div>
                      <Field>
                        <FieldLabel htmlFor="new-saved-desc">线索摘录</FieldLabel>
                        <Textarea
                          id="new-saved-desc"
                          value={newSavedDesc}
                          onChange={(e) => setNewSavedDesc(e.target.value)}
                          placeholder="摘录原文、时间地点或目击细节…"
                          maxLength={8000}
                          disabled={busy}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="new-saved-note">推理笔记</FieldLabel>
                        <Textarea
                          id="new-saved-note"
                          value={newSavedNote}
                          onChange={(e) => setNewSavedNote(e.target.value)}
                          placeholder="记下你的推论、人物关联或待验证的假设…"
                          maxLength={4000}
                          disabled={busy}
                        />
                      </Field>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={newSavedFileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          aria-label="上传个人线索配图"
                          onChange={(e) => void handleUploadImage(e, setNewSavedImage)}
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => newSavedFileRef.current?.click()}
                        >
                          <ImagePlus className="icon-stroke size-3.5" aria-hidden="true" />
                          {newSavedImage ? '更换图片' : '附加图片'}
                        </Button>
                        {newSavedImage ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => setNewSavedImage(undefined)}
                          >
                            移除图片
                          </Button>
                        ) : null}
                        <div className="ml-auto flex gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => setCreatingSavedOpen(false)}
                          >
                            取消
                          </Button>
                          <Button type="submit" size="sm" disabled={busy || !newSavedTitle.trim()}>
                            保存线索
                          </Button>
                        </div>
                      </div>
                    </form>
                  ) : null}
                </div>
              ) : null}

              {/* Saved clues list */}
              {visibleSavedClues.length === 0 ? (
                <div className="py-10 text-center text-sm text-text-muted">
                  {normalizedQuery
                    ? '未找到匹配的个人收藏线索。'
                    : '线索夹还是空的，可以从「空间线索」一键收藏，或手动记一条推理笔记。'}
                </div>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {visibleSavedClues.map((item) => {
                    const isEditing = editingSavedId === item.savedClueId;
                    return (
                      <article
                        key={item.savedClueId}
                        className="flex flex-col gap-2.5 py-4 first:pt-1"
                      >
                        {isEditing ? (
                          <div className="flex flex-col gap-3">
                            <div className="grid gap-3 sm:grid-cols-2">
                              <Field>
                                <FieldLabel htmlFor={`edit-saved-title-${item.savedClueId}`}>
                                  线索标题
                                </FieldLabel>
                                <Input
                                  id={`edit-saved-title-${item.savedClueId}`}
                                  value={editSavedTitle}
                                  onChange={(e) => setEditSavedTitle(e.target.value)}
                                  maxLength={160}
                                  disabled={busy}
                                />
                              </Field>
                              {clueFolders.length > 0 ? (
                                <Field>
                                  <FieldLabel htmlFor={`edit-saved-folder-${item.savedClueId}`}>
                                    切换线索夹
                                  </FieldLabel>
                                  <select
                                    id={`edit-saved-folder-${item.savedClueId}`}
                                    aria-label="切换线索夹"
                                    value={editSavedFolderId}
                                    onChange={(e) => setEditSavedFolderId(e.target.value)}
                                    disabled={busy}
                                    className="h-9 w-full cursor-pointer rounded-control border border-border bg-surface px-3 text-sm text-text outline-none focus:border-accent"
                                  >
                                    {clueFolders.map((folder) => (
                                      <option key={folder.folderId} value={folder.folderId}>
                                        {folder.name}
                                      </option>
                                    ))}
                                  </select>
                                </Field>
                              ) : null}
                            </div>
                            <Field>
                              <FieldLabel htmlFor={`edit-saved-desc-${item.savedClueId}`}>
                                线索内容
                              </FieldLabel>
                              <Textarea
                                id={`edit-saved-desc-${item.savedClueId}`}
                                value={editSavedDesc}
                                onChange={(e) => setEditSavedDesc(e.target.value)}
                                maxLength={8000}
                                disabled={busy}
                              />
                            </Field>
                            <Field>
                              <FieldLabel htmlFor={`edit-saved-note-${item.savedClueId}`}>
                                推理笔记
                              </FieldLabel>
                              <Textarea
                                id={`edit-saved-note-${item.savedClueId}`}
                                value={editSavedNote}
                                onChange={(e) => setEditSavedNote(e.target.value)}
                                maxLength={4000}
                                disabled={busy}
                              />
                            </Field>
                            <div className="flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => setEditingSavedId(null)}
                              >
                                取消
                              </Button>
                              <Button
                                size="sm"
                                disabled={busy || !editSavedTitle.trim()}
                                onClick={() => void handleSaveSavedClueEdit(item.savedClueId)}
                              >
                                保存笔记
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                                <h3 className="wrap-break-word text-base font-semibold text-text">
                                  {item.title}
                                </h3>
                                {selectedFolderId === 'all' ? (
                                  <Badge variant="neutral">{item.folderName}</Badge>
                                ) : null}
                              </div>
                              {canManageFolders ? (
                                <div className="flex shrink-0 items-center gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={() => startEditSavedClue(item)}
                                  >
                                    <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
                                    编辑
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="text-danger hover:text-danger"
                                    disabled={busy}
                                    onClick={() => void handleDeleteSavedClue(item.savedClueId)}
                                  >
                                    <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                                    删除
                                  </Button>
                                </div>
                              ) : null}
                            </div>

                            {item.description ? (
                              <p className="whitespace-pre-wrap text-sm text-text">
                                {item.description}
                              </p>
                            ) : null}

                            {item.imageMedia ? (
                              <ClueImageThumb
                                source={item.imageMedia}
                                title={item.title}
                                onPreview={setImagePreview}
                              />
                            ) : null}

                            <div className="rounded-r-control border-l-2 border-accent bg-surface-muted/40 px-3 py-2 text-xs">
                              <p className="mb-1 flex items-center gap-1.5 font-semibold text-accent">
                                <NotebookPen className="icon-stroke size-3.5" aria-hidden="true" />
                                推理笔记
                              </p>
                              <p className="whitespace-pre-wrap text-text">
                                {item.note.trim() || '暂无推理笔记，点击「编辑」补充你的分析。'}
                              </p>
                            </div>
                          </>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </AutoHideScrollArea>

      {imagePreview ? (
        <ClueImagePreviewDialog preview={imagePreview} onClose={() => setImagePreview(null)} />
      ) : null}

      {publishingClue ? (
        <PublishClueDialog
          spaceId={spaceId}
          clue={publishingClue}
          rooms={rooms}
          defaultRoomId={activeRoomId}
          members={members}
          onClose={() => setPublishingClue(null)}
          onPublished={(text) => setNotice({ kind: 'success', text })}
        />
      ) : null}
    </div>
  );
}
