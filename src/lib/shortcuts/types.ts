export type ShortcutLayerTier = 'global' | 'shell' | 'window';

export interface ShortcutScopeDefinition {
  readonly id: string;
  readonly tier: ShortcutLayerTier;
  readonly label: string;
  readonly order?: number;
  /**
   * Only meaningful for `tier === 'shell'`: indicates that this shell hosts
   * `window`-tier instances simultaneously (e.g. workspace hosting panes),
   * so conflicts are checked between this shell and `window` scopes.
   * Shells without windows (e.g. lobby) are mutually exclusive with `window` scopes.
   */
  readonly hostsWindows?: boolean;
}

export interface ShortcutCommandDescriptor {
  readonly id: string;
  readonly label: string;
  readonly scopeId: string;
  readonly defaultShortcut: string;
  readonly defaultAliases?: readonly string[];
  readonly allowInModal?: boolean;
}

export type ShortcutCommandHandler = () => void | boolean;

export interface ShortcutLayerRegistration {
  readonly scopeId: string;
  readonly tier: ShortcutLayerTier;
  readonly instanceId?: string;
  readonly handlers: Readonly<Record<string, ShortcutCommandHandler>>;
  readonly enabled?: boolean;
}

export interface DispatchShortcutCommandOptions {
  readonly instanceId?: string;
}

export type ShortcutOverrides = Readonly<Record<string, string>>;

export type ShortcutParseFailureReason = 'modifier_only' | 'require_modifier' | 'reserved';

export type KeyboardEventToShortcutResult =
  | { readonly ok: true; readonly shortcut: string }
  | { readonly ok: false; readonly reason: ShortcutParseFailureReason };

export type SetCommandShortcutResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly conflictId: string };

export interface ShortcutRegistrySnapshot {
  readonly scopes: readonly ShortcutScopeDefinition[];
  readonly commands: readonly ShortcutCommandDescriptor[];
}

export interface ActiveShortcutCommandEntry {
  readonly command: ShortcutCommandDescriptor;
  readonly scope: ShortcutScopeDefinition;
  readonly tier: ShortcutLayerTier;
  readonly instanceId?: string;
}
