import {
  WINDOW_WIDTHS,
  snapWindowWidth,
  type WindowManagerHandle,
  type WindowManagerStore,
  type WindowWidth,
} from '@/features/window-manager';
import {
  getRegisteredCommand,
  getRegisteredScope,
  registerShortcutCommands,
  registerShortcutScope,
  type ShortcutCommandDescriptor,
  type ShortcutCommandHandler,
  type ShortcutScopeDefinition,
} from '@/lib/shortcuts';

export const WORKSPACE_SHORTCUT_SCOPE: ShortcutScopeDefinition = {
  id: 'shell:workspace',
  tier: 'shell',
  label: '空间工作台',
  order: 20,
  hostsWindows: true,
};

export const WORKSPACE_CYCLE_WIDTHS: readonly WindowWidth[] = [1 / 3, 1 / 2, 2 / 3, 1 / 4];

export const WORKSPACE_SHORTCUT_COMMANDS: readonly ShortcutCommandDescriptor[] = [
  {
    id: 'workspace.focusLeft',
    label: '聚焦左侧窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+H',
    defaultAliases: ['Alt+ArrowLeft'],
  },
  {
    id: 'workspace.focusRight',
    label: '聚焦右侧窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+L',
    defaultAliases: ['Alt+ArrowRight'],
  },
  {
    id: 'workspace.moveLeft',
    label: '向左移动窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+Shift+H',
    defaultAliases: ['Alt+Shift+ArrowLeft'],
  },
  {
    id: 'workspace.moveRight',
    label: '向右移动窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+Shift+L',
    defaultAliases: ['Alt+Shift+ArrowRight'],
  },
  {
    id: 'workspace.cycleWidth',
    label: '轮换预设宽度',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+R',
  },
  {
    id: 'workspace.shrinkWidth',
    label: '缩窄窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+-',
  },
  {
    id: 'workspace.expandWidth',
    label: '加宽窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+=',
  },
  {
    id: 'workspace.toggleFullscreen',
    label: '切换窗口全宽',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+F',
  },
  {
    id: 'workspace.centerWindow',
    label: '居中当前窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+C',
  },
  {
    id: 'workspace.closeWindow',
    label: '关闭当前窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+Q',
  },
  {
    id: 'workspace.focusColumn1',
    label: '聚焦第 1 窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+1',
  },
  {
    id: 'workspace.focusColumn2',
    label: '聚焦第 2 窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+2',
  },
  {
    id: 'workspace.focusColumn3',
    label: '聚焦第 3 窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+3',
  },
  {
    id: 'workspace.focusColumn4',
    label: '聚焦第 4 窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+4',
  },
  {
    id: 'workspace.focusColumn5',
    label: '聚焦第 5 窗口',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+5',
  },
  {
    id: 'workspace.openMaskManager',
    label: '管理空间面具',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+Shift+M',
  },
  {
    id: 'workspace.openSettings',
    label: '打开空间设置',
    scopeId: WORKSPACE_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+,',
  },
];

export interface WorkspaceShortcutHandlerDeps {
  manager: WindowManagerStore;
  getWindowManagerHandle: () => WindowManagerHandle | null;
  prevWindowWidths: Map<string, WindowWidth>;
  onOpenMaskManager: () => void;
  onOpenSettings: () => void;
}

