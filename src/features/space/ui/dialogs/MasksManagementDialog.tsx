import { useQueryClient } from '@tanstack/react-query';
import {
  Drama,
  ImagePlus,
  Link2,
  Pencil,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  getListMasksQueryKey,
  getRoomCharactersQueryKey,
  getRoomMasksQueryKey,
  useAddMaskAvatar,
  useAddRoomMask,
  useCreateMask,
  useDeleteMask,
  useDeleteMaskAvatar,
  useGrantRoomMask,
  useListMasks,
  useRemoveRoomMask,
  useRevokeRoomMask,
  useRoomMasks,
  useSpaceMembers,
  useUpdateMask,
} from '@/api';
import { MaskKind, type Avatar, type Mask, type Room, type RoomMaskView } from '@/api/model';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, type SelectOption } from '@/components/ui/select';
import { ActionTooltip } from '@/components/ui/tooltip';
import { uploadMediaFile, useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';

type Notice = {
  kind: 'success' | 'error';
  text: string;
};

type MaskConfirmAction =
  | { kind: 'deleteMask'; mask: Mask }
  | { kind: 'deleteAvatar'; mask: Mask; avatar: Avatar }
  | { kind: 'removeRoomMask'; mask: RoomMaskView };

function resolveDefaultAvatar(
  avatars: Avatar[] | null | undefined,
  defaultAvatarId?: string,
): Avatar | undefined {
  const list = avatars ?? [];
  if (list.length === 0) return undefined;
  if (defaultAvatarId) {
    const matched = list.find((a) => a.avatarId === defaultAvatarId);
    if (matched) return matched;
  }
  return list[0];
}

function MaskThumbnail({
  source,
  fallback,
  sizeClass = 'size-10',
  roundedClass = 'rounded-full',
}: {
  source?: MediaSource;
  fallback: string;
  sizeClass?: string;
  roundedClass?: string;
}) {
  const media = useMediaSource(source);
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden border border-border-subtle/70 bg-surface-muted text-xs font-semibold text-accent',
        roundedClass,
        sizeClass,
      )}
    >
      {media.url ? (
        <img
          src={media.url}
          alt=""
          draggable={false}
          className="size-full select-none object-cover"
        />
      ) : (
        (fallback || '面').slice(0, 1)
      )}
    </span>
  );
}

function AvatarDiffTile({
  avatar,
  isDefault,
  busy,
  onSetDefault,
  onDelete,
}: {
  avatar: Avatar;
  isDefault: boolean;
  busy: boolean;
  onSetDefault: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-control bg-surface-muted/35 p-2.5">
      <div className="flex items-center gap-2.5">
        <MaskThumbnail
          source={avatar.source}
          fallback={avatar.label || '图'}
          sizeClass="size-11"
          roundedClass="rounded-thumb"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-xs font-medium text-text">
              {avatar.label || '未命名差分'}
            </span>
            {isDefault ? <Badge variant="info">默认</Badge> : null}
          </div>
          <p className="mt-0.5 text-2xs text-text-muted">
            {avatar.source.kind === 'asset' ? '已上传图片' : '外部链接'}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-end gap-1.5 pt-1">
        {!isDefault ? (
          <button
            type="button"
            disabled={busy}
            onClick={onSetDefault}
            className="focus-ring-inset inline-flex cursor-pointer items-center gap-1 rounded-control bg-surface-muted/70 px-2 py-1 text-2xs font-medium text-text transition-colors hover:bg-surface-muted hover:text-accent disabled:opacity-50"
          >
            <Star className="icon-stroke size-3" aria-hidden="true" />
            设为默认
          </button>
        ) : null}
        <button
          type="button"
          aria-label={`删除差分 ${avatar.label || avatar.avatarId}`}
          disabled={busy}
          onClick={onDelete}
          className="focus-ring-inset inline-flex cursor-pointer items-center gap-1 rounded-control bg-danger/10 px-2 py-1 text-2xs font-medium text-danger transition-colors hover:bg-danger/20 disabled:opacity-50"
        >
          <Trash2 className="icon-stroke size-3" aria-hidden="true" />
          删除
        </button>
      </div>
    </div>
  );
}

