import { useEffect, useMemo, useState } from 'react';
import {
  deleteMessage as deleteMessageApi,
  editMessage as editMessageApi,
  messages as fetchMessages,
  useMe,
  useRoomMembers,
} from '@/api';
import { AutoHideScrollArea } from '@/components/ui/auto-hide-scroll-area';
import { ApiError, getApiErrorCode, unwrapApiResponse } from '@/lib/apiClient';
import { useRoomRealtime } from '@/lib/realtimeClient';
import { useMessageLocator } from '../../hooks/useMessageLocator';
import { useReadingScroll } from '../../hooks/useReadingScroll';
import {
  buildMessageBlocks,
  extractDraftFromBlocks,
  type ComposerExport,
} from '../../model/richText';
import { roomDraftStore } from '../../model/roomDraftStore';
import { messageExcerpt } from '../../model/text';
import type {
  EditingDraft,
  MentionCandidate,
  RoomMessage,
  StagedAttachment,
} from '../../model/types';
import { Composer, type ComposerSubmitPayload } from '../composer/Composer';
import { buildStreamItems, ReadingGroups } from '../messages/ReadingGroups';

export interface RoomChatProps {
  roomId: string;
  joined: boolean;
  frozen?: boolean;
  query?: string;
  onJoinRoom?: () => Promise<void>;
}

