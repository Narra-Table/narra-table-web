import { useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  Drama,
  FileSpreadsheet,
  ImagePlus,
  Link2,
  Pencil,
  Plus,
  Star,
  Trash2,
  Unlink,
  Upload,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  getListMasksQueryKey,
  useAddMaskAvatar,
  useBindMaskCharacter,
  useCreateMask,
  useDeleteMask,
  useDeleteMaskAvatar,
  useListMasks,
  useUnbindMaskCharacter,
  useUpdateMask,
} from '@/api';
import {
  CharacterInputKind,
  CharacterKind,
  MaskKind,
  type Avatar,
  type Character,
  type Mask,
} from '@/api/model';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { uploadMediaFile, useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { countConfiguredCopywritingKeys } from '../lib/dicemaidCopywriting';

type StudioNotice = {
  kind: 'success' | 'error';
  text: string;
};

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
        'grid shrink-0 place-items-center overflow-hidden border border-border-subtle/70 bg-surface-muted text-sm font-semibold text-accent',
        roundedClass,
        sizeClass,
      )}
    >
      {media.url ? (
        <img src={media.url} alt="" className="size-full object-cover" />
      ) : (
        (fallback || '面').slice(0, 1)
      )}
    </span>
  );
}

function AvatarExpressionCard({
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
    <div className="flex flex-col justify-between gap-2.5 rounded-control border border-border-subtle bg-surface p-3">
      <div className="flex items-center gap-3">
        <MaskThumbnail
          source={avatar.source}
          fallback={avatar.label || '图'}
          sizeClass="size-12"
          roundedClass="rounded-thumb"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-text">
              {avatar.label || '未命名差分'}
            </span>
            {isDefault ? <Badge variant="info">默认</Badge> : null}
          </div>
          <p className="mt-0.5 text-2xs text-text-muted">
            {avatar.source.kind === 'asset' ? '已上传图片' : '外部链接'}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 border-t border-border-subtle pt-2">
        {!isDefault ? (
          <button
            type="button"
            disabled={busy}
            onClick={onSetDefault}
            className="inline-flex cursor-pointer items-center gap-1 rounded-control bg-surface px-2.5 py-1 text-2xs font-medium text-text transition-colors hover:text-accent disabled:opacity-50"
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
          className="inline-flex cursor-pointer items-center gap-1 rounded-control bg-danger/10 px-2.5 py-1 text-2xs font-medium text-danger transition-colors hover:bg-danger/20 disabled:opacity-50"
        >
          <Trash2 className="icon-stroke size-3" aria-hidden="true" />
          删除
        </button>
      </div>
    </div>
  );
}

function MaskListItem({
  mask,
  selected,
  onSelect,
}: {
  mask: Mask;
  selected: boolean;
  onSelect: () => void;
}) {
  const avatars = mask.avatars ?? [];
  const boundCards = mask.characters ?? [];
  const normalCount = boundCards.filter((c) => c.kind !== 'dicemaid').length;
  const dicemaidCount = boundCards.filter((c) => c.kind === 'dicemaid').length;
  const defaultAvatar = resolveDefaultAvatar(avatars, mask.defaultAvatarId);

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'flex w-full cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-2 text-left transition-colors',
          selected ? 'bg-accent/15 text-accent' : 'text-text hover:bg-surface-muted/70',
        )}
      >
        <MaskThumbnail source={defaultAvatar?.source} fallback={mask.name} sizeClass="size-9" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{mask.name}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-2xs text-text-muted">
            <span>{avatars.length} 差分</span>
            {normalCount > 0 ? (
              <span className="rounded-xs bg-surface-muted px-1 py-0.5 text-text">
                {normalCount} 角色卡
              </span>
            ) : null}
            {dicemaidCount > 0 ? (
              <span className="rounded-xs bg-info/15 px-1 py-0.5 text-info">
                {dicemaidCount} 骰娘卡
              </span>
            ) : null}
          </div>
        </div>
      </button>
    </li>
  );
}

