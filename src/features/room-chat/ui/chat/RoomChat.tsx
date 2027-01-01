import {
  ChevronDown,
  ChevronRight,
  Download,
  MessageSquare,
  ScrollText,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  deleteMessage as deleteMessageApi,
  editMessage as editMessageApi,
  getRoomsQueryKey,
  markRoomRead as markRoomReadApi,
  messages as fetchMessages,
  recallMessage as recallMessageApi,
  reorderMessages as reorderMessagesApi,
  restoreMessage as restoreMessageApi,
  useMe,
  useRoomMasks,
  useRoomMembers,
  useSearchMessages,
} from '@/api';
import type { UpdateMessagePresentation } from '@/api/model';
import { AutoHideScrollArea } from '@/components/ui/auto-hide-scroll-area';
import { ActionTooltip } from '@/components/ui/tooltip';
import { ApiError, getApiErrorCode, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { queryClient } from '@/lib/queryClient';
import { useRoomRealtime } from '@/lib/realtimeClient';
import { setActiveWindowInstance, useShortcutLayer } from '@/lib/shortcuts';
import { useMessageLocator } from '../../hooks/useMessageLocator';
import { useReadingScroll } from '../../hooks/useReadingScroll';
import { CHAT_SHORTCUT_SCOPE, ensureChatShortcutsRegistered } from '../../model/chatShortcuts';
import {
  buildMessageBlocks,
  extractDraftFromBlocks,
  type ComposerExport,
} from '../../model/richText';
import { roomDraftStore } from '../../model/roomDraftStore';
import {
  buildMentionCandidates,
  buildMentionLookup,
  formatSendTime,
  messageExcerpt,
} from '../../model/text';
import type { EditingDraft, RoomMessage, StagedAttachment } from '../../model/types';
import {
  Composer,
  hasDraggedFiles,
  type ComposerHandle,
  type ComposerSubmitPayload,
} from '../composer/Composer';
import { MessageContextMenu, type MessageContextMenuState } from '../messages/MessageContextMenu';
import { MessagePresentationPopover } from '../messages/MessagePresentationPopover';
import { buildStreamItems, ReadingGroups, type ChatViewStyle } from '../messages/ReadingGroups';
import { LogExportDialog } from './LogExportDialog';
import { PresenceBar, type PresenceBarHandle } from './PresenceBar';
import { SaveClueFromMessageDialog } from './SaveClueFromMessageDialog';

export interface RoomChatProps {
  windowId?: string;
  roomId: string;
  spaceId?: string;
  spaceUnveiledAt?: string;
  joined: boolean;
  unreadCount?: number;
  frozen?: boolean;
  query?: string;
  roomName?: string;
  onJoinRoom?: () => Promise<void>;
  isObserver?: boolean;
  spaceArchived?: boolean;
  jumpRequest?: { roomId: string; messageId: string; requestId: number };
  onOpenMaskManager?: () => void;
}

const SEARCH_DEBOUNCE_MS = 300;
const MARK_READ_DEBOUNCE_MS = 400;
const CHAT_VIEW_STYLE_STORAGE_KEY = 'narratable:chat-view-style';

function readChatViewStyle(): ChatViewStyle {
  try {
    return globalThis.localStorage?.getItem(CHAT_VIEW_STYLE_STORAGE_KEY) === 'classic'
      ? 'classic'
      : 'bubble';
  } catch {
    return 'bubble';
  }
}

function writeChatViewStyle(style: ChatViewStyle): void {
  try {
    globalThis.localStorage?.setItem(CHAT_VIEW_STYLE_STORAGE_KEY, style);
  } catch {
    // Ignore storage quota/unavailable errors
  }
}

export function RoomChat({
  windowId,
  roomId,
  spaceId,
  spaceUnveiledAt,
  joined,
  unreadCount = 0,
  frozen = false,
  query = '',
  roomName,
  onJoinRoom,
  isObserver = false,
  spaceArchived = false,
  jumpRequest,
  onOpenMaskManager,
}: RoomChatProps) {
  const {
    state: realtime,
    connection,
    presenceMembers,
    loadOlder,
    resubscribe,
    submitMessage,
    retryOperation,
    dismissOperation,
    sendPresence,
  } = useRoomRealtime(roomId, joined);

  const readOnly = frozen || isObserver || spaceArchived;
  const canInteract = joined && !readOnly;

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

  const roomMasksQuery = useRoomMasks(
    roomId,
    {
      query: { enabled: Boolean(roomId && joined), staleTime: 10_000 },
    },
    queryClient,
  );
  const roomMasks = useMemo(
    () => (roomMasksQuery.data?.status === 200 ? (roomMasksQuery.data.data ?? []) : []),
    [roomMasksQuery.data],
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

  const roomOwnerId = useMemo(
    () => roomMembers.find((member) => member.isOwner)?.userId,
    [roomMembers],
  );
  const isOwner = Boolean(roomOwnerId && currentUserId && roomOwnerId === currentUserId);

  const mentionMeta = useMemo(
    () =>
      buildMentionLookup({
        roomMasks,
        roomMembers,
        roomCharacters: realtime.characters,
        currentUserId,
        currentUserName,
      }),
    [currentUserId, currentUserName, realtime.characters, roomMasks, roomMembers],
  );

  const mentionLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const [id, meta] of mentionMeta) {
      map.set(id, meta.label);
    }
    return map;
  }, [mentionMeta]);

  const mentionCandidates = useMemo(
    () =>
      buildMentionCandidates({
        roomMasks,
        roomMembers,
        currentUserId,
      }),
    [currentUserId, roomMasks, roomMembers],
  );

  const scroll = useReadingScroll({
    messages: realtime.messages,
    pendings: realtime.pendingOperations,
    hasMore: realtime.hasMoreHistory,
    loadingOlder: realtime.loadingHistory,
    loadOlder,
  });

  const composerRef = useRef<ComposerHandle>(null);
  const presenceRef = useRef<PresenceBarHandle>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const lastMarkedReadRef = useRef<{
    roomId: string;
    changeVersion: number;
    messageCount: number;
    orderRevision: string | null;
    visibilityCycle: number;
    unreadCount: number;
  } | null>(null);

  const [editing, setEditing] = useState<EditingDraft | null>(null);
  const [conflictMessageId, setConflictMessageId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<MessageContextMenuState | null>(null);
  const [presentationTarget, setPresentationTarget] = useState<RoomMessage | null>(null);
  const [saveClueTarget, setSaveClueTarget] = useState<RoomMessage | null>(null);
  const [savingPresentation, setSavingPresentation] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(true);
  const [searchBarOpen, setSearchBarOpen] = useState(false);
  const [localQuery, setLocalQuery] = useState('');
  const [viewStyle, setViewStyle] = useState<ChatViewStyle>(() => readChatViewStyle());
  const [documentVisible, setDocumentVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  );
  const [visibilityCycle, setVisibilityCycle] = useState(0);

  const trimmedQuery = (localQuery.length > 0 ? localQuery : query).trim();
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  function toggleViewStyle() {
    setViewStyle((prev) => {
      const next: ChatViewStyle = prev === 'bubble' ? 'classic' : 'bubble';
      writeChatViewStyle(next);
      return next;
    });
  }

  useEffect(() => {
    if (searchBarOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchBarOpen]);

  const resolvedWindowId = windowId ?? roomId;
  ensureChatShortcutsRegistered();

  useShortcutLayer({
    scopeId: CHAT_SHORTCUT_SCOPE.id,
    tier: 'window',
    instanceId: resolvedWindowId,
    enabled: joined,
    handlers: {
      'chat.focusSearch': () => {
        setSearchBarOpen(true);
        queueMicrotask(() => {
          searchInputRef.current?.focus();
        });
        return true;
      },
    },
  });

  // Debounce server-side search query (300ms)
  useEffect(() => {
    if (!trimmedQuery) {
      setDebouncedQuery('');
      return;
    }
    setSearchExpanded(true);
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmedQuery);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmedQuery]);

  const searchQuery = useSearchMessages(
    roomId,
    { q: debouncedQuery, limit: 50 },
    {
      query: {
        enabled: Boolean(roomId && joined && debouncedQuery),
        staleTime: 5000,
      },
    },
    queryClient,
  );
  const searchResults = useMemo(
    () => (searchQuery.data?.status === 200 ? (searchQuery.data.data.items ?? []) : []),
    [searchQuery.data],
  );

  // Track tab visibility for auto mark-as-read
  useEffect(() => {
    if (typeof document === 'undefined') return;
    function onVisibilityChange() {
      const nextVisible = document.visibilityState !== 'hidden';
      setDocumentVisible(nextVisible);
      if (nextVisible) {
        setVisibilityCycle((prev) => prev + 1);
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // Auto mark room as read when at bottom and visible
  const messageCount = realtime.messages.length;
  const hasMarkableContent = messageCount > 0 || unreadCount > 0;
  useEffect(() => {
    if (
      !joined ||
      isObserver ||
      !realtime.synced ||
      !scroll.atBottom ||
      !documentVisible ||
      !hasMarkableContent
    ) {
      return;
    }
    const last = lastMarkedReadRef.current;
    const sameBaseState =
      last !== null &&
      last.roomId === roomId &&
      last.changeVersion === realtime.changeVersion &&
      last.messageCount === messageCount &&
      last.orderRevision === realtime.orderRevision &&
      last.visibilityCycle === visibilityCycle;

    if (sameBaseState) {
      if (unreadCount <= 0) {
        last.unreadCount = 0;
        return;
      }
      if (last.unreadCount === unreadCount) {
        return;
      }
    }

    const targetRoomId = roomId;
    const targetSpaceId = spaceId;
    const snapshotState = {
      roomId: targetRoomId,
      changeVersion: realtime.changeVersion,
      messageCount,
      orderRevision: realtime.orderRevision,
      visibilityCycle,
      unreadCount,
    };

    const timer = setTimeout(() => {
      void markRoomReadApi(targetRoomId, {})
        .then((res) => {
          if (res.status === 200) {
            lastMarkedReadRef.current = snapshotState;
            if (targetSpaceId) {
              void queryClient.invalidateQueries({ queryKey: getRoomsQueryKey(targetSpaceId) });
            } else {
              void queryClient.invalidateQueries({
                predicate: (q) =>
                  typeof q.queryKey[0] === 'string' &&
                  /^\/api\/v2\/spaces\/[^/]+\/rooms$/.test(q.queryKey[0]),
              });
            }
          }
        })
        .catch(() => {
          // Non-fatal background sync
        });
    }, MARK_READ_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [
    documentVisible,
    hasMarkableContent,
    isObserver,
    joined,
    messageCount,
    realtime.changeVersion,
    realtime.orderRevision,
    realtime.synced,
    roomId,
    scroll.atBottom,
    spaceId,
    unreadCount,
    visibilityCycle,
  ]);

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
    setSuccessNotice(null);
    setContextMenu(null);
    setPresentationTarget(null);
    setSaveClueTarget(null);
    setSelectedIds([]);
    setExportOpen(false);
    setLocalQuery('');
    setSearchBarOpen(false);
    dragDepthRef.current = 0;
    setDragOver(false);
  }, [roomId]);

  useEffect(() => {
    if (!successNotice) return;
    const timer = setTimeout(() => setSuccessNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [successNotice]);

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

  const lastHandledJumpRequestIdRef = useRef<number | null>(null);
  const jumpToMessageRef = useRef(jumpToMessage);
  jumpToMessageRef.current = jumpToMessage;

  useEffect(() => {
    if (!jumpRequest) return;
    if (jumpRequest.roomId !== roomId) return;
    if (!joined || !realtime.synced) return;
    if (lastHandledJumpRequestIdRef.current === jumpRequest.requestId) return;
    lastHandledJumpRequestIdRef.current = jumpRequest.requestId;
    jumpToMessageRef.current(jumpRequest.messageId);
  }, [jumpRequest, joined, realtime.synced, roomId]);

  function stageReply(message: RoomMessage) {
    if (!canInteract) return;
    setEditing(null);
    roomDraftStore.setReply(roomId, {
      messageId: message.messageId,
      senderName: message.senderSnapshot.name,
      previewText: messageExcerpt(message, mentionLabels).slice(0, 120) || '…',
    });
  }

  function beginEdit(message: RoomMessage) {
    if (!message.canEdit || !canInteract) return;
    setConflictMessageId(null);
    const extracted = extractDraftFromBlocks(message.blocks, mentionLabels, mentionMeta);
    setEditing({
      messageId: message.messageId,
      expectedRevision: message.revision,
      runs: extracted.runs,
      attachments: extracted.attachments,
    });
  }

  function openPresentationPicker(message: RoomMessage) {
    if (!message.canEdit || message.source === 'result' || !canInteract) return;
    setPresentationTarget(message);
  }

  async function handleConfirmPresentation(
    message: RoomMessage,
    presentation: UpdateMessagePresentation,
    ooc: boolean,
  ) {
    if (savingPresentation) return;
    setSavingPresentation(true);
    try {
      unwrapApiResponse(
        await editMessageApi(message.messageId, {
          expectedRevision: message.revision,
          presentation,
          ooc,
        }),
      );
      setPresentationTarget(null);
      setNotice(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const code = getApiErrorCode(err);
        setNotice(
          code === 'invocation_pending'
            ? '关联规则指令仍在结算中，暂时无法更换面具或差分头像'
            : '消息已被更新（版本冲突），请刷新后重新选择面具/差分',
        );
        resubscribe();
      } else {
        setNotice(err instanceof ApiError ? err.message : '更换面具/差分头像失败');
      }
      setPresentationTarget(null);
    } finally {
      setSavingPresentation(false);
    }
  }

  function canReorderMessage(message: RoomMessage): boolean {
    return canInteract && !message.recalled;
  }

  function toggleSelectMessage(message: RoomMessage) {
    if (!canReorderMessage(message)) return;
    setSelectedIds((prev) =>
      prev.includes(message.messageId)
        ? prev.filter((id) => id !== message.messageId)
        : [...prev, message.messageId],
    );
  }

  async function executeReorder(params: {
    messageIds: string[];
    afterMessageId?: string;
    beforeMessageId?: string;
  }) {
    if (!canInteract || params.messageIds.length === 0) return;
    try {
      unwrapApiResponse(
        await reorderMessagesApi(roomId, {
          messageIds: params.messageIds,
          ...(params.afterMessageId ? { afterMessageId: params.afterMessageId } : {}),
          ...(params.beforeMessageId ? { beforeMessageId: params.beforeMessageId } : {}),
          ...(realtime.orderRevision ? { expectedOrderRevision: realtime.orderRevision } : {}),
        }),
      );
      setSelectedIds([]);
      setNotice(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setNotice('消息顺序已被其他操作更新，已触发重新同步，请稍后重试');
        resubscribe();
        return;
      }
      setNotice(err instanceof ApiError ? err.message : '调整消息顺序失败');
    }
  }

  function handleMoveSelectedAfter(targetMessage: RoomMessage) {
    const orderedIds = realtime.messages
      .map((m) => m.messageId)
      .filter((id) => selectedIdSet.has(id) && id !== targetMessage.messageId);
    if (orderedIds.length === 0) return;
    void executeReorder({ messageIds: orderedIds, afterMessageId: targetMessage.messageId });
  }

  function handleMoveUp(message: RoomMessage) {
    const idx = realtime.messages.findIndex((m) => m.messageId === message.messageId);
    if (idx <= 0) return;
    const prev = realtime.messages[idx - 1];
    if (!prev) return;
    void executeReorder({ messageIds: [message.messageId], beforeMessageId: prev.messageId });
  }

  function handleMoveDown(message: RoomMessage) {
    const idx = realtime.messages.findIndex((m) => m.messageId === message.messageId);
    if (idx < 0 || idx >= realtime.messages.length - 1) return;
    const next = realtime.messages[idx + 1];
    if (!next) return;
    void executeReorder({ messageIds: [message.messageId], afterMessageId: next.messageId });
  }

  function handleDropReorder(
    dragIds: string[],
    targetMessageId: string,
    placement: 'before' | 'after',
  ) {
    if (dragIds.length === 0 || dragIds.includes(targetMessageId)) return;
    void executeReorder({
      messageIds: dragIds,
      ...(placement === 'before'
        ? { beforeMessageId: targetMessageId }
        : { afterMessageId: targetMessageId }),
    });
  }

  async function handleQuickSaveEdit(message: RoomMessage, newText: string): Promise<boolean> {
    if (!canInteract || !message.canEdit || message.recalled) return false;
    const blocks = buildMessageBlocks([{ type: 'text', text: newText }]);
    if (blocks.length === 0) {
      setNotice('编辑后的消息内容不能为空');
      return false;
    }
    try {
      unwrapApiResponse(
        await editMessageApi(message.messageId, {
          expectedRevision: message.revision,
          blocks,
        }),
      );
      setNotice(null);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const code = getApiErrorCode(err);
        setNotice(
          code === 'invocation_pending'
            ? '关联规则指令仍在结算中，请稍后再试'
            : '消息已被更新（版本冲突），请刷新后重试',
        );
        resubscribe();
        return false;
      }
      setNotice(err instanceof ApiError ? err.message : '快捷编辑保存失败');
      return false;
    }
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

  async function handleRecall(message: RoomMessage) {
    const originRoomId = roomId;
    try {
      unwrapApiResponse(
        await recallMessageApi(message.messageId, {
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
      setSelectedIds((prev) => prev.filter((id) => id !== message.messageId));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const code = getApiErrorCode(err);
        setNotice(
          code === 'invocation_pending'
            ? '关联规则指令仍在结算中，暂时无法撤回'
            : '消息已被更新，请确认最新内容后再撤回',
        );
        return;
      }
      setNotice(err instanceof ApiError ? err.message : '撤回失败');
    }
  }

  async function handleRestore(message: RoomMessage) {
    try {
      unwrapApiResponse(
        await restoreMessageApi(message.messageId, {
          expectedRevision: message.revision,
        }),
      );
      setNotice(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setNotice('消息已被更新，请刷新后重试恢复');
        resubscribe();
        return;
      }
      setNotice(err instanceof ApiError ? err.message : '恢复失败');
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
    if (payload.roomId !== roomId || !canInteract) return;
    const blocks = buildMessageBlocks(payload.draft.nodes, payload.attachments);
    if (blocks.length === 0) return;
    scroll.stickNow();
    submitMessage({
      presentation: payload.presentation,
      blocks,
      audience: payload.audience,
      ooc: payload.ooc,
      ...(payload.quoteMessageId ? { quoteMessageId: payload.quoteMessageId } : {}),
    });
    presenceRef.current?.notifySubmitted();
    setNotice(null);
  }

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  function handleMessageContextMenu(message: RoomMessage, x: number, y: number) {
    setContextMenu({ message, x, y });
  }

  async function handleCopyMessageText(text: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
      setNotice('当前环境不支持直接写入剪贴板');
    } catch {
      setNotice('复制文本失败，请检查浏览器剪贴板权限');
    }
  }

  const streamItems = useMemo(
    () => buildStreamItems(realtime.messages, realtime.pendingOperations),
    [realtime.messages, realtime.pendingOperations],
  );

  if (!joined) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-4 bg-app-bg p-6 text-center">
        <p className="max-w-sm text-sm text-text-muted">
          尚未加入此房间，加入后可查看并参与实时发言。
        </p>
        {onJoinRoom ? (
          <button
            type="button"
            disabled={joining}
            onClick={() => {
              setJoining(true);
              void onJoinRoom().finally(() => setJoining(false));
            }}
            className="cursor-pointer rounded-control bg-accent px-5 py-2.5 text-sm font-semibold text-accent-text transition hover:brightness-105 disabled:opacity-50"
          >
            {joining ? '正在加入…' : '加入此房间'}
          </button>
        ) : null}
      </div>
    );
  }

  const loadingInitial = !realtime.synced && !realtime.revokedReason;
  const canDropFiles = canInteract && !loadingInitial;
  const canSaveAsClue = Boolean(spaceId && !isObserver && !spaceArchived);

  function handleContainerDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!canDropFiles || !hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  }

  function handleContainerDragOver(event: DragEvent<HTMLDivElement>) {
    if (!canDropFiles || !hasDraggedFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }

  function handleContainerDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!canDropFiles || !hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragOver(false);
    }
  }

  function handleContainerDrop(event: DragEvent<HTMLDivElement>) {
    if (!canDropFiles || !hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragOver(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) {
      composerRef.current?.uploadFiles(files);
    }
  }

  const connectionBanner = realtime.revokedReason
    ? '房间订阅已撤销（可能已离开房间或权限变更）'
    : connection === 'reconnecting'
      ? '实时连接重连中…'
      : connection === 'offline'
        ? '实时连接已断开'
        : null;

  const searchExpandedInHeader = searchBarOpen || localQuery.length > 0;

  return (
    <div
      onPointerDownCapture={() => setActiveWindowInstance(resolvedWindowId)}
      onFocusCapture={() => setActiveWindowInstance(resolvedWindowId)}
      onDragEnter={handleContainerDragEnter}
      onDragOver={handleContainerDragOver}
      onDragLeave={handleContainerDragLeave}
      onDrop={handleContainerDrop}
      className={cn(
        'relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-app-bg',
        dragOver && 'ring-2 ring-accent ring-inset',
      )}
    >
      <div className="@container flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface px-3 @sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold text-text">
            {roomName ? roomName : '房间对话'}
          </span>
          <span
            className={cn(
              'shrink-0 text-2xs text-text-muted',
              searchExpandedInHeader ? 'hidden @md:inline' : 'hidden @xs:inline',
            )}
          >
            {realtime.messages.length} 条
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {/* Collapsible Chat Search Field */}
          {searchExpandedInHeader ? (
            <div className="flex items-center gap-1.5 rounded-control border border-accent/60 bg-app-bg px-2 py-1">
              <Search aria-hidden="true" className="icon-stroke size-3.5 shrink-0 text-accent" />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="搜索聊天记录"
                value={localQuery}
                onChange={(event) => setLocalQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setLocalQuery('');
                    setSearchBarOpen(false);
                  }
                }}
                placeholder="搜索消息…"
                className="w-24 bg-transparent text-xs text-text outline-none placeholder:text-text-muted @xs:w-32 @md:w-44"
              />
              <button
                type="button"
                aria-label="收起搜索"
                onClick={() => {
                  setLocalQuery('');
                  setSearchBarOpen(false);
                }}
                className="cursor-pointer rounded-sm p-0.5 text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
              >
                <X className="icon-stroke size-3" />
              </button>
            </div>
          ) : (
            <ActionTooltip content="搜索消息">
              <button
                type="button"
                aria-label="搜索聊天记录"
                onClick={() => setSearchBarOpen(true)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-control px-2 py-1 text-xs font-medium text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              >
                <Search className="icon-stroke size-3.5" />
                <span className="hidden @sm:inline">搜索</span>
              </button>
            </ActionTooltip>
          )}

          {/* Reading / Classic TRPG Stream Toggle */}
          <ActionTooltip content={viewStyle === 'bubble' ? '切换跑团流' : '切换气泡流'}>
            <button
              type="button"
              aria-label="切换聊天视图样式"
              aria-pressed={viewStyle === 'classic'}
              onClick={toggleViewStyle}
              className={cn(
                'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-control px-2 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                viewStyle === 'classic'
                  ? 'bg-accent/12 text-accent'
                  : 'text-text-muted hover:bg-surface-muted hover:text-text',
              )}
            >
              {viewStyle === 'bubble' ? (
                <MessageSquare aria-hidden="true" className="icon-stroke size-3.5" />
              ) : (
                <ScrollText aria-hidden="true" className="icon-stroke size-3.5" />
              )}
              <span className={searchExpandedInHeader ? 'hidden @md:inline' : 'hidden @sm:inline'}>
                {viewStyle === 'bubble' ? '气泡流' : '跑团流'}
              </span>
            </button>
          </ActionTooltip>

          <ActionTooltip content="导出记录">
            <button
              type="button"
              aria-label="导出记录"
              onClick={() => setExportOpen(true)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-control px-2 py-1 text-xs font-medium text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
              <Download className="icon-stroke size-3.5" />
              <span className={searchExpandedInHeader ? 'hidden @md:inline' : 'hidden @sm:inline'}>
                导出记录
              </span>
            </button>
          </ActionTooltip>
        </div>
      </div>

      {isObserver ? (
        <div className="border-b border-info/40 bg-info/10 px-4 py-1.5 text-xs text-info">
          你当前为观战（OB）身份，仅可阅读
        </div>
      ) : null}

      {spaceArchived ? (
        <div className="border-b border-warning/40 bg-warning/10 px-4 py-1.5 text-xs text-warning">
          空间已归档，当前仅供只读浏览
        </div>
      ) : null}

      {frozen ? (
        <div className="border-b border-warning/40 bg-warning/10 px-4 py-1.5 text-xs text-warning">
          当前空间绑定的规则插件版本与服务器不兼容，处于历史只读模式。
        </div>
      ) : null}

      {selectedIds.length > 0 && canInteract ? (
        <div
          role="region"
          aria-label="消息多选操作栏"
          className="flex items-center justify-between gap-2 border-b border-accent/30 bg-accent/10 px-4 py-1.5 text-xs"
        >
          <span className="font-medium text-accent">已选 {selectedIds.length} 条消息</span>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="cursor-pointer rounded-control px-2 py-0.5 text-xs text-text-muted transition-colors hover:bg-surface hover:text-text"
          >
            取消多选
          </button>
        </div>
      ) : null}

      {trimmedQuery ? (
        <div
          role="region"
          aria-label="房间搜索结果"
          className="shrink-0 border-b border-border-subtle bg-surface"
        >
          <button
            type="button"
            aria-expanded={searchExpanded}
            onClick={() => setSearchExpanded((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-1.5 text-left text-xs hover:bg-surface-muted"
          >
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-text">
              {searchExpanded ? (
                <ChevronDown className="icon-stroke size-3.5 text-text-muted" />
              ) : (
                <ChevronRight className="icon-stroke size-3.5 text-text-muted" />
              )}
              <Search className="icon-stroke size-3.5 text-accent" />
              <span className="truncate">搜索「{trimmedQuery}」</span>
            </span>
            <span className="shrink-0 text-text-muted">
              {debouncedQuery !== trimmedQuery || searchQuery.isFetching
                ? '搜索中…'
                : `共 ${searchResults.length} 条匹配`}
            </span>
          </button>

          {searchExpanded ? (
            <div className="scroll-thin max-h-48 overflow-y-auto border-t border-border-subtle px-4 py-1.5">
              {debouncedQuery !== trimmedQuery || searchQuery.isFetching ? (
                <p className="py-2 text-center text-xs text-text-muted">正在检索全房间可见消息…</p>
              ) : searchQuery.isError ? (
                <p className="py-2 text-center text-xs text-danger">搜索请求失败，请稍后重试</p>
              ) : searchResults.length === 0 ? (
                <p className="py-2 text-center text-xs text-text-muted">
                  没有匹配「{trimmedQuery}」的发言记录
                </p>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {searchResults.map((msg) => (
                    <button
                      key={msg.messageId}
                      type="button"
                      onClick={() => jumpToMessage(msg.messageId)}
                      className="flex w-full cursor-pointer flex-col gap-0.5 rounded-control px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                    >
                      <div className="flex items-center justify-between gap-2 text-2xs text-text-muted">
                        <span className="font-semibold text-text">{msg.senderSnapshot.name}</span>
                        <span>{formatSendTime(msg.createdAt)}</span>
                      </div>
                      <p className="line-clamp-2 text-xs text-text-muted">
                        {messageExcerpt(msg, mentionLabels) || '…'}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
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
          <div
            data-view-style={viewStyle}
            className={cn(
              'mx-auto flex w-full max-w-3xl flex-col px-3 py-4',
              viewStyle === 'bubble' ? 'gap-2' : 'gap-1.5',
            )}
          >
            {realtime.hasMoreHistory ? (
              <div className="text-center">
                <button
                  type="button"
                  disabled={realtime.loadingHistory}
                  onClick={() => void scroll.loadOlderPreserving()}
                  className="cursor-pointer rounded-control px-3 py-1 text-xs text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50"
                >
                  {realtime.loadingHistory ? '正在加载更早的记录…' : '加载更早消息'}
                </button>
              </div>
            ) : null}

            {loadingInitial ? <HistorySkeleton /> : null}

            {!loadingInitial &&
            realtime.messages.length === 0 &&
            realtime.pendingOperations.length === 0 ? (
              <p className="py-10 text-center text-sm text-text-muted">暂无消息</p>
            ) : null}

            {!loadingInitial ? (
              <ReadingGroups
                items={streamItems}
                viewStyle={viewStyle}
                canSend={canInteract}
                frozen={readOnly}
                highlightId={highlightId}
                freshId={scroll.freshId}
                memberNames={memberNames}
                ownerId={roomOwnerId}
                spaceUnveiledAt={spaceUnveiledAt}
                mentionLabels={mentionLabels}
                mentionMeta={mentionMeta}
                currentUserId={currentUserId}
                selectedMessageIds={selectedIdSet}
                multiSelectMode={selectedIds.length > 0}
                onReply={stageReply}
                onEdit={beginEdit}
                onRecall={(msg) => void handleRecall(msg)}
                onRestore={(msg) => void handleRestore(msg)}
                onDelete={(msg) => void handleDelete(msg)}
                onJump={jumpToMessage}
                onContextMenu={handleMessageContextMenu}
                onChangePresentation={openPresentationPicker}
                onToggleSelect={toggleSelectMessage}
                onDropReorder={handleDropReorder}
                onQuickSaveEdit={handleQuickSaveEdit}
                onRetryPending={retryOperation}
                onDismissPending={dismissOperation}
              />
            ) : null}
          </div>
        </AutoHideScrollArea>

        {scroll.newCount > 0 ? (
          <button
            type="button"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 cursor-pointer rounded-control border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-accent shadow-md transition hover:border-accent/60"
            onClick={scroll.jumpToBottom}
          >
            ↓ {scroll.newCount} 条新消息
          </button>
        ) : null}
      </div>

      {successNotice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-t border-success/30 bg-success/10 px-4 py-1.5 text-xs text-success"
        >
          <span>{successNotice}</span>
          <button
            type="button"
            className="cursor-pointer rounded-control px-1.5 py-0.5 text-text-muted hover:text-text"
            onClick={() => setSuccessNotice(null)}
          >
            关闭
          </button>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-center justify-between gap-2 border-t border-danger/30 bg-danger/10 px-4 py-1.5 text-xs text-danger">
          <span>{notice}</span>
          <button
            type="button"
            className="cursor-pointer rounded-control px-1.5 py-0.5 text-text-muted hover:text-text"
            onClick={() => setNotice(null)}
          >
            关闭
          </button>
        </div>
      ) : null}

      <Composer
        ref={composerRef}
        windowId={resolvedWindowId}
        roomId={roomId}
        currentUserName={currentUserName}
        currentUserId={currentUserId}
        roomMasks={roomMasks}
        roomMasksLoaded={!roomMasksQuery.isPending}
        roomMembers={roomMembers}
        mentionCandidates={mentionCandidates}
        canSend={joined}
        frozen={frozen}
        isObserver={isObserver}
        spaceArchived={spaceArchived}
        loading={loadingInitial}
        editing={editing}
        externalDropHandled={canDropFiles}
        onCancelEdit={() => {
          setEditing(null);
          setConflictMessageId(null);
        }}
        onSubmit={handleSubmit}
        onSaveEdit={(targetRoomId, draft, atts) => void handleSaveEdit(targetRoomId, draft, atts)}
        onOpenMaskManager={onOpenMaskManager}
        onTypingActivity={() => presenceRef.current?.notifyTyping()}
        onTypingCleared={() => presenceRef.current?.notifySubmitted()}
        presenceSlot={
          <PresenceBar
            ref={presenceRef}
            variant="inline"
            roomId={roomId}
            joined={joined}
            isObserver={isObserver}
            readOnly={readOnly}
            currentUserId={currentUserId}
            presenceMembers={presenceMembers}
            memberNames={memberNames}
            onSendPresence={sendPresence}
          />
        }
      />

      {dragOver ? (
        <div
          aria-live="polite"
          className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-card border-2 border-dashed border-accent bg-surface/85 backdrop-blur-xs"
        >
          <div className="flex items-center gap-2 rounded-overlay border border-border bg-surface px-4 py-2.5 text-sm font-medium text-accent shadow-md">
            <Upload className="icon-stroke size-4" />
            <span>松开鼠标即可上传图片或音频至当前房间</span>
          </div>
        </div>
      ) : null}

      {contextMenu ? (
        <MessageContextMenu
          state={contextMenu}
          canSend={canInteract}
          frozen={readOnly}
          mentionLabels={mentionLabels}
          selectedCount={selectedIds.length}
          isSelected={selectedIdSet.has(contextMenu.message.messageId)}
          canReorder={canReorderMessage(contextMenu.message)}
          canMoveUp={
            realtime.messages.findIndex((m) => m.messageId === contextMenu.message.messageId) > 0
          }
          canMoveDown={(() => {
            const idx = realtime.messages.findIndex(
              (m) => m.messageId === contextMenu.message.messageId,
            );
            return idx >= 0 && idx < realtime.messages.length - 1;
          })()}
          onReply={stageReply}
          onCopyText={(text) => void handleCopyMessageText(text)}
          onSaveAsClue={canSaveAsClue ? (msg) => setSaveClueTarget(msg) : undefined}
          onEdit={beginEdit}
          onChangePresentation={openPresentationPicker}
          onToggleSelect={toggleSelectMessage}
          onMoveSelectedAfter={handleMoveSelectedAfter}
          onMoveUp={handleMoveUp}
          onMoveDown={handleMoveDown}
          onRecall={(msg) => void handleRecall(msg)}
          onClose={closeContextMenu}
        />
      ) : null}

      {presentationTarget ? (
        <MessagePresentationPopover
          message={presentationTarget}
          roomMasks={roomMasks}
          isOwner={isOwner}
          saving={savingPresentation}
          onConfirm={(msg, presentation, ooc) =>
            void handleConfirmPresentation(msg, presentation, ooc)
          }
          onClose={() => setPresentationTarget(null)}
        />
      ) : null}

      {saveClueTarget && spaceId ? (
        <SaveClueFromMessageDialog
          spaceId={spaceId}
          message={saveClueTarget}
          mentionLabels={mentionLabels}
          onSaved={(savedTitle) => {
            setSaveClueTarget(null);
            setSuccessNotice(`已收藏线索「${savedTitle}」`);
          }}
          onClose={() => setSaveClueTarget(null)}
        />
      ) : null}

      {exportOpen ? (
        <LogExportDialog
          roomId={roomId}
          roomName={roomName}
          loadedMessages={realtime.messages}
          hasMoreHistory={realtime.hasMoreHistory}
          memberNames={memberNames}
          ownerId={roomOwnerId}
          spaceUnveiledAt={spaceUnveiledAt}
          mentionLabels={mentionLabels}
          mentionMeta={mentionMeta}
          onClose={() => setExportOpen(false)}
        />
      ) : null}
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-hidden="true">
      {['一', '二', '三'].map((label) => (
        <div key={label} className="flex items-start gap-3">
          <div className="size-10 shrink-0 rounded-full bg-surface-muted" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="h-3.5 w-24 rounded-control bg-surface-muted" />
            <div className="h-12 w-3/4 rounded-card bg-surface-muted/70" />
          </div>
        </div>
      ))}
    </div>
  );
}
