import { Search } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { cn } from '@/lib/classNames';
import {
  dispatchShortcutCommand,
  formatShortcutKeys,
  getCommandShortcuts,
  matchesShortcutString,
  useActiveShortcutCommands,
  useShortcutLayer,
  useShortcutOverrides,
} from '@/lib/shortcuts';
import {
  GLOBAL_SHORTCUT_SCOPE,
  ensureGlobalShortcutsRegistered,
} from '@/lib/shortcuts/globalCommands';
import { Dialog } from './dialog';

interface PaletteItem {
  id: string;
  label: string;
  scopeId: string;
  scopeLabel: string;
  shortcuts: string[];
  keyGroups: string[][];
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingCommandRef = useRef<string | null>(null);

  ensureGlobalShortcutsRegistered();
  const activeCommands = useActiveShortcutCommands();
  const overrides = useShortcutOverrides();

  useShortcutLayer({
    scopeId: GLOBAL_SHORTCUT_SCOPE.id,
    tier: 'global',
    handlers: {
      'global.commandPalette': () => {
        setOpen(true);
        return true;
      },
    },
  });

  // Execute selected command after Dialog unmounts so focus restoration never steals focus.
  useEffect(() => {
    if (open) return;
    const pending = pendingCommandRef.current;
    if (!pending) return;
    pendingCommandRef.current = null;
    dispatchShortcutCommand(pending);
  }, [open]);

  // Allow toggling closed via the current commandPalette shortcut while open.
  useEffect(() => {
    if (!open) return;
    function onWindowKeyDown(event: KeyboardEvent) {
      const paletteShortcuts = getCommandShortcuts('global.commandPalette');
      if (paletteShortcuts.length === 0) return;
      if (paletteShortcuts.some((shortcut) => matchesShortcutString(event, shortcut))) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => window.removeEventListener('keydown', onWindowKeyDown, true);
  }, [open, overrides]);

  // Reset filter and focus input whenever the palette opens.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    inputRef.current?.focus();
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    void overrides;
    const trimmed = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    for (const entry of activeCommands) {
      const { command, scope } = entry;
      if (command.id === 'global.commandPalette') continue;
      const shortcuts = getCommandShortcuts(command.id);
      const keyGroups = shortcuts
        .map((shortcut) => formatShortcutKeys(shortcut))
        .filter((keys) => keys.length > 0);

      if (trimmed) {
        const labelMatch =
          command.label.toLowerCase().includes(trimmed) ||
          scope.label.toLowerCase().includes(trimmed);
        const shortcutMatch =
          shortcuts.some((shortcut) => shortcut.toLowerCase().includes(trimmed)) ||
          keyGroups.some(
            (keys) =>
              keys.join('+').toLowerCase().includes(trimmed) ||
              keys.join(' ').toLowerCase().includes(trimmed) ||
              keys.join('').toLowerCase().includes(trimmed),
          );
        if (!labelMatch && !shortcutMatch) continue;
      }

      list.push({
        id: command.id,
        label: command.label,
        scopeId: scope.id,
        scopeLabel: scope.label,
        shortcuts,
        keyGroups,
      });
    }

    return list;
  }, [activeCommands, overrides, query]);

  // Group items preserving reverse-priority scope order (focused window -> shell -> global).
  const groupedItems = useMemo(() => {
    const groupMap = new Map<string, { scopeId: string; label: string; items: PaletteItem[] }>();
    for (const item of items) {
      let group = groupMap.get(item.scopeId);
      if (!group) {
        group = { scopeId: item.scopeId, label: item.scopeLabel, items: [] };
        groupMap.set(item.scopeId, group);
      }
      group.items.push(item);
    }
    return Array.from(groupMap.values());
  }, [items]);

  const flatItems = useMemo(() => groupedItems.flatMap((group) => group.items), [groupedItems]);

  const safeActiveIndex =
    flatItems.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), flatItems.length - 1);

  useEffect(() => {
    if (!open || safeActiveIndex < 0) return;
    itemRefs.current[safeActiveIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, safeActiveIndex]);

  const executeCommand = useCallback((commandId: string) => {
    pendingCommandRef.current = commandId;
    setOpen(false);
  }, []);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown') {
      if (flatItems.length === 0) return;
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      if (flatItems.length === 0) return;
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
      return;
    }
    if (event.key === 'Enter') {
      const selected = safeActiveIndex >= 0 ? flatItems[safeActiveIndex] : undefined;
      if (!selected) return;
      event.preventDefault();
      executeCommand(selected.id);
    }
  }

  let runningIndex = 0;

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      label="命令面板"
      initialFocusRef={inputRef}
      className="h-[min(28rem,75dvh)] max-w-lg"
      bodyClassName="flex flex-col overflow-hidden p-0"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle px-4 py-3">
        <Search className="icon-stroke size-4 shrink-0 text-text-muted" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-listbox"
          aria-autocomplete="list"
          aria-label="搜索命令"
          placeholder="搜索命令…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          className="min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-text-muted"
        />
      </div>

      <div
        id="command-palette-listbox"
        role="listbox"
        aria-label="可用命令"
        className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 py-1.5"
      >
        {groupedItems.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-text-muted">
            无匹配命令
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {groupedItems.map((group) => (
              <div key={group.scopeId} role="group" aria-label={group.label}>
                <div className="px-3 pb-1 text-2xs font-medium text-text-muted">{group.label}</div>
                <div className="flex flex-col gap-0.5">
                  {group.items.map((item) => {
                    const itemIndex = runningIndex;
                    runningIndex += 1;
                    const isActive = itemIndex === safeActiveIndex;
                    return (
                      <button
                        key={item.id}
                        ref={(node) => {
                          itemRefs.current[itemIndex] = node;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onMouseEnter={() => setActiveIndex(itemIndex)}
                        onClick={() => executeCommand(item.id)}
                        className={cn(
                          'flex w-full cursor-pointer items-center justify-between gap-3 rounded-control px-3 py-2 text-left text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                          isActive
                            ? 'bg-surface-muted text-text'
                            : 'text-text hover:bg-surface-muted/60',
                        )}
                      >
                        <span className="min-w-0 truncate">{item.label}</span>
                        {item.keyGroups.length > 0 ? (
                          <span
                            className="flex shrink-0 items-center gap-1 whitespace-nowrap"
                            aria-hidden="true"
                          >
                            {item.keyGroups.map((keys, groupIndex) => (
                              <span
                                key={item.shortcuts[groupIndex] ?? groupIndex}
                                className="inline-flex items-center gap-1"
                              >
                                {groupIndex > 0 ? (
                                  <span className="px-0.5 text-2xs text-text-muted/60">/</span>
                                ) : null}
                                {keys.map((key, keyIndex) => (
                                  <kbd
                                    key={`${key}-${keyIndex}`}
                                    className="rounded-xs border border-border bg-surface-muted px-1.5 py-0.5 text-2xs font-medium text-text-muted"
                                  >
                                    {key}
                                  </kbd>
                                ))}
                              </span>
                            ))}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
