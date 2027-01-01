import type {
  ActiveShortcutCommandEntry,
  DispatchShortcutCommandOptions,
  KeyboardEventToShortcutResult,
  SetCommandShortcutResult,
  ShortcutCommandDescriptor,
  ShortcutCommandHandler,
  ShortcutLayerRegistration,
  ShortcutLayerTier,
  ShortcutOverrides,
  ShortcutRegistrySnapshot,
  ShortcutScopeDefinition,
} from './types';

export const SHORTCUT_OVERRIDES_STORAGE_KEY = 'narratable:shortcut-overrides:v1';

interface ParsedShortcut {
  mod: boolean;
  alt: boolean;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  key: string;
}

interface ScopeRecord {
  readonly token: symbol;
  readonly scope: ShortcutScopeDefinition;
  readonly registeredOrder: number;
}

interface CommandRecord {
  readonly token: symbol;
  readonly command: ShortcutCommandDescriptor;
  readonly registeredOrder: number;
}

interface RegisteredLayer {
  readonly token: symbol;
  readonly scopeId: string;
  readonly tier: ShortcutLayerTier;
  readonly instanceId?: string;
  readonly handlers: Readonly<Record<string, ShortcutCommandHandler>>;
  readonly enabled: boolean;
  readonly order: number;
}

const CODE_TO_KEY: Readonly<Record<string, string>> = {
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backslash: '\\',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Space: 'Space',
  Tab: 'Tab',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};

const KEY_TO_CODE: Readonly<Record<string, string>> = {
  '[': 'BracketLeft',
  ']': 'BracketRight',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  ';': 'Semicolon',
  "'": 'Quote',
  '\\': 'Backslash',
  '`': 'Backquote',
  '-': 'Minus',
  '=': 'Equal',
  Enter: 'Enter',
  Space: 'Space',
  Tab: 'Tab',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};

const MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'OS',
  'AltGraph',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

const RESERVED_SHORTCUTS = new Set([
  'Mod+W',
  'Mod+T',
  'Mod+R',
  'Mod+Q',
  'Mod+N',
  'Mod+Shift+T',
  'Mod+Shift+N',
  'Mod+Shift+W',
  'Mod+Tab',
  'Alt+Tab',
  'Alt+F4',
  'Mod+C',
  'Mod+V',
  'Mod+X',
  'Mod+A',
  'Mod+Z',
  'Mod+Shift+Z',
]);

const KEY_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

// Dynamic metadata registries (zero hardcoded business commands)
const scopeRegistry = new Map<string, ScopeRecord[]>();
const commandRegistry = new Map<string, CommandRecord[]>();
let metadataRegistrationSeq = 0;

// Responder Chain layers
const layers: RegisteredLayer[] = [];
let layerRegistrationSeq = 0;
let activeWindowInstanceId: string | null = null;

// Subscriptions & snapshots
const shortcutListeners = new Set<() => void>();
const registryListeners = new Set<() => void>();
const activeCommandsListeners = new Set<() => void>();

let cachedRawStorage: string | null | undefined;
let cachedOverrides: ShortcutOverrides = Object.freeze({});
let fallbackStorage: string | null = null;

let cachedRegistrySnapshot: ShortcutRegistrySnapshot = Object.freeze({
  scopes: Object.freeze([]),
  commands: Object.freeze([]),
});
let cachedActiveCommandsSnapshot: readonly ActiveShortcutCommandEntry[] = Object.freeze([]);

// Global keydown listener & suspension state
let shortcutSuspendCount = 0;
let globalListenerRefCount = 0;
let attachedGlobalTarget: EventTarget | null = null;
let storageListenerAttached = false;

export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.platform || nav.userAgentData?.platform || navigator.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

