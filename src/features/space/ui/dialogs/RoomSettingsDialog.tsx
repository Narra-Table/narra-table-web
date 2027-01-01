import { useQueryClient } from '@tanstack/react-query';
import { Globe, Lock, Trash2, Upload, UserMinus, UserPlus } from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  getRoomMembersQueryKey,
  getRoomsQueryKey,
  useAddRoomMember,
  useDeleteRoom,
  useRemoveRoomMember,
  useRoomMembers,
  useUpdateRoom,
} from '@/api';
import {
  UpdateRoomVisibility,
  type Member,
  type Room,
  type UpdateRoomVisibility as UpdateRoomVisibilityType,
} from '@/api/model';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, type SelectOption } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { uploadMediaFile, useMediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';

type Notice = {
  kind: 'success' | 'error';
  text: string;
};

type RoomConfirmAction =
  | { kind: 'removeMember'; userId: string; userName: string }
  | { kind: 'deleteRoom' };

function formatRoleLabel(member: Pick<Member, 'isOwner' | 'role'>): string {
  if (member.isOwner) return '守密人';
  return member.role === 'observer' ? '观战' : '玩家';
}

export function RoomSettingsDialog({
  spaceId,
  room,
  isFirstRoom,
  spaceMembers,
  onClose,
  onRoomsChanged,
  onRoomDeleted,
}: {
  spaceId: string;
  room: Room;
  isFirstRoom: boolean;
  spaceMembers: readonly Member[];
  onClose: () => void;
  onRoomsChanged: () => Promise<void>;
  onRoomDeleted?: (deletedRoomId: string) => void;
}) {
  const queryClient = useQueryClient();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(room.name);
  const [description, setDescription] = useState(room.description);
  const [visibility, setVisibility] = useState<UpdateRoomVisibilityType>(
    room.visibility === 'private' ? UpdateRoomVisibility.private : UpdateRoomVisibility.space,
  );
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [selectedAddUserId, setSelectedAddUserId] = useState('');
  const [confirmAction, setConfirmAction] = useState<RoomConfirmAction | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const avatarMedia = useMediaSource(room.avatarMedia);

  const roomMembersQuery = useRoomMembers(room.roomId, {
    query: { staleTime: 3000 },
  });
  const roomMembers = useMemo(
    () => (roomMembersQuery.data?.status === 200 ? (roomMembersQuery.data.data ?? []) : []),
    [roomMembersQuery.data],
  );

  const roomMemberIds = useMemo(
    () => new Set(roomMembers.map((member) => member.userId)),
    [roomMembers],
  );

  const addableMembers = useMemo(
    () => spaceMembers.filter((member) => !roomMemberIds.has(member.userId)),
    [roomMemberIds, spaceMembers],
  );

  const effectiveAddUserId =
    selectedAddUserId && addableMembers.some((member) => member.userId === selectedAddUserId)
      ? selectedAddUserId
      : (addableMembers[0]?.userId ?? '');

  const addableMemberOptions = useMemo<SelectOption[]>(
    () =>
      addableMembers.map((member) => ({
        value: member.userId,
        label: `${member.name} · ${formatRoleLabel(member)}`,
      })),
    [addableMembers],
  );

  const updateRoomMutation = useUpdateRoom();
  const deleteRoomMutation = useDeleteRoom();
  const addRoomMemberMutation = useAddRoomMember();
  const removeRoomMemberMutation = useRemoveRoomMember();

  const busy =
    updateRoomMutation.isPending ||
    deleteRoomMutation.isPending ||
    addRoomMemberMutation.isPending ||
    removeRoomMemberMutation.isPending ||
    uploadingAvatar;

  async function refreshAll() {
    await Promise.all([
      onRoomsChanged(),
      queryClient.invalidateQueries({ queryKey: getRoomsQueryKey(spaceId) }),
      queryClient.invalidateQueries({ queryKey: getRoomMembersQueryKey(room.roomId) }),
    ]);
  }

  async function handleSaveBasic(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNotice({ kind: 'error', text: '房间名称不能为空' });
      return;
    }
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateRoomMutation.mutateAsync({
          roomId: room.roomId,
          data: {
            name: trimmedName,
            description: description.trim(),
            visibility,
          },
        }),
      );
      await refreshAll();
      setNotice({ kind: 'success', text: '房间设置已保存。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '保存房间设置失败',
      });
    }
  }

  async function handleAvatarSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    setNotice(null);
    try {
      const asset = await uploadMediaFile(file);
      unwrapApiResponse(
        await updateRoomMutation.mutateAsync({
          roomId: room.roomId,
          data: {
            avatarMedia: { kind: 'asset', assetId: asset.assetId },
          },
        }),
      );
      await refreshAll();
      setNotice({ kind: 'success', text: '房间头像已更新。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '上传房间头像失败',
      });
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleClearAvatar() {
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateRoomMutation.mutateAsync({
          roomId: room.roomId,
          data: { clearAvatarMedia: true },
        }),
      );
      await refreshAll();
      setNotice({ kind: 'success', text: '已移除房间头像。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '移除房间头像失败',
      });
    }
  }

  async function handleAddMember() {
    if (!effectiveAddUserId) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await addRoomMemberMutation.mutateAsync({
          roomId: room.roomId,
          data: { userId: effectiveAddUserId },
        }),
      );
      await refreshAll();
      setNotice({ kind: 'success', text: '已拉入房间成员。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '拉入成员失败',
      });
    }
  }

  async function handleConfirmSubmit() {
    if (!confirmAction) return;
    setConfirmError(null);
    if (confirmAction.kind === 'removeMember') {
      try {
        unwrapApiResponse(
          await removeRoomMemberMutation.mutateAsync({
            roomId: room.roomId,
            userId: confirmAction.userId,
          }),
        );
        await refreshAll();
        setConfirmAction(null);
        setNotice({ kind: 'success', text: `已将「${confirmAction.userName}」移出房间。` });
      } catch (err) {
        setConfirmError(err instanceof ApiError ? err.message : '移出成员失败');
      }
      return;
    }

    try {
      unwrapApiResponse(
        await deleteRoomMutation.mutateAsync({
          roomId: room.roomId,
        }),
      );
      await Promise.all([
        onRoomsChanged(),
        queryClient.invalidateQueries({ queryKey: getRoomsQueryKey(spaceId) }),
      ]);
      setConfirmAction(null);
      onRoomDeleted?.(room.roomId);
      onClose();
    } catch (err) {
      setConfirmError(err instanceof ApiError ? err.message : '删除房间失败');
    }
  }

  const isPrivate = visibility === UpdateRoomVisibility.private || room.visibility === 'private';

  return (
    <Dialog
      title={`房间设置 · ${room.name}`}
      onClose={onClose}
      closeDisabled={busy}
      className="h-[min(42rem,85dvh)] max-w-xl"
    >
      <div className="flex flex-col gap-5">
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

        {/* Room avatar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-border-subtle pb-4">
          <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-control border border-border-subtle bg-surface-muted text-base font-semibold text-accent">
            {avatarMedia.url ? (
              <img
                src={avatarMedia.url}
                alt="房间头像"
                draggable={false}
                className="size-full select-none object-cover"
              />
            ) : (
              (room.name || '房').slice(0, 1)
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-text">{room.name}</span>
              <Badge variant={room.visibility === 'private' ? 'warning' : 'neutral'}>
                {room.visibility === 'private' ? '私密房' : '空间公开'}
              </Badge>
              {isFirstRoom ? <span className="text-2xs text-text-muted">主房间</span> : null}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              aria-label="上传房间头像"
              onChange={(e) => void handleAvatarSelected(e)}
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => avatarInputRef.current?.click()}
            >
              <Upload className="icon-stroke size-3.5" aria-hidden="true" />
              {uploadingAvatar ? '上传中…' : '上传头像'}
            </Button>
            {room.avatarMedia ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void handleClearAvatar()}
              >
                清除
              </Button>
            ) : null}
          </div>
        </div>

        {/* Basic info & visibility */}
        <form onSubmit={(e) => void handleSaveBasic(e)} className="flex flex-col gap-3">
          <Field>
            <FieldLabel htmlFor="room-settings-name">房间名称</FieldLabel>
            <Input
              id="room-settings-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              disabled={busy}
              required
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="room-settings-description">房间简介</FieldLabel>
            <Textarea
              id="room-settings-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
              placeholder="描述该场景房间用途或背景…"
              disabled={busy}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="room-settings-visibility">可见性</FieldLabel>
            <div className="grid grid-cols-2 gap-2" id="room-settings-visibility">
              <button
                type="button"
                disabled={busy}
                onClick={() => setVisibility(UpdateRoomVisibility.space)}
                className={
                  visibility === UpdateRoomVisibility.space
                    ? 'focus-ring-inset flex cursor-pointer items-center gap-2 rounded-control bg-accent/15 px-3 py-2.5 text-left text-xs text-accent ring-1 ring-accent/40 transition-colors'
                    : 'focus-ring-inset flex cursor-pointer items-center gap-2 rounded-control bg-surface-muted/45 px-3 py-2.5 text-left text-xs text-text-muted transition-colors hover:bg-surface-muted hover:text-text'
                }
              >
                <Globe className="icon-stroke size-4 shrink-0" aria-hidden="true" />
                <span>
                  <span className="block font-semibold">空间公开</span>
                  <span className="text-2xs text-text-muted">空间全员可见并可加入</span>
                </span>
              </button>
              <button
                type="button"
                disabled={busy || isFirstRoom}
                onClick={() => setVisibility(UpdateRoomVisibility.private)}
                className={
                  visibility === UpdateRoomVisibility.private
                    ? 'focus-ring-inset flex cursor-pointer items-center gap-2 rounded-control bg-accent/15 px-3 py-2.5 text-left text-xs text-accent ring-1 ring-accent/40 transition-colors disabled:cursor-not-allowed disabled:opacity-50'
                    : 'focus-ring-inset flex cursor-pointer items-center gap-2 rounded-control bg-surface-muted/45 px-3 py-2.5 text-left text-xs text-text-muted transition-colors hover:bg-surface-muted hover:text-text disabled:cursor-not-allowed disabled:opacity-50'
                }
              >
                <Lock className="icon-stroke size-4 shrink-0" aria-hidden="true" />
                <span>
                  <span className="block font-semibold">私密房</span>
                  <span className="text-2xs text-text-muted">
                    {isFirstRoom ? '主房间不可设为私密' : '仅指定成员可见与发言'}
                  </span>
                </span>
              </button>
            </div>
          </Field>

          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={busy || !name.trim()}>
              {updateRoomMutation.isPending ? '保存中…' : '保存房间设置'}
            </Button>
          </div>
        </form>

        {/* Room member management */}
        <section className="flex flex-col gap-3 border-t border-border-subtle pt-4">
          <div>
            <h3 className="text-sm font-semibold text-text">
              {isPrivate ? '私密房成员' : '房间成员'}（{roomMembers.length}）
            </h3>
            <p className="mt-0.5 text-xs text-text-muted">
              {isPrivate
                ? '仅以下成员与守密人可看到并进入此私密房。'
                : '可将空间成员拉入或移出当前房间。'}
            </p>
          </div>

          {addableMembers.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                size="sm"
                aria-label="选择要拉入房间的成员"
                value={effectiveAddUserId}
                onValueChange={setSelectedAddUserId}
                options={addableMemberOptions}
                disabled={busy}
                className="min-w-0 flex-1"
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !effectiveAddUserId}
                onClick={() => void handleAddMember()}
              >
                <UserPlus className="icon-stroke size-3.5" aria-hidden="true" />
                拉入成员
              </Button>
            </div>
          ) : (
            <p className="text-xs text-text-muted">空间内所有成员均已在当前房间中。</p>
          )}

          <ul className="divide-y divide-border-subtle/60">
            {roomMembers.map((member) => (
              <li
                key={member.userId}
                className="flex items-center justify-between gap-2 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-medium text-text">{member.name}</span>
                  <span className="shrink-0 text-2xs text-text-muted">
                    {formatRoleLabel(member)}
                  </span>
                </div>
                {!member.isOwner ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`移出 ${member.name}`}
                    disabled={busy}
                    onClick={() => {
                      setConfirmError(null);
                      setConfirmAction({
                        kind: 'removeMember',
                        userId: member.userId,
                        userName: member.name,
                      });
                    }}
                    className="text-danger hover:text-danger"
                  >
                    <UserMinus className="icon-stroke size-3.5" aria-hidden="true" />
                    移出
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        {/* Delete room */}
        <section className="flex flex-col gap-2 border-t border-border-subtle pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-r-control border-l-2 border-danger bg-danger/8 px-3.5 py-3">
            <div>
              <p className="text-sm font-semibold text-danger">删除房间</p>
              <p className="mt-0.5 text-xs text-text-muted">
                {isFirstRoom
                  ? '主房间作为空间入口，不可删除。'
                  : '删除后该房间将从列表中移除，无法继续访问或发言。'}
              </p>
            </div>
            {!isFirstRoom ? (
              <Button
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setConfirmError(null);
                  setConfirmAction({ kind: 'deleteRoom' });
                }}
              >
                <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                删除房间
              </Button>
            ) : null}
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmAction(null);
            setConfirmError(null);
          }
        }}
        title={confirmAction?.kind === 'removeMember' ? '移出房间成员' : '删除房间'}
        description={
          confirmAction?.kind === 'removeMember'
            ? `确认将「${confirmAction.userName}」移出房间「${room.name}」？`
            : `确认删除房间「${room.name}」？`
        }
        consequence={
          confirmAction?.kind === 'removeMember'
            ? isPrivate
              ? '此房间为私密房，移出后该成员将无法继续查看或进入，需重新拉入。'
              : '移出后该成员将退出当前房间，之后仍可自行重新加入。'
            : '删除后该房间将从房间列表中移除，无法继续访问或发言。'
        }
        confirmLabel={
          confirmAction?.kind === 'removeMember'
            ? removeRoomMemberMutation.isPending
              ? '移出中…'
              : '确认移出'
            : deleteRoomMutation.isPending
              ? '删除中…'
              : '确认删除'
        }
        variant="destructive"
        pending={removeRoomMemberMutation.isPending || deleteRoomMutation.isPending}
        error={confirmError}
        onConfirm={handleConfirmSubmit}
      />
    </Dialog>
  );
}
