import {
  getRegisteredCommand,
  getRegisteredScope,
  registerShortcutCommands,
  registerShortcutScope,
} from './engine';
import type { ShortcutCommandDescriptor, ShortcutScopeDefinition } from './types';

export const GLOBAL_SHORTCUT_SCOPE: ShortcutScopeDefinition = {
  id: 'global',
  tier: 'global',
  label: '全局',
  order: 0,
};

export const GLOBAL_SHORTCUT_COMMANDS: readonly ShortcutCommandDescriptor[] = [
  {
    id: 'global.commandPalette',
    label: '命令面板',
    scopeId: GLOBAL_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Mod+K',
    allowInModal: false,
  },
];

export function ensureGlobalShortcutsRegistered(): void {
  if (!getRegisteredScope(GLOBAL_SHORTCUT_SCOPE.id)) {
    registerShortcutScope(GLOBAL_SHORTCUT_SCOPE);
  }
  const missing = GLOBAL_SHORTCUT_COMMANDS.filter((cmd) => !getRegisteredCommand(cmd.id));
  if (missing.length > 0) {
    registerShortcutCommands(missing);
  }
}

ensureGlobalShortcutsRegistered();