function canonicalizeKeyToken(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  if (trimmed === ' ') return 'Space';

  const codeMapped = CODE_TO_KEY[trimmed];
  if (codeMapped) return codeMapped;

  if (/^Key([A-Za-z])$/.test(trimmed)) {
    return trimmed.slice(3).toUpperCase();
  }
  if (/^Digit([0-9])$/.test(trimmed)) {
    return trimmed.slice(5);
  }
  if (trimmed.length === 1 && /^[a-zA-Z]$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (trimmed.length === 1 && /^[0-9]$/.test(trimmed)) {
    return trimmed;
  }
  if (Object.prototype.hasOwnProperty.call(KEY_TO_CODE, trimmed)) {
    return trimmed;
  }

  const lower = trimmed.toLowerCase();
  if (lower === 'enter' || lower === 'return') return 'Enter';
  if (lower === 'space' || lower === 'spacebar') return 'Space';
  if (lower === 'tab') return 'Tab';
  if (lower === 'arrowup' || lower === 'up') return 'ArrowUp';
  if (lower === 'arrowdown' || lower === 'down') return 'ArrowDown';
  if (lower === 'arrowleft' || lower === 'left') return 'ArrowLeft';
  if (lower === 'arrowright' || lower === 'right') return 'ArrowRight';
  if (lower === 'home') return 'Home';
  if (lower === 'end') return 'End';
  if (lower === 'pageup') return 'PageUp';
  if (lower === 'pagedown') return 'PageDown';
  if (lower === 'minus') return '-';
  if (lower === 'equal') return '=';
  if (lower === 'slash') return '/';
  if (lower === 'comma') return ',';
  if (lower === 'bracketleft') return '[';
  if (lower === 'bracketright') return ']';

  const fnMatch = /^f([1-9]|1[0-2])$/i.exec(trimmed);
  if (fnMatch) {
    return `F${fnMatch[1]}`;
  }

  return trimmed;
}

function parseShortcut(shortcut: string): ParsedShortcut {
  const parts = shortcut
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  let mod = false;
  let alt = false;
  let ctrl = false;
  let meta = false;
  let shift = false;
  let key = '';

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'mod') {
      mod = true;
    } else if (lower === 'alt' || lower === 'option') {
      alt = true;
    } else if (lower === 'ctrl' || lower === 'control') {
      ctrl = true;
    } else if (lower === 'meta' || lower === 'cmd' || lower === 'command') {
      meta = true;
    } else if (lower === 'shift') {
      shift = true;
    } else {
      key = canonicalizeKeyToken(part);
    }
  }

  return { mod, alt, ctrl, meta, shift, key };
}

function serializeParsedShortcut(spec: ParsedShortcut): string {
  if (!spec.key) return '';
  const parts: string[] = [];
  if (spec.mod) parts.push('Mod');
  if (spec.ctrl) parts.push('Ctrl');
  if (spec.meta) parts.push('Meta');
  if (spec.alt) parts.push('Alt');
  if (spec.shift) parts.push('Shift');
  parts.push(spec.key);
  return parts.join('+');
}

export function normalizeShortcut(shortcut: string): string {
  const trimmed = shortcut.trim();
  if (!trimmed) return '';
  return serializeParsedShortcut(parseShortcut(trimmed));
}

function shortcutRuntimeSignature(shortcut: string): string {
  const normalized = normalizeShortcut(shortcut);
  if (!normalized) return '';
  const spec = parseShortcut(normalized);
  const apple = isApplePlatform();
  const ctrl = spec.ctrl || (spec.mod && !apple);
  const meta = spec.meta || (spec.mod && apple);
  const parts: string[] = [];
  if (ctrl) parts.push('Ctrl');
  if (meta) parts.push('Meta');
  if (spec.alt) parts.push('Alt');
  if (spec.shift) parts.push('Shift');
  parts.push(spec.key);
  return parts.join('+');
}

function expectedEventCodeForKey(key: string): string | null {
  if (key.length === 1 && /^[A-Z]$/.test(key)) {
    return `Key${key}`;
  }
  if (key.length === 1 && /^[0-9]$/.test(key)) {
    return `Digit${key}`;
  }
  if (/^F([1-9]|1[0-2])$/.test(key)) {
    return key;
  }
  return KEY_TO_CODE[key] ?? null;
}

