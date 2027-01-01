import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRoomMembersQueryKey,
  getRoomsQueryKey,
  getSpaceQueryKey,
  join as joinRoomApi,
  leave as leaveRoomApi,
  useMe,
  useRooms,
  useSpace,
} from '@/api';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Select, type SelectOption } from '@/components/ui/select';
import { ActionTooltip } from '@/components/ui/tooltip';
import { useAppToolbar, type AppToolbarDefinition } from '@/features/app-toolbar';
import {
  WindowManager,
  useWindowManagerStore,
  type WindowInstance,
  type WindowManagerHandle,
  type WindowWidth,
} from '@/features/window-manager';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { realtimeCoordinator } from '@/lib/realtimeClient';
import {
  setActiveWindowInstance,
  useGlobalShortcutListener,
  useShortcutLayer,
} from '@/lib/shortcuts';
import { useWindowEdgeAutoScroll } from '@/lib/useWindowBehaviorSettings';
import { useSpacePersistence } from '../hooks/useSpacePersistence';
import {
  createSpaceRuntime,
  focusOrOpenChatWindowForRoom,
  getWindowRoomId,
  openKind,
  resolveDefaultRoomId,
  resolveWindowRoomId,
  withWindowRoomId,
} from '../lib/persistence';
import { isSpaceWindowKind, type WindowKind } from '../model/window';
import {
  WORKSPACE_SHORTCUT_SCOPE,
  createWorkspaceShortcutHandlers,
  ensureWorkspaceShortcutsRegistered,
} from '../model/workspaceShortcuts';
import { MasksManagementDialog } from './dialogs/MasksManagementDialog';
import { SpaceSettingsDialog } from './dialogs/SpaceSettingsDialog';
import { SpaceTopbar } from './SpaceTopbar';
import type { ChatJumpRequest } from './windows/ChatWindow';
import type { PluginFocusCharacterRequest } from './windows/PluginWindow';

const WindowContent = lazy(() =>
  import('./windows/WindowContent').then((module) => ({ default: module.WindowContent })),
);

const EMPTY_SPACE_TOOLBAR: AppToolbarDefinition = {};

const ROOM_OVERLAY_LABELS: Partial<Record<WindowKind, string>> = {
  chat: '切换聊天房间',
  initiative: '切换先攻表房间',
  map: '切换地图房间',
  characters: '切换面具与卡房间',
  rule: '切换规则房间',
};

function formatRoomOptionLabel(room: {
  name: string;
  visibility: string;
  unreadCount: number;
  joined: boolean;
}): string {
  const tags: string[] = [];
  if (room.visibility === 'private') tags.push('私密');
  if (room.unreadCount > 0) tags.push(`${room.unreadCount} 条未读`);
  if (!room.joined) tags.push('未加入');
  return tags.length > 0 ? `${room.name} · ${tags.join(' · ')}` : room.name;
}

