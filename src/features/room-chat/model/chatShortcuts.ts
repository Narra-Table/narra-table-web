import {
  getRegisteredCommand,
  getRegisteredScope,
  registerShortcutCommands,
  registerShortcutScope,
  type ShortcutCommandDescriptor,
  type ShortcutScopeDefinition,
} from '@/lib/shortcuts';

export const CHAT_SHORTCUT_SCOPE: ShortcutScopeDefinition = {
  id: 'window:chat',
  tier: 'window',
  label: '聊天窗口',
  order: 30,
};

export const CHAT_SHORTCUT_COMMANDS: readonly ShortcutCommandDescriptor[] = [
  {
    id: 'chat.focusComposer',
    label: '聚焦输入框',
    scopeId: CHAT_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+I',
  },
  {
    id: 'chat.toggleOoc',
    label: '切换场内/场外',
    scopeId: CHAT_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+O',
  },
  {
    id: 'chat.openMaskPicker',
    label: '切换房间面具',
    scopeId: CHAT_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+M',
  },
  {
    id: 'chat.toggleAudience',
    label: '切换可见受众',
    scopeId: CHAT_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Alt+V',
  },
  {
    id: 'chat.focusSearch',
    label: '搜索房间消息',
    scopeId: CHAT_SHORTCUT_SCOPE.id,
    defaultShortcut: 'Mod+F',
    defaultAliases: ['Alt+/'],
  },
];

export function ensureChatShortcutsRegistered(): void {
  if (!getRegisteredScope(CHAT_SHORTCUT_SCOPE.id)) {
    registerShortcutScope(CHAT_SHORTCUT_SCOPE);
  }
  const missing = CHAT_SHORTCUT_COMMANDS.filter((cmd) => !getRegisteredCommand(cmd.id));
  if (missing.length > 0) {
    registerShortcutCommands(missing);
  }
}

ensureChatShortcutsRegistered();
