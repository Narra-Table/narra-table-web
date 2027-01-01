/** @vitest-environment jsdom */
import { act, cleanup, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureChatShortcutsRegistered } from '@/features/room-chat/model/chatShortcuts';
import {
  WindowManager,
  createSequentialIdFactory,
  createWindowManagerStore,
  type WindowManagerHandle,
  type WindowManagerStore,
  type WindowWidth,
} from '@/features/window-manager';
import {
  findShortcutConflicts,
  getCommandShortcuts,
  getRegisteredCommands,
  installGlobalShortcutListener,
  resetAllShortcuts,
  setActiveWindowInstance,
  useShortcutLayer,
} from '@/lib/shortcuts';
import { ensureGlobalShortcutsRegistered } from '@/lib/shortcuts/globalCommands';
import { ensureAppShortcutsRegistered } from '@/views/layouts/appShortcuts';
import {
  WORKSPACE_SHORTCUT_SCOPE,
  createWorkspaceShortcutHandlers,
  ensureWorkspaceShortcutsRegistered,
} from './workspaceShortcuts';

function WorkspaceShortcutHarness({
  manager,
  onOpenMaskManager,
  onOpenSettings,
}: {
  manager: WindowManagerStore;
  onOpenMaskManager: () => void;
  onOpenSettings: () => void;
}) {
  const windowManagerRef = useRef<WindowManagerHandle>(null);
  const prevWindowWidthsRef = useRef<Map<string, WindowWidth>>(new Map());

  ensureWorkspaceShortcutsRegistered();
  useShortcutLayer({
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    tier: 'shell',
    handlers: createWorkspaceShortcutHandlers({
      manager,
      getWindowManagerHandle: () => windowManagerRef.current,
      prevWindowWidths: prevWindowWidthsRef.current,
      onOpenMaskManager,
      onOpenSettings,
    }),
  });

  return (
    <WindowManager
      ref={windowManagerRef}
      store={manager}
      renderWindow={(window) => <div>{window.title}</div>}
    />
  );
}

