import type { Room } from '@/api/model';
import { createWindowManagerStore, type WindowManagerStore } from '@/features/window-manager';
import type { WorkspacePort } from '../application/workspace';
import { createWindowManagerWorkspace } from '../infrastructure/window-manager-workspace';
import { isSpaceWindowKind, WINDOW_INFO, type WindowKind } from '../model/window';

const SNAPSHOT_PREFIX = 'narratable.space.snapshot';

export interface SpaceWindowState {
  roomId?: string;
}

export interface SpaceRuntime {
  manager: WindowManagerStore;
  workspace: WorkspacePort;
}

function snapshotKey(spaceId: string): string {
  return `${SNAPSHOT_PREFIX}.${spaceId}`;
}

export function getWindowRoomId(window: { state?: unknown } | undefined): string | undefined {
  if (!window?.state || typeof window.state !== 'object' || Array.isArray(window.state)) {
    return undefined;
  }
  const candidate = (window.state as { roomId?: unknown }).roomId;
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined;
}

export function withWindowRoomId(state: unknown, roomId: string): SpaceWindowState {
  const base =
    state && typeof state === 'object' && !Array.isArray(state)
      ? (state as Record<string, unknown>)
      : {};
  return { ...base, roomId };
}

export function resolveDefaultRoomId(
  rooms: readonly (Pick<Room, 'roomId' | 'joined'> & Partial<Pick<Room, 'visibility'>>)[],
  initialRoomId?: string,
  firstRoomId?: string,
): string | undefined {
  if (!rooms.length) return undefined;
  if (initialRoomId && rooms.some((room) => room.roomId === initialRoomId)) {
    return initialRoomId;
  }
  if (firstRoomId && rooms.some((room) => room.roomId === firstRoomId && room.joined)) {
    return firstRoomId;
  }
  const firstJoinedPublic = rooms.find((room) => room.joined && room.visibility !== 'private');
  if (firstJoinedPublic) return firstJoinedPublic.roomId;
  const firstJoined = rooms.find((room) => room.joined);
  if (firstJoined) return firstJoined.roomId;
  if (firstRoomId && rooms.some((room) => room.roomId === firstRoomId)) {
    return firstRoomId;
  }
  return rooms[0]?.roomId;
}

export function resolveWindowRoomId(
  window: { state?: unknown } | undefined,
  rooms: readonly Pick<Room, 'roomId'>[],
  defaultRoomId?: string,
): string | undefined {
  const stored = getWindowRoomId(window);
  if (stored && rooms.some((room) => room.roomId === stored)) {
    return stored;
  }
  return defaultRoomId;
}

export function readSpaceSnapshot(spaceId: string): unknown {
  try {
    const raw = localStorage.getItem(snapshotKey(spaceId));
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function writeSpaceSnapshot(spaceId: string, store: WindowManagerStore): void {
  try {
    localStorage.setItem(snapshotKey(spaceId), store.stringify(0));
  } catch {
    // The space continues in memory when storage is unavailable.
  }
}

export function openKind(workspace: WorkspacePort, kind: WindowKind, state?: unknown): string {
  const info = WINDOW_INFO[kind];
  return workspace.openWindow({
    windowTypeId: kind,
    title: info.title,
    width: info.width,
    ...(state === undefined ? {} : { state }),
  });
}

export function focusOrOpenChatWindowForRoom(workspace: WorkspacePort, roomId: string): string {
  const focused = workspace.getFocusedWindow();
  const target =
    focused && focused.windowTypeId === 'chat'
      ? focused
      : workspace.listWindows().find((window) => window.windowTypeId === 'chat');

  if (target) {
    workspace.setWindowState(target.instanceId, withWindowRoomId(target.state, roomId));
    workspace.focusWindow(target.instanceId);
    return target.instanceId;
  }

  const chatId = openKind(workspace, 'chat', { roomId });
  workspace.focusWindow(chatId);
  return chatId;
}

function seedDefaultLayout(workspace: WorkspacePort, initialRoomId?: string): void {
  const initialState: SpaceWindowState | undefined = initialRoomId
    ? { roomId: initialRoomId }
    : undefined;
  const chatId = openKind(workspace, 'chat', initialState);
  openKind(workspace, 'characters', initialState);
  openKind(workspace, 'members', initialState);
  workspace.focusWindow(chatId);
}

export function createSpaceRuntime(spaceId: string, initialRoomId?: string): SpaceRuntime {
  const manager = createWindowManagerStore();
  const workspace = createWindowManagerWorkspace(manager);
  const normalizedInitialRoomId = initialRoomId?.trim() || undefined;
  const snapshot = readSpaceSnapshot(spaceId);
  if (
    snapshot &&
    manager.restore(snapshot, {
      isWindowTypeAvailable: (window) =>
        window.appId === 'narratable' && isSpaceWindowKind(window.windowTypeId),
    })
  ) {
    if (normalizedInitialRoomId) {
      focusOrOpenChatWindowForRoom(workspace, normalizedInitialRoomId);
    }
    return { manager, workspace };
  }

  seedDefaultLayout(workspace, normalizedInitialRoomId);
  return { manager, workspace };
}
