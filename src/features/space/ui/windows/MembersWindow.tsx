import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  Check,
  Copy,
  Eye,
  Globe,
  Link2,
  Lock,
  LogOut,
  Plus,
  Search,
  Settings,
  Shield,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import {
  getListInvitesQueryKey,
  getRoomMembersQueryKey,
  getSpaceMembersQueryKey,
  getSpacesQueryKey,
  useCreateRoom,
  useInvite,
  useListInvites,
  useMe,
  useRemoveSpaceMember,
  useRevokeInvite,
  useRoomMembers,
  useSpaceMembers,
  useUpdateSpaceMemberRole,
} from '@/api';
import {
  CreateRoomVisibility,
  InviteInputDefaultRole,
  UpdateSpaceMemberRoleRole,
  type CreateRoomVisibility as CreateRoomVisibilityType,
  type InviteInputDefaultRole as InviteInputDefaultRoleType,
  type InviteView,
  type Member,
  type Room,
} from '@/api/model';
import { AutoHideScrollArea } from '@/components/ui/auto-hide-scroll-area';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Select } from '@/components/ui/select';
import { ActionTooltip } from '@/components/ui/tooltip';
import { useMediaSource } from '@/features/resources';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { RoomSettingsDialog } from '../dialogs/RoomSettingsDialog';

type PendingConfirm =
  | { kind: 'revokeInvite'; inviteId: string }
  | { kind: 'leaveSpace' }
  | { kind: 'kickMember'; member: Member };

function MemberAvatar({ member }: { member: Member }) {
  const media = useMediaSource(member.avatarMedia);
  return (
    <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-surface-muted text-xs font-semibold text-accent">
      {media.url ? (
        <img
          src={media.url}
          alt=""
          draggable={false}
          className="size-full select-none object-cover"
        />
      ) : (
        (member.name || '员').slice(0, 1)
      )}
    </span>
  );
}

function RoomAvatar({ room }: { room: Room }) {
  const media = useMediaSource(room.avatarMedia);
  if (!media.url) return null;
  return (
    <span className="grid size-5 shrink-0 place-items-center overflow-hidden rounded-thumb bg-surface-muted">
      <img
        src={media.url}
        alt=""
        draggable={false}
        className="size-full select-none object-cover"
      />
    </span>
  );
}

