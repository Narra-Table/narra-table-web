import { describe, expect, it, vi } from 'vitest';
import { createSequentialIdFactory, createWindowManagerStore } from './store';

describe('window manager store', () => {
  it('opens, focuses, updates and closes windows', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    const chat = store.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat' });
    const map = store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map' });

    expect(store.getState().focusedWindowId).toBe(map);
    store.actions.focus(chat);
    store.actions.resize(chat, 0.9);
    store.actions.setScrollLeft(320.5);
    store.actions.setWindowState(chat, { roomId: 'room-1' });
    expect(store.getState().windows[0]?.width).toBe(1);
    expect(store.getState().windows[0]?.state).toEqual({ roomId: 'room-1' });
    expect(store.getState().scrollLeft).toBe(320.5);

    store.actions.close(chat);
    expect(store.getState().windows.map((window) => window.instanceId)).toEqual([map]);
    expect(store.getState().focusedWindowId).toBe(map);
  });

  it('reorders windows while preserving focused window and window state', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    const chat = store.actions.open({
      appId: 'app',
      windowTypeId: 'chat',
      title: 'Chat',
      width: 1 / 3,
      state: { roomId: 'r-1' },
    });
    const map = store.actions.open({
      appId: 'app',
      windowTypeId: 'map',
      title: 'Map',
      width: 2 / 3,
      state: { zoom: 1.5 },
    });
    const clues = store.actions.open({
      appId: 'app',
      windowTypeId: 'clues',
      title: 'Clues',
      width: 1 / 2,
    });
    store.actions.focus(map);

    const listener = vi.fn();
    store.subscribe(listener);

    store.actions.reorder(chat, clues);
    expect(store.getState().windows.map((window) => window.instanceId)).toEqual([map, clues, chat]);
    expect(store.getState().focusedWindowId).toBe(map);
    expect(store.getState().windows[2]).toMatchObject({
      instanceId: chat,
      width: 1 / 3,
      state: { roomId: 'r-1' },
    });
    expect(listener).toHaveBeenCalledTimes(1);

    store.actions.reorder(chat, map);
    expect(store.getState().windows.map((window) => window.instanceId)).toEqual([chat, map, clues]);
    expect(store.getState().focusedWindowId).toBe(map);
    expect(listener).toHaveBeenCalledTimes(2);

    // Identical or missing IDs should be a no-op without notifying listeners.
    store.actions.reorder(map, map);
    store.actions.reorder('missing-id', chat);
    store.actions.reorder(chat, 'missing-id');
    expect(store.getState().windows.map((window) => window.instanceId)).toEqual([chat, map, clues]);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('restores snapshots without reusing an existing id', () => {
    const store = createWindowManagerStore({ createId: createSequentialIdFactory() });
    store.restore({
      version: 2,
      windows: [
        {
          instanceId: 'win-1',
          appId: 'app',
          windowTypeId: 'chat',
          title: 'Chat',
          width: 0.5,
        },
      ],
      focusedWindowId: 'win-1',
    });
    const next = store.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map' });
    expect(next).toBe('win-2');
  });
});
