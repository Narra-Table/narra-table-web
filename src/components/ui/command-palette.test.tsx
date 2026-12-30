/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHAT_SHORTCUT_SCOPE,
  ensureChatShortcutsRegistered,
} from '@/features/room-chat/model/chatShortcuts';
import {
  WORKSPACE_SHORTCUT_SCOPE,
  ensureWorkspaceShortcutsRegistered,
} from '@/features/space/model/workspaceShortcuts';
import {
  installGlobalShortcutListener,
  registerShortcutLayer,
  resetAllShortcuts,
  setActiveWindowInstance,
} from '@/lib/shortcuts';
import { APP_SHORTCUT_SCOPE, ensureAppShortcutsRegistered } from '@/views/layouts/appShortcuts';
import { CommandPalette } from './command-palette';

describe('CommandPalette', () => {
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

  it('opens with Mod+K, lists active workspace/window commands in reverse priority order, and excludes unmounted lobby commands', () => {
    ensureAppShortcutsRegistered();
    ensureWorkspaceShortcutsRegistered();
    ensureChatShortcutsRegistered();

    const focusRight = vi.fn();
    const toggleOoc = vi.fn();
    track(
      registerShortcutLayer({
        scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
        tier: 'shell',
        handlers: { 'workspace.focusRight': focusRight },
      }),
    );
    track(
      registerShortcutLayer({
        scopeId: CHAT_SHORTCUT_SCOPE.id,
        tier: 'window',
        instanceId: 'win-chat-1',
        handlers: { 'chat.toggleOoc': toggleOoc },
      }),
    );
    setActiveWindowInstance('win-chat-1');
    track(installGlobalShortcutListener());

    render(<CommandPalette />);
    expect(screen.queryByRole('dialog', { name: '命令面板' })).toBeNull();

    // Open with Ctrl+K
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: '命令面板' })).toBeDefined();

    // Focused chat window commands appear first, followed by workspace shell; lobby navigation is absent
    const groups = screen.getAllByRole('group');
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual([
      '聊天窗口',
      '空间工作台',
    ]);
    expect(screen.queryByText('大厅导航')).toBeNull();
    expect(screen.queryByRole('option', { name: /空间大厅/ })).toBeNull();
    // Self command should not be listed
    expect(screen.queryByRole('option', { name: /命令面板/ })).toBeNull();

    // Alias keycaps are rendered side-by-side and searchable by alias token
    const focusRightOption = screen.getByRole('option', { name: /聚焦右侧窗口/ });
    expect(focusRightOption.textContent).toContain('L');
    expect(focusRightOption.textContent).toContain('/');
    expect(focusRightOption.textContent).toContain('→');

    const input = screen.getByRole('combobox', { name: '搜索命令' });
    fireEvent.change(input, { target: { value: 'ArrowRight' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: /聚焦右侧窗口/ })).toBeDefined();

    // Toggle closed with Ctrl+K
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
    expect(screen.queryByRole('dialog', { name: '命令面板' })).toBeNull();

    // Reopen and close with Escape
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: '命令面板' })).toBeDefined();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '命令面板' })).toBeNull();
  });

  it('shows only lobby navigation commands when lobby shell is mounted, filters by label/shortcut, and executes with keyboard', () => {
    ensureAppShortcutsRegistered();
    ensureChatShortcutsRegistered();

    const goSpaces = vi.fn();
    const goSettings = vi.fn();
    track(
      registerShortcutLayer({
        scopeId: APP_SHORTCUT_SCOPE.id,
        tier: 'shell',
        handlers: {
          'nav.spaces': goSpaces,
          'nav.settings': goSettings,
        },
      }),
    );
    track(installGlobalShortcutListener());

    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });

    const groups = screen.getAllByRole('group');
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual(['大厅导航']);

    const input = screen.getByRole('combobox', { name: '搜索命令' });

    // Navigate down to second item (设置) and press Enter
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: /设置/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(goSettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: '命令面板' })).toBeNull();

    // Filter by shortcut
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
    const searchInput = screen.getByRole('combobox', { name: '搜索命令' });
    fireEvent.change(searchInput, { target: { value: 'Alt+1' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: /空间大厅/ })).toBeDefined();

    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(goSpaces).toHaveBeenCalledTimes(1);

    // Filter with no match shows empty message
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
    const emptyInput = screen.getByRole('combobox', { name: '搜索命令' });
    fireEvent.change(emptyInput, { target: { value: '不存在的指令' } });
    expect(screen.getByText('无匹配命令')).toBeDefined();
  });

  it('does not open when another modal dialog is already open', () => {
    ensureAppShortcutsRegistered();
    track(
      registerShortcutLayer({
        scopeId: APP_SHORTCUT_SCOPE.id,
        tier: 'shell',
        handlers: { 'nav.spaces': vi.fn() },
      }),
    );
    track(installGlobalShortcutListener());

    const otherModal = document.createElement('div');
    otherModal.setAttribute('role', 'dialog');
    otherModal.setAttribute('aria-modal', 'true');
    document.body.appendChild(otherModal);

    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
    expect(screen.queryByRole('dialog', { name: '命令面板' })).toBeNull();
  });
});
