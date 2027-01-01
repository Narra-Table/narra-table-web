/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SHORTCUT_OVERRIDES_STORAGE_KEY,
  canScopesConflict,
  dispatchShortcutCommand,
  findShortcutConflict,
  findShortcutConflicts,
  formatShortcutKeys,
  getActiveCommandsInPriorityOrder,
  getActiveWindowInstance,
  getCommandShortcut,
  getCommandShortcuts,
  getRegisteredCommands,
  getRegisteredScopes,
  getShortcutOverrides,
  installGlobalShortcutListener,
  isApplePlatform,
  keyboardEventToShortcut,
  matchesShortcutString,
  registerShortcutCommands,
  registerShortcutLayer,
  registerShortcutScope,
  resetAllShortcuts,
  resetCommandShortcut,
  setActiveWindowInstance,
  setCommandShortcut,
  subscribeActiveCommands,
  subscribeShortcutRegistry,
  subscribeShortcuts,
  suspendGlobalShortcuts,
} from './engine';

function mockNavigatorPlatform(value: string): () => void {
  const original = Object.getOwnPropertyDescriptor(window.navigator, 'platform');
  Object.defineProperty(window.navigator, 'platform', {
    value,
    configurable: true,
  });
  return () => {
    if (original) {
      Object.defineProperty(window.navigator, 'platform', original);
    } else {
      Object.defineProperty(window.navigator, 'platform', {
        value: '',
        configurable: true,
      });
    }
  };
}