function matchesShortcut(event: KeyboardEvent, spec: ParsedShortcut): boolean {
  if (!spec.key) return false;
  const apple = isApplePlatform();
  const expectedCtrl = spec.ctrl || (spec.mod && !apple);
  const expectedMeta = spec.meta || (spec.mod && apple);

  if (
    event.altKey !== spec.alt ||
    event.ctrlKey !== expectedCtrl ||
    event.metaKey !== expectedMeta ||
    event.shiftKey !== spec.shift
  ) {
    return false;
  }

  const expectedCode = expectedEventCodeForKey(spec.key);
  if (expectedCode && event.code) {
    if (event.code === expectedCode) return true;
    if (spec.key === 'Enter' && event.code === 'NumpadEnter') return true;
  }

  if (spec.key === 'Space') {
    return event.key === ' ' || event.key === 'Spacebar' || event.code === 'Space';
  }

  if (spec.key === 'Enter') {
    return event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter';
  }

  const targetLower = spec.key.toLowerCase();
  return event.key.toLowerCase() === targetLower || event.code.toLowerCase() === targetLower;
}

export function matchesShortcutString(event: KeyboardEvent, shortcut: string): boolean {
  const normalized = normalizeShortcut(shortcut);
  if (!normalized) return false;
  return matchesShortcut(event, parseShortcut(normalized));
}

function extractKeyFromEvent(event: KeyboardEvent): string {
  if (event.code) {
    const mapped = CODE_TO_KEY[event.code];
    if (mapped) return mapped;
    if (/^Key([A-Z])$/.test(event.code)) {
      return event.code.slice(3);
    }
    if (/^Digit([0-9])$/.test(event.code)) {
      return event.code.slice(5);
    }
    if (/^F([1-9]|1[0-2])$/.test(event.code)) {
      return event.code;
    }
  }

  if (
    !event.key ||
    event.key === 'Dead' ||
    event.key === 'Unidentified' ||
    event.key === 'Process'
  ) {
    return '';
  }

  if (event.key === ' ') return 'Space';
  if (event.key.length === 1 && /^[a-zA-Z0-9]$/.test(event.key)) {
    return event.key.toUpperCase();
  }
  if (Object.prototype.hasOwnProperty.call(KEY_TO_CODE, event.key)) {
    return event.key;
  }
  if (/^F([1-9]|1[0-2])$/i.test(event.key)) {
    return event.key.toUpperCase();
  }
  if (
    event.key === 'Enter' ||
    event.key === 'Tab' ||
    event.key === 'ArrowUp' ||
    event.key === 'ArrowDown' ||
    event.key === 'ArrowLeft' ||
    event.key === 'ArrowRight' ||
    event.key === 'Home' ||
    event.key === 'End' ||
    event.key === 'PageUp' ||
    event.key === 'PageDown'
  ) {
    return event.key;
  }

  return '';
}

export function keyboardEventToShortcut(event: KeyboardEvent): KeyboardEventToShortcutResult {
  if (MODIFIER_KEYS.has(event.key)) {
    return { ok: false, reason: 'modifier_only' };
  }

  const key = extractKeyFromEvent(event);
  if (!key) {
    return { ok: false, reason: 'modifier_only' };
  }

  const hasPrimaryModifier = event.ctrlKey || event.metaKey || event.altKey;
  if (!hasPrimaryModifier) {
    return { ok: false, reason: 'require_modifier' };
  }

  const apple = isApplePlatform();
  const spec: ParsedShortcut = {
    mod: apple ? event.metaKey : event.ctrlKey,
    ctrl: apple ? event.ctrlKey : false,
    meta: apple ? false : event.metaKey,
    alt: event.altKey,
    shift: event.shiftKey,
    key,
  };

  const shortcut = serializeParsedShortcut(spec);
  if (!shortcut) {
    return { ok: false, reason: 'modifier_only' };
  }

  if (RESERVED_SHORTCUTS.has(shortcut)) {
    return { ok: false, reason: 'reserved' };
  }

  return { ok: true, shortcut };
}