export function SpacePage({
  spaceId,
  initialRoomId,
  initialMessageId,
  jumpNonce,
}: {
  spaceId: string;
  initialRoomId?: string;
  initialMessageId?: string;
  jumpNonce?: number;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [runtime] = useState(() => createSpaceRuntime(spaceId, initialRoomId));
  const [busyMembershipRoomId, setBusyMembershipRoomId] = useState<string | null>(null);
  const [pendingLeaveRoom, setPendingLeaveRoom] = useState<{
    roomId: string;
    name: string;
    isPrivate: boolean;
  } | null>(null);
  const [leaveRoomError, setLeaveRoomError] = useState<string | null>(null);
  const [visibleWindowIds, setVisibleWindowIds] = useState<readonly string[]>([]);
  const [spaceSettingsOpen, setSpaceSettingsOpen] = useState(false);
  const [masksDialogOpen, setMasksDialogOpen] = useState(false);
  const [ruleFocusRequests, setRuleFocusRequests] = useState<
    Record<string, PluginFocusCharacterRequest>
  >({});
  const [chatJumpRequests, setChatJumpRequests] = useState<Record<string, ChatJumpRequest>>({});
  const focusSeqRef = useRef(0);
  const originalTitleRef = useRef<string | null>(null);
  const lastAppliedNavigationKeyRef = useRef<string | undefined>(
    initialMessageId?.trim() ? undefined : initialRoomId?.trim() || undefined,
  );

  const { manager, workspace } = runtime;
  const managerState = useWindowManagerStore(manager);
  const edgeAutoScroll = useWindowEdgeAutoScroll();
  const windowManagerRef = useRef<WindowManagerHandle>(null);
  const prevWindowWidthsRef = useRef<Map<string, WindowWidth>>(new Map());
  ensureWorkspaceShortcutsRegistered();
  useGlobalShortcutListener();

  const meQuery = useMe();
  const currentUserId = meQuery.data?.status === 200 ? meQuery.data.data.userId : '';

  const spaceQuery = useSpace(spaceId);
  const currentSpace = spaceQuery.data?.status === 200 ? spaceQuery.data.data : undefined;

  const roomsQuery = useRooms(spaceId);
  const chatRooms = useMemo(
    () => (roomsQuery.data?.status === 200 ? (roomsQuery.data.data ?? []) : []),
    [roomsQuery.data],
  );
  const roomOptions = useMemo<SelectOption[]>(
    () =>
      chatRooms.map((room) => ({
        value: room.roomId,
        label: formatRoomOptionLabel(room),
      })),
    [chatRooms],
  );
  const totalUnread = useMemo(
    () => chatRooms.reduce((sum, room) => sum + (room.unreadCount || 0), 0),
    [chatRooms],
  );

  const spaceRoomIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    spaceRoomIdsRef.current = new Set(chatRooms.map((room) => room.roomId));
  }, [chatRooms]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = realtimeCoordinator.onRoomOrderRevisionChanged((roomId) => {
      if (!spaceRoomIdsRef.current.has(roomId)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void queryClient.invalidateQueries({ queryKey: getSpaceQueryKey(spaceId) });
        void queryClient.invalidateQueries({ queryKey: getRoomsQueryKey(spaceId) });
      }, 80);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [queryClient, spaceId]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (originalTitleRef.current === null) {
      originalTitleRef.current = document.title;
    }
    return () => {
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const spaceName = currentSpace?.name?.trim();
    if (!spaceName) return;
    document.title =
      totalUnread > 0 ? `(${totalUnread}条新消息) ${spaceName} - 故桌` : `${spaceName} - 故桌`;
  }, [currentSpace?.name, totalUnread]);

  const defaultRoomId = useMemo(
    () => resolveDefaultRoomId(chatRooms, initialRoomId, currentSpace?.firstRoomId),
    [chatRooms, currentSpace?.firstRoomId, initialRoomId],
  );

  useEffect(() => {
    const normalizedRoom = initialRoomId?.trim() || undefined;
    const normalizedMessage = initialMessageId?.trim() || undefined;
    if (!normalizedRoom) return;
    const navKey = normalizedMessage
      ? `${normalizedRoom}:${normalizedMessage}:${jumpNonce ?? ''}`
      : `${normalizedRoom}::${jumpNonce ?? ''}`;
    if (navKey === lastAppliedNavigationKeyRef.current) return;
    lastAppliedNavigationKeyRef.current = navKey;
    const chatInstanceId = focusOrOpenChatWindowForRoom(workspace, normalizedRoom);
    if (normalizedMessage) {
      const requestId = ++focusSeqRef.current;
      setChatJumpRequests((prev) => ({
        ...prev,
        [chatInstanceId]: {
          roomId: normalizedRoom,
          messageId: normalizedMessage,
          requestId,
        },
      }));
    }
  }, [initialRoomId, initialMessageId, jumpNonce, workspace]);

  const focusedWindow = managerState.windows.find(
    (window) => window.instanceId === managerState.focusedWindowId,
  );
  const focusedRoomId = resolveWindowRoomId(focusedWindow, chatRooms, defaultRoomId);

  useEffect(() => {
    setActiveWindowInstance(managerState.focusedWindowId ?? null);
  }, [managerState.focusedWindowId]);

  useEffect(() => {
    return () => {
      setActiveWindowInstance(null);
    };
  }, []);

  useShortcutLayer({
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    tier: 'shell',
    handlers: createWorkspaceShortcutHandlers({
      manager,
      getWindowManagerHandle: () => windowManagerRef.current,
      prevWindowWidths: prevWindowWidthsRef.current,
      onOpenMaskManager: () => setMasksDialogOpen(true),
      onOpenSettings: () => setSpaceSettingsOpen(true),
    }),
  });

  const setWindowRoomId = useCallback(
    (instanceId: string, roomId: string) => {
      const target = workspace.getWindow(instanceId);
      if (!target) return;
      const previousRoomId = getWindowRoomId(target);
      workspace.setWindowState(instanceId, withWindowRoomId(target.state, roomId));
      if (previousRoomId !== roomId) {
        setRuleFocusRequests((prev) => {
          if (!(instanceId in prev)) return prev;
          const next = { ...prev };
          delete next[instanceId];
          return next;
        });
        setChatJumpRequests((prev) => {
          if (!(instanceId in prev)) return prev;
          const next = { ...prev };
          delete next[instanceId];
          return next;
        });
      }
    },
    [workspace],
  );

  const openRuleWindowForRoom = useCallback(
    (sourceRoomId: string | undefined, roomCharacterId?: string) => {
      const targetRoomId = sourceRoomId ?? defaultRoomId;
      const targetCharacterId =
        typeof roomCharacterId === 'string' && roomCharacterId.trim()
          ? roomCharacterId.trim()
          : undefined;

      const existing = workspace
        .listWindows()
        .find(
          (w) =>
            w.windowTypeId === 'rule' &&
            (!targetRoomId || resolveWindowRoomId(w, chatRooms, defaultRoomId) === targetRoomId),
        );

      let targetInstanceId: string;
      if (existing) {
        if (targetRoomId && getWindowRoomId(existing) !== targetRoomId) {
          workspace.setWindowState(
            existing.instanceId,
            withWindowRoomId(existing.state, targetRoomId),
          );
        }
        workspace.focusWindow(existing.instanceId);
        targetInstanceId = existing.instanceId;
      } else {
        targetInstanceId = openKind(
          workspace,
          'rule',
          targetRoomId ? { roomId: targetRoomId } : undefined,
        );
        workspace.focusWindow(targetInstanceId);
      }

      if (targetCharacterId) {
        const requestId = ++focusSeqRef.current;
        setRuleFocusRequests((prev) => ({
          ...prev,
          [targetInstanceId]: { roomCharacterId: targetCharacterId, requestId },
        }));
      }
    },
    [chatRooms, defaultRoomId, workspace],
  );

  const refreshRooms = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: getRoomsQueryKey(spaceId) });
  }, [queryClient, spaceId]);

  const handleJoinRoom = useCallback(
    async (roomId: string) => {
      unwrapApiResponse(await joinRoomApi(roomId));
      await Promise.all([
        refreshRooms(),
        queryClient.invalidateQueries({ queryKey: getRoomMembersQueryKey(roomId) }),
      ]);
      realtimeCoordinator.resubscribeRoom(roomId);
    },
    [queryClient, refreshRooms],
  );

  const handleLeaveRoom = useCallback(
    async (roomId: string) => {
      unwrapApiResponse(await leaveRoomApi(roomId));
      await Promise.all([
        refreshRooms(),
        queryClient.invalidateQueries({ queryKey: getRoomMembersQueryKey(roomId) }),
      ]);
    },
    [queryClient, refreshRooms],
  );

  useAppToolbar(EMPTY_SPACE_TOOLBAR);
  useSpacePersistence(spaceId, manager);

  function renderWindow(window: WindowInstance) {
    if (!isSpaceWindowKind(window.windowTypeId)) return null;
    const windowRoomId = resolveWindowRoomId(window, chatRooms, defaultRoomId);
    return (
      <Suspense fallback={<div className="p-4 text-sm text-text-muted">加载中…</div>}>
        <WindowContent
          windowId={window.instanceId}
          kind={window.windowTypeId}
          spaceId={spaceId}
          space={currentSpace}
          currentUserId={currentUserId}
          rooms={chatRooms}
          activeRoomId={windowRoomId}
          focusCharacter={
            window.windowTypeId === 'rule' ? ruleFocusRequests[window.instanceId] : undefined
          }
          jumpRequest={
            window.windowTypeId === 'chat' ? chatJumpRequests[window.instanceId] : undefined
          }
          onSelectRoom={(roomId) => setWindowRoomId(window.instanceId, roomId)}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onRoomsChanged={refreshRooms}
          onOpenRuleWindow={(roomCharacterId) =>
            openRuleWindowForRoom(windowRoomId, roomCharacterId)
          }
          onOpenMaskManager={() => setMasksDialogOpen(true)}
          onCloseWindow={() => workspace.closeWindow(window.instanceId)}
        />
      </Suspense>
    );
  }

  function renderWindowOverlay(window: WindowInstance) {
    if (!isSpaceWindowKind(window.windowTypeId) || !chatRooms.length) return null;
    const selectLabel = ROOM_OVERLAY_LABELS[window.windowTypeId];
    if (!selectLabel) return null;

    const windowRoomId = resolveWindowRoomId(window, chatRooms, defaultRoomId);
    const windowRoom = chatRooms.find((room) => room.roomId === windowRoomId);
    const otherUnreadCount = chatRooms.reduce(
      (sum, room) => sum + (room.roomId === windowRoomId ? 0 : room.unreadCount || 0),
      0,
    );

    return (
      <div className="flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden">
        <Select
          size="sm"
          aria-label={selectLabel}
          value={windowRoomId ?? ''}
          onValueChange={(nextRoomId) => setWindowRoomId(window.instanceId, nextRoomId)}
          options={roomOptions}
          className="h-7 w-auto min-w-0 max-w-52 flex-1 border-transparent bg-transparent px-2 py-1 hover:bg-surface-muted/70"
        />
        {window.windowTypeId === 'chat' && otherUnreadCount > 0 ? (
          <ActionTooltip content="其他房间未读" side="bottom">
            <span
              aria-label={`其他房间有 ${otherUnreadCount} 条未读`}
              className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-danger px-1.5 py-0.5 text-2xs font-semibold text-accent-text"
            >
              {otherUnreadCount > 99 ? '99+' : otherUnreadCount}
            </span>
          </ActionTooltip>
        ) : null}
        {window.windowTypeId === 'chat' && windowRoom ? (
          <button
            type="button"
            disabled={busyMembershipRoomId === windowRoom.roomId}
            onClick={() => {
              if (windowRoom.joined) {
                setLeaveRoomError(null);
                setPendingLeaveRoom({
                  roomId: windowRoom.roomId,
                  name: windowRoom.name,
                  isPrivate: windowRoom.visibility === 'private',
                });
                return;
              }
              setBusyMembershipRoomId(windowRoom.roomId);
              void handleJoinRoom(windowRoom.roomId).finally(() =>
                setBusyMembershipRoomId((current) =>
                  current === windowRoom.roomId ? null : current,
                ),
              );
            }}
            className={cn(
              'focus-ring-inset shrink-0 cursor-pointer whitespace-nowrap rounded-control px-2 py-1 text-2xs font-medium transition-colors disabled:opacity-50',
              windowRoom.joined
                ? 'text-text-muted hover:bg-surface-muted hover:text-text'
                : 'bg-accent/12 text-accent hover:bg-accent/20',
            )}
          >
            {windowRoom.joined ? '离开房间' : '加入房间'}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 overflow-hidden">
      <WindowManager
        ref={windowManagerRef}
        edgeAutoScroll={edgeAutoScroll}
        onVisibleWindowsChange={setVisibleWindowIds}
        store={manager}
        topbar={
          <SpaceTopbar
            windows={managerState.windows}
            focusedWindowId={managerState.focusedWindowId}
            visibleWindowIds={visibleWindowIds}
            onBack={() => void navigate({ to: '/' })}
            onAddWindow={(kind) => {
              const seedRoomId = focusedRoomId ?? defaultRoomId;
              openKind(workspace, kind, seedRoomId ? { roomId: seedRoomId } : undefined);
            }}
            onFocusWindow={(instanceId) => manager.actions.focus(instanceId)}
            onReorderWindow={(fromInstanceId, toInstanceId) => {
              manager.actions.reorder(fromInstanceId, toInstanceId);
              manager.actions.focus(fromInstanceId);
            }}
            onResizeWindow={(instanceId, width) => {
              manager.actions.resize(instanceId, width);
              manager.actions.focus(instanceId);
            }}
            onCloseWindow={(instanceId) => manager.actions.close(instanceId)}
            onOpenMasks={() => setMasksDialogOpen(true)}
            onOpenSpaceSettings={() => setSpaceSettingsOpen(true)}
          />
        }
        renderWindow={renderWindow}
        renderWindowOverlay={renderWindowOverlay}
      />

      {spaceSettingsOpen && currentSpace ? (
        <SpaceSettingsDialog
          space={currentSpace}
          currentUserId={currentUserId}
          activeRoomId={focusedRoomId ?? defaultRoomId}
          onClose={() => setSpaceSettingsOpen(false)}
        />
      ) : null}

      {masksDialogOpen ? (
        <MasksManagementDialog
          spaceId={spaceId}
          spaceOwnerId={currentSpace?.ownerId}
          currentUserId={currentUserId}
          rooms={chatRooms}
          initialRoomId={focusedRoomId ?? defaultRoomId}
          onClose={() => setMasksDialogOpen(false)}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingLeaveRoom)}
        onOpenChange={(open) => {
          if (!open) {
            setPendingLeaveRoom(null);
            setLeaveRoomError(null);
          }
        }}
        title={pendingLeaveRoom ? `离开房间「${pendingLeaveRoom.name}」` : '离开房间'}
        description="确认离开当前房间？"
        consequence={
          pendingLeaveRoom?.isPrivate
            ? '此房间为私密房，退出后需由守密人重新受邀才可再次进入。'
            : '离开后将停止接收该房间的新消息提醒，之后可随时重新加入。'
        }
        confirmLabel={
          pendingLeaveRoom && busyMembershipRoomId === pendingLeaveRoom.roomId
            ? '离开中…'
            : '确认离开'
        }
        variant="destructive"
        pending={Boolean(pendingLeaveRoom && busyMembershipRoomId === pendingLeaveRoom.roomId)}
        error={leaveRoomError}
        onConfirm={async () => {
          if (!pendingLeaveRoom) return;
          const targetRoomId = pendingLeaveRoom.roomId;
          setBusyMembershipRoomId(targetRoomId);
          setLeaveRoomError(null);
          try {
            await handleLeaveRoom(targetRoomId);
            setPendingLeaveRoom(null);
          } catch (err) {
            setLeaveRoomError(err instanceof ApiError ? err.message : '离开房间失败');
          } finally {
            setBusyMembershipRoomId((current) => (current === targetRoomId ? null : current));
          }
        }}
      />
    </div>
  );
}