function MyMaskCard({
  mask,
  busy,
  onRename,
  onSetDefaultAvatar,
  onAddAvatarFile,
  onAddAvatarUrl,
  onRequestDeleteAvatar,
  onRequestDeleteMask,
}: {
  mask: Mask;
  busy: boolean;
  onRename: (mask: Mask, nextName: string) => Promise<void>;
  onSetDefaultAvatar: (mask: Mask, avatarId: string) => Promise<void>;
  onAddAvatarFile: (mask: Mask, file: File, label: string) => Promise<void>;
  onAddAvatarUrl: (mask: Mask, url: string, label: string) => Promise<void>;
  onRequestDeleteAvatar: (mask: Mask, avatar: Avatar) => void;
  onRequestDeleteMask: (mask: Mask) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(mask.name);

  const [avatarMode, setAvatarMode] = useState<'upload' | 'external'>('upload');
  const [avatarLabel, setAvatarLabel] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');

  const avatars = mask.avatars ?? [];
  const boundCards = mask.characters ?? [];
  const defaultAvatar = resolveDefaultAvatar(avatars, mask.defaultAvatarId);
  const isSelf = mask.kind === MaskKind.self;

  async function submitRename(event: FormEvent) {
    event.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    await onRename(mask, trimmed);
    setRenaming(false);
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await onAddAvatarFile(mask, file, avatarLabel.trim() || '常态');
    setAvatarLabel('');
  }

  async function submitExternalAvatar(event: FormEvent) {
    event.preventDefault();
    const trimmedUrl = avatarUrl.trim();
    if (!trimmedUrl) return;
    await onAddAvatarUrl(mask, trimmedUrl, avatarLabel.trim() || '常态');
    setAvatarUrl('');
    setAvatarLabel('');
  }

  return (
    <li className="flex flex-col gap-2.5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <MaskThumbnail source={defaultAvatar?.source} fallback={mask.name} />
          <div className="min-w-0 flex-1">
            {renaming ? (
              <form onSubmit={(e) => void submitRename(e)} className="flex items-center gap-1.5">
                <Input
                  aria-label="修改面具名称"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  maxLength={80}
                  disabled={busy}
                  className="h-7 px-2 py-1 text-xs"
                />
                <Button type="submit" size="sm" disabled={busy || !nameDraft.trim()}>
                  保存
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setRenaming(false);
                    setNameDraft(mask.name);
                  }}
                >
                  取消
                </Button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-semibold text-text">{mask.name}</span>
                <Badge variant={isSelf ? 'info' : 'neutral'}>
                  {isSelf ? '自身面具' : '角色面具'}
                </Badge>
                <span className="text-2xs text-text-muted">
                  {avatars.length} 张差分 · {boundCards.length} 张角色卡
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!renaming ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setNameDraft(mask.name);
                setRenaming(true);
              }}
            >
              <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
              改名
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => setExpanded((open) => !open)}>
            <ImagePlus className="icon-stroke size-3.5" aria-hidden="true" />
            {expanded ? '收起差分' : '管理差分'}
          </Button>
          {!isSelf && mask.isOwner ? (
            <ActionTooltip content="删除面具">
              <Button
                size="sm"
                variant="ghost"
                aria-label={`删除面具 ${mask.name}`}
                disabled={busy}
                onClick={() => onRequestDeleteMask(mask)}
                className="text-danger hover:text-danger"
              >
                <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
              </Button>
            </ActionTooltip>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div className="flex flex-col gap-3 border-t border-border-subtle pt-3">
          {avatars.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {avatars.map((avatar) => (
                <AvatarDiffTile
                  key={avatar.avatarId}
                  avatar={avatar}
                  isDefault={avatar.avatarId === defaultAvatar?.avatarId}
                  busy={busy}
                  onSetDefault={() => void onSetDefaultAvatar(mask, avatar.avatarId)}
                  onDelete={() => onRequestDeleteAvatar(mask, avatar)}
                />
              ))}
            </div>
          ) : (
            <p className="text-xs text-text-muted">暂未添加差分头像，可在下方上传或添加外链。</p>
          )}

          {/* Add new avatar expression */}
          <div className="flex flex-col gap-2.5 border-t border-border-subtle pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-text">新增表情差分</span>
              <div className="inline-flex items-center gap-1 rounded-control bg-surface-muted/60 p-0.5">
                <button
                  type="button"
                  onClick={() => setAvatarMode('upload')}
                  className={cn(
                    'focus-ring-inset inline-flex cursor-pointer items-center gap-1 rounded-sm px-2 py-0.5 text-2xs font-medium transition-colors',
                    avatarMode === 'upload'
                      ? 'bg-accent/15 text-accent'
                      : 'text-text-muted hover:text-text',
                  )}
                >
                  <Upload className="icon-stroke size-3" aria-hidden="true" />
                  上传图片
                </button>
                <button
                  type="button"
                  onClick={() => setAvatarMode('external')}
                  className={cn(
                    'focus-ring-inset inline-flex cursor-pointer items-center gap-1 rounded-sm px-2 py-0.5 text-2xs font-medium transition-colors',
                    avatarMode === 'external'
                      ? 'bg-accent/15 text-accent'
                      : 'text-text-muted hover:text-text',
                  )}
                >
                  <Link2 className="icon-stroke size-3" aria-hidden="true" />
                  外部链接
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="差分表情标签"
                value={avatarLabel}
                onChange={(e) => setAvatarLabel(e.target.value)}
                maxLength={64}
                placeholder="表情标签，如 常态、微笑、惊恐"
                disabled={busy}
                className="min-w-0 flex-1 py-1.5 text-xs"
              />
              {avatarMode === 'upload' ? (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    aria-label={`为 ${mask.name} 上传差分头像`}
                    onChange={(e) => void handleFileChange(e)}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="icon-stroke size-3.5" aria-hidden="true" />
                    选择图片上传
                  </Button>
                </>
              ) : null}
            </div>

            {avatarMode === 'external' ? (
              <form
                onSubmit={(e) => void submitExternalAvatar(e)}
                className="flex flex-wrap items-center gap-2"
              >
                <Input
                  aria-label="差分图片外链"
                  type="url"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://example.com/expression.png"
                  disabled={busy}
                  className="min-w-0 flex-1 py-1.5 text-xs"
                />
                <Button type="submit" size="sm" disabled={busy || !avatarUrl.trim()}>
                  添加外链差分
                </Button>
              </form>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function MasksManagementDialog({
  spaceId,
  spaceOwnerId,
  currentUserId,
  rooms,
  initialRoomId,
  onClose,
}: {
  spaceId: string;
  spaceOwnerId?: string;
  currentUserId: string;
  rooms: readonly Room[];
  initialRoomId?: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const isSpaceOwner = Boolean(currentUserId && spaceOwnerId && currentUserId === spaceOwnerId);

  const [activeTab, setActiveTab] = useState<'my' | 'room'>('my');
  const [selectedRoomId, setSelectedRoomId] = useState(
    initialRoomId || rooms.find((r) => r.joined)?.roomId || rooms[0]?.roomId || '',
  );
  const [newMaskName, setNewMaskName] = useState('');
  const [addRoomMaskId, setAddRoomMaskId] = useState('');
  const [importMatchingCharacters, setImportMatchingCharacters] = useState(true);
  const [grantSelectionByMask, setGrantSelectionByMask] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<MaskConfirmAction | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const effectiveRoomId =
    selectedRoomId && rooms.some((r) => r.roomId === selectedRoomId)
      ? selectedRoomId
      : initialRoomId || rooms[0]?.roomId || '';

  const myMasksQuery = useListMasks();
  const roomMasksQuery = useRoomMasks(effectiveRoomId, {
    query: { enabled: Boolean(effectiveRoomId) },
  });
  const spaceMembersQuery = useSpaceMembers(spaceId);

  const createMaskMutation = useCreateMask();
  const updateMaskMutation = useUpdateMask();
  const deleteMaskMutation = useDeleteMask();
  const addMaskAvatarMutation = useAddMaskAvatar();
  const deleteMaskAvatarMutation = useDeleteMaskAvatar();
  const addRoomMaskMutation = useAddRoomMask();
  const removeRoomMaskMutation = useRemoveRoomMask();
  const grantRoomMaskMutation = useGrantRoomMask();
  const revokeRoomMaskMutation = useRevokeRoomMask();

  const myMasks = useMemo(
    () => (myMasksQuery.data?.status === 200 ? (myMasksQuery.data.data ?? []) : []),
    [myMasksQuery.data],
  );
  const selfMasks = useMemo(() => myMasks.filter((m) => m.kind === MaskKind.self), [myMasks]);
  const roleMasks = useMemo(() => myMasks.filter((m) => m.kind === MaskKind.role), [myMasks]);

  const roomMasks = useMemo(
    () => (roomMasksQuery.data?.status === 200 ? (roomMasksQuery.data.data ?? []) : []),
    [roomMasksQuery.data],
  );

  const spaceMembers = useMemo(
    () => (spaceMembersQuery.data?.status === 200 ? (spaceMembersQuery.data.data ?? []) : []),
    [spaceMembersQuery.data],
  );
  const memberById = useMemo(
    () => new Map(spaceMembers.map((member) => [member.userId, member])),
    [spaceMembers],
  );

  const roomMaskIds = useMemo(() => new Set(roomMasks.map((m) => m.maskId)), [roomMasks]);
  const addableRoleMasks = useMemo(
    () => roleMasks.filter((m) => !roomMaskIds.has(m.maskId)),
    [roleMasks, roomMaskIds],
  );
  const effectiveAddRoomMaskId =
    addRoomMaskId && addableRoleMasks.some((m) => m.maskId === addRoomMaskId)
      ? addRoomMaskId
      : (addableRoleMasks[0]?.maskId ?? '');

  const roomOptions = useMemo<SelectOption[]>(
    () => rooms.map((room) => ({ value: room.roomId, label: room.name })),
    [rooms],
  );
  const addableMaskOptions = useMemo<SelectOption[]>(
    () =>
      addableRoleMasks.map((mask) => ({
        value: mask.maskId,
        label: `${mask.name} · ${(mask.avatars ?? []).length} 差分 · ${(mask.characters ?? []).length} 角色卡`,
      })),
    [addableRoleMasks],
  );

  const busy =
    uploading ||
    createMaskMutation.isPending ||
    updateMaskMutation.isPending ||
    deleteMaskMutation.isPending ||
    addMaskAvatarMutation.isPending ||
    deleteMaskAvatarMutation.isPending ||
    addRoomMaskMutation.isPending ||
    removeRoomMaskMutation.isPending ||
    grantRoomMaskMutation.isPending ||
    revokeRoomMaskMutation.isPending;

  async function invalidateMasks() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getListMasksQueryKey() }),
      effectiveRoomId
        ? queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(effectiveRoomId) })
        : Promise.resolve(),
    ]);
  }

  async function handleCreateMask(event: FormEvent) {
    event.preventDefault();
    const trimmed = newMaskName.trim();
    if (!trimmed) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await createMaskMutation.mutateAsync({
          data: { name: trimmed },
        }),
      );
      setNewMaskName('');
      await invalidateMasks();
      setNotice({ kind: 'success', text: `已创建角色面具「${trimmed}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '创建角色面具失败',
      });
    }
  }

  async function handleRenameMask(mask: Mask, nextName: string) {
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateMaskMutation.mutateAsync({
          maskId: mask.maskId,
          data: {
            expectedRevision: mask.revision,
            name: nextName,
          },
        }),
      );
      await invalidateMasks();
      setNotice({ kind: 'success', text: '面具名称已更新。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '修改面具名称失败',
      });
    }
  }

  async function handleSetDefaultAvatar(mask: Mask, avatarId: string) {
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateMaskMutation.mutateAsync({
          maskId: mask.maskId,
          data: {
            expectedRevision: mask.revision,
            defaultAvatarId: avatarId,
          },
        }),
      );
      await invalidateMasks();
      setNotice({ kind: 'success', text: '默认差分已更新。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '设置默认差分失败',
      });
    }
  }

  async function handleAddAvatarFile(mask: Mask, file: File, label: string) {
    setUploading(true);
    setNotice(null);
    try {
      const asset = await uploadMediaFile(file);
      unwrapApiResponse(
        await addMaskAvatarMutation.mutateAsync({
          maskId: mask.maskId,
          data: {
            label,
            source: { kind: 'asset', assetId: asset.assetId },
          },
        }),
      );
      await invalidateMasks();
      setNotice({ kind: 'success', text: `已为「${mask.name}」添加差分「${label}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '上传差分头像失败',
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleAddAvatarUrl(mask: Mask, url: string, label: string) {
    if (!/^https?:\/\//i.test(url)) {
      setNotice({ kind: 'error', text: '外链地址必须以 http:// 或 https:// 开头' });
      return;
    }
    setNotice(null);
    try {
      unwrapApiResponse(
        await addMaskAvatarMutation.mutateAsync({
          maskId: mask.maskId,
          data: {
            label,
            source: { kind: 'external', url },
          },
        }),
      );
      await invalidateMasks();
      setNotice({ kind: 'success', text: `已为「${mask.name}」添加外链差分「${label}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '添加外链差分失败',
      });
    }
  }

  async function handleConfirmSubmit() {
    if (!confirmAction) return;
    setConfirmError(null);
    if (confirmAction.kind === 'deleteMask') {
      try {
        unwrapApiResponse(
          await deleteMaskMutation.mutateAsync({ maskId: confirmAction.mask.maskId }),
        );
        await invalidateMasks();
        setConfirmAction(null);
        setNotice({ kind: 'success', text: `已删除角色面具「${confirmAction.mask.name}」。` });
      } catch (err) {
        setConfirmError(err instanceof ApiError ? err.message : '删除面具失败');
      }
      return;
    }

    if (confirmAction.kind === 'deleteAvatar') {
      try {
        unwrapApiResponse(
          await deleteMaskAvatarMutation.mutateAsync({
            maskId: confirmAction.mask.maskId,
            avatarId: confirmAction.avatar.avatarId,
          }),
        );
        await invalidateMasks();
        setConfirmAction(null);
        setNotice({ kind: 'success', text: '已删除差分头像。' });
      } catch (err) {
        setConfirmError(err instanceof ApiError ? err.message : '删除差分失败');
      }
      return;
    }

    if (!effectiveRoomId) return;
    try {
      unwrapApiResponse(
        await removeRoomMaskMutation.mutateAsync({
          roomId: effectiveRoomId,
          maskId: confirmAction.mask.maskId,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(effectiveRoomId) });
      setConfirmAction(null);
      setNotice({ kind: 'success', text: `已将「${confirmAction.mask.name}」移出房间。` });
    } catch (err) {
      setConfirmError(err instanceof ApiError ? err.message : '移出房间面具失败');
    }
  }

  async function handleAddMaskToRoom() {
    if (!effectiveRoomId || !effectiveAddRoomMaskId) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await addRoomMaskMutation.mutateAsync({
          roomId: effectiveRoomId,
          data: {
            maskId: effectiveAddRoomMaskId,
            importMatchingCharacters,
          },
        }),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(effectiveRoomId) }),
        queryClient.invalidateQueries({ queryKey: getRoomCharactersQueryKey(effectiveRoomId) }),
      ]);
      setNotice({
        kind: 'success',
        text: importMatchingCharacters
          ? '面具已加入当前房间，并同步导入匹配的同规则角色卡。'
          : '面具已加入当前房间。',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '将面具加入房间失败',
      });
    }
  }

  async function handleGrantMask(mask: RoomMaskView, targetUserId: string) {
    if (!effectiveRoomId || !targetUserId) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await grantRoomMaskMutation.mutateAsync({
          roomId: effectiveRoomId,
          maskId: mask.maskId,
          userId: targetUserId,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(effectiveRoomId) });
      setNotice({ kind: 'success', text: '已授予成员面具使用权。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '授权失败',
      });
    }
  }

  async function handleRevokeGrant(mask: RoomMaskView, targetUserId: string) {
    if (!effectiveRoomId) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await revokeRoomMaskMutation.mutateAsync({
          roomId: effectiveRoomId,
          maskId: mask.maskId,
          userId: targetUserId,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(effectiveRoomId) });
      setNotice({ kind: 'success', text: '已撤销成员面具使用权。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '撤销授权失败',
      });
    }
  }

  const confirmDialogConfig = (() => {
    if (!confirmAction) return null;
    if (confirmAction.kind === 'deleteMask') {
      const avatarCount = confirmAction.mask.avatars?.length ?? 0;
      return {
        title: '删除角色面具',
        description: `确认删除角色面具「${confirmAction.mask.name}」？`,
        consequence: `删除后该面具及 ${avatarCount} 张表情差分将被永久移除，并从所有已挂载房间中撤下（关联角色卡本身保留）。`,
        confirmLabel: deleteMaskMutation.isPending ? '删除中…' : '确认删除',
        pending: deleteMaskMutation.isPending,
      };
    }
    if (confirmAction.kind === 'deleteAvatar') {
      return {
        title: '删除表情差分',
        description: `确认删除面具「${confirmAction.mask.name}」的差分「${confirmAction.avatar.label || '未命名差分'}」？`,
        consequence: '删除后该差分头像将无法再用于发言切换或骰娘标签触发。',
        confirmLabel: deleteMaskAvatarMutation.isPending ? '删除中…' : '确认删除',
        pending: deleteMaskAvatarMutation.isPending,
      };
    }
    return {
      title: '移出房间面具',
      description: `确认将面具「${confirmAction.mask.name}」移出当前房间？`,
      consequence:
        '移出后该面具在当前房间的使用授权将被清空，成员无法再使用此面具发言；面具本体保留在「我的面具」中。',
      confirmLabel: removeRoomMaskMutation.isPending ? '移出中…' : '确认移出',
      pending: removeRoomMaskMutation.isPending,
    };
  })();

  return (
    <Dialog
      title="面具与差分管理"
      onClose={onClose}
      closeDisabled={busy}
      className="h-[min(42rem,85dvh)] max-w-2xl"
      bodyClassName="flex flex-col overflow-hidden p-0"
    >
      {/* Fixed tabs & status slot above scroll area */}
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-border-subtle px-6 pt-4 pb-3">
        <div
          role="tablist"
          aria-label="面具管理分类"
          className="inline-flex w-fit items-center gap-0.5 rounded-control bg-surface-muted/60 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'my'}
            onClick={() => setActiveTab('my')}
            className={cn(
              'focus-ring-inset inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-3 py-1.5 text-sm font-medium transition-colors',
              activeTab === 'my' ? 'bg-surface text-accent' : 'text-text-muted hover:text-text',
            )}
          >
            <Drama className="icon-stroke size-4" aria-hidden="true" />
            我的面具（{myMasks.length}）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'room'}
            onClick={() => setActiveTab('room')}
            className={cn(
              'focus-ring-inset inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-3 py-1.5 text-sm font-medium transition-colors',
              activeTab === 'room' ? 'bg-surface text-accent' : 'text-text-muted hover:text-text',
            )}
          >
            <ShieldCheck className="icon-stroke size-4" aria-hidden="true" />
            房间面具与授权
          </button>
        </div>

        <div
          role={notice ? (notice.kind === 'error' ? 'alert' : 'status') : undefined}
          aria-live="polite"
          className={cn(
            'flex min-h-8 items-center rounded-control px-3 py-1.5 text-xs transition-colors',
            notice
              ? notice.kind === 'error'
                ? 'bg-danger/10 text-danger'
                : 'bg-success/10 text-success'
              : 'select-none bg-transparent text-transparent',
          )}
        >
          {notice?.text ?? '\u00A0'}
        </div>
      </div>

      {/* Scrollable tab panel */}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {activeTab === 'my' ? (
          <div className="flex flex-col gap-4">
            {/* Create role mask */}
            <form
              onSubmit={(e) => void handleCreateMask(e)}
              className="flex flex-wrap items-center gap-2 border-b border-border-subtle pb-4"
            >
              <Input
                aria-label="新角色面具名称"
                value={newMaskName}
                onChange={(e) => setNewMaskName(e.target.value)}
                maxLength={80}
                placeholder="输入新角色面具名称"
                disabled={busy}
                className="min-w-0 flex-1 py-1.5 text-xs"
              />
              <Button type="submit" size="sm" disabled={busy || !newMaskName.trim()}>
                <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                创建角色面具
              </Button>
            </form>

            {/* Self Masks */}
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-text-muted">自身面具</h3>
              {selfMasks.length === 0 ? (
                <p className="py-2 text-xs text-text-muted">暂无自身面具数据。</p>
              ) : (
                <ul className="divide-y divide-border-subtle">
                  {selfMasks.map((mask) => (
                    <MyMaskCard
                      key={mask.maskId}
                      mask={mask}
                      busy={busy}
                      onRename={handleRenameMask}
                      onSetDefaultAvatar={handleSetDefaultAvatar}
                      onAddAvatarFile={handleAddAvatarFile}
                      onAddAvatarUrl={handleAddAvatarUrl}
                      onRequestDeleteAvatar={(targetMask, avatar) => {
                        setConfirmError(null);
                        setConfirmAction({ kind: 'deleteAvatar', mask: targetMask, avatar });
                      }}
                      onRequestDeleteMask={(targetMask) => {
                        setConfirmError(null);
                        setConfirmAction({ kind: 'deleteMask', mask: targetMask });
                      }}
                    />
                  ))}
                </ul>
              )}
            </section>

            {/* Role Masks */}
            <section className="flex flex-col gap-2 border-t border-border-subtle pt-4">
              <h3 className="text-xs font-semibold text-text-muted">
                角色面具（{roleMasks.length}）
              </h3>
              {roleMasks.length === 0 ? (
                <p className="py-2 text-xs text-text-muted">
                  暂无角色面具，可在上方创建并配置表情差分。
                </p>
              ) : (
                <ul className="divide-y divide-border-subtle">
                  {roleMasks.map((mask) => (
                    <MyMaskCard
                      key={mask.maskId}
                      mask={mask}
                      busy={busy}
                      onRename={handleRenameMask}
                      onSetDefaultAvatar={handleSetDefaultAvatar}
                      onAddAvatarFile={handleAddAvatarFile}
                      onAddAvatarUrl={handleAddAvatarUrl}
                      onRequestDeleteAvatar={(targetMask, avatar) => {
                        setConfirmError(null);
                        setConfirmAction({ kind: 'deleteAvatar', mask: targetMask, avatar });
                      }}
                      onRequestDeleteMask={(targetMask) => {
                        setConfirmError(null);
                        setConfirmAction({ kind: 'deleteMask', mask: targetMask });
                      }}
                    />
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* Room picker */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
              <span className="text-xs font-semibold text-text">目标房间</span>
              {rooms.length > 0 ? (
                <Select
                  size="sm"
                  aria-label="选择面具所属房间"
                  value={effectiveRoomId}
                  onValueChange={setSelectedRoomId}
                  options={roomOptions}
                  className="w-auto min-w-40"
                />
              ) : (
                <span className="text-xs text-text-muted">暂无可用房间</span>
              )}
            </div>

            {effectiveRoomId ? (
              <>
                {/* Add own role mask to room */}
                <section className="flex flex-col gap-2.5 border-b border-border-subtle pb-4">
                  <h3 className="text-xs font-semibold text-text">将我的角色面具加入当前房间</h3>
                  {addableRoleMasks.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          size="sm"
                          aria-label="选择要加入房间的面具"
                          value={effectiveAddRoomMaskId}
                          onValueChange={setAddRoomMaskId}
                          options={addableMaskOptions}
                          disabled={busy}
                          className="min-w-0 flex-1"
                        />
                        <Button
                          size="sm"
                          disabled={busy || !effectiveAddRoomMaskId}
                          onClick={() => void handleAddMaskToRoom()}
                        >
                          <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                          加入房间
                        </Button>
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-text">
                        <input
                          type="checkbox"
                          checked={importMatchingCharacters}
                          onChange={(e) => setImportMatchingCharacters(e.target.checked)}
                          disabled={busy}
                          className="accent-accent"
                        />
                        <span>同时导入关联的同规则角色卡</span>
                      </label>
                    </div>
                  ) : (
                    <p className="text-xs text-text-muted">没有可加入的新角色面具。</p>
                  )}
                </section>

                {/* Room masks list & grants */}
                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-text-muted">
                    当前房间已挂载面具（{roomMasks.length}）
                  </h3>
                  {roomMasks.length === 0 ? (
                    <p className="py-4 text-center text-xs text-text-muted">该房间尚未挂载面具。</p>
                  ) : (
                    <ul className="divide-y divide-border-subtle">
                      {roomMasks.map((mask) => {
                        const defaultAvatar = resolveDefaultAvatar(
                          mask.avatars,
                          mask.defaultAvatarId,
                        );
                        const canManage =
                          mask.kind === MaskKind.role && (mask.isOwner || isSpaceOwner);
                        const grantedIds = mask.grantedUserIds ?? [];
                        const grantedSet = new Set(grantedIds);
                        const grantableMembers = spaceMembers.filter(
                          (member) =>
                            member.userId !== currentUserId && !grantedSet.has(member.userId),
                        );
                        const selectedGrantUserId =
                          grantSelectionByMask[mask.maskId] &&
                          grantableMembers.some(
                            (m) => m.userId === grantSelectionByMask[mask.maskId],
                          )
                            ? grantSelectionByMask[mask.maskId]!
                            : (grantableMembers[0]?.userId ?? '');

                        const metaParts: string[] = [
                          `${(mask.avatars ?? []).length} 张差分`,
                          `${(mask.characters ?? []).length} 张角色卡`,
                        ];
                        if (mask.isOwner) metaParts.unshift('我创建');
                        if (mask.canUse) metaParts.unshift('可用');

                        return (
                          <li key={mask.maskId} className="flex flex-col gap-2.5 py-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <MaskThumbnail
                                  source={defaultAvatar?.source}
                                  fallback={mask.name}
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-sm font-semibold text-text">
                                      {mask.name}
                                    </span>
                                    <Badge
                                      variant={mask.kind === MaskKind.self ? 'info' : 'neutral'}
                                    >
                                      {mask.kind === MaskKind.self ? '自身' : '角色'}
                                    </Badge>
                                  </div>
                                  <p className="mt-0.5 text-2xs text-text-muted">
                                    {metaParts.join(' · ')}
                                  </p>
                                </div>
                              </div>

                              {canManage ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  onClick={() => {
                                    setConfirmError(null);
                                    setConfirmAction({ kind: 'removeRoomMask', mask });
                                  }}
                                  className="text-danger hover:text-danger"
                                >
                                  <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                                  移出房间
                                </Button>
                              ) : null}
                            </div>

                            {canManage ? (
                              <div className="flex flex-col gap-2 border-t border-border-subtle pt-2.5">
                                <span className="text-2xs font-medium text-text-muted">
                                  房间使用授权
                                </span>

                                {grantedIds.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {grantedIds.map((uid) => (
                                      <span
                                        key={uid}
                                        className="inline-flex items-center gap-1.5 rounded-sm border border-border-subtle bg-surface-muted/70 px-2 py-0.5 text-2xs text-text"
                                      >
                                        <span>{memberById.get(uid)?.name ?? uid}</span>
                                        <ActionTooltip content="撤销授权">
                                          <button
                                            type="button"
                                            aria-label={`撤销 ${memberById.get(uid)?.name ?? uid} 的面具使用权`}
                                            disabled={busy}
                                            onClick={() => void handleRevokeGrant(mask, uid)}
                                            className="focus-ring-inset cursor-pointer rounded-sm text-text-muted hover:text-danger disabled:opacity-50"
                                          >
                                            <X className="icon-stroke size-3" aria-hidden="true" />
                                          </button>
                                        </ActionTooltip>
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-2xs text-text-muted">
                                    暂未授权给其他成员
                                  </span>
                                )}

                                {grantableMembers.length > 0 ? (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Select
                                      size="sm"
                                      aria-label={`选择要授权使用 ${mask.name} 的成员`}
                                      value={selectedGrantUserId}
                                      onValueChange={(nextUserId) =>
                                        setGrantSelectionByMask((prev) => ({
                                          ...prev,
                                          [mask.maskId]: nextUserId,
                                        }))
                                      }
                                      options={grantableMembers.map((member) => ({
                                        value: member.userId,
                                        label: member.name,
                                      }))}
                                      disabled={busy}
                                      className="min-w-0 flex-1"
                                    />
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      disabled={busy || !selectedGrantUserId}
                                      onClick={() =>
                                        void handleGrantMask(mask, selectedGrantUserId)
                                      }
                                    >
                                      <UserPlus
                                        className="icon-stroke size-3.5"
                                        aria-hidden="true"
                                      />
                                      授权使用
                                    </Button>
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            ) : (
              <p className="py-6 text-center text-xs text-text-muted">
                请先在空间中选择或创建一个房间。
              </p>
            )}
          </div>
        )}
      </div>

      {confirmDialogConfig ? (
        <ConfirmDialog
          open={Boolean(confirmAction)}
          onOpenChange={(open) => {
            if (!open) {
              setConfirmAction(null);
              setConfirmError(null);
            }
          }}
          title={confirmDialogConfig.title}
          description={confirmDialogConfig.description}
          consequence={confirmDialogConfig.consequence}
          confirmLabel={confirmDialogConfig.confirmLabel}
          variant="destructive"
          pending={confirmDialogConfig.pending}
          error={confirmError}
          onConfirm={handleConfirmSubmit}
        />
      ) : null}
    </Dialog>
  );
}
