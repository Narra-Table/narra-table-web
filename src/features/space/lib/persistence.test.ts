import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSpaceRuntime,
  getWindowRoomId,
  openKind,
  resolveDefaultRoomId,
  resolveWindowRoomId,
  withWindowRoomId,
  writeSpaceSnapshot,
} from './persistence';

let values: Map<string, string>;

beforeEach(() => {
  values = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, String(value)),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('space persistence', () => {
  it('restores the minimal window layout and per-window room bindings', () => {
    const runtime = createSpaceRuntime('space-a');
    const chatWin = runtime.workspace.listWindows().find((w) => w.windowTypeId === 'chat')!;
    runtime.workspace.setWindowState(chatWin.instanceId, withWindowRoomId(chatWin.state, 'room-2'));
    openKind(runtime.workspace, 'rule', { roomId: 'room-3' });
    runtime.manager.actions.setScrollLeft(360);
    writeSpaceSnapshot('space-a', runtime.manager);

    const restored = createSpaceRuntime('space-a');
    expect(restored.workspace.listWindows().map((window) => window.windowTypeId)).toEqual([
      'chat',
      'characters',
      'members',
      'rule',
    ]);
    expect(restored.manager.getState().scrollLeft).toBe(360);
    expect(getWindowRoomId(restored.workspace.listWindows()[0])).toBe('room-2');
    expect(getWindowRoomId(restored.workspace.listWindows()[3])).toBe('room-3');
  });

  it('rebuilds defaults when a snapshot is incompatible', () => {
    values.set('narratable.space.snapshot.space-a', JSON.stringify({ version: 1 }));
    const runtime = createSpaceRuntime('space-a');
    expect(runtime.workspace.listWindows().map((window) => window.windowTypeId)).toEqual([
      'chat',
      'characters',
      'members',
    ]);
  });

  it('targets the first/focused chat window to initialRoomId on deep link restore', () => {
    const initial = createSpaceRuntime('space-a');
    const [chatA, charsWin] = initial.workspace.listWindows();
    initial.workspace.setWindowState(chatA!.instanceId, { roomId: 'room-1' });
    initial.workspace.setWindowState(charsWin!.instanceId, { roomId: 'room-2' });
    const chatBId = openKind(initial.workspace, 'chat', { roomId: 'room-2' });
    initial.workspace.focusWindow(chatBId);
    writeSpaceSnapshot('space-a', initial.manager);

    const restored = createSpaceRuntime('space-a', 'room-9');
    const focused = restored.workspace.getFocusedWindow();
    expect(focused?.instanceId).toBe(chatBId);
    expect(getWindowRoomId(focused)).toBe('room-9');
    // Other windows retain their independent room bindings
    const restoredChatA = restored.workspace.getWindow(chatA!.instanceId);
    const restoredChars = restored.workspace.getWindow(charsWin!.instanceId);
    expect(getWindowRoomId(restoredChatA)).toBe('room-1');
    expect(getWindowRoomId(restoredChars)).toBe('room-2');
  });

  it('resolves default room prioritizing initialRoomId > joined firstRoomId > joined public > joined any > firstRoomId > first room', () => {
    const rooms = [
      { roomId: 'r-1', joined: false, visibility: 'space' as const },
      { roomId: 'r-2', joined: false, visibility: 'space' as const },
      { roomId: 'r-3', joined: true, visibility: 'space' as const },
    ];
    expect(resolveDefaultRoomId(rooms, 'r-2', 'r-1')).toBe('r-2');
    expect(resolveDefaultRoomId(rooms, 'r-missing', 'r-2')).toBe('r-3');
    expect(
      resolveDefaultRoomId(
        [
          { roomId: 'r-1', joined: false, visibility: 'space' },
          { roomId: 'r-2', joined: false, visibility: 'space' },
        ],
        undefined,
        'r-2',
      ),
    ).toBe('r-2');
    expect(
      resolveDefaultRoomId(
        [
          { roomId: 'r-1', joined: false, visibility: 'space' },
          { roomId: 'r-2', joined: false, visibility: 'space' },
        ],
        undefined,
        'r-missing',
      ),
    ).toBe('r-1');

    // Private room placed before main public firstRoomId still resolves to firstRoomId
    const withLeadingPrivate = [
      { roomId: 'r-secret', joined: true, visibility: 'private' as const },
      { roomId: 'r-other-public', joined: true, visibility: 'space' as const },
      { roomId: 'r-main', joined: true, visibility: 'space' as const },
    ];
    expect(resolveDefaultRoomId(withLeadingPrivate, undefined, 'r-main')).toBe('r-main');
    // When firstRoomId is not joined, prefer first joined public room over leading private room
    expect(
      resolveDefaultRoomId(
        [
          { roomId: 'r-secret', joined: true, visibility: 'private' },
          { roomId: 'r-main', joined: false, visibility: 'space' },
          { roomId: 'r-public', joined: true, visibility: 'space' },
        ],
        undefined,
        'r-main',
      ),
    ).toBe('r-public');
    // When only private rooms are joined, fall back to the joined private room
    expect(
      resolveDefaultRoomId(
        [
          { roomId: 'r-secret', joined: true, visibility: 'private' },
          { roomId: 'r-main', joined: false, visibility: 'space' },
        ],
        undefined,
        'r-main',
      ),
    ).toBe('r-secret');

    expect(resolveWindowRoomId({ state: { roomId: 'r-2' } }, rooms, 'r-3')).toBe('r-2');
    expect(resolveWindowRoomId({ state: { roomId: 'r-deleted' } }, rooms, 'r-3')).toBe('r-3');
  });
});