export function formatShortcutKeys(shortcut: string): string[] {
  const normalized = normalizeShortcut(shortcut);
  if (!normalized) return [];
  const spec = parseShortcut(normalized);
  const apple = isApplePlatform();
  const keys: string[] = [];

  if (apple) {
    if (spec.ctrl) keys.push('⌃');
    if (spec.alt) keys.push('⌥');
    if (spec.shift) keys.push('⇧');
    if (spec.mod || spec.meta) keys.push('⌘');
  } else {
    if (spec.mod || spec.ctrl) keys.push('Ctrl');
    if (spec.meta) keys.push('Meta');
    if (spec.alt) keys.push('Alt');
    if (spec.shift) keys.push('Shift');
  }

  keys.push(KEY_DISPLAY_LABELS[spec.key] ?? spec.key);
  return keys;
}

// ---------------------------------------------------------------------------
// Dynamic Scope & Command Registry
// ---------------------------------------------------------------------------

function buildRegistrySnapshot(): ShortcutRegistrySnapshot {
  const scopeItems: Array<{ scope: ShortcutScopeDefinition; firstOrder: number }> = [];
  for (const records of scopeRegistry.values()) {
    const latest = records[records.length - 1];
    const first = records[0];
    if (latest && first) {
      scopeItems.push({ scope: latest.scope, firstOrder: first.registeredOrder });
    }
  }
  scopeItems.sort((a, b) => {
    const orderA = a.scope.order ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.scope.order ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    return a.firstOrder - b.firstOrder;
  });

  const commandItems: Array<{ command: ShortcutCommandDescriptor; firstOrder: number }> = [];
  for (const records of commandRegistry.values()) {
    const latest = records[records.length - 1];
    const first = records[0];
    if (latest && first) {
      commandItems.push({ command: latest.command, firstOrder: first.registeredOrder });
    }
  }
  commandItems.sort((a, b) => a.firstOrder - b.firstOrder);

  return Object.freeze({
    scopes: Object.freeze(scopeItems.map((item) => item.scope)),
    commands: Object.freeze(commandItems.map((item) => item.command)),
  });
}

function refreshRegistrySnapshot(): void {
  cachedRegistrySnapshot = buildRegistrySnapshot();
  for (const listener of registryListeners) {
    listener();
  }
  refreshActiveCommandsSnapshot();
}

export function registerShortcutScope(scope: ShortcutScopeDefinition): () => void {
  const token = Symbol(`scope:${scope.id}`);
  const record: ScopeRecord = {
    token,
    scope: Object.freeze({ ...scope }),
    registeredOrder: ++metadataRegistrationSeq,
  };
  let list = scopeRegistry.get(scope.id);
  if (!list) {
    list = [];
    scopeRegistry.set(scope.id, list);
  }
  list.push(record);
  refreshRegistrySnapshot();

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const current = scopeRegistry.get(scope.id);
    if (!current) return;
    const idx = current.findIndex((item) => item.token === token);
    if (idx !== -1) {
      current.splice(idx, 1);
    }
    if (current.length === 0) {
      scopeRegistry.delete(scope.id);
    }
    refreshRegistrySnapshot();
  };
}

export function registerShortcutCommands(
  commands: readonly ShortcutCommandDescriptor[],
): () => void {
  if (commands.length === 0) return () => {};
  const token = Symbol('commands');
  const registeredIds: string[] = [];

  for (const command of commands) {
    const frozenCommand: ShortcutCommandDescriptor = Object.freeze({
      ...command,
      ...(command.defaultAliases !== undefined
        ? { defaultAliases: Object.freeze([...command.defaultAliases]) }
        : {}),
    });
    const record: CommandRecord = {
      token,
      command: frozenCommand,
      registeredOrder: ++metadataRegistrationSeq,
    };
    let list = commandRegistry.get(command.id);
    if (!list) {
      list = [];
      commandRegistry.set(command.id, list);
    }
    list.push(record);
    registeredIds.push(command.id);
  }
  refreshRegistrySnapshot();

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    for (const id of registeredIds) {
      const current = commandRegistry.get(id);
      if (!current) continue;
      const idx = current.findIndex((item) => item.token === token);
      if (idx !== -1) {
        current.splice(idx, 1);
      }
      if (current.length === 0) {
        commandRegistry.delete(id);
      }
    }
    refreshRegistrySnapshot();
  };
}

export function getRegisteredScopes(): readonly ShortcutScopeDefinition[] {
  return cachedRegistrySnapshot.scopes;
}

