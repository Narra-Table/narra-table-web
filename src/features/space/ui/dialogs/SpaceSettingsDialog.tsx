import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  Archive,
  ArchiveRestore,
  Crown,
  Eye,
  LogOut,
  Shield,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  getRoomsQueryKey,
  getSpaceMembersQueryKey,
  getSpaceQueryKey,
  getSpacesQueryKey,
  useArchiveSpace,
  useDeleteSpace,
  useRemoveSpaceMember,
  useSpaceMembers,
  useTransferSpace,
  useUnveilSpace,
  useUpdateSpace,
} from '@/api';
import type { Space } from '@/api/model';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { uploadMediaFile, useMediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { DiceMaidSettingsSection } from './DiceMaidSettingsSection';

type Notice = {
  kind: 'success' | 'error';
  text: string;
};

function formatUnveiledTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function SpaceSettingsDialog({
  space,
  currentUserId,
  activeRoomId,
  onClose,
}: {
  space: Space;
  currentUserId: string;
  activeRoomId?: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const coverInputRef = useRef<HTMLInputElement>(null);

  const isOwner = Boolean(currentUserId && space.ownerId === currentUserId);
  const coverMedia = useMediaSource(space.coverMedia);

  const spaceMembersQuery = useSpaceMembers(space.spaceId, {
    query: { enabled: isOwner },
  });
  const transferableMembers = (
    spaceMembersQuery.data?.status === 200 ? (spaceMembersQuery.data.data ?? []) : []
  ).filter((member) => !member.isOwner && member.userId !== currentUserId);

  const updateSpaceMutation = useUpdateSpace();
  const archiveSpaceMutation = useArchiveSpace();
  const unveilSpaceMutation = useUnveilSpace();
  const transferSpaceMutation = useTransferSpace();
  const deleteSpaceMutation = useDeleteSpace();
  const removeSpaceMemberMutation = useRemoveSpaceMember();

  const [name, setName] = useState(space.name);
  const [description, setDescription] = useState(space.description);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [confirmingArchiveAndUnveil, setConfirmingArchiveAndUnveil] = useState(false);
  const [confirmingUnveil, setConfirmingUnveil] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const effectiveTransferId =
    transferTargetId && transferableMembers.some((m) => m.userId === transferTargetId)
      ? transferTargetId
      : (transferableMembers[0]?.userId ?? '');

  const busy =
    updateSpaceMutation.isPending ||
    archiveSpaceMutation.isPending ||
    unveilSpaceMutation.isPending ||
    transferSpaceMutation.isPending ||
    deleteSpaceMutation.isPending ||
    removeSpaceMemberMutation.isPending ||
    uploadingCover;

  async function invalidateSpaceQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getSpaceQueryKey(space.spaceId) }),
      queryClient.invalidateQueries({ queryKey: getSpacesQueryKey() }),
    ]);
  }

  async function handleSaveBasic(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNotice({ kind: 'error', text: '空间名称不能为空' });
      return;
    }
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
          data: {
            name: trimmedName,
            description: description.trim(),
          },
        }),
      );
      await invalidateSpaceQueries();
      setNotice({ kind: 'success', text: '空间信息已保存。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '保存空间信息失败',
      });
    }
  }

  async function handleCoverSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingCover(true);
    setNotice(null);
    try {
      const asset = await uploadMediaFile(file);
      unwrapApiResponse(
        await updateSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
          data: {
            coverMedia: { kind: 'asset', assetId: asset.assetId },
          },
        }),
      );
      await invalidateSpaceQueries();
      setNotice({ kind: 'success', text: '空间封面已更新。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '上传空间封面失败',
      });
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleClearCover() {
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
          data: { clearCoverMedia: true },
        }),
      );
      await invalidateSpaceQueries();
      setNotice({ kind: 'success', text: '已移除空间封面。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '移除封面失败',
      });
    }
  }

  async function handleArchive(archived: boolean, unveil?: boolean) {
    setNotice(null);
    try {
      unwrapApiResponse(
        await archiveSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
          data: unveil ? { archived, unveil: true } : { archived },
        }),
      );
      await Promise.all([
        invalidateSpaceQueries(),
        queryClient.invalidateQueries({ queryKey: getRoomsQueryKey(space.spaceId) }),
      ]);
      setConfirmingArchiveAndUnveil(false);
      setConfirmingUnveil(false);
      setNotice({
        kind: 'success',
        text: !archived
          ? '空间已取消归档，恢复正常发言。'
          : unveil
            ? '空间已归档，并向全员揭开历史帷幕。'
            : '空间已归档为只读状态。',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '切换归档状态失败',
      });
    }
  }

  async function handleUnveilSpace() {
    setNotice(null);
    try {
      unwrapApiResponse(
        await unveilSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
        }),
      );
      await Promise.all([
        invalidateSpaceQueries(),
        queryClient.invalidateQueries({ queryKey: getRoomsQueryKey(space.spaceId) }),
      ]);
      setConfirmingArchiveAndUnveil(false);
      setConfirmingUnveil(false);
      setNotice({
        kind: 'success',
        text: '已向全员揭开历史帷幕，所有历史暗骰、私密发言与密室记录现已开放回顾。',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '揭开历史帷幕失败',
      });
    }
  }

  async function handleTransferOwner() {
    if (!effectiveTransferId) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await transferSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
          data: { newOwnerUserId: effectiveTransferId },
        }),
      );
      await Promise.all([
        invalidateSpaceQueries(),
        queryClient.invalidateQueries({ queryKey: getSpaceMembersQueryKey(space.spaceId) }),
      ]);
      setNotice({ kind: 'success', text: '已成功转让守密人（KP）权限。' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '转让 KP 失败',
      });
    }
  }

  async function handleDeleteSpace() {
    if (deleteConfirmName.trim() !== space.name) {
      setNotice({ kind: 'error', text: `请输入完整空间名称「${space.name}」以确认解散` });
      return;
    }
    setNotice(null);
    try {
      unwrapApiResponse(
        await deleteSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getSpacesQueryKey() });
      onClose();
      await navigate({ to: '/' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '解散空间失败',
      });
    }
  }

  async function handleLeaveSpace() {
    if (!currentUserId) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await removeSpaceMemberMutation.mutateAsync({
          spaceId: space.spaceId,
          userId: currentUserId,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getSpacesQueryKey() });
      onClose();
      await navigate({ to: '/' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : '退出空间失败',
      });
    }
  }

  const roleLabel =
    space.myRole === 'owner' || isOwner
      ? '守密人 KP'
      : space.myRole === 'observer'
        ? '观战 OB'
        : '玩家 PL';

  return (
    <Dialog
      title={isOwner ? '空间设置与治理' : '空间信息'}
      onClose={onClose}
      closeDisabled={busy}
      className="max-h-[85vh] max-w-xl overflow-y-auto"
    >
      <div className="flex flex-col gap-5">
        {notice ? (
          <p
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={
              notice.kind === 'error'
                ? 'rounded-control bg-danger/10 px-3 py-2 text-xs text-danger'
                : 'rounded-control bg-success/10 px-3 py-2 text-xs text-success'
            }
          >
            {notice.text}
          </p>
        ) : null}

        {/* Cover preview & metadata badges */}
        <div className="flex flex-col gap-3 border-b border-border-subtle pb-4">
          <div className="relative h-32 w-full overflow-hidden rounded-control bg-surface-muted">
            {coverMedia.url ? (
              <img src={coverMedia.url} alt="空间封面" className="size-full object-cover" />
            ) : (
              <div className="grid size-full place-items-center text-xs text-text-muted">
                暂未设置空间封面
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">
                <Shield className="icon-stroke mr-1 size-3" aria-hidden="true" />
                {space.pluginId.toUpperCase()}
                {space.pluginVersion ? ` v${space.pluginVersion}` : ''}
              </Badge>
              <Badge variant={isOwner ? 'warning' : 'neutral'}>{roleLabel}</Badge>
              {space.archived ? <Badge variant="neutral">已归档</Badge> : null}
              {space.unveiledAt ? <Badge variant="success">已揭幕</Badge> : null}
              {space.frozen ? <Badge variant="warning">版本冻结</Badge> : null}
            </div>

            {isOwner ? (
              <div className="flex items-center gap-2">
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  aria-label="上传空间封面"
                  onChange={(e) => void handleCoverSelected(e)}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => coverInputRef.current?.click()}
                >
                  <Upload className="icon-stroke size-3.5" aria-hidden="true" />
                  {uploadingCover ? '上传中…' : '更换封面'}
                </Button>
                {space.coverMedia ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void handleClearCover()}
                  >
                    移除封面
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {isOwner ? (
          <>
            {/* Basic info edit form */}
            <form onSubmit={(e) => void handleSaveBasic(e)} className="flex flex-col gap-3">
              <Field>
                <FieldLabel htmlFor="space-settings-name">空间名称</FieldLabel>
                <Input
                  id="space-settings-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={100}
                  disabled={busy}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="space-settings-description">空间简介</FieldLabel>
                <Textarea
                  id="space-settings-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={1000}
                  placeholder="填写模组背景、跑团须知或开团时间…"
                  disabled={busy}
                />
              </Field>
              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={busy || !name.trim()}>
                  {updateSpaceMutation.isPending ? '保存中…' : '保存基本信息'}
                </Button>
              </div>
            </form>

            {/* Dice Maid Settings */}
            <DiceMaidSettingsSection
              space={space}
              roomId={activeRoomId ?? space.firstRoomId}
              isOwner={true}
              disabled={busy}
              onSpaceUpdated={invalidateSpaceQueries}
            />

            {/* Archive & Unveil */}
            <section className="flex flex-col gap-3 border-t border-border-subtle pt-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="icon-stroke size-4 text-accent" aria-hidden="true" />
                    <p className="text-sm font-medium text-text">结团归档与揭开帷幕（Unveil）</p>
                  </div>
                  <p className="mt-1 text-xs text-text-muted">
                    {space.archived
                      ? '当前空间处于归档只读状态。可随时取消归档恢复发言，或一键向全员揭开历史暗骰与密语帷幕。'
                      : '结团后可将空间归档为只读复盘，或直接归档并向全员揭开历史帷幕。'}
                  </p>
                </div>
              </div>

              {space.unveiledAt ? (
                <div className="flex items-start gap-2 rounded-control border border-success/30 bg-success/10 px-3 py-2 text-xs text-success">
                  <Eye className="icon-stroke mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>
                    已于 {formatUnveiledTime(space.unveiledAt)}{' '}
                    向全员揭开历史帷幕（重开空间后，旧秘密保持可读，新发暗骰依然受帷幕保护）
                  </span>
                </div>
              ) : null}

              {!space.archived ? (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setConfirmingArchiveAndUnveil(false);
                        void handleArchive(true);
                      }}
                    >
                      <Archive className="icon-stroke size-4" aria-hidden="true" />
                      仅归档空间
                    </Button>
                    {!confirmingArchiveAndUnveil ? (
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => setConfirmingArchiveAndUnveil(true)}
                      >
                        <Sparkles className="icon-stroke size-4" aria-hidden="true" />
                        归档并向全员揭开历史帷幕
                      </Button>
                    ) : null}
                  </div>

                  {confirmingArchiveAndUnveil ? (
                    <div className="flex flex-col gap-2 rounded-control border border-warning/30 bg-warning/10 p-3 text-xs">
                      <p className="font-medium text-text">
                        揭开后，全空间成员将永久可见归档前的所有历史暗骰与私语（重开后新暗骰仍受保护）。确认归档并揭幕？
                      </p>
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => setConfirmingArchiveAndUnveil(false)}
                        >
                          取消
                        </Button>
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleArchive(true, true)}
                        >
                          {archiveSpaceMutation.isPending ? '处理中…' : '确认归档并揭幕'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleArchive(false)}
                    >
                      <ArchiveRestore className="icon-stroke size-4" aria-hidden="true" />
                      取消归档
                    </Button>

                    {!space.unveiledAt && !confirmingUnveil ? (
                      <Button size="sm" disabled={busy} onClick={() => setConfirmingUnveil(true)}>
                        <Sparkles className="icon-stroke size-4" aria-hidden="true" />
                        一键揭开历史帷幕
                      </Button>
                    ) : null}
                  </div>

                  {!space.unveiledAt && confirmingUnveil ? (
                    <div className="flex flex-col gap-2 rounded-control border border-warning/30 bg-warning/10 p-3 text-xs">
                      <p className="font-medium text-text">
                        确认向全体成员揭开历史帷幕？揭幕后，历史暗骰、私聊与密室记录将对空间成员开放复盘，且不可撤销。
                      </p>
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => setConfirmingUnveil(false)}
                        >
                          取消
                        </Button>
                        <Button size="sm" disabled={busy} onClick={() => void handleUnveilSpace()}>
                          {unveilSpaceMutation.isPending ? '揭幕中…' : '确认揭开历史帷幕'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
            </section>

            {/* Transfer KP */}
            <section className="flex flex-col gap-2.5 border-t border-border-subtle pt-4">
              <div className="flex items-center gap-1.5">
                <Crown className="icon-stroke size-4 text-accent" aria-hidden="true" />
                <p className="text-sm font-medium text-text">转让守密人（KP）</p>
              </div>
              <p className="text-xs text-text-muted">
                将空间所有权转让给其他成员后，你将降为普通玩家（PL）。
              </p>
              {transferableMembers.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="选择新 KP 成员"
                    value={effectiveTransferId}
                    onChange={(e) => setTransferTargetId(e.target.value)}
                    disabled={busy}
                    className="min-w-0 flex-1 cursor-pointer rounded-control border border-border-subtle bg-surface px-3 py-1.5 text-xs text-text outline-none focus:border-accent"
                  >
                    {transferableMembers.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.name}（{member.role === 'observer' ? 'OB' : 'PL'}）
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || !effectiveTransferId}
                    onClick={() => void handleTransferOwner()}
                  >
                    确认转让 KP
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-text-muted">暂无其他空间成员可接收转让。</p>
              )}
            </section>

            {/* Danger Zone: Delete Space */}
            <section className="flex flex-col gap-3 rounded-r-control border-l-2 border-danger bg-danger/8 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-danger">解散空间</p>
                  <p className="mt-0.5 text-xs text-text-muted">
                    解散后空间及所有房间、消息记录将不可恢复。
                  </p>
                </div>
                {!confirmingDelete ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setConfirmingDelete(true);
                      setDeleteConfirmName('');
                    }}
                  >
                    <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                    解散空间
                  </Button>
                ) : null}
              </div>

              {confirmingDelete ? (
                <div className="flex flex-col gap-2 border-t border-danger/30 pt-2.5">
                  <p className="text-xs text-text">
                    请输入空间名称 <span className="font-semibold text-danger">
                      {space.name}
                    </span>{' '}
                    以确认永久解散：
                  </p>
                  <Input
                    aria-label="确认空间名称"
                    value={deleteConfirmName}
                    onChange={(e) => setDeleteConfirmName(e.target.value)}
                    placeholder={space.name}
                    disabled={busy}
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setConfirmingDelete(false);
                        setDeleteConfirmName('');
                      }}
                    >
                      取消
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={busy || deleteConfirmName.trim() !== space.name}
                      onClick={() => void handleDeleteSpace()}
                    >
                      {deleteSpaceMutation.isPending ? '解散中…' : '确认永久解散'}
                    </Button>
                  </div>
                </div>
              ) : null}
            </section>
          </>
        ) : (
          <>
            {/* Read-only space details for non-KP */}
            <div className="flex flex-col gap-2">
              <h3 className="text-base font-semibold text-text">{space.name}</h3>
              <p className="whitespace-pre-wrap text-sm text-text-muted">
                {space.description?.trim() || '守密人暂未填写空间简介。'}
              </p>
              {space.unveiledAt ? (
                <p className="mt-1 rounded-control border border-success/30 bg-success/10 px-2.5 py-1.5 text-xs text-success">
                  已于 {formatUnveiledTime(space.unveiledAt)}{' '}
                  向全员揭开历史帷幕（重开空间后，旧秘密保持可读，新发暗骰依然受帷幕保护）
                </p>
              ) : null}
            </div>

            <DiceMaidSettingsSection
              space={space}
              roomId={activeRoomId ?? space.firstRoomId}
              isOwner={false}
            />

            <section className="flex flex-col gap-2.5 rounded-r-control border-l-2 border-danger bg-danger/8 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-danger">退出空间</p>
                  <p className="mt-0.5 text-xs text-text-muted">
                    退出后你将无法访问该空间内的房间与历史消息，需重新受邀加入。
                  </p>
                </div>
                {!confirmingLeave ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmingLeave(true)}
                  >
                    <LogOut className="icon-stroke size-3.5" aria-hidden="true" />
                    退出空间
                  </Button>
                ) : (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => setConfirmingLeave(false)}
                    >
                      取消
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleLeaveSpace()}
                    >
                      {removeSpaceMemberMutation.isPending ? '退出中…' : '确认退出空间'}
                    </Button>
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </Dialog>
  );
}