export function createWorkspaceShortcutHandlers({
  manager,
  getWindowManagerHandle,
  prevWindowWidths,
  onOpenMaskManager,
  onOpenSettings,
}: WorkspaceShortcutHandlerDeps): Record<string, ShortcutCommandHandler> {
  const focusAndReveal = (instanceId: string) => {
    const alreadyFocused = manager.getState().focusedWindowId === instanceId;
    manager.actions.focus(instanceId);
    if (alreadyFocused) {
      getWindowManagerHandle()?.scrollWindowIntoView(instanceId);
    }
  };

  const focusColumn = (index: number): boolean => {
    const snapshot = manager.getState();
    const target = snapshot.windows[index];
    if (!target) return false;
    focusAndReveal(target.instanceId);
    return true;
  };

  const moveFocusedBy = (delta: -1 | 1): boolean => {
    const snapshot = manager.getState();
    if (snapshot.windows.length < 2 || !snapshot.focusedWindowId) return false;
    const currentIndex = snapshot.windows.findIndex(
      (w) => w.instanceId === snapshot.focusedWindowId,
    );
    if (currentIndex < 0) return false;
    const targetIndex = currentIndex + delta;
    const current = snapshot.windows[currentIndex];
    const neighbor = snapshot.windows[targetIndex];
    if (!current || !neighbor) return false;
    manager.actions.reorder(current.instanceId, neighbor.instanceId);
    manager.actions.focus(current.instanceId);
    return true;
  };

  return {
    'workspace.focusLeft': () => {
      const snapshot = manager.getState();
      if (snapshot.windows.length === 0) return false;
      const currentIndex = snapshot.windows.findIndex(
        (w) => w.instanceId === snapshot.focusedWindowId,
      );
      const targetIndex =
        currentIndex === -1 ? snapshot.windows.length - 1 : Math.max(0, currentIndex - 1);
      const target = snapshot.windows[targetIndex];
      if (!target) return false;
      focusAndReveal(target.instanceId);
      return true;
    },
    'workspace.focusRight': () => {
      const snapshot = manager.getState();
      if (snapshot.windows.length === 0) return false;
      const currentIndex = snapshot.windows.findIndex(
        (w) => w.instanceId === snapshot.focusedWindowId,
      );
      const targetIndex =
        currentIndex === -1 ? 0 : Math.min(snapshot.windows.length - 1, currentIndex + 1);
      const target = snapshot.windows[targetIndex];
      if (!target) return false;
      focusAndReveal(target.instanceId);
      return true;
    },
    'workspace.moveLeft': () => moveFocusedBy(-1),
    'workspace.moveRight': () => moveFocusedBy(1),
    'workspace.cycleWidth': () => {
      const snapshot = manager.getState();
      const target = snapshot.windows.find((w) => w.instanceId === snapshot.focusedWindowId);
      if (!target) return false;
      const current = snapWindowWidth(target.width);
      const currentIndex = WORKSPACE_CYCLE_WIDTHS.indexOf(current);
      const nextWidth =
        currentIndex === -1
          ? WORKSPACE_CYCLE_WIDTHS[0]!
          : WORKSPACE_CYCLE_WIDTHS[(currentIndex + 1) % WORKSPACE_CYCLE_WIDTHS.length]!;
      manager.actions.resize(target.instanceId, nextWidth);
      return true;
    },
    'workspace.shrinkWidth': () => {
      const snapshot = manager.getState();
      const target = snapshot.windows.find((w) => w.instanceId === snapshot.focusedWindowId);
      if (!target) return false;
      const current = snapWindowWidth(target.width);
      const currentIndex = WINDOW_WIDTHS.indexOf(current);
      if (currentIndex > 0) {
        manager.actions.resize(target.instanceId, WINDOW_WIDTHS[currentIndex - 1]!);
      }
      return true;
    },
    'workspace.expandWidth': () => {
      const snapshot = manager.getState();
      const target = snapshot.windows.find((w) => w.instanceId === snapshot.focusedWindowId);
      if (!target) return false;
      const current = snapWindowWidth(target.width);
      const currentIndex = WINDOW_WIDTHS.indexOf(current);
      if (currentIndex >= 0 && currentIndex < WINDOW_WIDTHS.length - 1) {
        const nextWidth = WINDOW_WIDTHS[currentIndex + 1]!;
        if (nextWidth >= 1 && current < 1) {
          prevWindowWidths.set(target.instanceId, current);
        }
        manager.actions.resize(target.instanceId, nextWidth);
      }
      return true;
    },
    'workspace.toggleFullscreen': () => {
      const snapshot = manager.getState();
      const target = snapshot.windows.find((w) => w.instanceId === snapshot.focusedWindowId);
      if (!target) return false;
      if (target.width >= 1) {
        const prevWidth = prevWindowWidths.get(target.instanceId);
        manager.actions.resize(target.instanceId, prevWidth && prevWidth < 1 ? prevWidth : 1 / 2);
      } else {
        prevWindowWidths.set(target.instanceId, snapWindowWidth(target.width));
        manager.actions.resize(target.instanceId, 1);
      }
      return true;
    },
    'workspace.centerWindow': () => {
      const snapshot = manager.getState();
      const target = snapshot.windows.find((w) => w.instanceId === snapshot.focusedWindowId);
      if (!target) return false;
      getWindowManagerHandle()?.centerWindow(target.instanceId);
      return true;
    },
    'workspace.closeWindow': () => {
      const snapshot = manager.getState();
      const target = snapshot.windows.find((w) => w.instanceId === snapshot.focusedWindowId);
      if (!target) return false;
      prevWindowWidths.delete(target.instanceId);
      manager.actions.close(target.instanceId);
      return true;
    },
    'workspace.focusColumn1': () => focusColumn(0),
    'workspace.focusColumn2': () => focusColumn(1),
    'workspace.focusColumn3': () => focusColumn(2),
    'workspace.focusColumn4': () => focusColumn(3),
    'workspace.focusColumn5': () => focusColumn(4),
    'workspace.openMaskManager': () => {
      onOpenMaskManager();
      return true;
    },
    'workspace.openSettings': () => {
      onOpenSettings();
      return true;
    },
  };
}

export function ensureWorkspaceShortcutsRegistered(): void {
  if (!getRegisteredScope(WORKSPACE_SHORTCUT_SCOPE.id)) {
    registerShortcutScope(WORKSPACE_SHORTCUT_SCOPE);
  }
  const missing = WORKSPACE_SHORTCUT_COMMANDS.filter((cmd) => !getRegisteredCommand(cmd.id));
  if (missing.length > 0) {
    registerShortcutCommands(missing);
  }
}

ensureWorkspaceShortcutsRegistered();
