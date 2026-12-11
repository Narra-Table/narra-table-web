import { Check, Copy, Link2, Plus, Shield, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import {
  useCreateRoom,
  useInvite,
  useMe,
  useRevokeInvite,
  useRoomMembers,
  useSpaceMembers,
} from '@/api';
import type { InviteView, Room } from '@/api/model';
import { AutoHideScrollArea } from '@/components/ui/auto-hide-scroll-area';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';

export function MembersWindow({
  spaceId,
  spaceOwnerId,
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
  rooms: Room[];
  activeRoomId?: string;
  query?: string;
  onSelectRoom: (roomId: string) => void;
  onJoinRoom: (roomId: string) => Promise<void>;
  onLeaveRoom: (roomId: string) => Promise<void>;
  onRoomsChanged: () => Promise<void>;
}) {
  const meQuery = useMe();
  const currentUserId = meQuery.data?.status === 200 ? meQuery.data.data.userId : '';
  const isOwner = Boolean(currentUserId && spaceOwnerId && currentUserId === spaceOwnerId);

  const [tab, setTab] = useState<'space' | 'room'>('space');
  const [newRoomName, setNewRoomName] = useState('');
  const [expirySeconds, setExpirySeconds] = useState(86400);
  const [generatedInvite, setGeneratedInvite] = useState<InviteView | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);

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

  const createRoomMutation = useCreateRoom();
  const inviteMutation = useInvite();
  const revokeInviteMutation = useRevokeInvite();

  const members = useMemo(() => {
    const raw =
      tab === 'space'
        ? spaceMembersQuery.data?.status === 200
          ? (spaceMembersQuery.data.data ?? [])
          : []
        : roomMembersQuery.data?.status === 200
          ? (roomMembersQuery.data.data ?? [])
          : [];
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return raw;
    return raw.filter(
      (m) =>
        m.name.toLocaleLowerCase().includes(needle) ||
        m.userId.toLocaleLowerCase().includes(needle) ||
        (m.isOwner && 'kp'.includes(needle)),
    );
  }, [query, roomMembersQuery.data, spaceMembersQuery.data, tab]);

  async function handleCreateRoom(event: FormEvent) {
    event.preventDefault();
    const trimmed = newRoomName.trim();
    if (!trimmed) return;
    setNotice(null);
    try {
      const created = unwrapApiResponse(
        await createRoomMutation.mutateAsync({
          spaceId,
          data: { name: trimmed },
        }),
      );
      setNewRoomName('');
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
          data: { expiresInSeconds: expirySeconds },
        }),
      );
      setGeneratedInvite(invite);
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : '生成邀请失败');
    }
  }

  async function handleRevokeInvite() {
    if (!generatedInvite) return;
    setNotice(null);
    try {
      unwrapApiResponse(
        await revokeInviteMutation.mutateAsync({
          spaceId,
          inviteId: generatedInvite.inviteId,
        }),
      );
      setGeneratedInvite(null);
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : '撤销邀请失败');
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

  return (
    <AutoHideScrollArea className="bg-app-bg">
      <div className="flex flex-col gap-3 p-3">
        {notice ? (
          <div className="border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
            {notice}
          </div>
        ) : null}

        {/* Rooms Section */}
        <section className="border border-border-subtle bg-surface p-3">
          <h3 className="text-xs font-semibold text-text">空间房间列表（{rooms.length}）</h3>
          <ul className="mt-2 flex flex-col gap-1.5">
            {rooms.map((room) => {
              const active = room.roomId === activeRoomId;
              const busy = busyRoomId === room.roomId;
              return (
                <li
                  key={room.roomId}
                  className={cn(
                    'flex items-center justify-between gap-2 border px-2.5 py-2 text-xs',
                    active ? 'border-accent/60 bg-surface-muted' : 'border-border-subtle bg-app-bg',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSelectRoom(room.roomId)}
                    className="min-w-0 flex-1 cursor-pointer text-left font-medium text-text hover:text-accent"
                  >
                    <span className="truncate">{room.name}</span>
                    <span className="ml-2 text-2xs text-text-muted">
                      {room.joined ? '已加入' : '未加入'}
                    </span>
                  </button>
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
                      'shrink-0 cursor-pointer border px-2 py-1 text-2xs font-medium disabled:opacity-50',
                      room.joined
                        ? 'border-border-subtle text-text-muted hover:text-danger'
                        : 'border-accent bg-accent text-accent-text',
                    )}
                  >
                    {busy ? '处理中' : room.joined ? '离开' : '加入'}
                  </button>
                </li>
              );
            })}
          </ul>

          {isOwner ? (
            <form onSubmit={(e) => void handleCreateRoom(e)} className="mt-2.5 flex gap-2">
              <input
                type="text"
                aria-label="新房间名称"
                maxLength={80}
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="新建子房间名称（如：调查员讨论室）"
                className="min-w-0 flex-1 border border-border bg-app-bg px-2.5 py-1.5 text-xs text-text outline-none focus:border-accent"
              />
              <button
                type="submit"
                disabled={!newRoomName.trim() || createRoomMutation.isPending}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 bg-accent px-3 py-1.5 text-xs font-semibold text-accent-text hover:brightness-110 disabled:opacity-50"
              >
                <Plus className="icon-stroke size-3.5" />
                新建房间
              </button>
            </form>
          ) : null}
        </section>

        {/* KP Invite Generator */}
        {isOwner ? (
          <section className="border border-border-subtle bg-surface p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-text">
                <Link2 className="icon-stroke size-3.5 text-accent" />
                邀请调查员加入空间
              </h3>
              <div className="flex items-center gap-2">
                <select
                  aria-label="邀请有效期"
                  value={expirySeconds}
                  onChange={(e) => setExpirySeconds(Number(e.target.value))}
                  className="border border-border bg-app-bg px-2 py-1 text-xs text-text outline-none"
                >
                  <option value={3600}>1 小时有效</option>
                  <option value={86400}>24 小时有效</option>
                  <option value={604800}>7 天有效</option>
                </select>
                <button
                  type="button"
                  disabled={inviteMutation.isPending}
                  onClick={() => void handleGenerateInvite()}
                  className="cursor-pointer bg-accent px-3 py-1 text-xs font-semibold text-accent-text hover:brightness-110 disabled:opacity-50"
                >
                  {inviteMutation.isPending ? '生成中…' : '生成邀请'}
                </button>
              </div>
            </div>

            {generatedInvite ? (
              <div className="mt-2.5 flex flex-col gap-2 border border-border-subtle bg-app-bg p-2.5">
                <input
                  type="text"
                  readOnly
                  aria-label="邀请链接"
                  value={inviteUrl}
                  className="w-full border border-border-subtle bg-surface px-2 py-1 text-xs text-text outline-none"
                />
                <div className="flex items-center justify-between gap-2 text-2xs text-text-muted">
                  <span className="min-w-0 truncate">邀请码：{generatedInvite.inviteToken}</span>
                  <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void copyInviteLink()}
                      className="inline-flex cursor-pointer items-center gap-1 font-medium text-accent hover:underline"
                    >
                      {copied ? (
                        <>
                          <Check className="icon-stroke size-3" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="icon-stroke size-3" />
                          复制链接
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={revokeInviteMutation.isPending}
                      onClick={() => void handleRevokeInvite()}
                      className="inline-flex cursor-pointer items-center gap-1 text-danger hover:underline"
                    >
                      <Trash2 className="icon-stroke size-3" />
                      撤销
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* Members Directory */}
        <section className="flex min-h-0 flex-1 flex-col border border-border-subtle bg-surface p-3">
          <div className="flex items-center gap-2 border-b border-border-subtle pb-2">
            <button
              type="button"
              onClick={() => {
                setTab('space');
                void spaceMembersQuery.refetch?.();
              }}
              className={cn(
                'cursor-pointer px-2.5 py-1 text-xs font-medium',
                tab === 'space'
                  ? 'bg-surface-muted text-accent'
                  : 'text-text-muted hover:text-text',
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
                'cursor-pointer px-2.5 py-1 text-xs font-medium',
                tab === 'room' ? 'bg-surface-muted text-accent' : 'text-text-muted hover:text-text',
              )}
            >
              当前房间已加入
            </button>
          </div>

          {tab === 'room' && activeRoom && !activeRoom.joined ? (
            <p className="py-6 text-center text-xs text-text-muted">
              加入「{activeRoom.name}」后可查看房间内已加入成员。
            </p>
          ) : (
            <ul className="mt-2 flex flex-col gap-1.5">
              {members.length === 0 ? (
                <li className="py-6 text-center text-xs text-text-muted">
                  {query.trim() ? '没有匹配的成员' : '暂无成员记录'}
                </li>
              ) : (
                members.map((member) => (
                  <li
                    key={member.userId}
                    className="flex items-center justify-between gap-2 border border-border-subtle bg-app-bg px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="grid size-7 shrink-0 place-items-center bg-surface-muted text-xs font-semibold text-text">
                        {(member.name || '员').slice(0, 1)}
                      </span>
                      <span className="truncate text-sm font-medium text-text">{member.name}</span>
                    </div>
                    {member.isOwner ? (
                      <span className="inline-flex shrink-0 items-center gap-1 border border-accent/40 bg-accent/10 px-2 py-0.5 text-2xs font-semibold text-accent">
                        <Shield className="icon-stroke size-3" />
                        守密人 KP
                      </span>
                    ) : (
                      <span className="shrink-0 text-xs text-text-muted">调查员</span>
                    )}
                  </li>
                ))
              )}
            </ul>
          )}
        </section>
      </div>
    </AutoHideScrollArea>
  );
}
