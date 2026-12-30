import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  BookmarkPlus,
  Bot,
  ChevronDown,
  ChevronRight,
  Drama,
  FileSpreadsheet,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlink,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  createCharacter,
  getCharactersQueryKey,
  getRoomCharactersQueryKey,
  getRoomMasksQueryKey,
  updateCharacter,
  useAddRoomMask,
  useBindRoomMaskCharacter,
  useCharacters,
  useGrantRoomMask,
  useImportCharacter,
  useListMasks,
  useMe,
  useRemoveRoomCharacter,
  useRemoveRoomMask,
  useRevokeRoomMask,
  useRoomMasks,
  useSetRoomMaskActiveCharacter,
  useSpaceMembers,
  useUnbindRoomMaskCharacter,
  useUpdateRoomCharacterPresentation,
} from '@/api';
import {
  CharacterKind,
  MaskKind,
  RoomCharacterKind,
  type Avatar,
  type Character,
  type Member,
  type Room,
  type RoomCharacter,
  type RoomMaskView,
  type SenderSnapshotAvatarMedia,
} from '@/api/model';
import { AutoHideScrollArea } from '@/components/ui/auto-hide-scroll-area';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ActionTooltip } from '@/components/ui/tooltip';
import { uploadMediaFile, useMediaSource, type MediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { useRoomRealtime } from '@/lib/realtimeClient';

const PRESENTATION_FORM_ID = 'room-char-presentation-form';

type PendingConfirm =
  | { kind: 'removeMask'; mask: RoomMaskView }
  | { kind: 'unbindCard'; maskId: string; roomCharacterId: string; cardName: string }
  | { kind: 'removeRoomChar'; char: RoomCharacter };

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

function MediaAvatar({
  source,
  fallback,
  sizeClass = 'size-9',
}: {
  source?: MediaSource;
  fallback: string;
  sizeClass?: string;
}) {
  const media = useMediaSource(source);
  return (
    <div
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-full border border-border-subtle/70 bg-surface-muted text-xs font-semibold text-accent',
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
    </div>
  );
}

function RoomCharacterPresentationDialog({
  roomId,
  character,
  onClose,
  onSaved,
}: {
  roomId: string;
  character: RoomCharacter;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const updatePresentationMutation = useUpdateRoomCharacterPresentation();

  const [name, setName] = useState(character.presentation.name);
  const [avatarMedia, setAvatarMedia] = useState<SenderSnapshotAvatarMedia | undefined>(
    character.presentation.avatarMedia ??
      (character.presentation.avatar
        ? { kind: 'external', url: character.presentation.avatar }
        : undefined),
  );
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewMedia = useMediaSource(avatarMedia);
  const busy = uploading || updatePresentationMutation.isPending;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const asset = await uploadMediaFile(file);
      setAvatarMedia({ kind: 'asset', assetId: asset.assetId });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '上传角色头像失败');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('角色名称不能为空');
      return;
    }
    setError(null);
    try {
      unwrapApiResponse(
        await updatePresentationMutation.mutateAsync({
          roomId,
          roomCharacterId: character.roomCharacterId,
          data: {
            expectedRevision: character.revision,
            presentation: {
              name: trimmed,
              avatar: avatarMedia?.kind === 'external' ? avatarMedia.url : '',
              ...(avatarMedia ? { avatarMedia } : {}),
            },
          },
        }),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getRoomCharactersQueryKey(roomId) }),
        queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(roomId) }),
      ]);
      onSaved(`已更新角色卡「${trimmed}」的外观信息。`);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '更新角色外观失败');
    }
  }

  return (
    <Dialog
      title="编辑房间角色外观"
      onClose={onClose}
      closeDisabled={busy}
      className="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button
            type="submit"
            form={PRESENTATION_FORM_ID}
            size="sm"
            disabled={busy || !name.trim()}
          >
            {updatePresentationMutation.isPending ? '保存中…' : '保存'}
          </Button>
        </div>
      }
    >
      <form
        id={PRESENTATION_FORM_ID}
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-4"
      >
        <div className="flex items-center gap-3">
          <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-surface-muted text-base font-semibold text-accent">
            {previewMedia.url ? (
              <img
                src={previewMedia.url}
                alt="角色头像预览"
                draggable={false}
                className="size-full select-none object-cover"
              />
            ) : (
              (name.trim() || '角').slice(0, 1)
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              aria-label="上传房间角色头像"
              onChange={(e) => void handleFileChange(e)}
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="icon-stroke size-3.5" aria-hidden="true" />
              {uploading ? '上传中…' : '上传头像'}
            </Button>
            {avatarMedia ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setAvatarMedia(undefined)}
              >
                清除头像
              </Button>
            ) : null}
          </div>
        </div>

        <Field>
          <FieldLabel htmlFor="room-char-name">角色名称</FieldLabel>
          <Input
            id="room-char-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            disabled={busy}
            required
          />
        </Field>

        <p role={error ? 'alert' : undefined} className="min-h-5 text-xs text-danger">
          {error ?? ''}
        </p>
      </form>
    </Dialog>
  );
}

type WindowNotice = {
  kind: 'success' | 'error';
  text: string;
};