export function RoomChat({
  roomId,
  joined,
  frozen = false,
  query = '',
  onJoinRoom,
}: RoomChatProps) {
  const {
    state: realtime,
    connection,
    loadOlder,
    resubscribe,
    submitMessage,
    retryOperation,
    dismissOperation,
  } = useRoomRealtime(roomId, joined);

  const meQuery = useMe();
  const currentUserId = meQuery.data?.status === 200 ? meQuery.data.data.userId : '';
  const currentUserName = meQuery.data?.status === 200 ? meQuery.data.data.name : '';

  const roomMembersQuery = useRoomMembers(roomId, {
    query: { enabled: Boolean(roomId && joined), staleTime: 5000, refetchInterval: 10000 },
  });
  const roomMembers = useMemo(
    () => (roomMembersQuery.data?.status === 200 ? (roomMembersQuery.data.data ?? []) : []),
    [roomMembersQuery.data],
  );

  const memberNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const member of roomMembers) {
      map.set(member.userId, member.name);
    }
    if (currentUserId && currentUserName) {
      map.set(currentUserId, currentUserName);
    }
    return map;
  }, [currentUserId, currentUserName, roomMembers]);

  const mentionLabels = useMemo(() => {
    const map = new Map<string, string>(memberNames);
    for (const char of realtime.characters) {
      map.set(char.roomCharacterId, char.presentation.name);
    }
    return map;
  }, [memberNames, realtime.characters]);

  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    const list: MentionCandidate[] = [];
    for (const char of realtime.characters) {
      list.push({
        id: char.roomCharacterId,
        label: char.presentation.name,
        subtitle: '角色',
      });
    }
    for (const member of roomMembers) {
      list.push({
        id: member.userId,
        label: member.name,
        subtitle: member.isOwner ? 'KP' : '成员',
      });
    }
    return list;
  }, [realtime.characters, roomMembers]);

  const presentableCharacters = useMemo(
    () => realtime.characters.filter((c) => c.canPresent),
    [realtime.characters],
  );

  const scroll = useReadingScroll({
    messages: realtime.messages,
    pendings: realtime.pendingOperations,
    hasMore: realtime.hasMoreHistory,
    loadingOlder: realtime.loadingHistory,
    loadOlder,
  });

  const [editing, setEditing] = useState<EditingDraft | null>(null);
  const [conflictMessageId, setConflictMessageId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const {
    note: locateNote,
    highlightId,
    locate,
  } = useMessageLocator({
    messages: realtime.messages,
    hasMore: realtime.hasMoreHistory,
    scroll,
  });

  useEffect(() => {
    setEditing(null);
    setConflictMessageId(null);
    setNotice(null);
  }, [roomId]);

  useEffect(() => {
    if (!editing || conflictMessageId !== editing.messageId) return;
    const latest = realtime.messages.find((m) => m.messageId === editing.messageId);
    if (latest && latest.revision !== editing.expectedRevision) {
      setEditing((prev) =>
        prev && prev.messageId === latest.messageId
          ? { ...prev, expectedRevision: latest.revision }
          : prev,
      );
      setConflictMessageId(null);
    }
  }, [conflictMessageId, editing, realtime.messages]);

  function jumpToMessage(messageId: string) {
    void locate({
      ready: (msgs) => msgs.some((m) => m.messageId === messageId),
      selector: `[data-message-id="${CSS.escape(messageId)}"]`,
      highlight: messageId,
      missing: '原消息超出可见范围或已不可读',
    });
  }

  function stageReply(message: RoomMessage) {
    if (!joined || frozen) return;
    setEditing(null);
    roomDraftStore.setReply(roomId, {
      messageId: message.messageId,
      senderName: message.senderSnapshot.name,
      previewText: messageExcerpt(message, mentionLabels).slice(0, 120) || '…',
    });
  }

  function beginEdit(message: RoomMessage) {
    if (!message.canEdit || frozen) return;
    setConflictMessageId(null);
    const extracted = extractDraftFromBlocks(message.blocks, mentionLabels);
    setEditing({
      messageId: message.messageId,
      expectedRevision: message.revision,
      runs: extracted.runs,
      attachments: extracted.attachments,
    });
  }

  async function handleSaveEdit(
    targetRoomId: string,
    draft: ComposerExport,
    attachments: StagedAttachment[],
  ) {
    if (!editing || targetRoomId !== roomId) return;
    const blocks = buildMessageBlocks(draft.nodes, attachments);
    if (blocks.length === 0) {
      setNotice('编辑后的消息内容不能为空');
      return;
    }
    const targetMessageId = editing.messageId;
    const sentRevision = editing.expectedRevision;
    try {
      unwrapApiResponse(
        await editMessageApi(targetMessageId, {
          expectedRevision: sentRevision,
          blocks,
        }),
      );
      setEditing((prev) => (prev?.messageId === targetMessageId ? null : prev));
      setConflictMessageId(null);
      setNotice(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const code = getApiErrorCode(err);
        if (code === 'invocation_pending') {
          const inRealtime = realtime.messages.find((m) => m.messageId === targetMessageId);
          if (inRealtime && inRealtime.revision !== sentRevision) {
            setEditing((prev) =>
              prev && prev.messageId === targetMessageId
                ? { ...prev, expectedRevision: inRealtime.revision }
                : prev,
            );
          }
          setNotice('关联规则指令仍在结算中，请稍后再试（草稿已保留）');
          return;
        }

        let latestRevision: string | undefined;
        const inRealtime = realtime.messages.find((m) => m.messageId === targetMessageId);
        if (inRealtime && inRealtime.revision !== sentRevision) {
          latestRevision = inRealtime.revision;
        } else {
          try {
            const page = unwrapApiResponse(await fetchMessages(targetRoomId, { limit: 100 }));
            const refreshed = page.items?.find((m) => m.messageId === targetMessageId);
            if (refreshed && refreshed.revision !== sentRevision) {
              latestRevision = refreshed.revision;
            } else {
              setConflictMessageId(targetMessageId);
              resubscribe();
            }
          } catch {
            setConflictMessageId(targetMessageId);
            resubscribe();
          }
        }

        if (latestRevision) {
          setConflictMessageId(null);
          setEditing((prev) =>
            prev && prev.messageId === targetMessageId
              ? { ...prev, expectedRevision: latestRevision }
              : prev,
          );
        }
        setNotice('消息已被更新，已同步最新版本并保留你的草稿，请确认最新内容后再次点击保存');
        return;
      }
      setNotice(err instanceof ApiError ? err.message : '编辑请求失败，草稿已保留');
    }
  }

  async function handleDelete(message: RoomMessage) {
    const originRoomId = roomId;
    try {
      unwrapApiResponse(
        await deleteMessageApi(message.messageId, {
          expectedRevision: message.revision,
        }),
      );
      setNotice(null);
      if (editing?.messageId === message.messageId) {
        setEditing(null);
        setConflictMessageId(null);
      }
      if (roomDraftStore.getDraft(originRoomId).reply?.messageId === message.messageId) {
        roomDraftStore.setReply(originRoomId, null);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const code = getApiErrorCode(err);
        setNotice(
          code === 'invocation_pending'
            ? '关联规则指令仍在结算中，暂时无法删除'
            : '消息已被更新，请确认最新内容后再删除',
        );
        return;
      }
      setNotice(err instanceof ApiError ? err.message : '删除失败');
    }
  }

  function handleSubmit(payload: ComposerSubmitPayload) {
    if (payload.roomId !== roomId) return;
    const blocks = buildMessageBlocks(payload.draft.nodes, payload.attachments);
    if (blocks.length === 0) return;
    scroll.stickNow();
    submitMessage({
      presentation: payload.presentation,
      blocks,
      audience: payload.audience,
      ...(payload.quoteMessageId ? { quoteMessageId: payload.quoteMessageId } : {}),
    });
    setNotice(null);
  }

  const filteredMessages = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return realtime.messages;
    return realtime.messages.filter((msg) => {
      const text =
        `${msg.senderSnapshot.name}\n${messageExcerpt(msg, mentionLabels)}`.toLocaleLowerCase();
      return text.includes(needle);
    });
  }, [mentionLabels, query, realtime.messages]);

  const streamItems = useMemo(
    () => buildStreamItems(filteredMessages, query.trim() ? [] : realtime.pendingOperations),
    [filteredMessages, query, realtime.pendingOperations],
  );

  if (!joined) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-4 bg-app-bg p-6 text-center">
        <p className="max-w-sm text-sm text-text-muted">
          你尚未加入该房间。根据空间隐私与隔离规则，加入房间后即可实时同步发言、角色卡与规则结算。
        </p>
        {onJoinRoom ? (
          <button
            type="button"
            disabled={joining}
            onClick={() => {
              setJoining(true);
              void onJoinRoom().finally(() => setJoining(false));
            }}
            className="cursor-pointer bg-accent px-5 py-2.5 text-sm font-semibold text-accent-text hover:brightness-110 disabled:opacity-50"
          >
            {joining ? '正在加入…' : '加入此房间'}
          </button>
        ) : null}
      </div>
    );
  }

  const loadingInitial = !realtime.synced && !realtime.revokedReason;
  const connectionBanner = realtime.revokedReason
    ? '房间订阅已撤销（可能已离开房间或权限变更）'
    : connection === 'reconnecting'
      ? '实时连接重连中…'
      : connection === 'offline'
        ? '实时连接已断开'
        : null;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-app-bg">
      {frozen ? (
        <div className="border-b border-warning/40 bg-warning/10 px-4 py-1.5 text-xs text-warning">
          当前空间绑定的规则插件版本与服务器不兼容，处于历史只读模式。
        </div>
      ) : null}

      {connectionBanner ? (
        <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-muted px-4 py-1.5 text-xs text-text-muted">
          <span>{connectionBanner}</span>
          <button
            type="button"
            onClick={resubscribe}
            className="cursor-pointer font-medium text-accent hover:underline"
          >
            重新同步
          </button>
        </div>
      ) : null}

      {locateNote ? (
        <div className="border-b border-border-subtle bg-surface-muted px-4 py-1 text-center text-xs text-text-muted">
          {locateNote}
        </div>
      ) : null}

      <div className="relative min-h-0 flex-1">
        <AutoHideScrollArea ref={scroll.scrollerRef} onScroll={scroll.onScroll} className="h-full">
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-5">
            {realtime.hasMoreHistory ? (
              <div className="text-center">
                <button
                  type="button"
                  disabled={realtime.loadingHistory}
                  onClick={() => void scroll.loadOlderPreserving()}
                  className="cursor-pointer text-xs text-text-muted hover:text-accent disabled:opacity-50"
                >
                  {realtime.loadingHistory ? '正在加载更早的记录…' : '向上滚动或点击加载更早消息'}
                </button>
              </div>
            ) : null}

            {loadingInitial ? <HistorySkeleton /> : null}

            {!loadingInitial &&
            realtime.messages.length === 0 &&
            realtime.pendingOperations.length === 0 ? (
              <p className="py-8 text-center text-sm text-text-muted">
                房间已连接，写下第一段开场叙事或输入 `.r 1d100` 试试吧。
              </p>
            ) : null}

            {!loadingInitial &&
            query.trim() &&
            streamItems.length === 0 &&
            realtime.messages.length > 0 ? (
              <p className="py-8 text-center text-sm text-text-muted">
                没有匹配「{query.trim()}」的发言记录
              </p>
            ) : null}

            {!loadingInitial ? (
              <ReadingGroups
                items={streamItems}
                canSend={joined && !frozen}
                frozen={frozen}
                highlightId={highlightId}
                freshId={scroll.freshId}
                memberNames={memberNames}
                mentionLabels={mentionLabels}
                onReply={stageReply}
                onEdit={beginEdit}
                onDelete={(msg) => void handleDelete(msg)}
                onJump={jumpToMessage}
                onRetryPending={retryOperation}
                onDismissPending={dismissOperation}
              />
            ) : null}
          </div>
        </AutoHideScrollArea>

        {scroll.newCount > 0 ? (
          <button
            type="button"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 cursor-pointer border border-border bg-surface px-4 py-1.5 text-xs font-medium text-accent shadow-md"
            onClick={scroll.jumpToBottom}
          >
            ↓ {scroll.newCount} 条新消息
          </button>
        ) : null}
      </div>

      {notice ? (
        <div className="flex items-center justify-between gap-2 border-t border-danger/30 bg-danger/10 px-4 py-1.5 text-xs text-danger">
          <span>{notice}</span>
          <button
            type="button"
            className="cursor-pointer text-text-muted hover:text-text"
            onClick={() => setNotice(null)}
          >
            关闭
          </button>
        </div>
      ) : null}

      <Composer
        roomId={roomId}
        currentUserName={currentUserName}
        currentUserId={currentUserId}
        presentableCharacters={presentableCharacters}
        roomMembers={roomMembers}
        mentionCandidates={mentionCandidates}
        canSend={joined}
        frozen={frozen}
        loading={loadingInitial}
        editing={editing}
        onCancelEdit={() => {
          setEditing(null);
          setConflictMessageId(null);
        }}
        onSubmit={handleSubmit}
        onSaveEdit={(targetRoomId, draft, atts) => void handleSaveEdit(targetRoomId, draft, atts)}
      />
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-hidden="true">
      {['一', '二', '三'].map((label) => (
        <div key={label} className="flex flex-col gap-2">
          <div className="h-4 w-24 bg-surface-muted" />
          <div className="h-4 w-full bg-surface-muted" />
          <div className="h-4 w-2/3 bg-surface-muted" />
        </div>
      ))}
    </div>
  );
}
