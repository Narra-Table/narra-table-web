import {
  getRegisteredCommand,
  getRegisteredScope,
  registerShortcutCommands,
  registerShortcutScope,
  type ShortcutCommandDescriptor,
  type ShortcutScopeDefinition,
} from '@/lib/shortcuts';

export const APP_SHORTCUT_SCOPE: ShortcutScopeDefinition = {
  id: 'shell:app',
  tier: 'shell',
  label: '大厅导航',
  order: 10,
};

export const APP_SHORTCUT_COMMANDS: readonly ShortcutCommandDescriptor[] = [
  {
    id: 'nav.spaces',
    label: '空间大厅',
    scopeId: APP_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+1',
  },
  {
    id: 'nav.characters',
    label: '面具与角色卡',
    scopeId: APP_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+2',
  },
  {
    id: 'nav.settings',
    label: '设置',
    scopeId: APP_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+3',
  },
];

export function ensureAppShortcutsRegistered(): void {
  if (!getRegisteredScope(APP_SHORTCUT_SCOPE.id)) {
    registerShortcutScope(APP_SHORTCUT_SCOPE);
  }
  const missing = APP_SHORTCUT_COMMANDS.filter((cmd) => !getRegisteredCommand(cmd.id));
  if (missing.length > 0) {
    registerShortcutCommands(missing);
  }
}

ensureAppShortcutsRegistered();