function formatExpiry(epochSeconds: number): string {
  const ms = epochSeconds > 1e12 ? epochSeconds : epochSeconds * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '未知有效期';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function roleSearchToken(member: Member): string {
  if (member.isOwner || member.role === 'owner') return 'kp owner 守密人';
  if (member.role === 'observer') return 'ob observer 观战';
  return 'pl member 玩家 调查员';
}

export function MembersWindow({
  spaceId,
  spaceOwnerId,
  firstRoomId,
  rooms,
  activeRoomId,
  query = '',
  onSelectRoom,
  onJoinRoom,
  onLeaveRoom,
  onRoomsChanged,
}: {
  spaceId: string;
  spaceOwnerId?: string;
  firstRoomId?: string;
  rooms: Room[];
  activeRoomId?: string;
  query?: string;
  onSelectRoom: (roomId: string) => void;
  onJoinRoom: (roomId: string) => Promise<void>;
  onLeaveRoom: (roomId: string) => Promise<void>;
  onRoomsChanged: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const meQuery = useMe();
  const currentUserId = meQuery.data?.status === 200 ? meQuery.data.data.userId : '';
  const isOwner = Boolean(currentUserId && spaceOwnerId && currentUserId === spaceOwnerId);

  const [tab, setTab] = useState<'space' | 'room'>('space');
  const [localQuery, setLocalQuery] = useState('');
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomDescription, setNewRoomDescription] = useState('');
  const [newRoomVisibility, setNewRoomVisibility] = useState<CreateRoomVisibilityType>(
    CreateRoomVisibility.space,
  );
  const [selectedPrivateMemberIds, setSelectedPrivateMemberIds] = useState<string[]>([]);
  const [showCreateOptions, setShowCreateOptions] = useState(false);

  const [expirySeconds, setExpirySeconds] = useState(86400);
  const [inviteRole, setInviteRole] = useState<InviteInputDefaultRoleType>(
    InviteInputDefaultRole.member,
  );
  const [generatedInvite, setGeneratedInvite] = useState<InviteView | null>(null);
  const [copied, setCopied] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);

  const activeRoom = rooms.find((r) => r.roomId === activeRoomId);

  const spaceMembersQuery = useSpaceMembers(spaceId, {
    query: { staleTime: 5000, refetchInterval: 10000 },
  });
  const roomMembersQuery = useRoomMembers(activeRoomId ?? '', {
    query: {
      enabled: Boolean(activeRoomId && activeRoom?.joined),
      staleTime: 5000,
      refetchInterval: 10000,
    },
  });
  const invitesQuery = useListInvites(spaceId, {
    query: {
      enabled: isOwner,
      staleTime: 5000,
    },
  });

  const createRoomMutation = useCreateRoom();
  const inviteMutation = useInvite();
  const revokeInviteMutation = useRevokeInvite();
  const updateMemberRoleMutation = useUpdateSpaceMemberRole();
  const removeSpaceMemberMutation = useRemoveSpaceMember();

  const allSpaceMembers = useMemo(
    () => (spaceMembersQuery.data?.status === 200 ? (spaceMembersQuery.data.data ?? []) : []),
    [spaceMembersQuery.data],
  );

  const activeInvites = useMemo(
    () => (invitesQuery.data?.status === 200 ? (invitesQuery.data.data ?? []) : []),
    [invitesQuery.data],
  );

  const members = useMemo(() => {
    const raw =
      tab === 'space'
        ? allSpaceMembers
        : roomMembersQuery.data?.status === 200
          ? (roomMembersQuery.data.data ?? [])
          : [];
    const needle = (localQuery || query).trim().toLocaleLowerCase();
    if (!needle) return raw;
    return raw.filter(
      (m) =>
        m.name.toLocaleLowerCase().includes(needle) ||
        m.userId.toLocaleLowerCase().includes(needle) ||
        roleSearchToken(m).includes(needle),
    );
  }, [allSpaceMembers, localQuery, query, roomMembersQuery.data, tab]);

  const selectablePrivateMembers = useMemo(
    () => allSpaceMembers.filter((m) => !m.isOwner && m.userId !== currentUserId),
    [allSpaceMembers, currentUserId],
  );

  function togglePrivateMember(userId: string) {
    setSelectedPrivateMemberIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  }

  async function handleCreateRoom(event: FormEvent) {
    event.preventDefault();
    const trimmed = newRoomName.trim();
    if (!trimmed) return;
    setNotice(null);
    try {
      const created = unwrapApiResponse(
        await createRoomMutation.mutateAsync({
          spaceId,
          data: {
            name: trimmed,
            ...(newRoomDescription.trim() ? { description: newRoomDescription.trim() } : {}),
            visibility: newRoomVisibility,
            ...(newRoomVisibility === CreateRoomVisibility.private
              ? { memberUserIds: selectedPrivateMemberIds }
              : {}),
          },
        }),
      );
      setNewRoomName('');
      setNewRoomDescription('');
      setNewRoomVisibility(CreateRoomVisibility.space);
      setSelectedPrivateMemberIds([]);
      setShowCreateOptions(false);
      await onRoomsChanged();
      onSelectRoom(created.roomId);
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : '创建房间失败');
    }
  }

  async function handleGenerateInvite() {
    setNotice(null);
    setCopied(false);
    try {
      const invite = unwrapApiResponse(
        await inviteMutation.mutateAsync({
          spaceId,
          data: {
            expiresInSeconds: expirySeconds,
            defaultRole: inviteRole,
          },
        }),
      );
      setGeneratedInvite(invite);
      await queryClient.invalidateQueries({ queryKey: getListInvitesQueryKey(spaceId) });
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : '生成邀请失败');
    }
  }

  async function handleToggleMemberRole(member: Member) {
    const nextRole =
      member.role === 'observer'
        ? UpdateSpaceMemberRoleRole.member
        : UpdateSpaceMemberRoleRole.observer;
    setBusyMemberId(member.userId);
    setNotice(null);
    try {
      unwrapApiResponse(
        await updateMemberRoleMutation.mutateAsync({
          spaceId,
          userId: member.userId,
          data: { role: nextRole },
        }),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getSpaceMembersQueryKey(spaceId) }),
        activeRoomId
          ? queryClient.invalidateQueries({ queryKey: getRoomMembersQueryKey(activeRoomId) })
          : Promise.resolve(),
      ]);
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : '修改成员角色失败');
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleConfirmDestructiveAction() {
    if (!pendingConfirm) return;
    setConfirmError(null);
    setNotice(null);
    if (pendingConfirm.kind === 'revokeInvite') {
      try {
        unwrapApiResponse(
          await revokeInviteMutation.mutateAsync({
            spaceId,
            inviteId: pendingConfirm.inviteId,
          }),
        );
        if (generatedInvite?.inviteId === pendingConfirm.inviteId) {
          setGeneratedInvite(null);
        }
        await queryClient.invalidateQueries({ queryKey: getListInvitesQueryKey(spaceId) });
        setPendingConfirm(null);
      } catch (err) {
        setConfirmError(err instanceof ApiError ? err.message : '撤销邀请失败');
      }
      return;
    }

    const targetUserId =
      pendingConfirm.kind === 'leaveSpace' ? currentUserId : pendingConfirm.member.userId;
    const isSelf = pendingConfirm.kind === 'leaveSpace';
    setBusyMemberId(targetUserId);
    try {
      unwrapApiResponse(
        await removeSpaceMemberMutation.mutateAsync({
          spaceId,
          userId: targetUserId,
        }),
      );
      setPendingConfirm(null);
      if (isSelf) {
        await queryClient.invalidateQueries({ queryKey: getSpacesQueryKey() });
        await navigate({ to: '/' });
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getSpaceMembersQueryKey(spaceId) }),
        activeRoomId
          ? queryClient.invalidateQueries({ queryKey: getRoomMembersQueryKey(activeRoomId) })
          : Promise.resolve(),
      ]);
    } catch (err) {
      setConfirmError(
        err instanceof ApiError ? err.message : isSelf ? '退出空间失败' : '移出成员失败',
      );
    } finally {
      setBusyMemberId(null);
    }
  }

  const inviteUrl =
    generatedInvite && typeof window !== 'undefined'
      ? `${window.location.origin}/invites/${encodeURIComponent(generatedInvite.inviteToken)}`
      : generatedInvite
        ? `/invites/${generatedInvite.inviteToken}`
        : '';

  async function copyInviteLink() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice('剪贴板不可用，请手动复制下方链接');
    }
  }

  const resolvedEditingRoom = editingRoom
    ? (rooms.find((r) => r.roomId === editingRoom.roomId) ?? editingRoom)
    : null;

  const confirmDialogConfig = pendingConfirm
    ? pendingConfirm.kind === 'revokeInvite'
      ? {
          title: '撤销邀请链接',
          description: '确定撤销这条邀请链接吗？',
          consequence: '撤销后该链接将立即失效，未加入的成员无法再通过它进入空间。',
          confirmLabel: '确认撤销',
          pending: revokeInviteMutation.isPending,
        }
      : pendingConfirm.kind === 'leaveSpace'
        ? {
            title: '退出空间',
            description: '确定退出当前跑团空间吗？',
            consequence: '退出后将无法访问空间内房间，需重新获得邀请链接才能加入。',
            confirmLabel: '确认退出',
            pending: removeSpaceMemberMutation.isPending,
          }
        : {
            title: '踢出成员',
            description: `确定将成员「${pendingConfirm.member.name}」移出空间吗？`,
            consequence: '移出后该成员将失去本空间及全部房间的访问权限。',
            confirmLabel: '确认踢出',
            pending: removeSpaceMemberMutation.isPending,
          }
    : null;

  return (
    <AutoHideScrollArea className="bg-surface">
      <div className="flex flex-col divide-y divide-border-subtle">
        {notice ? (
          <div className="px-4 py-2.5">
            <div
              role="alert"
              className="rounded-control bg-danger/10 px-3 py-2 text-xs text-danger"
            >
              {notice}
            </div>
          </div>
        ) : null}

        {/* Rooms Section */}
        <section className="px-4 py-3.5">
          <h3 className="text-xs font-semibold text-text">空间房间列表（{rooms.length}）</h3>
          <ul className="mt-2 divide-y divide-border-subtle/50">
            {rooms.map((room) => {
              const active = room.roomId === activeRoomId;
              const busy = busyRoomId === room.roomId;
              const isPrivate = room.visibility === 'private';
              const unreadCount = room.unreadCount ?? 0;

              return (
                <li
                  key={room.roomId}
                  className={cn(
                    'flex items-center justify-between gap-2 p-2 text-xs transition-colors',
                    active
                      ? 'rounded-r-control border-l-2 border-accent bg-accent/8'
                      : 'rounded-control hover:bg-surface-muted/45',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSelectRoom(room.roomId)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-control text-left font-medium text-text outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                  >
                    <RoomAvatar room={room} />
                    {isPrivate ? (
                      <Lock
                        className="icon-stroke size-3.5 shrink-0 text-warning"
                        aria-label="私密房"
                      />
                    ) : null}
                    <span className="truncate">{room.name}</span>
                    {isPrivate ? (
                      <span className="shrink-0 rounded-sm bg-warning/15 px-1.5 py-0.5 text-2xs font-medium text-warning">
                        私密
                      </span>
                    ) : null}
                    {unreadCount > 0 ? (
                      <span
                        aria-label={`${unreadCount} 条未读`}
                        className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-danger px-1.5 py-0.5 text-2xs font-semibold text-surface"
                      >
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    ) : null}
                    <span className="shrink-0 text-2xs text-text-muted">
                      {room.joined ? '已加入' : '未加入'}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    {isOwner ? (
                      <ActionTooltip content="房间设置">
                        <button
                          type="button"
                          aria-label={`房间设置 ${room.name}`}
                          onClick={() => setEditingRoom(room)}
                          className="grid size-7 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                        >
                          <Settings className="icon-stroke size-3.5" aria-hidden="true" />
                        </button>
                      </ActionTooltip>
                    ) : null}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setBusyRoomId(room.roomId);
                        const action = room.joined
                          ? onLeaveRoom(room.roomId)
                          : onJoinRoom(room.roomId);
                        void action.finally(() => setBusyRoomId(null));
                      }}
                      className={cn(
                        'shrink-0 cursor-pointer rounded-control px-2.5 py-1 text-2xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50',
                        room.joined
                          ? 'bg-surface-muted/70 text-text-muted hover:bg-danger/10 hover:text-danger'
                          : 'bg-accent text-accent-text hover:opacity-90',
                      )}
                    >
                      {busy ? '处理中' : room.joined ? '离开' : '加入'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {isOwner ? (
            <form
              onSubmit={(e) => void handleCreateRoom(e)}
              className="mt-3 flex flex-col gap-2.5 border-t border-border-subtle pt-3"
            >
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label="新房间名称"
                  maxLength={100}
                  value={newRoomName}
                  onFocus={() => setShowCreateOptions(true)}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="新建子房间名称"
                  className="min-w-0 flex-1 rounded-control border border-border-subtle bg-surface px-3 py-1.5 text-xs text-text outline-none transition-colors focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={!newRoomName.trim() || createRoomMutation.isPending}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-control bg-accent px-3 py-1.5 text-xs font-semibold text-accent-text transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <Plus className="icon-stroke size-3.5" aria-hidden="true" />
                  新建房间
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-2xs">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNewRoomVisibility(CreateRoomVisibility.space);
                      setShowCreateOptions(true);
                    }}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 rounded-control px-2.5 py-1 font-medium transition-colors',
                      newRoomVisibility === CreateRoomVisibility.space
                        ? 'bg-accent/15 text-accent'
                        : 'bg-surface/70 text-text-muted hover:bg-surface hover:text-text',
                    )}
                  >
                    <Globe className="icon-stroke size-3" aria-hidden="true" />
                    空间公开
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewRoomVisibility(CreateRoomVisibility.private);
                      setShowCreateOptions(true);
                    }}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 rounded-control px-2.5 py-1 font-medium transition-colors',
                      newRoomVisibility === CreateRoomVisibility.private
                        ? 'bg-warning/15 text-warning'
                        : 'bg-surface/70 text-text-muted hover:bg-surface hover:text-text',
                    )}
                  >
                    <Lock className="icon-stroke size-3" aria-hidden="true" />
                    私密房
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateOptions((open) => !open)}
                  className="cursor-pointer rounded-control px-1.5 py-0.5 text-text-muted transition-colors hover:text-text"
                >
                  {showCreateOptions ? '收起选项' : '简介 / 成员选项'}
                </button>
              </div>

              {showCreateOptions ? (
                <div className="flex flex-col gap-2.5 rounded-r-control border-l-2 border-border-subtle bg-surface-muted/25 py-2 pr-2.5 pl-3">
                  <input
                    type="text"
                    aria-label="新房间简介"
                    maxLength={1000}
                    value={newRoomDescription}
                    onChange={(e) => setNewRoomDescription(e.target.value)}
                    placeholder="房间简介"
                    className="w-full rounded-control border border-border-subtle bg-surface-muted/50 px-2.5 py-1.5 text-xs text-text outline-none focus:border-accent"
                  />

                  {newRoomVisibility === CreateRoomVisibility.private ? (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-2xs font-medium text-text-muted">选择私密房成员：</span>
                      {selectablePrivateMembers.length === 0 ? (
                        <span className="text-2xs text-text-muted">暂无其他空间成员可选</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {selectablePrivateMembers.map((member) => {
                            const checked = selectedPrivateMemberIds.includes(member.userId);
                            return (
                              <label
                                key={member.userId}
                                className={cn(
                                  'inline-flex cursor-pointer items-center gap-1.5 rounded-control px-2.5 py-1 text-2xs font-medium transition-colors',
                                  checked
                                    ? 'bg-accent/15 text-accent'
                                    : 'bg-surface-muted/60 text-text hover:bg-surface-muted',
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePrivateMember(member.userId)}
                                  className="size-3 accent-accent"
                                />
                                <span>{member.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </form>
          ) : null}
        </section>

        {/* KP Invite Generator & Active Invites List */}
        {isOwner ? (
          <section className="px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-text">
                <Link2 className="icon-stroke size-3.5 text-accent" aria-hidden="true" />
                邀请成员加入空间
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <Select
                  size="sm"
                  aria-label="默认加入身份"
                  value={inviteRole}
                  onValueChange={(value) => setInviteRole(value as InviteInputDefaultRoleType)}
                  className="w-auto min-w-20 py-1"
                  options={[
                    { value: InviteInputDefaultRole.member, label: '玩家' },
                    { value: InviteInputDefaultRole.observer, label: '观战' },
                  ]}
                />
                <Select
                  size="sm"
                  aria-label="邀请有效期"
                  value={String(expirySeconds)}
                  onValueChange={(value) => setExpirySeconds(Number(value))}
                  className="w-auto min-w-28 py-1"
                  options={[
                    { value: '3600', label: '1 小时有效' },
                    { value: '86400', label: '24 小时有效' },
                    { value: '604800', label: '7 天有效' },
                  ]}
                />
                <button
                  type="button"
                  disabled={inviteMutation.isPending}
                  onClick={() => void handleGenerateInvite()}
                  className="cursor-pointer rounded-control bg-accent px-3 py-1 text-xs font-semibold text-accent-text outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                >
                  {inviteMutation.isPending ? '生成中…' : '生成邀请'}
                </button>
              </div>
            </div>

            {generatedInvite ? (
              <div className="mt-2.5 flex flex-col gap-2 rounded-control border border-border-subtle bg-surface-muted/25 p-2.5">
                <input
                  type="text"
                  readOnly
                  aria-label="邀请链接"
                  value={inviteUrl}
                  className="w-full rounded-control border border-border-subtle bg-surface-muted/50 px-2.5 py-1.5 text-xs text-text outline-none"
                />
                <div className="flex items-center justify-between gap-2 text-2xs text-text-muted">
                  <span className="min-w-0 truncate">
                    邀请码：{generatedInvite.inviteToken} ·{' '}
                    {generatedInvite.defaultRole === 'observer' ? '观战' : '玩家'}
                  </span>
                  <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void copyInviteLink()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-control px-1.5 py-0.5 font-medium text-accent hover:bg-accent/10"
                    >
                      {copied ? (
                        <>
                          <Check className="icon-stroke size-3" aria-hidden="true" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="icon-stroke size-3" aria-hidden="true" />
                          复制链接
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={revokeInviteMutation.isPending}
                      onClick={() => {
                        setConfirmError(null);
                        setPendingConfirm({
                          kind: 'revokeInvite',
                          inviteId: generatedInvite.inviteId,
                        });
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-control px-1.5 py-0.5 text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="icon-stroke size-3" aria-hidden="true" />
                      撤销
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Active Invites List */}
            {activeInvites.length > 0 ? (
              <div className="mt-3 border-t border-border-subtle pt-2.5">
                <p className="text-2xs font-medium text-text-muted">
                  当前有效邀请（{activeInvites.length}）
                </p>
                <ul className="mt-1.5 divide-y divide-border-subtle/50">
                  {activeInvites.map((invite) => (
                    <li
                      key={invite.inviteId}
                      className="flex items-center justify-between gap-2 px-1 py-1.5 text-2xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 rounded-sm border border-border-subtle bg-surface-muted/60 px-1.5 py-0.5 font-medium text-text-muted">
                          {invite.defaultRole === 'observer' ? '观战' : '玩家'}
                        </span>
                        <span className="truncate text-text-muted">
                          到期：{formatExpiry(invite.expiresAt)}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={revokeInviteMutation.isPending}
                        onClick={() => {
                          setConfirmError(null);
                          setPendingConfirm({ kind: 'revokeInvite', inviteId: invite.inviteId });
                        }}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-control px-1.5 py-0.5 text-danger hover:bg-danger/10 disabled:opacity-50"
                      >
                        <Trash2 className="icon-stroke size-3" aria-hidden="true" />
                        撤销
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* Members Directory */}
        <section className="flex min-h-0 flex-1 flex-col px-4 py-3.5">
          <div className="relative mb-2.5 flex items-center">
            <Search
              className="icon-stroke pointer-events-none absolute left-2.5 size-3.5 text-text-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="搜索成员"
              value={localQuery}
              onChange={(event) => setLocalQuery(event.target.value)}
              placeholder="搜索空间或房间成员…"
              className="w-full rounded-control border border-border-subtle bg-app-bg py-1.5 pr-7 pl-8 text-xs text-text placeholder:text-text-muted outline-none transition-colors focus:border-accent"
            />
            {localQuery ? (
              <button
                type="button"
                aria-label="清空成员搜索"
                onClick={() => setLocalQuery('')}
                className="absolute right-2 cursor-pointer rounded-sm p-0.5 text-text-muted hover:bg-surface-muted hover:text-text"
              >
                <X className="icon-stroke size-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
            <div className="inline-flex items-center gap-0.5 rounded-control bg-surface-muted/60 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setTab('space');
                  void spaceMembersQuery.refetch?.();
                }}
                className={cn(
                  'cursor-pointer rounded-sm px-2.5 py-1 text-xs font-medium transition-colors',
                  tab === 'space' ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text',
                )}
              >
                空间全员
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('room');
                  void roomMembersQuery.refetch?.();
                }}
                className={cn(
                  'cursor-pointer rounded-sm px-2.5 py-1 text-xs font-medium transition-colors',
                  tab === 'room' ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text',
                )}
              >
                当前房间已加入
              </button>
            </div>

            {!isOwner && currentUserId ? (
              <button
                type="button"
                onClick={() => {
                  setConfirmError(null);
                  setPendingConfirm({ kind: 'leaveSpace' });
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-control bg-danger/10 px-2.5 py-1 text-2xs font-medium text-danger transition-colors hover:bg-danger/20"
              >
                <LogOut className="icon-stroke size-3" aria-hidden="true" />
                退出空间
              </button>
            ) : null}
          </div>

          {tab === 'room' && activeRoom && !activeRoom.joined ? (
            <p className="py-6 text-center text-xs text-text-muted">
              加入「{activeRoom.name}」后可查看房间内已加入成员。
            </p>
          ) : (
            <ul className="divide-y divide-border-subtle/50">
              {members.length === 0 ? (
                <li className="py-6 text-center text-xs text-text-muted">
                  {query.trim() ? '没有匹配的成员' : '暂无成员记录'}
                </li>
              ) : (
                members.map((member) => {
                  const memberIsOwner = member.isOwner || member.role === 'owner';
                  const memberIsObserver = !memberIsOwner && member.role === 'observer';
                  const memberBusy = busyMemberId === member.userId;

                  return (
                    <li
                      key={member.userId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-control p-2 transition-colors hover:bg-surface-muted/45"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <MemberAvatar member={member} />
                        <span className="truncate text-sm font-medium text-text">
                          {member.name}
                        </span>
                        {memberIsOwner ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-accent/12 px-1.5 py-0.5 text-2xs font-medium text-accent">
                            <Shield className="icon-stroke size-3" aria-hidden="true" />
                            守密人
                          </span>
                        ) : memberIsObserver ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-2xs text-text-muted">
                            <Eye className="icon-stroke size-3" aria-hidden="true" />
                            观战
                          </span>
                        ) : (
                          <span className="inline-flex shrink-0 items-center gap-1 text-2xs text-text-muted">
                            <Users className="icon-stroke size-3" aria-hidden="true" />
                            玩家
                          </span>
                        )}
                      </div>

                      {isOwner && !memberIsOwner ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={memberBusy}
                            onClick={() => void handleToggleMemberRole(member)}
                            className="cursor-pointer rounded-control bg-surface-muted/70 px-2.5 py-1 text-2xs font-medium text-text transition-colors hover:bg-surface-muted hover:text-accent disabled:opacity-50"
                          >
                            {memberIsObserver ? '设为玩家' : '设为观战'}
                          </button>

                          <button
                            type="button"
                            aria-label={`踢出成员 ${member.name}`}
                            disabled={memberBusy}
                            onClick={() => {
                              setConfirmError(null);
                              setPendingConfirm({ kind: 'kickMember', member });
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-control px-2 py-1 text-2xs font-medium text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
                          >
                            <UserMinus className="icon-stroke size-3" aria-hidden="true" />
                            踢出
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })
              )}
            </ul>
          )}
        </section>
      </div>

      {resolvedEditingRoom ? (
        <RoomSettingsDialog
          spaceId={spaceId}
          room={resolvedEditingRoom}
          isFirstRoom={Boolean(firstRoomId && resolvedEditingRoom.roomId === firstRoomId)}
          spaceMembers={allSpaceMembers}
          onClose={() => setEditingRoom(null)}
          onRoomsChanged={onRoomsChanged}
          onRoomDeleted={(deletedRoomId) => {
            if (deletedRoomId === activeRoomId && firstRoomId) {
              onSelectRoom(firstRoomId);
            }
          }}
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
    </AutoHideScrollArea>
  );
}