describe('workspace niri-style shortcuts', () => {
  const disposers: Array<() => void> = [];

  function track(dispose: () => void) {
    disposers.push(dispose);
    return dispose;
  }

  afterEach(() => {
    cleanup();
    while (disposers.length > 0) {
      disposers.pop()?.();
    }
    setActiveWindowInstance(null);
    resetAllShortcuts();
    window.localStorage.clear();
  });

  it('has zero conflicts across all built-in scopes and default aliases', () => {
    ensureGlobalShortcutsRegistered();
    ensureAppShortcutsRegistered();
    ensureWorkspaceShortcutsRegistered();
    ensureChatShortcutsRegistered();

    for (const command of getRegisteredCommands()) {
      for (const shortcut of getCommandShortcuts(command.id)) {
        expect(findShortcutConflicts(shortcut, command.id)).toEqual([]);
      }
    }
  });

  it('supports niri focus, reorder, width cycling/stepping, fullscreen, centering, column jump, close, and dialogs', () => {
    const manager = createWindowManagerStore({ createId: createSequentialIdFactory() });
    manager.actions.open({ appId: 'app', windowTypeId: 'chat', title: 'Chat', width: 1 / 2 });
    manager.actions.open({ appId: 'app', windowTypeId: 'map', title: 'Map', width: 1 / 2 });
    manager.actions.open({ appId: 'app', windowTypeId: 'clues', title: 'Clues', width: 1 / 2 });
    manager.actions.focus('win-2');

    const onOpenMaskManager = vi.fn();
    const onOpenSettings = vi.fn();
    track(installGlobalShortcutListener());

    render(
      <WorkspaceShortcutHarness
        manager={manager}
        onOpenMaskManager={onOpenMaskManager}
        onOpenSettings={onOpenSettings}
      />,
    );

    const chatEl = screen.getByRole('article', { name: 'Chat' }).parentElement as HTMLDivElement;
    const mapEl = screen.getByRole('article', { name: 'Map' }).parentElement as HTMLDivElement;
    const cluesEl = screen.getByRole('article', { name: 'Clues' }).parentElement as HTMLDivElement;
    const strip = chatEl.parentElement as HTMLDivElement;

    const scrollTo = vi.fn(({ left }: ScrollToOptions) => {
      strip.scrollLeft = Number(left);
    });
    Object.defineProperties(strip, {
      clientWidth: { value: 1000, configurable: true },
      scrollWidth: { value: 1500, configurable: true },
      scrollLeft: { value: 0, writable: true, configurable: true },
      scrollTo: { value: scrollTo, configurable: true },
      getBoundingClientRect: {
        value: () => ({ left: 0, right: 1000, width: 1000 }),
        configurable: true,
      },
    });
    const positionMap: Record<string, HTMLElement> = {
      'win-1': chatEl,
      'win-2': mapEl,
      'win-3': cluesEl,
    };
    const syncElementRects = () => {
      const currentWindows = manager.getState().windows;
      let cursor = 0;
      for (const win of currentWindows) {
        const el = positionMap[win.instanceId];
        if (!el) continue;
        const absLeft = cursor;
        const width = Math.round(win.width * 1000);
        cursor += width;
        Object.defineProperty(el, 'getBoundingClientRect', {
          value: () => ({
            left: absLeft - strip.scrollLeft,
            right: absLeft + width - strip.scrollLeft,
            width,
          }),
          configurable: true,
        });
      }
    };
    syncElementRects();

    const press = (init: KeyboardEventInit) => {
      const evt = new KeyboardEvent('keydown', { cancelable: true, ...init });
      act(() => {
        window.dispatchEvent(evt);
      });
      syncElementRects();
      return evt;
    };

    // Focus left/right via H/L and ArrowLeft/ArrowRight aliases
    press({ key: 'h', code: 'KeyH', altKey: true });
    expect(manager.getState().focusedWindowId).toBe('win-1');

    press({ key: 'ArrowRight', code: 'ArrowRight', altKey: true });
    expect(manager.getState().focusedWindowId).toBe('win-2');

    press({ key: 'l', code: 'KeyL', altKey: true });
    expect(manager.getState().focusedWindowId).toBe('win-3');

    press({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true });
    expect(manager.getState().focusedWindowId).toBe('win-2');

    // Center current window (Alt+C)
    scrollTo.mockClear();
    press({ key: 'c', code: 'KeyC', altKey: true });
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 250, behavior: 'smooth' });
    expect(manager.getState().scrollLeft).toBe(250);

    // Move left/right via Shift+H/L and Shift+ArrowLeft/ArrowRight aliases
    press({ key: 'H', code: 'KeyH', altKey: true, shiftKey: true });
    expect(manager.getState().windows.map((w) => w.instanceId)).toEqual([
      'win-2',
      'win-1',
      'win-3',
    ]);
    expect(manager.getState().focusedWindowId).toBe('win-2');

    press({ key: 'ArrowRight', code: 'ArrowRight', altKey: true, shiftKey: true });
    expect(manager.getState().windows.map((w) => w.instanceId)).toEqual([
      'win-1',
      'win-2',
      'win-3',
    ]);

    press({ key: 'L', code: 'KeyL', altKey: true, shiftKey: true });
    expect(manager.getState().windows.map((w) => w.instanceId)).toEqual([
      'win-1',
      'win-3',
      'win-2',
    ]);

    press({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true, shiftKey: true });
    expect(manager.getState().windows.map((w) => w.instanceId)).toEqual([
      'win-1',
      'win-2',
      'win-3',
    ]);

    // Cycle width presets (Alt+R): 1/2 -> 2/3 -> 1/4 -> 1/3 -> 1/2
    press({ key: 'r', code: 'KeyR', altKey: true });
    expect(manager.getState().windows[1]?.width).toBe(2 / 3);
    press({ key: 'r', code: 'KeyR', altKey: true });
    expect(manager.getState().windows[1]?.width).toBe(1 / 4);
    press({ key: 'r', code: 'KeyR', altKey: true });
    expect(manager.getState().windows[1]?.width).toBe(1 / 3);
    press({ key: 'r', code: 'KeyR', altKey: true });
    expect(manager.getState().windows[1]?.width).toBe(1 / 2);

    // Step shrink (Alt+-) and expand (Alt+=) along WINDOW_WIDTHS
    press({ key: '-', code: 'Minus', altKey: true });
    expect(manager.getState().windows[1]?.width).toBe(1 / 3);
    press({ key: '=', code: 'Equal', altKey: true });
    expect(manager.getState().windows[1]?.width).toBe(1 / 2);
    press({ key: '=', code: 'Equal', altKey: true });
    expect(manager.getState().windows[1]?.width).toBe(2 / 3);

    // Toggle fullscreen (Alt+F) remembers previous non-fullscreen preset (2/3)
    press({ key: 'f', code: 'KeyF', altKey: true });
    expect(manager.getState().windows[1]?.width).toBe(1);
    press({ key: 'f', code: 'KeyF', altKey: true });
    expect(manager.getState().windows[1]?.width).toBe(2 / 3);

    // Direct column jump Alt+1..5 (missing slot returns false without preventing default)
    press({ key: '1', code: 'Digit1', altKey: true });
    expect(manager.getState().focusedWindowId).toBe('win-1');
    press({ key: '3', code: 'Digit3', altKey: true });
    expect(manager.getState().focusedWindowId).toBe('win-3');

    const missingColEvt = press({ key: '5', code: 'Digit5', altKey: true });
    expect(missingColEvt.defaultPrevented).toBe(false);
    expect(manager.getState().focusedWindowId).toBe('win-3');

    // Close focused window (Alt+Q)
    press({ key: 'q', code: 'KeyQ', altKey: true });
    expect(manager.getState().windows.map((w) => w.instanceId)).toEqual(['win-1', 'win-2']);
    expect(manager.getState().focusedWindowId).toBe('win-2');

    // Dialog shortcuts
    press({ key: 'M', code: 'KeyM', altKey: true, shiftKey: true });
    expect(onOpenMaskManager).toHaveBeenCalledTimes(1);
    press({ key: ',', code: 'Comma', altKey: true });
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});