export function MaskStudio({
  characters,
  onEditCharacter,
  onCreateAndBindCharacter,
}: {
  characters: readonly Character[];
  onEditCharacter: (character: Character) => void;
  onCreateAndBindCharacter: (mask: Mask, kind: CharacterInputKind) => void;
}) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const masksQuery = useListMasks();
  const createMaskMutation = useCreateMask();
  const updateMaskMutation = useUpdateMask();
  const deleteMaskMutation = useDeleteMask();
  const addMaskAvatarMutation = useAddMaskAvatar();
  const deleteMaskAvatarMutation = useDeleteMaskAvatar();
  const bindMaskCharacterMutation = useBindMaskCharacter();
  const unbindMaskCharacterMutation = useUnbindMaskCharacter();

  const [selectedMaskId, setSelectedMaskId] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newMaskName, setNewMaskName] = useState('');

  const [renamingMaskId, setRenamingMaskId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [confirmDeleteMaskId, setConfirmDeleteMaskId] = useState<string | null>(null);

  const [avatarMode, setAvatarMode] = useState<'upload' | 'external'>('upload');
  const [avatarLabel, setAvatarLabel] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [uploading, setUploading] = useState(false);

  const [selectedNormalCardToBind, setSelectedNormalCardToBind] = useState('');
  const [selectedDicemaidCardToBind, setSelectedDicemaidCardToBind] = useState('');
  const [preferredBotDraftByMask, setPreferredBotDraftByMask] = useState<Record<string, string>>(
    {},
  );
  const [notice, setNotice] = useState<StudioNotice | null>(null);

  const masks = useMemo(
    () => (masksQuery.data?.status === 200 ? (masksQuery.data.data ?? []) : []),
    [masksQuery.data],
  );
  const selfMasks = useMemo(() => masks.filter((m) => m.kind === MaskKind.self), [masks]);
  const roleMasks = useMemo(() => masks.filter((m) => m.kind === MaskKind.role), [masks]);

  const effectiveSelectedMask = useMemo(() => {
    if (selectedMaskId) {
      const matched = masks.find((m) => m.maskId === selectedMaskId);
      if (matched) return matched;
    }
    return roleMasks[0] ?? selfMasks[0] ?? null;
  }, [masks, roleMasks, selectedMaskId, selfMasks]);

  const characterById = useMemo(
    () => new Map(characters.map((c) => [c.characterId, c])),
    [characters],
  );

  const boundCharacters = useMemo(
    () => effectiveSelectedMask?.characters ?? [],
    [effectiveSelectedMask],
  );
  const boundNormalCharacters = useMemo(
    () => boundCharacters.filter((c) => c.kind !== 'dicemaid'),
    [boundCharacters],
  );
  const boundDicemaidCharacters = useMemo(
    () => boundCharacters.filter((c) => c.kind === 'dicemaid'),
    [boundCharacters],
  );

  const boundCharacterIdSet = useMemo(
    () => new Set(boundCharacters.map((c) => c.characterId)),
    [boundCharacters],
  );
  const bindableNormalCharacters = useMemo(
    () =>
      characters.filter(
        (c) => c.kind !== CharacterKind.dicemaid && !boundCharacterIdSet.has(c.characterId),
      ),
    [boundCharacterIdSet, characters],
  );
  const bindableDicemaidCharacters = useMemo(
    () =>
      characters.filter(
        (c) => c.kind === CharacterKind.dicemaid && !boundCharacterIdSet.has(c.characterId),
      ),
    [boundCharacterIdSet, characters],
  );

  const effectiveBindNormalId =
    selectedNormalCardToBind &&
    bindableNormalCharacters.some((c) => c.characterId === selectedNormalCardToBind)
      ? selectedNormalCardToBind
      : (bindableNormalCharacters[0]?.characterId ?? '');

  const effectiveBindDicemaidId =
    selectedDicemaidCardToBind &&
    bindableDicemaidCharacters.some((c) => c.characterId === selectedDicemaidCardToBind)
      ? selectedDicemaidCardToBind
      : (bindableDicemaidCharacters[0]?.characterId ?? '');

  const preferredBotCandidateMasks = useMemo(() => {
    if (!effectiveSelectedMask) return [];
    const others = masks.filter((m) => m.maskId !== effectiveSelectedMask.maskId);
    return [...others].sort((a, b) => {
      const aHasDicemaid = (a.characters ?? []).some((c) => c.kind === 'dicemaid') ? 1 : 0;
      const bHasDicemaid = (b.characters ?? []).some((c) => c.kind === 'dicemaid') ? 1 : 0;
      return bHasDicemaid - aHasDicemaid;
    });
  }, [effectiveSelectedMask, masks]);

  const savedPreferredBotMaskId = effectiveSelectedMask?.preferredBotMaskId ?? '';
  const preferredBotDraft = effectiveSelectedMask
    ? (preferredBotDraftByMask[effectiveSelectedMask.maskId] ?? savedPreferredBotMaskId)
    : '';
  const preferredBotDirty = preferredBotDraft !== savedPreferredBotMaskId;

  const busy =
    uploading ||
    createMaskMutation.isPending ||
    updateMaskMutation.isPending ||
    deleteMaskMutation.isPending ||
    addMaskAvatarMutation.isPending ||
    deleteMaskAvatarMutation.isPending ||
    bindMaskCharacterMutation.isPending ||
    unbindMaskCharacterMutation.isPending;

  async function refreshMasks() {
    await queryClient.invalidateQueries({ queryKey: getListMasksQueryKey() });
  }

  async function handleCreateMask(event: FormEvent) {
    event.preventDefault();
    const trimmed = newMaskName.trim();
    if (!trimmed) return;
    setNotice(null);
    try {
      const created = unwrapApiResponse(
        await createMaskMutation.mutateAsync({ data: { name: trimmed } }),
      );
      setNewMaskName('');
      setCreateOpen(false);
      if (created?.maskId) {
        setSelectedMaskId(created.maskId);
      }
      await refreshMasks();
      setNotice({ kind: 'success', text: `已创建角色面具「${trimmed}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '创建面具失败',
      });
    }
  }

  async function handleRenameMask(event: FormEvent) {
    event.preventDefault();
    if (!effectiveSelectedMask) return;
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateMaskMutation.mutateAsync({
          maskId: effectiveSelectedMask.maskId,
          data: {
            expectedRevision: effectiveSelectedMask.revision,
            name: trimmed,
          },
        }),
      );
      setRenamingMaskId(null);
      await refreshMasks();
      setNotice({ kind: 'success', text: '面具名称已更新。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '修改面具名称失败',
      });
    }
  }

  async function handleSavePreferredBotMask() {
    if (!effectiveSelectedMask) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateMaskMutation.mutateAsync({
          maskId: effectiveSelectedMask.maskId,
          data: {
            expectedRevision: effectiveSelectedMask.revision,
            preferredBotMaskId: preferredBotDraft,
          },
        }),
      );
      setPreferredBotDraftByMask((prev) => {
        const next = { ...prev };
        delete next[effectiveSelectedMask.maskId];
        return next;
      });
      await refreshMasks();
      setNotice({
        kind: 'success',
        text: preferredBotDraft ? '已保存该面具的专属骰娘。' : '已恢复跟随空间默认骰娘。',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '保存专属骰娘失败',
      });
    }
  }

  async function handleDeleteMask(mask: Mask) {
    setNotice(null);
    try {
      unwrapApiResponse(await deleteMaskMutation.mutateAsync({ maskId: mask.maskId }));
      setConfirmDeleteMaskId(null);
      if (selectedMaskId === mask.maskId) {
        setSelectedMaskId('');
      }
      await refreshMasks();
      setNotice({ kind: 'success', text: `已删除角色面具「${mask.name}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '删除面具失败',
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
      await refreshMasks();
      setNotice({ kind: 'success', text: '默认表情差分已更新。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '设置默认差分失败',
      });
    }
  }

  async function handleUploadAvatarFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !effectiveSelectedMask) return;
    const label = avatarLabel.trim() || '常态';
    setUploading(true);
    setNotice(null);
    try {
      const asset = await uploadMediaFile(file);
      unwrapApiResponse(
        await addMaskAvatarMutation.mutateAsync({
          maskId: effectiveSelectedMask.maskId,
          data: {
            label,
            source: { kind: 'asset', assetId: asset.assetId },
          },
        }),
      );
      setAvatarLabel('');
      await refreshMasks();
      setNotice({ kind: 'success', text: `已添加表情差分「${label}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '上传差分头像失败',
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleAddExternalAvatar(event: FormEvent) {
    event.preventDefault();
    if (!effectiveSelectedMask) return;
    const trimmedUrl = avatarUrl.trim();
    if (!trimmedUrl) return;
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setNotice({ kind: 'error', text: '外链地址必须以 http:// 或 https:// 开头' });
      return;
    }
    const label = avatarLabel.trim() || '常态';
    setNotice(null);
    try {
      unwrapApiResponse(
        await addMaskAvatarMutation.mutateAsync({
          maskId: effectiveSelectedMask.maskId,
          data: {
            label,
            source: { kind: 'external', url: trimmedUrl },
          },
        }),
      );
      setAvatarUrl('');
      setAvatarLabel('');
      await refreshMasks();
      setNotice({ kind: 'success', text: `已添加外链表情差分「${label}」。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '添加外链差分失败',
      });
    }
  }

  async function handleDeleteAvatar(mask: Mask, avatarId: string) {
    setNotice(null);
    try {
      unwrapApiResponse(
        await deleteMaskAvatarMutation.mutateAsync({
          maskId: mask.maskId,
          avatarId,
        }),
      );
      await refreshMasks();
      setNotice({ kind: 'success', text: '已删除该表情差分。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '删除差分失败',
      });
    }
  }

  async function handleBindExistingCharacter(
    characterId: string,
    isFirstOfKind: boolean,
    label: string,
  ) {
    if (!effectiveSelectedMask || !characterId) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await bindMaskCharacterMutation.mutateAsync({
          maskId: effectiveSelectedMask.maskId,
          data: {
            characterId,
            isDefault: isFirstOfKind,
          },
        }),
      );
      await refreshMasks();
      setNotice({ kind: 'success', text: `已挂载${label}到当前面具。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : `挂载${label}失败`,
      });
    }
  }

  async function handleSetDefaultCard(characterId: string, label: string) {
    if (!effectiveSelectedMask) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await bindMaskCharacterMutation.mutateAsync({
          maskId: effectiveSelectedMask.maskId,
          data: {
            characterId,
            isDefault: true,
          },
        }),
      );
      await refreshMasks();
      setNotice({ kind: 'success', text: `已更新默认${label}。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : `设置默认${label}失败`,
      });
    }
  }

  async function handleUnbindCharacter(characterId: string, cardName: string) {
    if (!effectiveSelectedMask) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await unbindMaskCharacterMutation.mutateAsync({
          maskId: effectiveSelectedMask.maskId,
          characterId,
        }),
      );
      await refreshMasks();
      setNotice({ kind: 'success', text: `已将「${cardName}」从当前面具解绑。` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '解绑角色卡失败',
      });
    }
  }

  if (masksQuery.isLoading) {
    return <p className="text-sm text-text-muted">正在加载面具列表...</p>;
  }

  const selectedAvatars = effectiveSelectedMask?.avatars ?? [];
  const selectedDefaultAvatar = resolveDefaultAvatar(
    selectedAvatars,
    effectiveSelectedMask?.defaultAvatarId,
  );
  const isRenamingSelected =
    effectiveSelectedMask !== null && renamingMaskId === effectiveSelectedMask.maskId;
  const isConfirmingDelete =
    effectiveSelectedMask !== null && confirmDeleteMaskId === effectiveSelectedMask.maskId;

  return (
    <div className="grid grid-cols-1 divide-y divide-border-subtle overflow-hidden rounded-card border border-border-subtle bg-surface lg:grid-cols-[264px_minmax(0,1fr)] lg:divide-x lg:divide-y-0">
      {/* Left column: Mask list */}
      <aside className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-text">面具列表（{masks.length}）</span>
          <Button size="sm" onClick={() => setCreateOpen((open) => !open)} disabled={busy}>
            <Plus className="icon-stroke size-3.5" aria-hidden="true" />
            新建面具
          </Button>
        </div>

        {createOpen ? (
          <form
            onSubmit={(e) => void handleCreateMask(e)}
            className="flex flex-col gap-2 rounded-control bg-surface-muted/55 p-3"
          >
            <Input
              aria-label="新面具名称"
              value={newMaskName}
              onChange={(e) => setNewMaskName(e.target.value)}
              maxLength={80}
              placeholder="输入角色面具名称（如：林夏 / 月无）"
              disabled={busy}
              className="py-1.5 text-xs"
            />
            <div className="flex justify-end gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setCreateOpen(false);
                  setNewMaskName('');
                }}
              >
                取消
              </Button>
              <Button type="submit" size="sm" disabled={busy || !newMaskName.trim()}>
                创建面具
              </Button>
            </div>
          </form>
        ) : null}

        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-1.5">
            <h2 className="px-1 text-xs font-semibold text-text-muted">
              角色面具（{roleMasks.length}）
            </h2>
            {roleMasks.length === 0 ? (
              <p className="rounded-control bg-surface-muted/40 px-3 py-2.5 text-xs text-text-muted">
                还没有角色面具，点击上方「新建面具」创建。
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {roleMasks.map((mask) => (
                  <MaskListItem
                    key={mask.maskId}
                    mask={mask}
                    selected={effectiveSelectedMask?.maskId === mask.maskId}
                    onSelect={() => {
                      setSelectedMaskId(mask.maskId);
                      setRenamingMaskId(null);
                      setConfirmDeleteMaskId(null);
                      setNotice(null);
                    }}
                  />
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-1.5 border-t border-border-subtle pt-3">
            <h2 className="px-1 text-xs font-semibold text-text-muted">
              自身面具（{selfMasks.length}）
            </h2>
            {selfMasks.length === 0 ? (
              <p className="rounded-control bg-surface-muted/40 px-3 py-2.5 text-xs text-text-muted">
                暂无自身面具。
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {selfMasks.map((mask) => (
                  <MaskListItem
                    key={mask.maskId}
                    mask={mask}
                    selected={effectiveSelectedMask?.maskId === mask.maskId}
                    onSelect={() => {
                      setSelectedMaskId(mask.maskId);
                      setRenamingMaskId(null);
                      setConfirmDeleteMaskId(null);
                      setNotice(null);
                    }}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      </aside>

      {/* Right column: Selected mask studio */}
      <section className="flex min-w-0 flex-col divide-y divide-border-subtle">
        {notice ? (
          <div className="px-5 py-3">
            <div
              role={notice.kind === 'error' ? 'alert' : 'status'}
              className={cn(
                'rounded-control px-3.5 py-2 text-sm',
                notice.kind === 'error' ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success',
              )}
            >
              {notice.text}
            </div>
          </div>
        ) : null}

        {!effectiveSelectedMask ? (
          <div className="flex min-h-72 flex-col items-center justify-center gap-2 p-8 text-center text-text-muted">
            <Drama className="icon-stroke size-10 text-accent/60" aria-hidden="true" />
            <p className="text-base font-medium text-text">选择或新建一张面具开始配置</p>
            <p className="text-sm">
              同一面具可添加多表情差分头像，并分别挂载普通角色卡与骰娘文案卡。
            </p>
          </div>
        ) : (
          <>
            {/* Mask header & rename/delete */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <MaskThumbnail
                  source={selectedDefaultAvatar?.source}
                  fallback={effectiveSelectedMask.name}
                  sizeClass="size-14"
                />
                <div className="min-w-0 flex-1">
                  {isRenamingSelected ? (
                    <form
                      onSubmit={(e) => void handleRenameMask(e)}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <Input
                        aria-label="修改面具名称"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        maxLength={80}
                        disabled={busy}
                        className="max-w-xs py-1.5 text-sm"
                      />
                      <Button type="submit" size="sm" disabled={busy || !nameDraft.trim()}>
                        保存名称
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRenamingMaskId(null)}>
                        取消
                      </Button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-xl font-semibold text-text">
                        {effectiveSelectedMask.name}
                      </h2>
                      <Badge
                        variant={effectiveSelectedMask.kind === MaskKind.self ? 'info' : 'neutral'}
                      >
                        {effectiveSelectedMask.kind === MaskKind.self ? '自身面具' : '角色面具'}
                      </Badge>
                    </div>
                  )}
                  <p className="mt-1 text-xs text-text-muted">
                    {selectedAvatars.length} 张表情差分 · {boundNormalCharacters.length} 张角色卡 ·{' '}
                    {boundDicemaidCharacters.length} 张骰娘卡
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {!isRenamingSelected ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setNameDraft(effectiveSelectedMask.name);
                      setRenamingMaskId(effectiveSelectedMask.maskId);
                    }}
                  >
                    <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
                    修改名称
                  </Button>
                ) : null}

                {effectiveSelectedMask.kind === MaskKind.role && effectiveSelectedMask.isOwner ? (
                  isConfirmingDelete ? (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => void handleDeleteMask(effectiveSelectedMask)}
                      >
                        确认删除
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmDeleteMaskId(null)}
                      >
                        取消
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setConfirmDeleteMaskId(effectiveSelectedMask.maskId)}
                      className="text-danger hover:text-danger"
                    >
                      <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                      删除面具
                    </Button>
                  )
                ) : null}
              </div>
            </div>

            {/* Section 1: Expression avatars */}
            <div className="flex flex-col gap-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-base font-semibold text-text">
                    <ImagePlus className="icon-stroke size-4 text-accent" aria-hidden="true" />
                    多表情差分头像
                  </h3>
                  <p className="mt-0.5 text-xs text-text-muted">
                    扮演发言时可手动切换差分；作为骰娘使用时，台词中的{' '}
                    <code className="rounded-xs bg-surface-muted px-1 py-0.5 font-mono text-2xs text-text">
                      #标签#
                    </code>{' '}
                    将按名称自动匹配差分头像。
                  </p>
                </div>
              </div>

              {selectedAvatars.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {selectedAvatars.map((avatar) => (
                    <AvatarExpressionCard
                      key={avatar.avatarId}
                      avatar={avatar}
                      isDefault={avatar.avatarId === selectedDefaultAvatar?.avatarId}
                      busy={busy}
                      onSetDefault={() =>
                        void handleSetDefaultAvatar(effectiveSelectedMask, avatar.avatarId)
                      }
                      onDelete={() =>
                        void handleDeleteAvatar(effectiveSelectedMask, avatar.avatarId)
                      }
                    />
                  ))}
                </div>
              ) : (
                <p className="rounded-control bg-surface-muted/40 px-4 py-3 text-xs text-text-muted">
                  暂未添加表情差分头像，可在下方上传本地授权图片或填入图片外链。
                </p>
              )}

              <div className="flex flex-col gap-3 rounded-control border border-border-subtle bg-surface-muted/25 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-text">新增表情差分</span>
                  <div className="inline-flex items-center gap-1 rounded-control bg-surface p-0.5">
                    <button
                      type="button"
                      onClick={() => setAvatarMode('upload')}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1 rounded-sm px-2.5 py-1 text-2xs font-medium transition-colors',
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
                        'inline-flex cursor-pointer items-center gap-1 rounded-sm px-2.5 py-1 text-2xs font-medium transition-colors',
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
                    placeholder="表情标签（如：常态 / 微笑 / 惊恐 / 高兴）"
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
                        aria-label={`为 ${effectiveSelectedMask.name} 上传差分头像`}
                        onChange={(e) => void handleUploadAvatarFile(e)}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload className="icon-stroke size-3.5" aria-hidden="true" />
                        {uploading ? '上传中...' : '选择图片上传'}
                      </Button>
                    </>
                  ) : null}
                </div>

                {avatarMode === 'external' ? (
                  <form
                    onSubmit={(e) => void handleAddExternalAvatar(e)}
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

            {/* Section 2: Role mask preferred Dice Maid */}
            {effectiveSelectedMask.kind === MaskKind.role ? (
              <div className="flex flex-col gap-3 p-5">
                <div>
                  <h3 className="flex items-center gap-1.5 text-base font-semibold text-text">
                    <Bot className="icon-stroke size-4 text-accent" aria-hidden="true" />
                    专属骰娘面具（覆盖空间默认）
                  </h3>
                  <p className="mt-0.5 text-xs text-text-muted">
                    该面具发言并触发掷骰时，若空间允许角色自定义骰娘，将优先使用此骰娘回复。
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="专属骰娘面具"
                    value={preferredBotDraft}
                    onChange={(e) =>
                      setPreferredBotDraftByMask((prev) => ({
                        ...prev,
                        [effectiveSelectedMask.maskId]: e.target.value,
                      }))
                    }
                    disabled={busy}
                    className="min-w-0 flex-1 cursor-pointer rounded-control border border-border-subtle bg-surface-muted/60 px-3 py-1.5 text-xs text-text outline-none transition-colors focus:border-accent"
                  >
                    <option value="">跟随空间默认骰娘</option>
                    {preferredBotCandidateMasks.map((candidate) => {
                      const dcCount = (candidate.characters ?? []).filter(
                        (c) => c.kind === 'dicemaid',
                      ).length;
                      return (
                        <option key={candidate.maskId} value={candidate.maskId}>
                          {candidate.name} · {(candidate.avatars ?? []).length} 差分
                          {dcCount > 0 ? ` · ${dcCount} 骰娘卡` : ''}
                        </option>
                      );
                    })}
                  </select>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy || !preferredBotDirty}
                    onClick={() => void handleSavePreferredBotMask()}
                  >
                    保存专属骰娘
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Section 3: Bound normal character cards */}
            <div className="flex flex-col gap-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-1.5 text-base font-semibold text-text">
                    <FileSpreadsheet
                      className="icon-stroke size-4 text-accent"
                      aria-hidden="true"
                    />
                    关联普通角色卡（调查员 / 数据）（{boundNormalCharacters.length}）
                  </h3>
                  <p className="mt-0.5 text-xs text-text-muted">
                    同一面具可挂载多张、跨规则的普通角色卡；拉入房间时将自动带入匹配当前规则的角色数据卡。
                  </p>
                </div>

                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    onCreateAndBindCharacter(effectiveSelectedMask, CharacterInputKind.character)
                  }
                >
                  <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                  新建并挂载角色卡
                </Button>
              </div>

              {boundNormalCharacters.length > 0 ? (
                <ul className="divide-y divide-border-subtle/70">
                  {boundNormalCharacters.map((card) => {
                    const fullChar = characterById.get(card.characterId);
                    return (
                      <li
                        key={card.characterId}
                        className="flex flex-wrap items-center justify-between gap-3 py-2.5 transition-colors hover:bg-surface-muted/35"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-text">
                            {card.name}
                          </span>
                          <Badge variant="info">{card.ruleId}</Badge>
                          {card.isDefault ? <Badge variant="warning">默认卡</Badge> : null}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy || !fullChar}
                            onClick={() => {
                              if (fullChar) onEditCharacter(fullChar);
                            }}
                          >
                            <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
                            编辑数据卡
                          </Button>
                          {!card.isDefault ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => void handleSetDefaultCard(card.characterId, '角色卡')}
                            >
                              <Star className="icon-stroke size-3.5" aria-hidden="true" />
                              设为默认卡
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`解绑角色卡 ${card.name}`}
                            disabled={busy}
                            onClick={() => void handleUnbindCharacter(card.characterId, card.name)}
                            className="text-text-muted hover:text-danger"
                          >
                            <Unlink className="icon-stroke size-3.5" aria-hidden="true" />
                            解绑
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-control bg-surface-muted/40 px-4 py-3 text-xs text-text-muted">
                  暂未挂载普通角色卡。点击右上角「新建并挂载角色卡」，或从下方选择已有普通角色卡挂载。
                </p>
              )}

              {/* Bind existing normal character card */}
              <div className="flex flex-col gap-2 border-t border-border-subtle pt-3.5">
                <span className="text-xs font-medium text-text-muted">挂载已有普通角色卡</span>
                {bindableNormalCharacters.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="选择已有普通角色卡"
                      value={effectiveBindNormalId}
                      onChange={(e) => setSelectedNormalCardToBind(e.target.value)}
                      disabled={busy}
                      className="min-w-0 flex-1 cursor-pointer rounded-control border border-border-subtle bg-surface-muted/60 px-3 py-1.5 text-xs text-text outline-none transition-colors focus:border-accent"
                    >
                      {bindableNormalCharacters.map((c) => (
                        <option key={c.characterId} value={c.characterId}>
                          {c.presentation.name}（{c.ruleId}）
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || !effectiveBindNormalId}
                      onClick={() =>
                        void handleBindExistingCharacter(
                          effectiveBindNormalId,
                          boundNormalCharacters.length === 0,
                          '角色卡',
                        )
                      }
                    >
                      <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                      挂载已有角色卡
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-text-muted">
                    暂无其他未挂载的普通角色卡，可点击上方「新建并挂载角色卡」。
                  </p>
                )}
              </div>
            </div>

            {/* Section 4: Bound Dice Maid cards (rule copywriting) */}
            <div className="flex flex-col gap-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-1.5 text-base font-semibold text-text">
                    <Bot className="icon-stroke size-4 text-accent" aria-hidden="true" />
                    关联骰娘角色卡（规则文案）（{boundDicemaidCharacters.length}）
                  </h3>
                  <p className="mt-0.5 text-xs text-text-muted">
                    面具可同时兼任角色与骰娘；挂载骰娘文案卡后，在空间设置或角色专属骰娘中选用本面具即可生效。
                  </p>
                </div>

                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    onCreateAndBindCharacter(effectiveSelectedMask, CharacterInputKind.dicemaid)
                  }
                >
                  <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                  新建并挂载骰娘卡
                </Button>
              </div>

              {boundDicemaidCharacters.length > 0 ? (
                <ul className="divide-y divide-border-subtle/70">
                  {boundDicemaidCharacters.map((card) => {
                    const fullChar = characterById.get(card.characterId);
                    const stats = fullChar ? countConfiguredCopywritingKeys(fullChar.data) : null;
                    return (
                      <li
                        key={card.characterId}
                        className="flex flex-wrap items-center justify-between gap-3 py-2.5 transition-colors hover:bg-surface-muted/35"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-text">
                            {card.name}
                          </span>
                          <Badge variant="info">{card.ruleId}</Badge>
                          {card.isDefault ? <Badge variant="warning">默认卡</Badge> : null}
                          {stats ? (
                            <span className="text-2xs text-text-muted">
                              {stats.eventCount > 0
                                ? `${stats.eventCount} 个事件 · ${stats.lineCount} 条台词`
                                : '未配置台词'}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy || !fullChar}
                            onClick={() => {
                              if (fullChar) onEditCharacter(fullChar);
                            }}
                          >
                            <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
                            编辑文案卡
                          </Button>
                          {!card.isDefault ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => void handleSetDefaultCard(card.characterId, '骰娘卡')}
                            >
                              <Star className="icon-stroke size-3.5" aria-hidden="true" />
                              设为默认卡
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`解绑骰娘卡 ${card.name}`}
                            disabled={busy}
                            onClick={() => void handleUnbindCharacter(card.characterId, card.name)}
                            className="text-text-muted hover:text-danger"
                          >
                            <Unlink className="icon-stroke size-3.5" aria-hidden="true" />
                            解绑
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-control bg-surface-muted/40 px-4 py-3 text-xs text-text-muted">
                  暂未挂载骰娘角色卡。点击右上角「新建并挂载骰娘卡」，或从下方选择已有骰娘文案卡挂载。
                </p>
              )}

              {/* Bind existing dicemaid card */}
              <div className="flex flex-col gap-2 border-t border-border-subtle pt-3.5">
                <span className="text-xs font-medium text-text-muted">挂载已有骰娘角色卡</span>
                {bindableDicemaidCharacters.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="选择已有骰娘角色卡"
                      value={effectiveBindDicemaidId}
                      onChange={(e) => setSelectedDicemaidCardToBind(e.target.value)}
                      disabled={busy}
                      className="min-w-0 flex-1 cursor-pointer rounded-control border border-border-subtle bg-surface-muted/60 px-3 py-1.5 text-xs text-text outline-none transition-colors focus:border-accent"
                    >
                      {bindableDicemaidCharacters.map((c) => (
                        <option key={c.characterId} value={c.characterId}>
                          {c.presentation.name}（{c.ruleId}）
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || !effectiveBindDicemaidId}
                      onClick={() =>
                        void handleBindExistingCharacter(
                          effectiveBindDicemaidId,
                          boundDicemaidCharacters.length === 0,
                          '骰娘卡',
                        )
                      }
                    >
                      <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                      挂载已有骰娘卡
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-text-muted">
                    暂无其他未挂载的骰娘角色卡，可点击上方「新建并挂载骰娘卡」。
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