export function getRegisteredCommands(): readonly ShortcutCommandDescriptor[] {
  return cachedRegistrySnapshot.commands;
}

export function getRegisteredScope(scopeId: string): ShortcutScopeDefinition | undefined {
  const list = scopeRegistry.get(scopeId);
  return list && list.length > 0 ? list[list.length - 1]?.scope : undefined;
}

export function getRegisteredCommand(commandId: string): ShortcutCommandDescriptor | undefined {
  const list = commandRegistry.get(commandId);
  return list && list.length > 0 ? list[list.length - 1]?.command : undefined;
}

export function getShortcutRegistrySnapshot(): ShortcutRegistrySnapshot {
  return cachedRegistrySnapshot;
}

export function subscribeShortcutRegistry(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => {
    registryListeners.delete(listener);
  };
}

// ---------------------------------------------------------------------------
// Scope-Isolated Conflict Detection
// ---------------------------------------------------------------------------

function resolveScopeInput(
  input: string | ShortcutScopeDefinition,
): ShortcutScopeDefinition | undefined {
  if (typeof input !== 'string') return input;
  return getRegisteredScope(input);
}

export function canScopesConflict(
  scopeA: string | ShortcutScopeDefinition,
  scopeB: string | ShortcutScopeDefinition,
): boolean {
  const idA = typeof scopeA === 'string' ? scopeA : scopeA.id;
  const idB = typeof scopeB === 'string' ? scopeB : scopeB.id;
  if (idA === idB) return true;

  const defA = resolveScopeInput(scopeA);
  const defB = resolveScopeInput(scopeB);
  if (!defA || !defB) return false;

  if (defA.tier === 'global' || defB.tier === 'global') {
    return true;
  }

  // Different shells (e.g. shell:app vs shell:workspace) are mutually exclusive.
  if (defA.tier === 'shell' && defB.tier === 'shell') {
    return false;
  }

  // Different window types (e.g. window:chat vs window:map vs window:plugin:*) are mutually exclusive
  // because only a single window instance is focused at any given moment.
  if (defA.tier === 'window' && defB.tier === 'window') {
    return false;
  }

  // Shell vs Window: only conflicts if the shell simultaneously hosts windows.
  const shellScope = defA.tier === 'shell' ? defA : defB;
  return Boolean(shellScope.hostsWindows);
}

// ---------------------------------------------------------------------------
// Overrides Persistence & Conflict Resolution
// ---------------------------------------------------------------------------

function readRawOverridesStorage(): string | null {
  if (typeof window === 'undefined') return fallbackStorage;
  try {
    return window.localStorage.getItem(SHORTCUT_OVERRIDES_STORAGE_KEY);
  } catch {
    return fallbackStorage;
  }
}

function writeRawOverridesStorage(raw: string | null): void {
  fallbackStorage = raw;
  if (typeof window === 'undefined') return;
  try {
    if (raw === null) {
      window.localStorage.removeItem(SHORTCUT_OVERRIDES_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SHORTCUT_OVERRIDES_STORAGE_KEY, raw);
    }
  } catch {
    // Ignore storage quota / privacy mode failures and keep in-memory fallback.
  }
}

function parseOverridesJson(raw: string | null): ShortcutOverrides {
  if (!raw) return Object.freeze({});
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return Object.freeze({});
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== 'string') continue;
      const normalized = normalizeShortcut(value);
      const registered = getRegisteredCommand(key);
      if (registered) {
        const defaultNormalized = normalizeShortcut(registered.defaultShortcut);
        if (normalized !== defaultNormalized) {
          result[key] = normalized;
        }
      } else {
        // Keep overrides for dynamic/unloaded commands (e.g. plugin windows) intact.
        result[key] = normalized;
      }
    }
    return Object.freeze(result);
  } catch {
    return Object.freeze({});
  }
}

function notifyShortcutListeners(): void {
  for (const listener of shortcutListeners) {
    listener();
  }
}

