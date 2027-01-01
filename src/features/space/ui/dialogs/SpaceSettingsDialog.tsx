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
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, type SelectOption } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { uploadMediaFile, useMediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { DiceMaidSettingsSection } from './DiceMaidSettingsSection';

type Notice = {
  kind: 'success' | 'error';
  text: string;
};

type ConfirmAction =
  | { kind: 'archive' }
  | { kind: 'archiveAndUnveil' }
  | { kind: 'unveil' }
  | { kind: 'transfer'; userId: string; userName: string }
  | { kind: 'leave' };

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
  const deleteCancelRef = useRef<HTMLButtonElement>(null);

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
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const effectiveTransferId =
    transferTargetId && transferableMembers.some((m) => m.userId === transferTargetId)
      ? transferTargetId
      : (transferableMembers[0]?.userId ?? '');

  const selectedTransferMember = transferableMembers.find(
    (member) => member.userId === effectiveTransferId,
  );
  const transferOptions: SelectOption[] = transferableMembers.map((member) => ({
    value: member.userId,
    label: `${member.name} · ${member.role === 'observer' ? '观战' : '玩家'}`,
  }));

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

  async function handleArchive(archived: boolean, unveil?: boolean): Promise<boolean> {
    setNotice(null);
    setConfirmError(null);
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
      setNotice({
        kind: 'success',
        text: !archived
          ? '空间已取消归档，恢复正常发言。'
          : unveil
            ? '空间已归档，并向全员揭开历史帷幕。'
            : '空间已归档为只读状态。',
      });
      return true;
    } catch (err) {
      const message = err instanceof ApiError ? err.message : '切换归档状态失败';
      if (confirmAction) setConfirmError(message);
      else setNotice({ kind: 'error', text: message });
      return false;
    }
  }

  async function handleUnveilSpace(): Promise<boolean> {
    setNotice(null);
    setConfirmError(null);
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
      setNotice({
        kind: 'success',
        text: '已向全员揭开历史帷幕，历史私密记录现已开放回顾。',
      });
      return true;
    } catch (err) {
      setConfirmError(err instanceof ApiError ? err.message : '揭开历史帷幕失败');
      return false;
    }
  }

  async function handleTransferOwner(userId: string): Promise<boolean> {
    if (!userId) return false;
    setNotice(null);
    setConfirmError(null);
    try {
      unwrapApiResponse(
        await transferSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
          data: { newOwnerUserId: userId },
        }),
      );
      await Promise.all([
        invalidateSpaceQueries(),
        queryClient.invalidateQueries({ queryKey: getSpaceMembersQueryKey(space.spaceId) }),
      ]);
      setNotice({ kind: 'success', text: '已转让守密人权限。' });
      return true;
    } catch (err) {
      setConfirmError(err instanceof ApiError ? err.message : '转让守密人失败');
      return false;
    }
  }

  async function handleDeleteSpace() {
    if (deleteConfirmName.trim() !== space.name) {
      setDeleteError(`请输入完整空间名称「${space.name}」以确认解散`);
      return;
    }
    setDeleteError(null);
    try {
      unwrapApiResponse(
        await deleteSpaceMutation.mutateAsync({
          spaceId: space.spaceId,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getSpacesQueryKey() });
      setDeleteDialogOpen(false);
      onClose();
      await navigate({ to: '/' });
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : '解散空间失败');
    }
  }

  async function handleLeaveSpace(): Promise<boolean> {
    if (!currentUserId) return false;
    setConfirmError(null);
    try {
      unwrapApiResponse(
        await removeSpaceMemberMutation.mutateAsync({
          spaceId: space.spaceId,
          userId: currentUserId,
        }),
      );
      await queryClient.invalidateQueries({ queryKey: getSpacesQueryKey() });
      setConfirmAction(null);
      onClose();
      await navigate({ to: '/' });
      return true;
    } catch (err) {
      setConfirmError(err instanceof ApiError ? err.message : '退出空间失败');
      return false;
    }
  }

  async function handleConfirmSubmit() {
    if (!confirmAction) return;
    let ok = false;
    if (confirmAction.kind === 'archive') {
      ok = await handleArchive(true);
    } else if (confirmAction.kind === 'archiveAndUnveil') {
      ok = await handleArchive(true, true);
    } else if (confirmAction.kind === 'unveil') {
      ok = await handleUnveilSpace();
    } else if (confirmAction.kind === 'transfer') {
      ok = await handleTransferOwner(confirmAction.userId);
    } else if (confirmAction.kind === 'leave') {
      ok = await handleLeaveSpace();
    }
    if (ok) {
      setConfirmAction(null);
      setConfirmError(null);
    }
  }

  const confirmDialogConfig = (() => {
    if (!confirmAction) return null;
    if (confirmAction.kind === 'archive') {
      return {
        title: '归档空间',
        description: `确认将空间「${space.name}」归档为只读状态？`,
        consequence: '归档后所有成员将无法继续发言或掷骰，可随时取消归档恢复。',
        confirmLabel: archiveSpaceMutation.isPending ? '归档中…' : '确认归档',
        variant: 'default' as const,
        pending: archiveSpaceMutation.isPending,
      };
    }
    if (confirmAction.kind === 'archiveAndUnveil') {
      return {
        title: '归档并揭开历史帷幕',
        description: `确认将空间「${space.name}」归档并向全体成员公开历史私密内容？`,
        consequence:
          '此操作不可撤销。揭幕后，归档前的所有暗骰、盲骰、私语与密室记录将对全体成员永久可见；重开后仅新暗骰受帷幕保护。',
        confirmLabel: archiveSpaceMutation.isPending ? '处理中…' : '确认归档并揭幕',
        variant: 'destructive' as const,
        pending: archiveSpaceMutation.isPending,
      };
    }
    if (confirmAction.kind === 'unveil') {
      return {
        title: '揭开历史帷幕',
        description: `确认向全体成员公开空间「${space.name}」的历史私密记录？`,
        consequence:
          '此操作不可撤销。揭幕后，历史暗骰、私语与密室记录将对空间全体成员永久可见；重开后仅新暗骰受帷幕保护。',
        confirmLabel: unveilSpaceMutation.isPending ? '揭幕中…' : '确认揭开历史帷幕',
        variant: 'destructive' as const,
        pending: unveilSpaceMutation.isPending,
      };
    }
    if (confirmAction.kind === 'transfer') {
      return {
        title: '转让守密人权限',
        description: `确认将空间「${space.name}」的守密人权限转让给「${confirmAction.userName}」？`,
        consequence: '转让后你将转为普通玩家，失去空间设置、房间管理与帷幕控制等守密人权限。',
        confirmLabel: transferSpaceMutation.isPending ? '转让中…' : '确认转让',
        variant: 'destructive' as const,
        pending: transferSpaceMutation.isPending,
      };
    }
    return {
      title: '退出空间',
      description: `确认退出空间「${space.name}」？`,
      consequence: '退出后将无法访问该空间内的房间与历史消息，需重新受邀才可加入。',
      confirmLabel: removeSpaceMemberMutation.isPending ? '退出中…' : '确认退出空间',
      variant: 'destructive' as const,
      pending: removeSpaceMemberMutation.isPending,
    };
  })();

  const roleLabel =
    space.myRole === 'owner' || isOwner ? '守密人' : space.myRole === 'observer' ? '观战' : '玩家';

  return (
    <Dialog
      title={isOwner ? '空间设置与治理' : '空间信息'}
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

        {/* Cover preview & metadata */}
        <div className="flex flex-col gap-3 border-b border-border-subtle pb-4">
          <div className="relative h-32 w-full overflow-hidden rounded-control bg-surface-muted">
            {coverMedia.url ? (
              <img
                src={coverMedia.url}
                alt="空间封面"
                draggable={false}
                className="size-full select-none object-cover"
              />
            ) : (
              <div className="grid size-full place-items-center text-xs text-text-muted">
                暂未设置空间封面
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
              <span className="inline-flex items-center gap-1 font-medium text-text">
                <Shield className="icon-stroke size-3.5 text-accent" aria-hidden="true" />
                {space.pluginId.toUpperCase()}
                {space.pluginVersion ? ` v${space.pluginVersion}` : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span>{roleLabel}</span>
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
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="icon-stroke size-4 text-accent" aria-hidden="true" />
                  <p className="text-sm font-medium text-text">结团归档与揭开帷幕</p>
                </div>
                <p className="mt-1 text-xs text-text-muted">
                  {space.archived
                    ? '当前空间已归档为只读状态，可随时取消归档恢复发言。'
                    : '归档为可逆的只读复盘状态；揭开历史帷幕不可撤销。'}
                </p>
              </div>

              {space.unveiledAt ? (
                <div className="flex items-start gap-2 rounded-control border border-success/30 bg-success/10 px-3 py-2 text-xs text-success">
                  <Eye className="icon-stroke mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>
                    已于 {formatUnveiledTime(space.unveiledAt)}{' '}
                    向全员揭开历史帷幕，重开后新产生的暗骰仍受帷幕保护。
                  </span>
                </div>
              ) : null}

              {!space.archived ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setConfirmError(null);
                      setConfirmAction({ kind: 'archive' });
                    }}
                  >
                    <Archive className="icon-stroke size-4" aria-hidden="true" />
                    仅归档空间
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setConfirmError(null);
                      setConfirmAction({ kind: 'archiveAndUnveil' });
                    }}
                  >
                    <Sparkles className="icon-stroke size-4" aria-hidden="true" />
                    归档并揭开历史帷幕
                  </Button>
                </div>
              ) : (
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

                  {!space.unveiledAt ? (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setConfirmError(null);
                        setConfirmAction({ kind: 'unveil' });
                      }}
                    >
                      <Sparkles className="icon-stroke size-4" aria-hidden="true" />
                      揭开历史帷幕
                    </Button>
                  ) : null}
                </div>
              )}
            </section>

            {/* Transfer Owner */}
            <section className="flex flex-col gap-2.5 border-t border-border-subtle pt-4">
              <div className="flex items-center gap-1.5">
                <Crown className="icon-stroke size-4 text-accent" aria-hidden="true" />
                <p className="text-sm font-medium text-text">转让守密人</p>
              </div>
              <p className="text-xs text-text-muted">转让空间所有权后，你将转为普通玩家。</p>
              {transferableMembers.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    size="sm"
                    aria-label="选择新守密人"
                    value={effectiveTransferId}
                    onValueChange={setTransferTargetId}
                    options={transferOptions}
                    disabled={busy}
                    className="min-w-0 flex-1"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || !selectedTransferMember}
                    onClick={() => {
                      if (!selectedTransferMember) return;
                      setConfirmError(null);
                      setConfirmAction({
                        kind: 'transfer',
                        userId: selectedTransferMember.userId,
                        userName: selectedTransferMember.name,
                      });
                    }}
                  >
                    转让守密人
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-text-muted">暂无其他空间成员可接收转让。</p>
              )}
            </section>

            {/* Danger Zone: Dissolve Space */}
            <section className="flex flex-col gap-2 border-t border-border-subtle pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-r-control border-l-2 border-danger bg-danger/8 px-3.5 py-3">
                <div>
                  <p className="text-sm font-semibold text-danger">解散空间</p>
                  <p className="mt-0.5 text-xs text-text-muted">
                    永久删除空间及所有房间、消息记录，不可恢复；如需保留复盘请使用上方归档。
                  </p>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setDeleteConfirmName('');
                    setDeleteError(null);
                    setDeleteDialogOpen(true);
                  }}
                >
                  <Trash2 className="icon-stroke size-3.5" aria-hidden="true" />
                  解散空间
                </Button>
              </div>
            </section>
          </>
        ) : (
          <>
            {/* Read-only space details for non-owner */}
            <div className="flex flex-col gap-2">
              <h3 className="text-base font-semibold text-text">{space.name}</h3>
              <p className="whitespace-pre-wrap text-sm text-text-muted">
                {space.description?.trim() || '守密人暂未填写空间简介。'}
              </p>
              {space.unveiledAt ? (
                <p className="mt-1 rounded-control border border-success/30 bg-success/10 px-2.5 py-1.5 text-xs text-success">
                  已于 {formatUnveiledTime(space.unveiledAt)}{' '}
                  向全员揭开历史帷幕，重开后新产生的暗骰仍受帷幕保护。
                </p>
              ) : null}
            </div>

            <DiceMaidSettingsSection
              space={space}
              roomId={activeRoomId ?? space.firstRoomId}
              isOwner={false}
            />

            <section className="flex flex-col gap-2 border-t border-border-subtle pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-r-control border-l-2 border-danger bg-danger/8 px-3.5 py-3">
                <div>
                  <p className="text-sm font-semibold text-danger">退出空间</p>
                  <p className="mt-0.5 text-xs text-text-muted">
                    退出后将无法访问该空间内的房间与历史消息，需重新受邀加入。
                  </p>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setConfirmError(null);
                    setConfirmAction({ kind: 'leave' });
                  }}
                >
                  <LogOut className="icon-stroke size-3.5" aria-hidden="true" />
                  退出空间
                </Button>
              </div>
            </section>
          </>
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
          variant={confirmDialogConfig.variant}
          pending={confirmDialogConfig.pending}
          error={confirmError}
          onConfirm={handleConfirmSubmit}
        />
      ) : null}

      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteDialogOpen(false);
            setDeleteConfirmName('');
            setDeleteError(null);
          }
        }}
        title="解散空间"
        initialFocusRef={deleteCancelRef}
        closeDisabled={deleteSpaceMutation.isPending}
        className="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              ref={deleteCancelRef}
              variant="secondary"
              disabled={deleteSpaceMutation.isPending}
              onClick={() => {
                setDeleteDialogOpen(false);
                setDeleteConfirmName('');
                setDeleteError(null);
              }}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={deleteSpaceMutation.isPending || deleteConfirmName.trim() !== space.name}
              onClick={() => void handleDeleteSpace()}
            >
              {deleteSpaceMutation.isPending ? '解散中…' : '确认永久解散'}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="rounded-control border border-danger/25 bg-danger/10 px-3 py-2 text-xs/relaxed text-danger">
            解散后，空间「{space.name}」及所有房间、消息与线索记录将被永久删除且不可恢复。
          </p>
          <Field>
            <FieldLabel htmlFor="space-delete-confirm-name">
              输入空间名称「{space.name}」以确认
            </FieldLabel>
            <Input
              id="space-delete-confirm-name"
              aria-label="确认空间名称"
              value={deleteConfirmName}
              onChange={(e) => {
                setDeleteConfirmName(e.target.value);
                if (deleteError) setDeleteError(null);
              }}
              placeholder={space.name}
              disabled={deleteSpaceMutation.isPending}
            />
          </Field>
          <p role={deleteError ? 'alert' : undefined} className="min-h-5 text-xs text-danger">
            {deleteError ?? ''}
          </p>
        </div>
      </Dialog>
    </Dialog>
  );
}
