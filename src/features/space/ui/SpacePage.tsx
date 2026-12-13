import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  getRoomMembersQueryKey,
  getRoomsQueryKey,
  join as joinRoomApi,
  leave as leaveRoomApi,
  useRooms,
  useSpace,
} from '@/api';
import { useAppToolbar, type AppToolbarDefinition } from '@/features/app-toolbar';
import { roomDraftStore, useRoomComposeDraft } from '@/features/room-chat';
import {
  WindowManager,
  useWindowManagerStore,
  type WindowInstance,
} from '@/features/window-manager';
import { unwrapApiResponse } from '@/lib/apiClient';
import { cn } from '@/lib/classNames';
import { realtimeCoordinator } from '@/lib/realtimeClient';
import { useWindowEdgeAutoScroll } from '@/lib/useWindowBehaviorSettings';
import { useSpacePersistence } from '../hooks/useSpacePersistence';
import { createSpaceRuntime, openKind } from '../lib/persistence';
import { isSpaceWindowKind, type WindowKind } from '../model/window';
import { SpaceTopbar } from './SpaceTopbar';

const WindowContent = lazy(() =>
  import('./windows/WindowContent').then((module) => ({ default: module.WindowContent })),
);

const WINDOW_SEARCH: Partial<Record<WindowKind, { label: string; placeholder: string }>> = {
  characters: { label: '搜索房间角色', placeholder: '搜索房间角色' },
  members: { label: '搜索成员', placeholder: '搜索空间或房间成员' },
};