function commitOverrides(next: Record<string, string>): void {
  const cleaned: Record<string, string> = {};
  for (const [commandId, rawValue] of Object.entries(next)) {
    if (typeof rawValue !== 'string') continue;
    const normalized = normalizeShortcut(rawValue);
    const registered = getRegisteredCommand(commandId);
    if (registered) {
      const defaultNormalized = normalizeShortcut(registered.defaultShortcut);
      if (normalized !== defaultNormalized) {
        cleaned[commandId] = normalized;
      }
    } else {
      cleaned[commandId] = normalized;
    }
  }

  const keys = Object.keys(cleaned);
  const raw = keys.length > 0 ? JSON.stringify(cleaned) : null;
  writeRawOverridesStorage(raw);
  cachedRawStorage = raw;
  cachedOverrides = Object.freeze(cleaned);
  notifyShortcutListeners();
}

export function getShortcutOverrides(): ShortcutOverrides {
  const raw = readRawOverridesStorage();
  if (raw !== cachedRawStorage) {
    cachedRawStorage = raw;
    cachedOverrides = parseOverridesJson(raw);
  }
  return cachedOverrides;
}

export function getCommandShortcut(commandId: string): string {
  const overrides = getShortcutOverrides();
  if (Object.prototype.hasOwnProperty.call(overrides, commandId)) {
    return overrides[commandId] ?? '';
  }
  return getRegisteredCommand(commandId)?.defaultShortcut ?? '';
}

export function getCommandShortcuts(commandId: string): string[] {
  const overrides = getShortcutOverrides();
  if (Object.prototype.hasOwnProperty.call(overrides, commandId)) {
    const override = overrides[commandId] ?? '';
    return override ? [override] : [];
  }
  const descriptor = getRegisteredCommand(commandId);
  if (!descriptor) return [];

  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of [descriptor.defaultShortcut, ...(descriptor.defaultAliases ?? [])]) {
    const normalized = normalizeShortcut(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

export function findShortcutConflicts(shortcut: string, targetCommandId: string): string[] {
  const targetSignature = shortcutRuntimeSignature(shortcut);
  if (!targetSignature) return [];

  const targetCommand = getRegisteredCommand(targetCommandId);
  const conflicts: string[] = [];

  for (const candidate of getRegisteredCommands()) {
    if (candidate.id === targetCommandId) continue;
    if (targetCommand && !canScopesConflict(targetCommand.scopeId, candidate.scopeId)) {
      continue;
    }
    const existingList = getCommandShortcuts(candidate.id);
    if (existingList.length === 0) continue;
    if (existingList.some((existing) => shortcutRuntimeSignature(existing) === targetSignature)) {
      conflicts.push(candidate.id);
    }
  }

  return conflicts;
}

export function findShortcutConflict(shortcut: string, targetCommandId: string): string | null {
  return findShortcutConflicts(shortcut, targetCommandId)[0] ?? null;
}

export function setCommandShortcut(
  commandId: string,
  shortcut: string,
  options?: { replaceConflict?: boolean },
): SetCommandShortcutResult {
  const normalized = normalizeShortcut(shortcut);
  const next: Record<string, string> = { ...getShortcutOverrides() };

  if (normalized) {
    const conflicts = findShortcutConflicts(normalized, commandId);
    if (conflicts.length > 0) {
      if (!options?.replaceConflict) {
        return { ok: false, conflictId: conflicts[0]! };
      }
      for (const conflictId of conflicts) {
        next[conflictId] = '';
      }
    }
  }

  const registered = getRegisteredCommand(commandId);
  const defaultNormalized = registered ? normalizeShortcut(registered.defaultShortcut) : null;
  if (defaultNormalized !== null && normalized === defaultNormalized) {
    delete next[commandId];
  } else {
    next[commandId] = normalized;
  }

  commitOverrides(next);
  return { ok: true };
}

export function resetCommandShortcut(commandId: string): void {
  const currentOverrides = getShortcutOverrides();
  const next: Record<string, string> = { ...currentOverrides };
  const registered = getRegisteredCommand(commandId);
  if (registered) {
    const defaults = [registered.defaultShortcut, ...(registered.defaultAliases ?? [])];
    for (const shortcut of defaults) {
      const conflicts = findShortcutConflicts(shortcut, commandId);
      for (const conflictId of conflicts) {
        next[conflictId] = '';
      }
    }
  }
  delete next[commandId];
  commitOverrides(next);
}

export function resetAllShortcuts(): void {
  commitOverrides({});
}

function handleStorageEvent(event: StorageEvent): void {
  if (event.key !== null && event.key !== SHORTCUT_OVERRIDES_STORAGE_KEY) return;
  cachedRawStorage = undefined;
  getShortcutOverrides();
  notifyShortcutListeners();
}

export function subscribeShortcuts(listener: () => void): () => void {
  shortcutListeners.add(listener);
  if (typeof window !== 'undefined' && !storageListenerAttached) {
    window.addEventListener('storage', handleStorageEvent);
    storageListenerAttached = true;
  }

  return () => {
    shortcutListeners.delete(listener);
    if (shortcutListeners.size === 0 && storageListenerAttached && typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorageEvent);
      storageListenerAttached = false;
    }
  };
}

// ---------------------------------------------------------------------------
// Responder Chain: Active Window Instance & Reverse-Priority Dispatch
// ---------------------------------------------------------------------------

function buildActiveLayers(windowInstanceId: string | null): RegisteredLayer[] {
  const windowLayers: RegisteredLayer[] = [];
  const shellLayers: RegisteredLayer[] = [];
  const globalLayers: RegisteredLayer[] = [];

  // Iterate in reverse registration order so newer/deeper layers always win within each tier.
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i];
    if (!layer || !layer.enabled) continue;

    if (layer.tier === 'window') {
      if (windowInstanceId !== null) {
        if (layer.instanceId === windowInstanceId) {
          windowLayers.push(layer);
        }
      } else if (layer.instanceId === undefined) {
        windowLayers.push(layer);
      }
      continue;
    }

    if (layer.tier === 'shell') {
      shellLayers.push(layer);
      continue;
    }

    globalLayers.push(layer);
  }

  return [...windowLayers, ...shellLayers, ...globalLayers];
}

