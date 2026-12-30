/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAT_SHORTCUT_SCOPE } from '@/features/room-chat/model/chatShortcuts';
import {
  getCommandShortcut,
  getCommandShortcuts,
  installGlobalShortcutListener,
  registerShortcutLayer,
  resetAllShortcuts,
  setActiveWindowInstance,
} from '@/lib/shortcuts';
import { ShortcutSettings } from './ShortcutSettings';

describe('ShortcutSettings', () => {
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
    document.body.innerHTML = '';
  });

  it('displays all registered scopes, records custom shortcuts while suspending global listeners, and supports single reset', () => {
    const oocHandler = vi.fn();
    track(
      registerShortcutLayer({
        scopeId: CHAT_SHORTCUT_SCOPE.id,
        tier: 'window',
        instanceId: 'win-1',
        handlers: { 'chat.toggleOoc': oocHandler },
      }),
    );
    setActiveWindowInstance('win-1');
    track(installGlobalShortcutListener());

    render(<ShortcutSettings />);

    expect(screen.getByRole('heading', { name: '快捷键' })).toBeDefined();
    expect(screen.getByText('全局')).toBeDefined();
    expect(screen.getByText('大厅导航')).toBeDefined();
    expect(screen.getByText('空间工作台')).toBeDefined();
    expect(screen.getByText('聊天窗口')).toBeDefined();

    const resetAllButton = screen.getByRole('button', { name: '恢复默认' }) as HTMLButtonElement;
    expect(resetAllButton.disabled).toBe(true);

    const oocButton = screen.getByRole('button', { name: '切换场内/场外快捷键' });
    fireEvent.click(oocButton);
    expect(oocButton.textContent).toContain('请按键…');

    // Pressing bare letter shows modifier error and stays in recording mode
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK' });
    expect(screen.getByRole('alert').textContent).toBe('需搭配修饰键');
    expect(oocButton.textContent).toContain('请按键…');

    // Pressing browser-reserved shortcut shows reserved warning
    fireEvent.keyDown(window, { key: 'w', code: 'KeyW', ctrlKey: true });
    expect(screen.getByRole('alert').textContent).toBe('系统保留键位');

    // Global shortcut must NOT have triggered during recording
    fireEvent.keyDown(window, { key: 'o', code: 'KeyO', altKey: true, shiftKey: true });
    expect(oocHandler).not.toHaveBeenCalled();
    expect(getCommandShortcut('chat.toggleOoc')).toBe('Alt+Shift+O');
    expect(resetAllButton.disabled).toBe(false);

    // Single reset restores default
    const singleReset = screen.getByRole('button', { name: '恢复切换场内/场外默认快捷键' });
    fireEvent.click(singleReset);
    expect(getCommandShortcut('chat.toggleOoc')).toBe('Alt+O');
    expect(resetAllButton.disabled).toBe(true);
  });

  it('allows mutually exclusive scopes (lobby vs chat/workspace) to share a key, while detecting conflicting scopes', () => {
    render(<ShortcutSettings />);

    // Default niri alias keycaps render side-by-side separated by '/'
    const focusLeftButton = screen.getByRole('button', { name: '聚焦左侧窗口快捷键' });
    expect(focusLeftButton.textContent).toContain('H');
    expect(focusLeftButton.textContent).toContain('/');
    expect(focusLeftButton.textContent).toContain('←');

    // Alt+O belongs to window:chat, which is mutually exclusive with shell:app (大厅导航)
    const spacesButton = screen.getByRole('button', { name: '空间大厅快捷键' });
    fireEvent.click(spacesButton);
    fireEvent.keyDown(window, { key: 'o', code: 'KeyO', altKey: true });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(getCommandShortcut('nav.spaces')).toBe('Alt+O');
    expect(getCommandShortcut('chat.toggleOoc')).toBe('Alt+O');

    // Alt+1 belongs to shell:workspace (hostsWindows: true), so window:chat reports conflict
    const oocButton = screen.getByRole('button', { name: '切换场内/场外快捷键' });
    fireEvent.click(oocButton);
    fireEvent.keyDown(window, { key: '1', code: 'Digit1', altKey: true });
    expect(screen.getByRole('alert').textContent).toBe('与「聚焦第 1 窗口」冲突');

    // Alt+V belongs to window:chat (切换可见受众) -> same scope reports conflict
    fireEvent.click(oocButton);
    fireEvent.keyDown(window, { key: 'v', code: 'KeyV', altKey: true });

    expect(screen.getByRole('alert').textContent).toBe('与「切换可见受众」冲突');
    expect(getCommandShortcut('chat.toggleOoc')).toBe('Alt+O');
    expect(getCommandShortcut('chat.toggleAudience')).toBe('Alt+V');

    // Clicking replace transfers shortcut and unbinds the conflicted command
    fireEvent.click(screen.getByRole('button', { name: '替换' }));
    expect(getCommandShortcut('chat.toggleOoc')).toBe('Alt+V');
    expect(getCommandShortcut('chat.toggleAudience')).toBe('');
    expect(screen.getByRole('button', { name: '切换可见受众快捷键' }).textContent).toContain(
      '未绑定',
    );
  });

  it('clears a shortcut (and its default aliases) on Backspace/Delete and resets all via ConfirmDialog', () => {
    render(<ShortcutSettings />);

    const searchButton = screen.getByRole('button', { name: '搜索房间消息快捷键' });
    expect(searchButton.textContent).toContain('/');
    fireEvent.click(searchButton);
    fireEvent.keyDown(window, { key: 'Backspace' });

    expect(getCommandShortcut('chat.focusSearch')).toBe('');
    expect(getCommandShortcuts('chat.focusSearch')).toEqual([]);
    expect(searchButton.textContent).toContain('未绑定');

    // Click 恢复默认 -> ConfirmDialog opens
    fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));
    expect(screen.getByRole('dialog', { name: '恢复默认快捷键' })).toBeDefined();

    // Confirm inside dialog
    const confirmButtons = screen.getAllByRole('button', { name: '恢复默认' });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    expect(getCommandShortcut('chat.focusSearch')).toBe('Mod+F');
    expect(getCommandShortcuts('chat.focusSearch')).toEqual(['Mod+F', 'Alt+/']);
    expect(screen.queryByRole('dialog', { name: '恢复默认快捷键' })).toBeNull();
    expect((screen.getByRole('button', { name: '恢复默认' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