describe('layered shortcut engine (Responder Chain)', () => {
  const disposers: Array<() => void> = [];

  function track(dispose: () => void) {
    disposers.push(dispose);
    return dispose;
  }

  afterEach(() => {
    while (disposers.length > 0) {
      disposers.pop()?.();
    }
    setActiveWindowInstance(null);
    resetAllShortcuts();
    window.localStorage.clear();
    document.body.innerHTML = '';
  });

  it('dispatches in strict reverse-priority order (window > shell > global, newer > older) and bubbles on false return', () => {
    track(registerShortcutScope({ id: 'global', tier: 'global', label: '全局', order: 0 }));
    track(
      registerShortcutScope({
        id: 'shell:workspace',
        tier: 'shell',
        label: '空间工作台',
        order: 20,
        hostsWindows: true,
      }),
    );
    track(
      registerShortcutScope({ id: 'window:chat', tier: 'window', label: '聊天窗口', order: 30 }),
    );
    track(
      registerShortcutCommands([
        { id: 'global.action', label: '全局动作', scopeId: 'global', defaultShortcut: 'Alt+X' },
        {
          id: 'shell.action',
          label: '工作台动作',
          scopeId: 'shell:workspace',
          defaultShortcut: 'Alt+X',
        },
        {
          id: 'window.action',
          label: '窗口动作',
          scopeId: 'window:chat',
          defaultShortcut: 'Alt+X',
        },
      ]),
    );

    const callOrder: string[] = [];
    let allowWindowInner = true;
    let allowWindowOuter = true;
    let allowShell = true;

    track(
      registerShortcutLayer({
        scopeId: 'global',
        tier: 'global',
        handlers: {
          'global.action': () => {
            callOrder.push('global');
            return true;
          },
        },
      }),
    );
    track(
      registerShortcutLayer({
        scopeId: 'shell:workspace',
        tier: 'shell',
        handlers: {
          'shell.action': () => {
            callOrder.push('shell');
            return allowShell;
          },
        },
      }),
    );
    // Outer window layer registered first
    track(
      registerShortcutLayer({
        scopeId: 'window:chat',
        tier: 'window',
        instanceId: 'win-1',
        handlers: {
          'window.action': () => {
            callOrder.push('window-outer');
            return allowWindowOuter;
          },
        },
      }),
    );
    // Inner window layer registered second -> wins via reverse stack order
    track(
      registerShortcutLayer({
        scopeId: 'window:chat',
        tier: 'window',
        instanceId: 'win-1',
        handlers: {
          'window.action': () => {
            callOrder.push('window-inner');
            return allowWindowInner;
          },
        },
      }),
    );

    setActiveWindowInstance('win-1');
    track(installGlobalShortcutListener());

    // 1. Innermost window layer consumes event and stops bubbling
    const evt1 = new KeyboardEvent('keydown', {
      key: 'x',
      code: 'KeyX',
      altKey: true,
      cancelable: true,
    });
    window.dispatchEvent(evt1);
    expect(callOrder).toEqual(['window-inner']);
    expect(evt1.defaultPrevented).toBe(true);

    // 2. Inner window returns false -> bubbles to outer window layer
    callOrder.length = 0;
    allowWindowInner = false;
    const evt2 = new KeyboardEvent('keydown', {
      key: 'x',
      code: 'KeyX',
      altKey: true,
      cancelable: true,
    });
    window.dispatchEvent(evt2);
    expect(callOrder).toEqual(['window-inner', 'window-outer']);
    expect(evt2.defaultPrevented).toBe(true);

    // 3. Both window layers return false -> bubbles to shell layer
    callOrder.length = 0;
    allowWindowOuter = false;
    const evt3 = new KeyboardEvent('keydown', {
      key: 'x',
      code: 'KeyX',
      altKey: true,
      cancelable: true,
    });
    window.dispatchEvent(evt3);
    expect(callOrder).toEqual(['window-inner', 'window-outer', 'shell']);
    expect(evt3.defaultPrevented).toBe(true);

    // 4. Shell layer also returns false -> falls through to global layer
    callOrder.length = 0;
    allowShell = false;
    const evt4 = new KeyboardEvent('keydown', {
      key: 'x',
      code: 'KeyX',
      altKey: true,
      cancelable: true,
    });
    window.dispatchEvent(evt4);
    expect(callOrder).toEqual(['window-inner', 'window-outer', 'shell', 'global']);
    expect(evt4.defaultPrevented).toBe(true);

    // Active commands are listed in reverse-priority order: window -> shell -> global
    expect(getActiveCommandsInPriorityOrder().map((entry) => entry.command.id)).toEqual([
      'window.action',
      'shell.action',
      'global.action',
    ]);
  });

  it('strictly isolates multiple window instances so unfocused windows never fire shortcuts', () => {
    track(
      registerShortcutScope({ id: 'window:chat', tier: 'window', label: '聊天窗口', order: 30 }),
    );
    track(
      registerShortcutCommands([
        {
          id: 'chat.toggleOoc',
          label: '切换场内/场外',
          scopeId: 'window:chat',
          defaultShortcut: 'Alt+O',
        },
        {
          id: 'chat.focusSearch',
          label: '搜索消息',
          scopeId: 'window:chat',
          defaultShortcut: 'Alt+F',
        },
      ]),
    );

    const win1Ooc = vi.fn();
    const win2Ooc = vi.fn();
    const unscopedSearch = vi.fn();

    track(
      registerShortcutLayer({
        scopeId: 'window:chat',
        tier: 'window',
        instanceId: 'win-chat-1',
        handlers: { 'chat.toggleOoc': win1Ooc },
      }),
    );
    track(
      registerShortcutLayer({
        scopeId: 'window:chat',
        tier: 'window',
        instanceId: 'win-chat-2',
        handlers: { 'chat.toggleOoc': win2Ooc },
      }),
    );
    track(
      registerShortcutLayer({
        scopeId: 'window:chat',
        tier: 'window',
        handlers: { 'chat.focusSearch': unscopedSearch },
      }),
    );
    track(installGlobalShortcutListener());

    // When activeWindowInstance is null, instance-bound window layers never fire, while unscoped window layer matches
    expect(getActiveWindowInstance()).toBeNull();
    const nullEvt = new KeyboardEvent('keydown', {
      key: 'o',
      code: 'KeyO',
      altKey: true,
      cancelable: true,
    });
    window.dispatchEvent(nullEvt);
    expect(win1Ooc).not.toHaveBeenCalled();
    expect(win2Ooc).not.toHaveBeenCalled();
    expect(nullEvt.defaultPrevented).toBe(false);

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', altKey: true, cancelable: true }),
    );
    expect(unscopedSearch).toHaveBeenCalledTimes(1);

    // Focus win-chat-1 -> only win-chat-1 responds
    setActiveWindowInstance('win-chat-1');
    expect(getActiveWindowInstance()).toBe('win-chat-1');
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', altKey: true, cancelable: true }),
    );
    expect(win1Ooc).toHaveBeenCalledTimes(1);
    expect(win2Ooc).not.toHaveBeenCalled();

    // Switch focus to win-chat-2 -> immediately switches target to win-chat-2
    setActiveWindowInstance('win-chat-2');
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', altKey: true, cancelable: true }),
    );
    expect(win1Ooc).toHaveBeenCalledTimes(1);
    expect(win2Ooc).toHaveBeenCalledTimes(1);

    // Explicit instanceId dispatch targets win-chat-1 even while win-chat-2 is focused
    expect(dispatchShortcutCommand('chat.toggleOoc', { instanceId: 'win-chat-1' })).toBe(true);
    expect(win1Ooc).toHaveBeenCalledTimes(2);
    expect(win2Ooc).toHaveBeenCalledTimes(1);
    expect(dispatchShortcutCommand('chat.toggleOoc', { instanceId: 'win-missing' })).toBe(false);
  });

  it('supports dynamic plugin window registration, non-conflicting key reuse, priority focus, and clean teardown', () => {
    const registryListener = vi.fn();
    const activeListener = vi.fn();
    track(subscribeShortcutRegistry(registryListener));
    track(subscribeActiveCommands(activeListener));

    track(
      registerShortcutScope({
        id: 'shell:workspace',
        tier: 'shell',
        label: '空间工作台',
        order: 20,
        hostsWindows: true,
      }),
    );
    track(
      registerShortcutScope({ id: 'window:chat', tier: 'window', label: '聊天窗口', order: 30 }),
    );
    track(
      registerShortcutCommands([
        {
          id: 'workspace.nextWindow',
          label: '下一个窗口',
          scopeId: 'shell:workspace',
          defaultShortcut: 'Alt+]',
        },
        {
          id: 'chat.toggleOoc',
          label: '切换场内/场外',
          scopeId: 'window:chat',
          defaultShortcut: 'Alt+O',
        },
      ]),
    );

    const chatHandler = vi.fn();
    const workspaceHandler = vi.fn();
    track(
      registerShortcutLayer({
        scopeId: 'shell:workspace',
        tier: 'shell',
        handlers: { 'workspace.nextWindow': workspaceHandler },
      }),
    );
    track(
      registerShortcutLayer({
        scopeId: 'window:chat',
        tier: 'window',
        instanceId: 'win-chat',
        handlers: { 'chat.toggleOoc': chatHandler },
      }),
    );
    track(installGlobalShortcutListener());

    // Dynamically register a plugin window scope & command reusing Alt+O!
    const disposePluginScope = registerShortcutScope({
      id: 'window:plugin:demo:sheet',
      tier: 'window',
      label: '演示角色卡',
      order: 40,
    });
    const disposePluginCommands = registerShortcutCommands([
      {
        id: 'plugin.demo.quickRoll',
        label: '快捷掷骰',
        scopeId: 'window:plugin:demo:sheet',
        defaultShortcut: 'Alt+O',
      },
    ]);
    const pluginRoll = vi.fn();
    const disposePluginLayer = registerShortcutLayer({
      scopeId: 'window:plugin:demo:sheet',
      tier: 'window',
      instanceId: 'win-plugin-sheet',
      handlers: { 'plugin.demo.quickRoll': pluginRoll },
    });

    // Different window scopes do NOT conflict when reusing Alt+O
    expect(canScopesConflict('window:chat', 'window:plugin:demo:sheet')).toBe(false);
    expect(findShortcutConflict('Alt+O', 'plugin.demo.quickRoll')).toBeNull();
    expect(findShortcutConflict('Alt+O', 'chat.toggleOoc')).toBeNull();
    expect(getRegisteredScopes().some((s) => s.id === 'window:plugin:demo:sheet')).toBe(true);

    // Focusing plugin window routes Alt+O strictly to plugin handler and puts plugin commands first
    setActiveWindowInstance('win-plugin-sheet');
    expect(getActiveCommandsInPriorityOrder().map((entry) => entry.command.id)).toEqual([
      'plugin.demo.quickRoll',
      'workspace.nextWindow',
    ]);

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', altKey: true, cancelable: true }),
    );
    expect(pluginRoll).toHaveBeenCalledTimes(1);
    expect(chatHandler).not.toHaveBeenCalled();

    // Unmounting plugin window cleans up scope, commands, and active layer cleanly
    disposePluginLayer();
    disposePluginCommands();
    disposePluginScope();

    expect(getRegisteredScopes().some((s) => s.id === 'window:plugin:demo:sheet')).toBe(false);
    expect(getRegisteredCommands().some((c) => c.id === 'plugin.demo.quickRoll')).toBe(false);
    expect(getActiveCommandsInPriorityOrder().map((entry) => entry.command.id)).toEqual([
      'workspace.nextWindow',
    ]);

    const afterTeardownEvt = new KeyboardEvent('keydown', {
      key: 'o',
      code: 'KeyO',
      altKey: true,
      cancelable: true,
    });
    window.dispatchEvent(afterTeardownEvt);
    expect(pluginRoll).toHaveBeenCalledTimes(1);
    expect(afterTeardownEvt.defaultPrevented).toBe(false);
    expect(registryListener).toHaveBeenCalled();
    expect(activeListener).toHaveBeenCalled();
  });

  it('enforces scope-isolated conflict detection and allows cross-shell / cross-window key reuse', () => {
    track(registerShortcutScope({ id: 'global', tier: 'global', label: '全局', order: 0 }));
    track(registerShortcutScope({ id: 'shell:app', tier: 'shell', label: '大厅导航', order: 10 }));
    track(
      registerShortcutScope({
        id: 'shell:workspace',
        tier: 'shell',
        label: '空间工作台',
        order: 20,
        hostsWindows: true,
      }),
    );
    track(
      registerShortcutScope({ id: 'window:chat', tier: 'window', label: '聊天窗口', order: 30 }),
    );
    track(
      registerShortcutScope({ id: 'window:map', tier: 'window', label: '地图窗口', order: 31 }),
    );

    track(
      registerShortcutCommands([
        {
          id: 'global.commandPalette',
          label: '命令面板',
          scopeId: 'global',
          defaultShortcut: 'Mod+K',
        },
        { id: 'nav.spaces', label: '空间大厅', scopeId: 'shell:app', defaultShortcut: 'Alt+1' },
        {
          id: 'workspace.prevWindow',
          label: '上一个窗口',
          scopeId: 'shell:workspace',
          defaultShortcut: 'Alt+[',
        },
        {
          id: 'chat.toggleOoc',
          label: '切换场内/场外',
          scopeId: 'window:chat',
          defaultShortcut: 'Alt+O',
        },
        {
          id: 'chat.toggleAudience',
          label: '切换可见受众',
          scopeId: 'window:chat',
          defaultShortcut: 'Alt+V',
        },
        { id: 'map.ping', label: '标记位置', scopeId: 'window:map', defaultShortcut: 'Alt+O' },
      ]),
    );

    // Scope compatibility matrix
    expect(canScopesConflict('shell:app', 'shell:workspace')).toBe(false);
    expect(canScopesConflict('shell:app', 'window:chat')).toBe(false);
    expect(canScopesConflict('window:chat', 'window:map')).toBe(false);
    expect(canScopesConflict('window:chat', 'window:chat')).toBe(true);
    expect(canScopesConflict('shell:workspace', 'window:chat')).toBe(true);
    expect(canScopesConflict('global', 'shell:app')).toBe(true);
    expect(canScopesConflict('global', 'window:chat')).toBe(true);

    // Lobby Alt+1 does NOT conflict with workspace or chat window
    expect(findShortcutConflict('Alt+1', 'workspace.prevWindow')).toBeNull();
    expect(findShortcutConflict('Alt+1', 'chat.toggleOoc')).toBeNull();
    expect(setCommandShortcut('chat.toggleOoc', 'Alt+1')).toEqual({ ok: true });
    expect(getCommandShortcut('chat.toggleOoc')).toBe('Alt+1');
    expect(getCommandShortcut('nav.spaces')).toBe('Alt+1');

    // Same scope (window:chat) conflict is detected and can be replaced
    expect(findShortcutConflict('Alt+V', 'chat.toggleOoc')).toBe('chat.toggleAudience');
    expect(setCommandShortcut('chat.toggleOoc', 'Alt+V')).toEqual({
      ok: false,
      conflictId: 'chat.toggleAudience',
    });
    expect(setCommandShortcut('chat.toggleOoc', 'Alt+V', { replaceConflict: true })).toEqual({
      ok: true,
    });
    expect(getCommandShortcut('chat.toggleOoc')).toBe('Alt+V');
    expect(getCommandShortcut('chat.toggleAudience')).toBe('');

    // Workspace shell (hostsWindows: true) conflicts with window:chat
    expect(findShortcutConflict('Alt+[', 'chat.toggleOoc')).toBe('workspace.prevWindow');

    // Single reset reclaims default cleanly
    resetCommandShortcut('chat.toggleAudience');
    expect(getCommandShortcut('chat.toggleAudience')).toBe('Alt+V');
    expect(getCommandShortcut('chat.toggleOoc')).toBe('');
  });

  it('matches Mod cross-platform, punctuation/digit event.code, and formats platform keycaps', () => {
    track(registerShortcutScope({ id: 'global', tier: 'global', label: '全局' }));
    track(registerShortcutScope({ id: 'shell:app', tier: 'shell', label: '大厅' }));
    track(
      registerShortcutCommands([
        {
          id: 'global.commandPalette',
          label: '命令面板',
          scopeId: 'global',
          defaultShortcut: 'Mod+K',
        },
        { id: 'nav.spaces', label: '空间大厅', scopeId: 'shell:app', defaultShortcut: 'Alt+1' },
        { id: 'nav.prev', label: '上一项', scopeId: 'shell:app', defaultShortcut: 'Alt+[' },
        { id: 'nav.settings', label: '设置', scopeId: 'shell:app', defaultShortcut: 'Alt+,' },
      ]),
    );

    const paletteHandler = vi.fn();
    const spacesHandler = vi.fn();
    const prevHandler = vi.fn();
    const settingsHandler = vi.fn();

    track(
      registerShortcutLayer({
        scopeId: 'global',
        tier: 'global',
        handlers: { 'global.commandPalette': paletteHandler },
      }),
    );
    track(
      registerShortcutLayer({
        scopeId: 'shell:app',
        tier: 'shell',
        handlers: {
          'nav.spaces': spacesHandler,
          'nav.prev': prevHandler,
          'nav.settings': settingsHandler,
        },
      }),
    );
    track(installGlobalShortcutListener());

    // Linux/Windows: Mod -> Ctrl
    const restoreLinux = track(mockNavigatorPlatform('Linux x86_64'));
    expect(isApplePlatform()).toBe(false);
    expect(formatShortcutKeys('Mod+K')).toEqual(['Ctrl', 'K']);
    expect(formatShortcutKeys('Alt+O')).toEqual(['Alt', 'O']);

    const ctrlK = new KeyboardEvent('keydown', {
      key: 'k',
      code: 'KeyK',
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlK);
    expect(paletteHandler).toHaveBeenCalledTimes(1);
    expect(ctrlK.defaultPrevented).toBe(true);

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', metaKey: true, cancelable: true }),
    );
    expect(paletteHandler).toHaveBeenCalledTimes(1);
    restoreLinux();

    // macOS: Mod -> Meta, plus Option-modified glyphs matched via event.code
    const restoreMac = track(mockNavigatorPlatform('MacIntel'));
    expect(isApplePlatform()).toBe(true);
    expect(formatShortcutKeys('Mod+K')).toEqual(['⌘', 'K']);
    expect(formatShortcutKeys('Alt+Shift+M')).toEqual(['⌥', '⇧', 'M']);

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', metaKey: true, cancelable: true }),
    );
    expect(paletteHandler).toHaveBeenCalledTimes(2);

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: '¡', code: 'Digit1', altKey: true, cancelable: true }),
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '“',
        code: 'BracketLeft',
        altKey: true,
        cancelable: true,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: '≤', code: 'Comma', altKey: true, cancelable: true }),
    );
    expect(spacesHandler).toHaveBeenCalledTimes(1);
    expect(prevHandler).toHaveBeenCalledTimes(1);
    expect(settingsHandler).toHaveBeenCalledTimes(1);
    restoreMac();
  });

  it('persists overrides in localStorage, validates recording combos, and respects IME/modal/suspend', () => {
    const listener = vi.fn();
    track(subscribeShortcuts(listener));

    track(registerShortcutScope({ id: 'window:chat', tier: 'window', label: '聊天窗口' }));
    track(
      registerShortcutCommands([
        {
          id: 'chat.toggleOoc',
          label: '切换场内/场外',
          scopeId: 'window:chat',
          defaultShortcut: 'Alt+O',
        },
        {
          id: 'chat.modalSafe',
          label: '弹窗可用命令',
          scopeId: 'window:chat',
          defaultShortcut: 'Alt+J',
          allowInModal: true,
        },
      ]),
    );

    const oocHandler = vi.fn();
    const modalSafeHandler = vi.fn();
    track(
      registerShortcutLayer({
        scopeId: 'window:chat',
        tier: 'window',
        instanceId: 'win-1',
        handlers: {
          'chat.toggleOoc': oocHandler,
          'chat.modalSafe': modalSafeHandler,
        },
      }),
    );
    setActiveWindowInstance('win-1');
    track(installGlobalShortcutListener());

    // Persistence
    expect(setCommandShortcut('chat.toggleOoc', 'Alt+Shift+O')).toEqual({ ok: true });
    expect(getShortcutOverrides()).toEqual({ 'chat.toggleOoc': 'Alt+Shift+O' });
    expect(window.localStorage.getItem(SHORTCUT_OVERRIDES_STORAGE_KEY)).toBe(
      JSON.stringify({ 'chat.toggleOoc': 'Alt+Shift+O' }),
    );
    expect(listener).toHaveBeenCalledTimes(1);

    // keyboardEventToShortcut validation
    const restoreLinux = track(mockNavigatorPlatform('Linux x86_64'));
    expect(
      keyboardEventToShortcut(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true })),
    ).toEqual({ ok: false, reason: 'modifier_only' });
    expect(
      keyboardEventToShortcut(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA' })),
    ).toEqual({ ok: false, reason: 'require_modifier' });
    expect(
      keyboardEventToShortcut(
        new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', ctrlKey: true }),
      ),
    ).toEqual({ ok: false, reason: 'reserved' });
    expect(
      keyboardEventToShortcut(
        new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true }),
      ),
    ).toEqual({ ok: true, shortcut: 'Mod+K' });
    restoreLinux();

    // IME composition is ignored
    const imeEvt = new KeyboardEvent('keydown', {
      key: 'O',
      code: 'KeyO',
      altKey: true,
      shiftKey: true,
      isComposing: true,
      cancelable: true,
    });
    window.dispatchEvent(imeEvt);
    expect(oocHandler).not.toHaveBeenCalled();

    // Modal blocks normal commands but allows allowInModal: true
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'O',
        code: 'KeyO',
        altKey: true,
        shiftKey: true,
        cancelable: true,
      }),
    );
    expect(oocHandler).not.toHaveBeenCalled();

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', altKey: true, cancelable: true }),
    );
    expect(modalSafeHandler).toHaveBeenCalledTimes(1);
    modal.remove();

    // Ref-counted suspendGlobalShortcuts
    const resume1 = suspendGlobalShortcuts();
    const resume2 = suspendGlobalShortcuts();
    track(resume1);
    track(resume2);

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'O',
        code: 'KeyO',
        altKey: true,
        shiftKey: true,
        cancelable: true,
      }),
    );
    expect(oocHandler).not.toHaveBeenCalled();

    resume1();
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'O',
        code: 'KeyO',
        altKey: true,
        shiftKey: true,
        cancelable: true,
      }),
    );
    expect(oocHandler).not.toHaveBeenCalled();

    resume2();
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'O',
        code: 'KeyO',
        altKey: true,
        shiftKey: true,
        cancelable: true,
      }),
    );
    expect(oocHandler).toHaveBeenCalledTimes(1);

    resetAllShortcuts();
    expect(window.localStorage.getItem(SHORTCUT_OVERRIDES_STORAGE_KEY)).toBeNull();
  });

  it('intercepts matched shortcuts in capture phase and stops propagation to focused inputs', () => {
    const oocHandler = vi.fn();
    const inputListener = vi.fn();

    track(registerShortcutScope({ id: 'window:chat', tier: 'window', label: '聊天窗口' }));
    track(
      registerShortcutCommands([
        {
          id: 'chat.toggleOoc',
          label: '切换场内/场外',
          scopeId: 'window:chat',
          defaultShortcut: 'Alt+O',
        },
      ]),
    );
    track(
      registerShortcutLayer({
        scopeId: 'window:chat',
        tier: 'window',
        instanceId: 'win-1',
        handlers: { 'chat.toggleOoc': oocHandler },
      }),
    );
    setActiveWindowInstance('win-1');
    track(installGlobalShortcutListener());

    const input = document.createElement('input');
    input.addEventListener('keydown', inputListener);
    document.body.appendChild(input);

    try {
      const matchedEvent = new KeyboardEvent('keydown', {
        key: 'o',
        code: 'KeyO',
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(matchedEvent);

      expect(oocHandler).toHaveBeenCalledTimes(1);
      expect(matchedEvent.defaultPrevented).toBe(true);
      expect(inputListener).not.toHaveBeenCalled();

      // Unbound shortcut still reaches the input normally
      const unboundEvent = new KeyboardEvent('keydown', {
        key: 'q',
        code: 'KeyQ',
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      input.dispatchEvent(unboundEvent);

      expect(unboundEvent.defaultPrevented).toBe(false);
      expect(inputListener).toHaveBeenCalledTimes(1);
    } finally {
      input.removeEventListener('keydown', inputListener);
      input.remove();
    }
  });

  it('supports defaultAliases matching, deactivates aliases on override or disable, and detects alias conflicts', () => {
    track(
      registerShortcutScope({
        id: 'shell:workspace',
        tier: 'shell',
        label: '空间工作台',
        order: 20,
        hostsWindows: true,
      }),
    );
    track(
      registerShortcutScope({ id: 'window:chat', tier: 'window', label: '聊天窗口', order: 30 }),
    );
    track(
      registerShortcutCommands([
        {
          id: 'workspace.focusLeft',
          label: '聚焦左侧窗口',
          scopeId: 'shell:workspace',
          defaultShortcut: 'Alt+H',
          defaultAliases: ['Alt+ArrowLeft', 'Alt+H'],
        },
        {
          id: 'workspace.focusRight',
          label: '聚焦右侧窗口',
          scopeId: 'shell:workspace',
          defaultShortcut: 'Alt+L',
          defaultAliases: ['Alt+ArrowRight'],
        },
        {
          id: 'chat.focusSearch',
          label: '搜索房间消息',
          scopeId: 'window:chat',
          defaultShortcut: 'Mod+F',
          defaultAliases: ['Alt+/'],
        },
      ]),
    );

    const focusLeft = vi.fn();
    const focusRight = vi.fn();
    const focusSearch = vi.fn();

    track(
      registerShortcutLayer({
        scopeId: 'shell:workspace',
        tier: 'shell',
        handlers: {
          'workspace.focusLeft': focusLeft,
          'workspace.focusRight': focusRight,
        },
      }),
    );
    track(
      registerShortcutLayer({
        scopeId: 'window:chat',
        tier: 'window',
        instanceId: 'win-1',
        handlers: { 'chat.focusSearch': focusSearch },
      }),
    );
    setActiveWindowInstance('win-1');
    track(installGlobalShortcutListener());

    // Deduplicated effective shortcuts include primary + defaultAliases
    expect(getCommandShortcuts('workspace.focusLeft')).toEqual(['Alt+H', 'Alt+ArrowLeft']);
    expect(getCommandShortcuts('chat.focusSearch')).toEqual(['Mod+F', 'Alt+/']);

    // Both primary and alias trigger the handler
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'h', code: 'KeyH', altKey: true, cancelable: true }),
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        code: 'ArrowLeft',
        altKey: true,
        cancelable: true,
      }),
    );
    expect(focusLeft).toHaveBeenCalledTimes(2);

    // Conflict detection checks defaultAliases across conflicting scopes
    expect(findShortcutConflict('Alt+ArrowLeft', 'workspace.focusRight')).toBe(
      'workspace.focusLeft',
    );
    expect(findShortcutConflicts('Alt+/', 'workspace.focusRight')).toEqual(['chat.focusSearch']);
    expect(setCommandShortcut('workspace.focusRight', 'Alt+ArrowLeft')).toEqual({
      ok: false,
      conflictId: 'workspace.focusLeft',
    });

    // Overriding primary deactivates default aliases completely (no ghost trigger)
    expect(setCommandShortcut('workspace.focusLeft', 'Alt+J')).toEqual({ ok: true });
    expect(getCommandShortcuts('workspace.focusLeft')).toEqual(['Alt+J']);
    expect(findShortcutConflict('Alt+ArrowLeft', 'workspace.focusRight')).toBeNull();

    const oldAliasEvt = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      code: 'ArrowLeft',
      altKey: true,
      cancelable: true,
    });
    window.dispatchEvent(oldAliasEvt);
    expect(focusLeft).toHaveBeenCalledTimes(2);
    expect(oldAliasEvt.defaultPrevented).toBe(false);

    // Rebinding another command to the freed alias works, and resetting the original reclaims both primary & alias
    expect(setCommandShortcut('workspace.focusRight', 'Alt+ArrowLeft')).toEqual({ ok: true });
    expect(getCommandShortcuts('workspace.focusRight')).toEqual(['Alt+ArrowLeft']);
    resetCommandShortcut('workspace.focusLeft');
    expect(getCommandShortcuts('workspace.focusLeft')).toEqual(['Alt+H', 'Alt+ArrowLeft']);
    expect(getCommandShortcuts('workspace.focusRight')).toEqual([]);

    // Disabling a command ("") also deactivates all aliases
    expect(setCommandShortcut('chat.focusSearch', '')).toEqual({ ok: true });
    expect(getCommandShortcuts('chat.focusSearch')).toEqual([]);
    const disabledAliasEvt = new KeyboardEvent('keydown', {
      key: '/',
      code: 'Slash',
      altKey: true,
      cancelable: true,
    });
    window.dispatchEvent(disabledAliasEvt);
    expect(focusSearch).not.toHaveBeenCalled();
    expect(disabledAliasEvt.defaultPrevented).toBe(false);
  });

  it('accurately matches, parses, records, and formats Minus/Equal/Slash/Arrows across platforms', () => {
    const restoreMac = track(mockNavigatorPlatform('MacIntel'));
    // macOS Option-modified glyphs match stably via event.code
    expect(
      matchesShortcutString(
        new KeyboardEvent('keydown', { key: '–', code: 'Minus', altKey: true }),
        'Alt+-',
      ),
    ).toBe(true);
    expect(
      matchesShortcutString(
        new KeyboardEvent('keydown', { key: '≠', code: 'Equal', altKey: true }),
        'Alt+=',
      ),
    ).toBe(true);
    expect(
      matchesShortcutString(
        new KeyboardEvent('keydown', { key: '÷', code: 'Slash', altKey: true }),
        'Alt+/',
      ),
    ).toBe(true);
    expect(
      matchesShortcutString(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true }),
        'Alt+ArrowLeft',
      ),
    ).toBe(true);
    expect(
      matchesShortcutString(
        new KeyboardEvent('keydown', {
          key: 'ArrowRight',
          code: 'ArrowRight',
          altKey: true,
          shiftKey: true,
        }),
        'Alt+Shift+ArrowRight',
      ),
    ).toBe(true);

    expect(
      keyboardEventToShortcut(
        new KeyboardEvent('keydown', { key: '–', code: 'Minus', altKey: true }),
      ),
    ).toEqual({ ok: true, shortcut: 'Alt+-' });
    expect(
      keyboardEventToShortcut(
        new KeyboardEvent('keydown', { key: '≠', code: 'Equal', altKey: true }),
      ),
    ).toEqual({ ok: true, shortcut: 'Alt+=' });
    expect(
      keyboardEventToShortcut(
        new KeyboardEvent('keydown', { key: '÷', code: 'Slash', altKey: true }),
      ),
    ).toEqual({ ok: true, shortcut: 'Alt+/' });
    expect(
      keyboardEventToShortcut(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true }),
      ),
    ).toEqual({ ok: true, shortcut: 'Alt+ArrowLeft' });
    expect(formatShortcutKeys('Alt+ArrowLeft')).toEqual(['⌥', '←']);
    expect(formatShortcutKeys('Alt+Shift+ArrowRight')).toEqual(['⌥', '⇧', '→']);
    restoreMac();

    const restoreLinux = track(mockNavigatorPlatform('Linux x86_64'));
    expect(formatShortcutKeys('Alt+ArrowLeft')).toEqual(['Alt', '←']);
    expect(formatShortcutKeys('Alt+ArrowRight')).toEqual(['Alt', '→']);
    expect(formatShortcutKeys('Alt+-')).toEqual(['Alt', '-']);
    expect(formatShortcutKeys('Alt+=')).toEqual(['Alt', '=']);
    expect(formatShortcutKeys('Alt+/')).toEqual(['Alt', '/']);
    expect(formatShortcutKeys('Mod+F')).toEqual(['Ctrl', 'F']);
    restoreLinux();
  });
});