function buildActiveCommandsSnapshot(): readonly ActiveShortcutCommandEntry[] {
  const activeLayers = buildActiveLayers(activeWindowInstanceId);
  const seen = new Set<string>();
  const result: ActiveShortcutCommandEntry[] = [];

  for (const layer of activeLayers) {
    for (const commandId of Object.keys(layer.handlers)) {
      if (seen.has(commandId)) continue;
      const command = getRegisteredCommand(commandId);
      if (!command) continue;
      seen.add(commandId);
      const scope =
        getRegisteredScope(command.scopeId) ??
        getRegisteredScope(layer.scopeId) ??
        Object.freeze({
          id: command.scopeId,
          tier: layer.tier,
          label: command.scopeId,
        });
      result.push(
        Object.freeze({
          command,
          scope,
          tier: layer.tier,
          ...(layer.instanceId !== undefined ? { instanceId: layer.instanceId } : {}),
        }),
      );
    }
  }

  return Object.freeze(result);
}

function areStringListsEqual(
  prev: readonly string[] | undefined,
  next: readonly string[] | undefined,
): boolean {
  const a = prev ?? [];
  const b = next ?? [];
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areActiveSnapshotsEqual(
  prev: readonly ActiveShortcutCommandEntry[],
  next: readonly ActiveShortcutCommandEntry[],
): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i]!;
    const b = next[i]!;
    if (
      a.command.id !== b.command.id ||
      a.command.label !== b.command.label ||
      a.command.scopeId !== b.command.scopeId ||
      a.command.defaultShortcut !== b.command.defaultShortcut ||
      !areStringListsEqual(a.command.defaultAliases, b.command.defaultAliases) ||
      a.scope.id !== b.scope.id ||
      a.scope.label !== b.scope.label ||
      a.tier !== b.tier ||
      a.instanceId !== b.instanceId
    ) {
      return false;
    }
  }
  return true;
}

function refreshActiveCommandsSnapshot(): void {
  const next = buildActiveCommandsSnapshot();
  if (areActiveSnapshotsEqual(cachedActiveCommandsSnapshot, next)) {
    return;
  }
  cachedActiveCommandsSnapshot = next;
  for (const listener of activeCommandsListeners) {
    listener();
  }
}