export function SpacePage({ spaceId }: { spaceId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [runtime] = useState(() => createSpaceRuntime(spaceId));
  const [activeRoomId, setActiveRoomId] = useState<string>();
  const [queries, setQueries] = useState<Partial<Record<WindowKind, string>>>({});
  const [busyMembership, setBusyMembership] = useState(false);
  const [visibleWindowIds, setVisibleWindowIds] = useState<readonly string[]>([]);
  const activeRoomDraft = useRoomComposeDraft(activeRoomId);

  const { manager, workspace } = runtime;
  const managerState = useWindowManagerStore(manager);
  const edgeAutoScroll = useWindowEdgeAutoScroll();

  const spaceQuery = useSpace(spaceId);
  const currentSpace = spaceQuery.data?.status === 200 ? spaceQuery.data.data : undefined;

  const roomsQuery = useRooms(spaceId);
  const chatRooms = useMemo(
    () => (roomsQuery.data?.status === 200 ? (roomsQuery.data.data ?? []) : []),
    [roomsQuery.data],
  );

  const focusedWindow = managerState.windows.find(
    (window) => window.instanceId === managerState.focusedWindowId,
  );
  const focusedKind =
    focusedWindow && isSpaceWindowKind(focusedWindow.windowTypeId)
      ? focusedWindow.windowTypeId
      : undefined;

  const openOrFocusWindow = useCallback(
    (kind: WindowKind) => {
      const existing = workspace.listWindows().find((w) => w.windowTypeId === kind);
      if (existing) {
        workspace.focusWindow(existing.instanceId);
        return;
      }
      openKind(workspace, kind);
    },
    [workspace],
  );

  const setFocusedQuery = useCallback(
    (query: string) => {
      if (!focusedKind) return;
      setQueries((current) => ({ ...current, [focusedKind]: query }));
    },
    [focusedKind],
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

  const activeRoom = chatRooms.find((room) => room.roomId === activeRoomId);
  const activeRoomName = activeRoom?.name;

  const toolbar = useMemo<AppToolbarDefinition>(() => {
    const search = focusedKind ? WINDOW_SEARCH[focusedKind] : undefined;
    const boundRoomId = activeRoom?.roomId;
    const boundJoined = Boolean(activeRoom?.joined);
    const boundFrozen = Boolean(currentSpace?.frozen);
    const quickDraftValue = boundRoomId ? activeRoomDraft.quickText : '';

    const content: AppToolbarDefinition['content'] =
      focusedKind === 'chat'
        ? {
            kind: 'chat-switcher',
            message: {
              scopeKey: boundRoomId ?? 'no-room',
              label: '聊天输入',
              placeholder:
                activeRoom && !activeRoom.joined ? '请先加入当前房间' : '快捷输入消息（回车发送）',
              value: quickDraftValue,
              onChange: (next) => {
                if (!boundRoomId) return;
                roomDraftStore.setQuickText(boundRoomId, next);
              },
              onSubmit: () => {
                if (!boundRoomId || !boundJoined || boundFrozen) return;
                const trimmed = roomDraftStore.getDraft(boundRoomId).quickText.trim();
                if (!trimmed) return;
                realtimeCoordinator.submitMessage({
                  roomId: boundRoomId,
                  presentation: { kind: 'account' },
                  blocks: [{ type: 'paragraph', children: [{ type: 'text', text: trimmed }] }],
                  audience: { kind: 'room' },
                });
                roomDraftStore.setQuickText(boundRoomId, '');
              },
            },
            search: {
              label: '搜索聊天记录',
              placeholder: `搜索${activeRoomName ? `「${activeRoomName}」` : '当前房间'}聊天记录`,
              value: queries.chat ?? '',
              onChange: setFocusedQuery,
            },
          }
        : focusedKind && search
          ? {
              kind: 'search',
              label: search.label,
              placeholder: search.placeholder,
              value: queries[focusedKind] ?? '',
              onChange: setFocusedQuery,
            }
          : undefined;

    return { placement: 'docked', content };
  }, [
    activeRoom,
    activeRoomDraft.quickText,
    activeRoomName,
    currentSpace?.frozen,
    focusedKind,
    queries,
    setFocusedQuery,
  ]);

  useEffect(() => {
    if (!chatRooms.length) {
      setActiveRoomId(undefined);
      return;
    }
    if (!chatRooms.some((room) => room.roomId === activeRoomId)) {
      const firstJoined = chatRooms.find((room) => room.joined);
      const defaultFirst = currentSpace?.firstRoomId
        ? chatRooms.find((room) => room.roomId === currentSpace.firstRoomId)
        : undefined;
      setActiveRoomId((firstJoined ?? defaultFirst ?? chatRooms[0])?.roomId);
    }
  }, [activeRoomId, chatRooms, currentSpace?.firstRoomId]);

  useAppToolbar(toolbar);
  useSpacePersistence(spaceId, manager);

  function renderWindow(window: WindowInstance) {
    if (!isSpaceWindowKind(window.windowTypeId)) return null;
    return (
      <Suspense fallback={<div className="p-4 text-sm text-text-muted">加载中…</div>}>
        <WindowContent
          kind={window.windowTypeId}
          spaceId={spaceId}
          space={currentSpace}
          rooms={chatRooms}
          activeRoomId={activeRoomId}
          query={queries[window.windowTypeId] ?? ''}
          onSelectRoom={setActiveRoomId}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onRoomsChanged={refreshRooms}
          onOpenRuleWindow={() => openOrFocusWindow('rule')}
          onCloseWindow={() => workspace.closeWindow(window.instanceId)}
        />
      </Suspense>
    );
  }

  function renderWindowOverlay(window: WindowInstance) {
    if (window.windowTypeId !== 'chat' || !chatRooms.length) return null;
    return (
      <div className="flex items-center gap-1.5">
        <select
          aria-label="切换聊天房间"
          value={activeRoomId}
          className="min-w-0 max-w-44 border border-border-subtle bg-surface px-2 py-0.5 text-xs text-text outline-none"
          onChange={(event) => setActiveRoomId(event.target.value)}
        >
          {chatRooms.map((room) => (
            <option key={room.roomId} value={room.roomId}>
              {room.name}
              {room.joined ? '' : '（未加入）'}
            </option>
          ))}
        </select>
        {activeRoom ? (
          <button
            type="button"
            disabled={busyMembership}
            onClick={() => {
              setBusyMembership(true);
              const op = activeRoom.joined
                ? handleLeaveRoom(activeRoom.roomId)
                : handleJoinRoom(activeRoom.roomId);
              void op.finally(() => setBusyMembership(false));
            }}
            className="cursor-pointer border border-border-subtle px-2 py-0.5 text-2xs text-text-muted hover:bg-surface-muted hover:text-text disabled:opacity-50"
          >
            {activeRoom.joined ? '离开房间' : '加入房间'}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className={cn('h-full min-h-0 overflow-hidden', toolbar.content && 'pb-13')}>
      <WindowManager
        edgeAutoScroll={edgeAutoScroll}
        onVisibleWindowsChange={setVisibleWindowIds}
        store={manager}
        topbar={
          <SpaceTopbar
            windows={managerState.windows}
            focusedWindowId={managerState.focusedWindowId}
            visibleWindowIds={visibleWindowIds}
            onBack={() => void navigate({ to: '/' })}
            onAddWindow={(kind) => openKind(workspace, kind)}
            onFocusWindow={(instanceId) => manager.actions.focus(instanceId)}
          />
        }
        renderWindow={renderWindow}
        renderWindowOverlay={renderWindowOverlay}
      />
    </div>
  );
}