function RoomMaskCard({
  mask,
  roomCharacters,
  roomCharacterById,
  personalCharacters,
  personalById,
  spaceMembers,
  currentUserId,
  isSpaceOwner,
  readOnly,
  busyAction,
  anyBusy,
  onOpenRuleWindow,
  onSetActiveCard,
  onBindRoomCard,
  onImportAndBindPersonalCard,
  onRequestUnbindCard,
  onToggleGrant,
  onRequestRemoveMask,
  onSyncToPersonal,
  onSaveAsPersonal,
  onEditPresentation,
}: {
  mask: RoomMaskView;
  roomCharacters: readonly RoomCharacter[];
  roomCharacterById: ReadonlyMap<string, RoomCharacter>;
  personalCharacters: readonly Character[];
  personalById: ReadonlyMap<string, Character>;
  spaceMembers: readonly Member[];
  currentUserId: string;
  isSpaceOwner: boolean;
  readOnly: boolean;
  busyAction: string | null;
  anyBusy: boolean;
  onOpenRuleWindow: (roomCharacterId?: string) => void;
  onSetActiveCard: (maskId: string, roomCharacterId: string) => Promise<void>;
  onBindRoomCard: (maskId: string, roomCharacterId: string, setActive: boolean) => Promise<void>;
  onImportAndBindPersonalCard: (
    maskId: string,
    personalCharacterId: string,
    setActive: boolean,
  ) => Promise<void>;
  onRequestUnbindCard: (maskId: string, roomCharacterId: string, cardName: string) => void;
  onToggleGrant: (maskId: string, targetUserId: string, granted: boolean) => Promise<void>;
  onRequestRemoveMask: (mask: RoomMaskView) => void;
  onSyncToPersonal: (char: RoomCharacter, sourcePersonal: Character) => Promise<void>;
  onSaveAsPersonal: (char: RoomCharacter) => Promise<void>;
  onEditPresentation: (char: RoomCharacter) => void;
}) {
  const [grantsOpen, setGrantsOpen] = useState(false);
  const [bindOpen, setBindOpen] = useState(false);
  const [selectedRoomCardId, setSelectedRoomCardId] = useState('');
  const [selectedPersonalCardId, setSelectedPersonalCardId] = useState('');

  const avatars = mask.avatars ?? [];
  const defaultAvatar = resolveDefaultAvatar(avatars, mask.defaultAvatarId);
  const boundCards = (mask.characters ?? []).filter((c) => c.kind !== 'dicemaid');
  const boundIdSet = new Set(boundCards.map((c) => c.roomCharacterId));

  const bindableRoomCards = roomCharacters.filter((rc) => !boundIdSet.has(rc.roomCharacterId));
  const effectiveRoomCardId =
    selectedRoomCardId && bindableRoomCards.some((c) => c.roomCharacterId === selectedRoomCardId)
      ? selectedRoomCardId
      : (bindableRoomCards[0]?.roomCharacterId ?? '');

  const effectivePersonalCardId =
    selectedPersonalCardId &&
    personalCharacters.some((c) => c.characterId === selectedPersonalCardId)
      ? selectedPersonalCardId
      : (personalCharacters[0]?.characterId ?? '');

  const canManage = mask.kind === MaskKind.role && (mask.isOwner || isSpaceOwner) && !readOnly;
  const canEditCards = mask.canUse && !readOnly;

  const grantedSet = new Set(mask.grantedUserIds ?? []);
  const grantableMembers = spaceMembers.filter((m) => m.userId !== currentUserId);

  return (
    <li className="flex flex-col gap-2 py-3">
      {/* Mask header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <MediaAvatar source={defaultAvatar?.source} fallback={mask.name} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-text">{mask.name}</span>
              <span className="text-2xs text-text-muted">{avatars.length} 差分</span>
              {mask.kind === MaskKind.self ? <Badge variant="info">自身</Badge> : null}
            </div>
          </div>
        </div>

        {canManage ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-expanded={grantsOpen}
              disabled={anyBusy}
              onClick={() => setGrantsOpen((open) => !open)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1 rounded-control px-2 py-1 text-2xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50',
                grantsOpen
                  ? 'bg-accent/15 text-accent'
                  : 'text-text-muted hover:bg-surface-muted hover:text-text',
              )}
            >
              <Users className="icon-stroke size-3" aria-hidden="true" />
              授权成员 · {grantedSet.size}
            </button>
            <ActionTooltip content="移出房间">
              <button
                type="button"
                aria-label={`移出面具 ${mask.name}`}
                disabled={anyBusy}
                onClick={() => onRequestRemoveMask(mask)}
                className="grid size-7 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-danger/10 hover:text-danger focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
              >
                <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
              </button>
            </ActionTooltip>
          </div>
        ) : null}
      </div>

      {/* Expandable member grants checklist */}
      {canManage && grantsOpen ? (
        <div className="ml-11 flex flex-col gap-1.5 rounded-r-control border-l-2 border-border bg-surface-muted/30 py-2 pr-2.5 pl-3">
          <span className="text-2xs font-medium text-text-muted">可使用此面具的成员：</span>
          {grantableMembers.length === 0 ? (
            <span className="text-2xs text-text-muted">暂无其他空间成员可授权</span>
          ) : (
            <div className="flex flex-wrap gap-2">
              {grantableMembers.map((member) => {
                const checked = grantedSet.has(member.userId);
                return (
                  <label
                    key={member.userId}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-control px-2 py-1 text-xs text-text transition-colors hover:bg-surface-muted"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={anyBusy}
                      aria-label={`授权 ${member.name} 使用 ${mask.name}`}
                      onChange={(e) =>
                        void onToggleGrant(mask.maskId, member.userId, e.target.checked)
                      }
                      className="accent-accent"
                    />
                    <span>{member.name}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* Bound character cards sub-list */}
      <div className="ml-11 flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs font-medium text-text-muted">
            挂载的角色卡（{boundCards.length}）
          </span>
          {canEditCards ? (
            <button
              type="button"
              aria-expanded={bindOpen}
              disabled={anyBusy}
              onClick={() => setBindOpen((open) => !open)}
              className="inline-flex cursor-pointer items-center gap-0.5 rounded-control px-2 py-0.5 text-2xs font-medium text-accent transition-colors hover:bg-accent/12 disabled:opacity-50"
            >
              <Plus className="icon-stroke size-3" aria-hidden="true" />
              挂载卡
            </button>
          ) : null}
        </div>

        {boundCards.length > 0 ? (
          <ul className="divide-y divide-border-subtle/50">
            {boundCards.map((card) => {
              const isActive =
                card.isActive ||
                (Boolean(mask.activeRoomCharacterId) &&
                  mask.activeRoomCharacterId === card.roomCharacterId);
              const fullChar = roomCharacterById.get(card.roomCharacterId);
              const sourcePersonal = fullChar?.sourceCharacterId
                ? personalById.get(fullChar.sourceCharacterId)
                : undefined;
              const isSyncing = busyAction === `sync:${card.roomCharacterId}`;
              const isSavingAs = busyAction === `saveAs:${card.roomCharacterId}`;

              return (
                <li
                  key={card.roomCharacterId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control px-2 py-1.5 transition-colors hover:bg-surface-muted/45"
                >
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-text">{card.name}</span>
                    <span className="text-2xs text-text-muted">{card.ruleId}</span>
                    {isActive ? (
                      <Badge variant="warning">当前使用</Badge>
                    ) : canEditCards ? (
                      <button
                        type="button"
                        disabled={anyBusy}
                        onClick={() => void onSetActiveCard(mask.maskId, card.roomCharacterId)}
                        className="cursor-pointer rounded-sm px-1.5 py-0.5 text-2xs font-medium text-text-muted transition-colors hover:bg-accent/12 hover:text-accent disabled:opacity-50"
                      >
                        切为当前卡
                      </button>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onOpenRuleWindow(card.roomCharacterId)}
                      className="cursor-pointer rounded-control px-2 py-0.5 text-xs font-medium text-accent transition-colors hover:bg-accent/12"
                    >
                      角色卡
                    </button>

                    {fullChar && sourcePersonal ? (
                      <ActionTooltip content={isSyncing ? '同步中…' : '同步回个人库'}>
                        <button
                          type="button"
                          aria-label={`同步 ${card.name} 回个人库`}
                          disabled={anyBusy}
                          onClick={() => void onSyncToPersonal(fullChar, sourcePersonal)}
                          className="grid size-6 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                        >
                          <RefreshCw
                            className={cn('icon-stroke size-3', isSyncing && 'animate-spin')}
                            aria-hidden="true"
                          />
                        </button>
                      </ActionTooltip>
                    ) : null}

                    {fullChar ? (
                      <ActionTooltip content={isSavingAs ? '另存中…' : '另存到个人库'}>
                        <button
                          type="button"
                          aria-label={`另存 ${card.name} 到个人库`}
                          disabled={anyBusy}
                          onClick={() => void onSaveAsPersonal(fullChar)}
                          className="grid size-6 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                        >
                          <BookmarkPlus className="icon-stroke size-3" aria-hidden="true" />
                        </button>
                      </ActionTooltip>
                    ) : null}

                    {fullChar && (fullChar.canAct || card.canAct) && !readOnly ? (
                      <ActionTooltip content="编辑外观">
                        <button
                          type="button"
                          aria-label={`编辑 ${card.name} 外观`}
                          disabled={anyBusy}
                          onClick={() => onEditPresentation(fullChar)}
                          className="grid size-6 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                        >
                          <Pencil className="icon-stroke size-3" aria-hidden="true" />
                        </button>
                      </ActionTooltip>
                    ) : null}

                    {canEditCards ? (
                      <ActionTooltip content="解绑角色卡">
                        <button
                          type="button"
                          aria-label={`解绑角色卡 ${card.name}`}
                          disabled={anyBusy}
                          onClick={() =>
                            onRequestUnbindCard(mask.maskId, card.roomCharacterId, card.name)
                          }
                          className="grid size-6 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-danger/10 hover:text-danger focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                        >
                          <Unlink className="icon-stroke size-3" aria-hidden="true" />
                        </button>
                      </ActionTooltip>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-2xs text-text-muted">暂未挂载房间角色卡</p>
        )}

        {/* Inline bind card selector */}
        {canEditCards && bindOpen ? (
          <div className="mt-1 flex flex-col gap-2 rounded-r-control border-l-2 border-accent/60 bg-surface-muted/30 py-2 pr-2.5 pl-3">
            {bindableRoomCards.length > 0 ? (
              <div className="flex items-center gap-1.5">
                <Select
                  size="sm"
                  aria-label={`为 ${mask.name} 绑定房间已有角色卡`}
                  value={effectiveRoomCardId}
                  onValueChange={setSelectedRoomCardId}
                  disabled={anyBusy}
                  className="min-w-0 flex-1 py-1"
                  options={bindableRoomCards.map((rc) => ({
                    value: rc.roomCharacterId,
                    label: `${rc.presentation.name}（${rc.ruleId}）`,
                  }))}
                />
                <button
                  type="button"
                  disabled={anyBusy || !effectiveRoomCardId}
                  onClick={() => {
                    if (!effectiveRoomCardId) return;
                    void onBindRoomCard(
                      mask.maskId,
                      effectiveRoomCardId,
                      boundCards.length === 0,
                    ).then(() => setBindOpen(false));
                  }}
                  className="shrink-0 cursor-pointer rounded-control bg-accent/15 px-2.5 py-1 text-xs font-medium text-accent outline-none transition-colors hover:bg-accent/25 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                >
                  绑定房间卡
                </button>
              </div>
            ) : null}

            {personalCharacters.length > 0 ? (
              <div className="flex items-center gap-1.5">
                <Select
                  size="sm"
                  aria-label={`为 ${mask.name} 从个人库导入角色卡`}
                  value={effectivePersonalCardId}
                  onValueChange={setSelectedPersonalCardId}
                  disabled={anyBusy}
                  className="min-w-0 flex-1 py-1"
                  options={personalCharacters.map((c) => ({
                    value: c.characterId,
                    label: `个人库：${c.presentation.name}（${c.ruleId}）`,
                  }))}
                />
                <button
                  type="button"
                  disabled={anyBusy || !effectivePersonalCardId}
                  onClick={() => {
                    if (!effectivePersonalCardId) return;
                    void onImportAndBindPersonalCard(
                      mask.maskId,
                      effectivePersonalCardId,
                      boundCards.length === 0,
                    ).then(() => setBindOpen(false));
                  }}
                  className="shrink-0 cursor-pointer rounded-control bg-accent px-2.5 py-1 text-xs font-semibold text-accent-text outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                >
                  导入并挂载
                </button>
              </div>
            ) : bindableRoomCards.length === 0 ? (
              <div className="flex items-center justify-between gap-2 text-2xs text-text-muted">
                <span>暂无可绑定的角色卡</span>
                <Link to="/characters" className="font-medium text-accent hover:underline">
                  前往创建
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function CharactersWindow({
  room,
  spaceId,
  spaceOwnerId,
  spacePluginId,
  spaceBotMaskId,
  spaceAllowCustomBotMask,
  frozen = false,
  readOnly = false,
  query = '',
  onOpenRuleWindow,
  onJoinRoom,
}: {
  room?: Room;
  spaceId?: string;
  spaceOwnerId?: string;
  spacePluginId?: string;
  spaceBotMaskId?: string;
  spaceAllowCustomBotMask?: boolean;
  frozen?: boolean;
  readOnly?: boolean;
  query?: string;
  onOpenRuleWindow: (roomCharacterId?: string) => void;
  onJoinRoom: (roomId: string) => Promise<void>;
}) {
  const effectiveReadOnly = frozen || readOnly;
  const queryClient = useQueryClient();

  const meQuery = useMe();
  const currentUserId = meQuery.data?.status === 200 ? meQuery.data.data.userId : '';
  const isSpaceOwner = Boolean(currentUserId && spaceOwnerId && currentUserId === spaceOwnerId);

  const { state: realtime } = useRoomRealtime(room?.roomId, Boolean(room?.joined));
  const roomMasksQuery = useRoomMasks(room?.roomId ?? '', {
    query: { enabled: Boolean(room?.roomId && room?.joined) },
  });
  const myMasksQuery = useListMasks();
  const personalQuery = useCharacters();
  const spaceMembersQuery = useSpaceMembers(spaceId ?? '', {
    query: { enabled: Boolean(spaceId) },
  });

  const addRoomMaskMutation = useAddRoomMask();
  const removeRoomMaskMutation = useRemoveRoomMask();
  const grantRoomMaskMutation = useGrantRoomMask();
  const revokeRoomMaskMutation = useRevokeRoomMask();
  const setActiveCharacterMutation = useSetRoomMaskActiveCharacter();
  const bindRoomMaskCharacterMutation = useBindRoomMaskCharacter();
  const unbindRoomMaskCharacterMutation = useUnbindRoomMaskCharacter();
  const importMutation = useImportCharacter();
  const removeCharacterMutation = useRemoveRoomCharacter();

  const [localQuery, setLocalQuery] = useState('');
  const [pullMaskOpen, setPullMaskOpen] = useState(false);
  const [selectedPullMaskId, setSelectedPullMaskId] = useState('');
  const [importMatching, setImportMatching] = useState(true);
  const [unboundOpen, setUnboundOpen] = useState(true);
  const [bindTargetMaskByChar, setBindTargetMaskByChar] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<WindowNotice | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [editingCharacter, setEditingCharacter] = useState<RoomCharacter | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const roomMasks = useMemo(
    () => (roomMasksQuery.data?.status === 200 ? (roomMasksQuery.data.data ?? []) : []),
    [roomMasksQuery.data],
  );
  const myMasks = useMemo(
    () => (myMasksQuery.data?.status === 200 ? (myMasksQuery.data.data ?? []) : []),
    [myMasksQuery.data],
  );
  const spaceMembers = useMemo(
    () => (spaceMembersQuery.data?.status === 200 ? (spaceMembersQuery.data.data ?? []) : []),
    [spaceMembersQuery.data],
  );

  const allPersonalCharacters = useMemo(
    () =>
      (personalQuery.data?.status === 200 ? (personalQuery.data.data ?? []) : []).filter(
        (c) => c.kind !== CharacterKind.dicemaid,
      ),
    [personalQuery.data],
  );
  const personalCharacters = useMemo(() => {
    if (!spacePluginId) return allPersonalCharacters;
    return allPersonalCharacters.filter((c) => c.ruleId === spacePluginId);
  }, [allPersonalCharacters, spacePluginId]);

  const investigatorRoomCharacters = useMemo(
    () => realtime.characters.filter((c) => c.kind !== RoomCharacterKind.dicemaid),
    [realtime.characters],
  );

  const personalById = useMemo(
    () => new Map(allPersonalCharacters.map((c) => [c.characterId, c])),
    [allPersonalCharacters],
  );
  const roomCharacterById = useMemo(
    () => new Map(investigatorRoomCharacters.map((c) => [c.roomCharacterId, c])),
    [investigatorRoomCharacters],
  );

  const resolvedSpaceBotMask = useMemo(() => {
    if (!spaceBotMaskId) return undefined;
    const fromRoom = roomMasks.find((m) => m.maskId === spaceBotMaskId);
    if (fromRoom) {
      return {
        name: fromRoom.name,
        avatar: resolveDefaultAvatar(fromRoom.avatars, fromRoom.defaultAvatarId),
      };
    }
    const fromMine = myMasks.find((m) => m.maskId === spaceBotMaskId);
    if (fromMine) {
      return {
        name: fromMine.name,
        avatar: resolveDefaultAvatar(fromMine.avatars, fromMine.defaultAvatarId),
      };
    }
    return undefined;
  }, [myMasks, roomMasks, spaceBotMaskId]);

  const roomMaskIds = useMemo(() => new Set(roomMasks.map((m) => m.maskId)), [roomMasks]);
  const addableMyMasks = useMemo(
    () => myMasks.filter((m) => m.kind === MaskKind.role && !roomMaskIds.has(m.maskId)),
    [myMasks, roomMaskIds],
  );
  const effectivePullMaskId =
    selectedPullMaskId && addableMyMasks.some((m) => m.maskId === selectedPullMaskId)
      ? selectedPullMaskId
      : (addableMyMasks[0]?.maskId ?? '');

  const usableRoomMasks = useMemo(
    () => roomMasks.filter((m) => m.kind === MaskKind.role && m.canUse),
    [roomMasks],
  );

  const needle = (localQuery || query).trim().toLocaleLowerCase();

  const filteredRoleMasks = useMemo(() => {
    const roleMasks = roomMasks.filter((m) => m.kind === MaskKind.role);
    if (!needle) return roleMasks;
    return roleMasks.filter(
      (m) =>
        m.name.toLocaleLowerCase().includes(needle) ||
        (m.characters ?? [])
          .filter((c) => c.kind !== 'dicemaid')
          .some(
            (c) =>
              c.name.toLocaleLowerCase().includes(needle) ||
              c.ruleId.toLocaleLowerCase().includes(needle),
          ),
    );
  }, [needle, roomMasks]);

  const boundRoomCharacterIds = useMemo(
    () =>
      new Set(
        roomMasks.flatMap((m) =>
          (m.characters ?? []).filter((c) => c.kind !== 'dicemaid').map((c) => c.roomCharacterId),
        ),
      ),
    [roomMasks],
  );

  const unboundRoomCharacters = useMemo(() => {
    const unbound = investigatorRoomCharacters.filter(
      (c) => !boundRoomCharacterIds.has(c.roomCharacterId),
    );
    if (!needle) return unbound;
    return unbound.filter(
      (c) =>
        c.presentation.name.toLocaleLowerCase().includes(needle) ||
        c.ruleId.toLocaleLowerCase().includes(needle),
    );
  }, [boundRoomCharacterIds, investigatorRoomCharacters, needle]);

  const anyBusy =
    busyAction !== null ||
    addRoomMaskMutation.isPending ||
    removeRoomMaskMutation.isPending ||
    grantRoomMaskMutation.isPending ||
    revokeRoomMaskMutation.isPending ||
    setActiveCharacterMutation.isPending ||
    bindRoomMaskCharacterMutation.isPending ||
    unbindRoomMaskCharacterMutation.isPending ||
    importMutation.isPending ||
    removeCharacterMutation.isPending;

  if (!room) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-surface p-6 text-sm text-text-muted">
        请先选择一个房间。
      </div>
    );
  }

  if (!room.joined) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-surface p-6 text-center">
        <p className="text-sm text-text-muted">加入「{room.name}」后可管理房间面具与角色卡。</p>
        <button
          type="button"
          disabled={joining}
          onClick={() => {
            setJoining(true);
            void onJoinRoom(room.roomId).finally(() => setJoining(false));
          }}
          className="cursor-pointer rounded-control bg-accent px-4 py-2 text-xs font-semibold text-accent-text transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {joining ? '正在加入…' : '加入房间'}
        </button>
      </div>
    );
  }

  async function invalidateRoomData(roomId: string) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(roomId) }),
      queryClient.invalidateQueries({ queryKey: getRoomCharactersQueryKey(roomId) }),
    ]);
  }

  async function handlePullMaskToRoom() {
    if (!room || !effectivePullMaskId || effectiveReadOnly) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await addRoomMaskMutation.mutateAsync({
          roomId: room.roomId,
          data: {
            maskId: effectivePullMaskId,
            importMatchingCharacters: importMatching,
          },
        }),
      );
      await invalidateRoomData(room.roomId);
      setPullMaskOpen(false);
      setNotice({
        kind: 'success',
        text: importMatching
          ? '已将面具拉入房间，并自动导入匹配的同规则角色卡。'
          : '已将面具拉入房间。',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '拉入面具失败',
      });
    }
  }

  async function handleToggleGrant(maskId: string, targetUserId: string, granted: boolean) {
    if (!room || effectiveReadOnly) return;
    setNotice(null);
    try {
      if (granted) {
        unwrapApiResponse(
          await grantRoomMaskMutation.mutateAsync({
            roomId: room.roomId,
            maskId,
            userId: targetUserId,
          }),
        );
      } else {
        unwrapApiResponse(
          await revokeRoomMaskMutation.mutateAsync({
            roomId: room.roomId,
            maskId,
            userId: targetUserId,
          }),
        );
      }
      await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(room.roomId) });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '更新面具授权失败',
      });
    }
  }

  async function handleSetActiveCard(maskId: string, roomCharacterId: string) {
    if (!room || effectiveReadOnly) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await setActiveCharacterMutation.mutateAsync({
          roomId: room.roomId,
          maskId,
          data: { roomCharacterId },
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(room.roomId) });
      setNotice({ kind: 'success', text: '已切换面具当前使用的角色卡。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '切换当前卡失败',
      });
    }
  }

  async function handleBindRoomCard(maskId: string, roomCharacterId: string, setActive: boolean) {
    if (!room || effectiveReadOnly) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await bindRoomMaskCharacterMutation.mutateAsync({
          roomId: room.roomId,
          maskId,
          data: { roomCharacterId, setActive },
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(room.roomId) });
      setNotice({ kind: 'success', text: '已将角色卡挂载到面具。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '挂载角色卡失败',
      });
    }
  }

  async function handleImportAndBindPersonalCard(
    maskId: string,
    personalCharacterId: string,
    setActive: boolean,
  ) {
    if (!room || effectiveReadOnly) return;
    setNotice(null);
    try {
      const imported = unwrapApiResponse(
        await importMutation.mutateAsync({
          roomId: room.roomId,
          data: {
            characterId: personalCharacterId,
            clientOperationId: crypto.randomUUID(),
          },
        }),
      );
      if (imported?.roomCharacterId) {
        unwrapApiResponse(
          await bindRoomMaskCharacterMutation.mutateAsync({
            roomId: room.roomId,
            maskId,
            data: { roomCharacterId: imported.roomCharacterId, setActive },
          }),
        );
      }
      await invalidateRoomData(room.roomId);
      setNotice({ kind: 'success', text: '已导入同规则角色卡并挂载到当前面具。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '导入并挂载角色卡失败',
      });
    }
  }

  async function handleConfirmDestructiveAction() {
    if (!room || !pendingConfirm || effectiveReadOnly) return;
    setConfirmError(null);
    setNotice(null);
    try {
      if (pendingConfirm.kind === 'removeMask') {
        unwrapApiResponse(
          await removeRoomMaskMutation.mutateAsync({
            roomId: room.roomId,
            maskId: pendingConfirm.mask.maskId,
          }),
        );
        await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(room.roomId) });
        setNotice({ kind: 'success', text: `已将面具「${pendingConfirm.mask.name}」移出房间。` });
      } else if (pendingConfirm.kind === 'unbindCard') {
        unwrapApiResponse(
          await unbindRoomMaskCharacterMutation.mutateAsync({
            roomId: room.roomId,
            maskId: pendingConfirm.maskId,
            roomCharacterId: pendingConfirm.roomCharacterId,
          }),
        );
        await queryClient.invalidateQueries({ queryKey: getRoomMasksQueryKey(room.roomId) });
        setNotice({ kind: 'success', text: `已解绑角色卡「${pendingConfirm.cardName}」。` });
      } else {
        unwrapApiResponse(
          await removeCharacterMutation.mutateAsync({
            roomId: room.roomId,
            roomCharacterId: pendingConfirm.char.roomCharacterId,
          }),
        );
        await invalidateRoomData(room.roomId);
        setNotice({
          kind: 'success',
          text: `已将角色卡「${pendingConfirm.char.presentation.name}」移出房间。`,
        });
      }
      setPendingConfirm(null);
    } catch (err) {
      setConfirmError(err instanceof ApiError ? err.message : '操作失败，请重试');
    }
  }

  async function handleSyncToPersonal(char: RoomCharacter, sourcePersonal: Character) {
    const actionId = `sync:${char.roomCharacterId}`;
    setBusyAction(actionId);
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateCharacter(sourcePersonal.characterId, {
          expectedRevision: sourcePersonal.revision,
          presentation: char.presentation,
          data: char.data,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() });
      setNotice({
        kind: 'success',
        text: `已将「${char.presentation.name}」的房间进度同步回个人角色库。`,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() });
        setNotice({
          kind: 'error',
          text: `原个人角色卡「${sourcePersonal.presentation.name}」已在其他窗口更新，已刷新最新版本，请重试同步。`,
        });
      } else {
        setNotice({
          kind: 'error',
          text: err instanceof ApiError ? `同步回个人库失败：${err.message}` : '同步回个人库失败',
        });
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveAsPersonal(char: RoomCharacter) {
    const actionId = `saveAs:${char.roomCharacterId}`;
    setBusyAction(actionId);
    setNotice(null);
    try {
      unwrapApiResponse(
        await createCharacter({
          kind: char.kind,
          ruleId: char.ruleId,
          presentation: char.presentation,
          data: char.data,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getCharactersQueryKey() });
      setNotice({
        kind: 'success',
        text: `已将「${char.presentation.name}」另存到个人角色库。`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? `另存到个人库失败：${err.message}` : '另存到个人库失败',
      });
    } finally {
      setBusyAction(null);
    }
  }

  const totalRoleMasks = roomMasks.filter((m) => m.kind === MaskKind.role).length;

  const confirmDialogConfig = pendingConfirm
    ? pendingConfirm.kind === 'removeMask'
      ? {
          title: '移出房间面具',
          description: `确定将面具「${pendingConfirm.mask.name}」移出当前房间吗？`,
          consequence: '移出后该面具将不再出现在当前房间中，个人面具库中的原面具不受影响。',
          confirmLabel: '确认移出',
          pending: removeRoomMaskMutation.isPending,
        }
      : pendingConfirm.kind === 'unbindCard'
        ? {
            title: '解绑房间角色卡',
            description: `确定解绑角色卡「${pendingConfirm.cardName}」吗？`,
            consequence: '解绑后该角色卡将移至未挂面具列表，不会删除房间角色卡数据。',
            confirmLabel: '确认解绑',
            pending: unbindRoomMaskCharacterMutation.isPending,
          }
        : {
            title: '移出房间角色卡',
            description: `确定将角色卡「${pendingConfirm.char.presentation.name}」移出当前房间吗？`,
            consequence: '移出后该角色卡在本房间中的进度将被清除，个人库中的原角色卡不受影响。',
            confirmLabel: '确认移出',
            pending: removeCharacterMutation.isPending,
          }
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface">
      {/* Top action bar */}
      <div className="flex flex-col gap-2.5 border-b border-border-subtle bg-surface px-3.5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="truncate text-xs font-semibold text-text">
            {room.name}（{totalRoleMasks} 面具 · {investigatorRoomCharacters.length} 角色卡）
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {!effectiveReadOnly ? (
              <button
                type="button"
                aria-expanded={pullMaskOpen}
                onClick={() => setPullMaskOpen((open) => !open)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-control bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-text transition-opacity hover:opacity-90"
              >
                <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                拉入面具
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onOpenRuleWindow()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-control bg-accent/15 px-2.5 py-1.5 text-xs font-medium text-accent transition-colors hover:bg-accent/25"
            >
              <FileSpreadsheet className="icon-stroke size-3.5" aria-hidden="true" />
              打开规则角色卡窗口
            </button>
          </div>
        </div>

        {/* Search input */}
        <div className="relative flex items-center">
          <Search
            className="icon-stroke pointer-events-none absolute left-2.5 size-3.5 text-text-muted"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="搜索面具、角色卡或规则"
            value={localQuery}
            onChange={(event) => setLocalQuery(event.target.value)}
            placeholder="搜索面具名、角色卡名或规则…"
            className="w-full rounded-control border border-border-subtle bg-surface-muted/50 py-1.5 pr-7 pl-8 text-xs text-text placeholder:text-text-muted outline-none transition-colors focus:border-accent"
          />
          {localQuery ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setLocalQuery('')}
              className="absolute right-2 cursor-pointer rounded-sm p-0.5 text-text-muted hover:bg-surface-muted hover:text-text"
            >
              <X className="icon-stroke size-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Pull-in mask panel */}
        {!effectiveReadOnly && pullMaskOpen ? (
          <div className="flex flex-col gap-2 border-t border-border-subtle pt-2.5">
            {addableMyMasks.length > 0 ? (
              <>
                <div className="flex items-center gap-2">
                  <Select
                    size="sm"
                    aria-label="选择要拉入房间的面具"
                    value={effectivePullMaskId}
                    onValueChange={setSelectedPullMaskId}
                    disabled={anyBusy}
                    className="min-w-0 flex-1"
                    options={addableMyMasks.map((m) => {
                      const normalBound = (m.characters ?? []).filter((c) => c.kind !== 'dicemaid');
                      const matchedCount = spacePluginId
                        ? normalBound.filter((c) => c.ruleId === spacePluginId).length
                        : normalBound.length;
                      return {
                        value: m.maskId,
                        label: `${m.name}（${(m.avatars ?? []).length} 差分 · ${matchedCount} 张匹配卡）`,
                      };
                    })}
                  />
                  <button
                    type="button"
                    disabled={anyBusy || !effectivePullMaskId}
                    onClick={() => void handlePullMaskToRoom()}
                    className="shrink-0 cursor-pointer rounded-control bg-accent px-3 py-1.5 text-xs font-semibold text-accent-text outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                  >
                    {addRoomMaskMutation.isPending ? '拉入中…' : '确认拉入'}
                  </button>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-text">
                  <input
                    type="checkbox"
                    checked={importMatching}
                    onChange={(e) => setImportMatching(e.target.checked)}
                    disabled={anyBusy}
                    className="accent-accent"
                  />
                  <span>同时导入关联的同规则角色卡</span>
                </label>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                <span>暂无可拉入的角色面具</span>
                <Link
                  to="/characters"
                  className="inline-flex shrink-0 items-center gap-1 rounded-control bg-accent/15 px-2.5 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent/25"
                >
                  前往面具工作台创建
                </Link>
              </div>
            )}
          </div>
        ) : null}

        {notice ? (
          <p
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={cn(
              'rounded-control px-2.5 py-1.5 text-xs',
              notice.kind === 'error' ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success',
            )}
          >
            {notice.text}
          </p>
        ) : null}
      </div>

      {/* Space Dice Maid read-only info strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-muted/25 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          {resolvedSpaceBotMask ? (
            <MediaAvatar
              source={resolvedSpaceBotMask.avatar?.source}
              fallback={resolvedSpaceBotMask.name}
              sizeClass="size-6"
            />
          ) : (
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-muted text-accent">
              <Bot className="icon-stroke size-3.5" aria-hidden="true" />
            </span>
          )}
          <span className="text-2xs font-medium text-text-muted">当前空间骰娘</span>
          <span className="truncate text-xs font-semibold text-text">
            {spaceBotMaskId ? resolvedSpaceBotMask?.name || '自定义面具' : '默认'}
          </span>
        </div>
        {spaceAllowCustomBotMask ? <Badge variant="info">允许角色专属骰娘</Badge> : null}
      </div>

      {/* Main content */}
      <AutoHideScrollArea>
        <div className="flex flex-col gap-4 px-4 py-2">
          {/* Role masks (primary) */}
          <section className="flex flex-col">
            {filteredRoleMasks.length === 0 ? (
              <div className="flex min-h-24 flex-col items-center justify-center gap-1.5 py-6 text-center text-xs text-text-muted">
                <Drama className="icon-stroke size-5 text-accent/60" aria-hidden="true" />
                <span>{needle ? '没有匹配的角色面具' : '暂无房间角色面具'}</span>
              </div>
            ) : (
              <ul className="divide-y divide-border-subtle/70">
                {filteredRoleMasks.map((mask) => (
                  <RoomMaskCard
                    key={mask.maskId}
                    mask={mask}
                    roomCharacters={investigatorRoomCharacters}
                    roomCharacterById={roomCharacterById}
                    personalCharacters={personalCharacters}
                    personalById={personalById}
                    spaceMembers={spaceMembers}
                    currentUserId={currentUserId}
                    isSpaceOwner={isSpaceOwner}
                    readOnly={effectiveReadOnly}
                    busyAction={busyAction}
                    anyBusy={anyBusy}
                    onOpenRuleWindow={onOpenRuleWindow}
                    onSetActiveCard={handleSetActiveCard}
                    onBindRoomCard={handleBindRoomCard}
                    onImportAndBindPersonalCard={handleImportAndBindPersonalCard}
                    onRequestUnbindCard={(maskId, roomCharacterId, cardName) => {
                      setConfirmError(null);
                      setPendingConfirm({
                        kind: 'unbindCard',
                        maskId,
                        roomCharacterId,
                        cardName,
                      });
                    }}
                    onToggleGrant={handleToggleGrant}
                    onRequestRemoveMask={(targetMask) => {
                      setConfirmError(null);
                      setPendingConfirm({ kind: 'removeMask', mask: targetMask });
                    }}
                    onSyncToPersonal={handleSyncToPersonal}
                    onSaveAsPersonal={handleSaveAsPersonal}
                    onEditPresentation={setEditingCharacter}
                  />
                ))}
              </ul>
            )}
          </section>

          {/* Unbound room characters (collapsible section) */}
          {unboundRoomCharacters.length > 0 ? (
            <section className="flex flex-col gap-2 border-t border-border-subtle pt-3">
              <button
                type="button"
                aria-expanded={unboundOpen}
                onClick={() => setUnboundOpen((open) => !open)}
                className="flex cursor-pointer items-center justify-between rounded-control p-1 text-left text-xs font-semibold text-text-muted transition-colors hover:text-text"
              >
                <span className="inline-flex items-center gap-1">
                  {unboundOpen ? (
                    <ChevronDown className="icon-stroke size-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="icon-stroke size-3.5" aria-hidden="true" />
                  )}
                  未挂面具的房间角色卡（{unboundRoomCharacters.length}）
                </span>
              </button>

              {unboundOpen ? (
                <ul className="divide-y divide-border-subtle/70">
                  {unboundRoomCharacters.map((char) => {
                    const sourcePersonal = char.sourceCharacterId
                      ? personalById.get(char.sourceCharacterId)
                      : undefined;
                    const isSyncing = busyAction === `sync:${char.roomCharacterId}`;
                    const isSavingAs = busyAction === `saveAs:${char.roomCharacterId}`;
                    const charAvatarSource: MediaSource | undefined =
                      char.presentation.avatarMedia ??
                      (char.presentation.avatar
                        ? { kind: 'external', url: char.presentation.avatar }
                        : undefined);
                    const targetMaskId =
                      bindTargetMaskByChar[char.roomCharacterId] &&
                      usableRoomMasks.some(
                        (m) => m.maskId === bindTargetMaskByChar[char.roomCharacterId],
                      )
                        ? bindTargetMaskByChar[char.roomCharacterId]!
                        : (usableRoomMasks[0]?.maskId ?? '');

                    return (
                      <li key={char.roomCharacterId} className="flex flex-col gap-2 py-3">
                        <div className="flex items-center gap-2.5">
                          <MediaAvatar
                            source={charAvatarSource}
                            fallback={char.presentation.name || '角'}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-text">
                              {char.presentation.name}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span className="text-2xs text-text-muted">{char.ruleId}</span>
                              {char.canPresent ? (
                                <span className="inline-flex items-center gap-0.5 rounded-sm bg-accent/15 px-1.5 py-0.5 text-2xs font-medium text-accent">
                                  <UserCheck className="icon-stroke size-3" aria-hidden="true" />
                                  可扮演
                                </span>
                              ) : null}
                              {char.canAct ? (
                                <span className="inline-flex items-center gap-0.5 rounded-sm bg-success/15 px-1.5 py-0.5 text-2xs font-medium text-success">
                                  <ShieldCheck className="icon-stroke size-3" aria-hidden="true" />
                                  可操控
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenRuleWindow(char.roomCharacterId)}
                            className="shrink-0 cursor-pointer rounded-control px-2.5 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent/12"
                          >
                            角色卡
                          </button>
                        </div>

                        <div className="ml-11 flex flex-wrap items-center justify-between gap-2">
                          {!effectiveReadOnly && usableRoomMasks.length > 0 ? (
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                              <Select
                                size="sm"
                                aria-label={`将 ${char.presentation.name} 挂到面具`}
                                value={targetMaskId}
                                onValueChange={(value) =>
                                  setBindTargetMaskByChar((prev) => ({
                                    ...prev,
                                    [char.roomCharacterId]: value,
                                  }))
                                }
                                disabled={anyBusy}
                                className="min-w-0 flex-1 py-1"
                                options={usableRoomMasks.map((m) => ({
                                  value: m.maskId,
                                  label: m.name,
                                }))}
                              />
                              <button
                                type="button"
                                disabled={anyBusy || !targetMaskId}
                                onClick={() => {
                                  const targetMask = usableRoomMasks.find(
                                    (m) => m.maskId === targetMaskId,
                                  );
                                  void handleBindRoomCard(
                                    targetMaskId,
                                    char.roomCharacterId,
                                    (targetMask?.characters ?? []).length === 0,
                                  );
                                }}
                                className="shrink-0 cursor-pointer rounded-control bg-accent/15 px-2.5 py-1 text-xs font-medium text-accent outline-none transition-colors hover:bg-accent/25 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                              >
                                挂到面具
                              </button>
                            </div>
                          ) : (
                            <span className="text-2xs text-text-muted">未绑定面具</span>
                          )}

                          <div className="flex shrink-0 items-center gap-1">
                            {sourcePersonal ? (
                              <ActionTooltip content={isSyncing ? '同步中…' : '同步回个人库'}>
                                <button
                                  type="button"
                                  aria-label={`同步 ${char.presentation.name} 回个人库`}
                                  disabled={anyBusy}
                                  onClick={() => void handleSyncToPersonal(char, sourcePersonal)}
                                  className="grid size-7 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-surface hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                                >
                                  <RefreshCw
                                    className={cn(
                                      'icon-stroke size-3.5',
                                      isSyncing && 'animate-spin',
                                    )}
                                    aria-hidden="true"
                                  />
                                </button>
                              </ActionTooltip>
                            ) : null}

                            <ActionTooltip content={isSavingAs ? '另存中…' : '另存到个人库'}>
                              <button
                                type="button"
                                aria-label={`另存 ${char.presentation.name} 到个人库`}
                                disabled={anyBusy}
                                onClick={() => void handleSaveAsPersonal(char)}
                                className="grid size-7 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-surface hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                              >
                                <BookmarkPlus className="icon-stroke size-3.5" aria-hidden="true" />
                              </button>
                            </ActionTooltip>

                            {char.canAct && !effectiveReadOnly ? (
                              <>
                                <ActionTooltip content="编辑外观">
                                  <button
                                    type="button"
                                    aria-label={`编辑 ${char.presentation.name} 外观`}
                                    disabled={anyBusy}
                                    onClick={() => setEditingCharacter(char)}
                                    className="grid size-7 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-surface hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                                  >
                                    <Pencil className="icon-stroke size-3.5" aria-hidden="true" />
                                  </button>
                                </ActionTooltip>
                                <ActionTooltip content="移出房间">
                                  <button
                                    type="button"
                                    aria-label={`移出角色卡 ${char.presentation.name}`}
                                    disabled={anyBusy}
                                    onClick={() => {
                                      setConfirmError(null);
                                      setPendingConfirm({ kind: 'removeRoomChar', char });
                                    }}
                                    className="grid size-7 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-danger/10 hover:text-danger focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                                  >
                                    <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                                  </button>
                                </ActionTooltip>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>
          ) : null}
        </div>
      </AutoHideScrollArea>

      {editingCharacter ? (
        <RoomCharacterPresentationDialog
          roomId={room.roomId}
          character={editingCharacter}
          onClose={() => setEditingCharacter(null)}
          onSaved={(text) => setNotice({ kind: 'success', text })}
        />
      ) : null}

      <ConfirmDialog
        open={confirmDialogConfig !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingConfirm(null);
            setConfirmError(null);
          }
        }}
        title={confirmDialogConfig?.title ?? ''}
        description={confirmDialogConfig?.description}
        consequence={confirmDialogConfig?.consequence}
        confirmLabel={confirmDialogConfig?.confirmLabel}
        variant="destructive"
        pending={confirmDialogConfig?.pending ?? false}
        error={confirmError}
        onConfirm={handleConfirmDestructiveAction}
      />
    </div>
  );
}