export function registerShortcutLayer(options: ShortcutLayerRegistration): () => void {
  const token = Symbol(`layer:${options.scopeId}`);
  const entry: RegisteredLayer = {
    token,
    scopeId: options.scopeId,
    tier: options.tier,
    instanceId: options.instanceId,
    handlers: options.handlers,
    enabled: options.enabled ?? true,
    order: ++layerRegistrationSeq,
  };
  layers.push(entry);
  refreshActiveCommandsSnapshot();

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const idx = layers.findIndex((item) => item.token === token);
    if (idx !== -1) {
      layers.splice(idx, 1);
      refreshActiveCommandsSnapshot();
    }
  };
}

export function setActiveWindowInstance(windowId: string | null): void {
  const normalized = windowId ?? null;
  if (activeWindowInstanceId === normalized) return;
  activeWindowInstanceId = normalized;
  refreshActiveCommandsSnapshot();
}

export function getActiveWindowInstance(): string | null {
  return activeWindowInstanceId;
}

export function getActiveCommandsInPriorityOrder(): readonly ActiveShortcutCommandEntry[] {
  return cachedActiveCommandsSnapshot;
}

export function subscribeActiveCommands(listener: () => void): () => void {
  activeCommandsListeners.add(listener);
  return () => {
    activeCommandsListeners.delete(listener);
  };
}

export function dispatchShortcutCommand(
  commandId: string,
  options?: DispatchShortcutCommandOptions,
): boolean {
  if (options?.instanceId !== undefined) {
    // Strictly target layers bound to the explicit window instance, in reverse registration order.
    for (let i = layers.length - 1; i >= 0; i -= 1) {
      const layer = layers[i];
      if (!layer || !layer.enabled) continue;
      if (layer.tier !== 'window' || layer.instanceId !== options.instanceId) continue;
      const handler = layer.handlers[commandId];
      if (!handler) continue;
      if (handler() !== false) {
        return true;
      }
    }
    return false;
  }

  const activeLayers = buildActiveLayers(activeWindowInstanceId);
  for (const layer of activeLayers) {
    const handler = layer.handlers[commandId];
    if (!handler) continue;
    if (handler() !== false) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Global Keydown Listener & Suspension
// ---------------------------------------------------------------------------

export function suspendGlobalShortcuts(): () => void {
  shortcutSuspendCount += 1;
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    shortcutSuspendCount = Math.max(0, shortcutSuspendCount - 1);
  };
}

function hasOpenModalDialog(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.querySelector(
      '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"], dialog[open]',
    ),
  );
}

function isImeComposing(event: KeyboardEvent): boolean {
  return Boolean(event.isComposing || event.keyCode === 229 || event.key === 'Process');
}

function handleGlobalKeyDown(event: Event): void {
  if (!(event instanceof KeyboardEvent)) return;
  if (event.defaultPrevented) return;
  if (shortcutSuspendCount > 0) return;
  if (isImeComposing(event)) return;

  const modalOpen = hasOpenModalDialog();
  const activeLayers = buildActiveLayers(activeWindowInstanceId);

  for (const layer of activeLayers) {
    for (const [commandId, handler] of Object.entries(layer.handlers)) {
      const descriptor = getRegisteredCommand(commandId);
      if (modalOpen && !descriptor?.allowInModal) continue;
      const shortcuts = getCommandShortcuts(commandId);
      if (shortcuts.length === 0) continue;
      if (!shortcuts.some((shortcut) => matchesShortcutString(event, shortcut))) continue;
      const result = handler();
      if (result !== false) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
  }
}

export function installGlobalShortcutListener(): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  globalListenerRefCount += 1;
  if (globalListenerRefCount === 1) {
    attachedGlobalTarget = window;
    attachedGlobalTarget.addEventListener('keydown', handleGlobalKeyDown, true);
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    globalListenerRefCount = Math.max(0, globalListenerRefCount - 1);
    if (globalListenerRefCount === 0 && attachedGlobalTarget) {
      attachedGlobalTarget.removeEventListener('keydown', handleGlobalKeyDown, true);
      attachedGlobalTarget = null;
    }
  };
}
