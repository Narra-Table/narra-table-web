import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTO_BRACKET_OOC_STORAGE_KEY,
  getAutoBracketOoc,
  getWindowEdgeAutoScroll,
  saveAutoBracketOoc,
  saveWindowEdgeAutoScroll,
  subscribeAutoBracketOoc,
  WINDOW_EDGE_AUTO_SCROLL_STORAGE_KEY,
} from './windowBehaviorSettings';

describe('window behavior settings', () => {
  const values = new Map<string, string>();

  beforeEach(() => {
    values.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps edge auto-scroll disabled by default', () => {
    expect(getWindowEdgeAutoScroll()).toBe(false);
  });

  it('persists the edge auto-scroll preference', () => {
    saveWindowEdgeAutoScroll(true);

    expect(values.get(WINDOW_EDGE_AUTO_SCROLL_STORAGE_KEY)).toBe('true');
    expect(getWindowEdgeAutoScroll()).toBe(true);
  });

  it('enables auto bracket OOC by default and persists changes with listener notification', () => {
    expect(getAutoBracketOoc()).toBe(true);

    const listeners = new Map<string, Set<EventListener>>();
    vi.stubGlobal('window', {
      addEventListener: (type: string, cb: EventListener) => {
        let set = listeners.get(type);
        if (!set) {
          set = new Set();
          listeners.set(type, set);
        }
        set.add(cb);
      },
      removeEventListener: (type: string, cb: EventListener) => {
        listeners.get(type)?.delete(cb);
      },
    });

    const onChange = vi.fn();
    const unsubscribe = subscribeAutoBracketOoc(onChange);

    saveAutoBracketOoc(false);
    expect(values.get(AUTO_BRACKET_OOC_STORAGE_KEY)).toBe('false');
    expect(getAutoBracketOoc()).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);

    saveAutoBracketOoc(true);
    expect(values.get(AUTO_BRACKET_OOC_STORAGE_KEY)).toBe('true');
    expect(getAutoBracketOoc()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(2);

    unsubscribe();
  });
});
