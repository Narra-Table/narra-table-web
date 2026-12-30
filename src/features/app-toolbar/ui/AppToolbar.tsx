import { useLocation } from '@tanstack/react-router';
import {
  ArrowLeft,
  MessageSquare,
  PanelsTopLeft,
  Plus,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { registerTopOverlay } from '@/components/ui/dialog';
import { ActionTooltip } from '@/components/ui/tooltip';
import { useAppToolbarContext } from '../hooks/useAppToolbar';
import {
  resolveAppToolbarMode,
  type AppToolbarChatContent,
  type AppToolbarDefinition,
  type AppToolbarIcon,
  type AppToolbarMode,
  type AppToolbarPlacement,
} from '../model/toolbar';

function useComposingTextInput(
  value: string,
  onChange: (value: string) => void,
  scopeKey?: string,
) {
  const [draft, setDraft] = useState(value);
  const composingRef = useRef(false);
  const committedRef = useRef(value);
  const scopeRef = useRef(scopeKey);

  useEffect(() => {
    const scopeChanged = scopeRef.current !== scopeKey;
    if (scopeChanged) {
      scopeRef.current = scopeKey;
      composingRef.current = false;
    }
    if (!scopeChanged && composingRef.current) return;
    committedRef.current = value;
    setDraft(value);
  }, [scopeKey, value]);

  const commit = (next: string) => {
    if (committedRef.current === next) return;
    committedRef.current = next;
    onChange(next);
  };

  return {
    value: draft,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const next = event.target.value;
      setDraft(next);
      if (!composingRef.current) commit(next);
    },
    onCompositionStart: () => {
      composingRef.current = true;
    },
    onCompositionEnd: (event: CompositionEvent<HTMLInputElement>) => {
      composingRef.current = false;
      const next = event.currentTarget.value;
      setDraft(next);
      commit(next);
    },
  };
}

function SearchField({
  label,
  placeholder,
  value,
  onChange,
  inputRef,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const input = useComposingTextInput(value, onChange);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 px-3 transition-colors focus-within:bg-surface-muted">
      <Search className="icon-stroke size-5 shrink-0 text-text-muted" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        role="searchbox"
        aria-label={label}
        placeholder={placeholder}
        {...input}
        className="min-w-0 flex-1 bg-transparent py-2 text-base text-text outline-none placeholder:text-text-muted"
      />
      {input.value ? (
        <ActionTooltip content="清空">
          <button
            type="button"
            aria-label={`清空${label}`}
            className="grid size-8 shrink-0 cursor-pointer place-items-center text-text-muted outline-none transition-colors hover:bg-surface hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            onClick={() => onChange('')}
          >
            <X className="icon-stroke size-4" aria-hidden="true" />
          </button>
        </ActionTooltip>
      ) : null}
    </div>
  );
}

function ToolbarIcon({ icon }: { icon: AppToolbarIcon }) {
  const className = 'icon-stroke size-5';
  switch (icon) {
    case 'back':
      return <ArrowLeft className={className} aria-hidden="true" />;
    case 'chat':
      return <MessageSquare className={className} aria-hidden="true" />;
    case 'characters':
      return <Users className={className} aria-hidden="true" />;
    case 'windows':
      return <PanelsTopLeft className={className} aria-hidden="true" />;
  }
}

const contextualButtonClass =
  'grid size-10 shrink-0 cursor-pointer place-items-center text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent';

function ChatSwitcher({ content }: { content: AppToolbarChatContent }) {
  const [mode, setMode] = useState<'message' | 'search'>('message');
  const messageRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const messageInput = useComposingTextInput(
    content.message.value,
    content.message.onChange,
    content.message.scopeKey,
  );

  useEffect(() => {
    if (mode === 'message') messageRef.current?.focus();
    if (mode === 'search') searchRef.current?.focus();
  }, [mode]);

  const panelClass =
    'absolute inset-0 flex min-w-0 items-stretch transition-all duration-300 ease-out motion-reduce:transition-none';

  return (
    <>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div
          aria-hidden={mode !== 'message'}
          inert={mode !== 'message'}
          className={[
            panelClass,
            'items-center px-3 focus-within:bg-surface-muted',
            mode === 'message'
              ? 'translate-x-0 opacity-100'
              : 'pointer-events-none -translate-x-4 opacity-0',
          ].join(' ')}
        >
          <input
            key={content.message.scopeKey ?? 'default'}
            ref={messageRef}
            type="text"
            aria-label={content.message.label}
            placeholder={content.message.placeholder}
            {...messageInput}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                content.message.onSubmit?.();
              }
            }}
            className="min-w-0 flex-1 bg-transparent py-2 text-base text-text outline-none placeholder:text-text-muted"
          />
        </div>
        <div
          aria-hidden={mode !== 'search'}
          inert={mode !== 'search'}
          className={[
            panelClass,
            mode === 'search'
              ? 'translate-x-0 opacity-100'
              : 'pointer-events-none translate-x-4 opacity-0',
          ].join(' ')}
        >
          <SearchField {...content.search} inputRef={searchRef} />
        </div>
      </div>
      <ActionTooltip content="搜索聊天记录">
        <button
          type="button"
          aria-label="搜索聊天记录"
          aria-pressed={mode === 'search'}
          className={[
            contextualButtonClass,
            mode === 'search' ? 'bg-surface-muted text-accent' : '',
          ].join(' ')}
          onClick={() => setMode('search')}
        >
          <Search className="icon-stroke size-5" aria-hidden="true" />
        </button>
      </ActionTooltip>
      <ActionTooltip content="发送消息">
        <button
          type="button"
          aria-label="发送消息"
          aria-pressed={mode === 'message'}
          className={[
            contextualButtonClass,
            mode === 'message' ? 'bg-surface-muted text-accent' : '',
          ].join(' ')}
          onClick={() => {
            if (mode !== 'message') setMode('message');
            else content.message.onSubmit?.();
          }}
        >
          <Send className="icon-stroke size-5" aria-hidden="true" />
        </button>
      </ActionTooltip>
    </>
  );
}

interface ToolbarMenuPosition {
  left: number;
  top?: number;
  bottom?: number;
}

const TOOLBAR_MENU_MARGIN = 8;
const TOOLBAR_MENU_OFFSET = 8;
const TOOLBAR_MENU_DEFAULT_WIDTH = 144;
const TOOLBAR_MENU_DEFAULT_HEIGHT = 160;

function computeToolbarMenuPosition(
  trigger: HTMLElement,
  panel: HTMLElement | null,
): ToolbarMenuPosition {
  const rect = trigger.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const width = panel?.offsetWidth || TOOLBAR_MENU_DEFAULT_WIDTH;
  const height = panel?.offsetHeight || TOOLBAR_MENU_DEFAULT_HEIGHT;

  const maxLeft = Math.max(TOOLBAR_MENU_MARGIN, viewportWidth - TOOLBAR_MENU_MARGIN - width);
  const left = Math.min(Math.max(rect.right - width, TOOLBAR_MENU_MARGIN), maxLeft);

  const spaceAbove = rect.top - TOOLBAR_MENU_OFFSET - TOOLBAR_MENU_MARGIN;
  const spaceBelow = viewportHeight - rect.bottom - TOOLBAR_MENU_OFFSET - TOOLBAR_MENU_MARGIN;

  if (spaceAbove < height && spaceBelow > spaceAbove) {
    const maxTop = Math.max(TOOLBAR_MENU_MARGIN, viewportHeight - TOOLBAR_MENU_MARGIN - height);
    const top = Math.min(Math.max(rect.bottom + TOOLBAR_MENU_OFFSET, TOOLBAR_MENU_MARGIN), maxTop);
    return { left, top };
  }

  const bottom = Math.max(TOOLBAR_MENU_MARGIN, viewportHeight - rect.top + TOOLBAR_MENU_OFFSET);
  return { left, bottom };
}

export function AppToolbarControls({ definition }: { definition: AppToolbarDefinition }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<ToolbarMenuPosition | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const content = definition.content;

  const updateMenuPosition = useCallback(() => {
    if (!menuTriggerRef.current) return;
    setMenuPosition(computeToolbarMenuPosition(menuTriggerRef.current, menuPanelRef.current));
  }, []);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    updateMenuPosition();
  }, [menuOpen, definition.menu?.items.length, updateMenuPosition]);

  useEffect(() => {
    if (!menuOpen) return;

    const unregisterEscape = registerTopOverlay(() => {
      setMenuOpen(false);
      menuTriggerRef.current?.focus();
    });
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuTriggerRef.current?.contains(target) || menuPanelRef.current?.contains(target)) {
        return;
      }
      setMenuOpen(false);
    };

    document.addEventListener('pointerdown', closeOnOutsidePointer);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    return () => {
      unregisterEscape();
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [menuOpen, updateMenuPosition]);

  const menu = definition.menu ? (
    <div className="relative shrink-0">
      <ActionTooltip content={definition.menu.label}>
        <button
          ref={menuTriggerRef}
          type="button"
          aria-label={definition.menu.label}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className={contextualButtonClass}
          onClick={() => {
            if (!menuOpen && menuTriggerRef.current) {
              setMenuPosition(
                computeToolbarMenuPosition(menuTriggerRef.current, menuPanelRef.current),
              );
            }
            setMenuOpen((open) => !open);
          }}
        >
          <Plus className="icon-stroke size-5" aria-hidden="true" />
        </button>
      </ActionTooltip>
      {menuOpen && menuPosition
        ? createPortal(
            <div
              ref={menuPanelRef}
              role="menu"
              aria-label={definition.menu.label}
              style={{
                left: menuPosition.left,
                top: menuPosition.top,
                bottom: menuPosition.bottom,
              }}
              className="fixed z-60 w-36 rounded-overlay border border-border bg-surface p-1 shadow-md"
            >
              {definition.menu.items.map((item) => (
                <button
                  type="button"
                  role="menuitem"
                  key={item.id}
                  className={[
                    'block w-full cursor-pointer rounded-control px-2.5 py-1.5 text-left text-sm font-medium outline-none transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                    item.active ? 'text-accent' : 'text-text',
                  ].join(' ')}
                  onClick={() => {
                    item.onSelect();
                    setMenuOpen(false);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  ) : null;

  return (
    <>
      {definition.leadingAction ? (
        <ActionTooltip content={definition.leadingAction.label}>
          <button
            type="button"
            aria-label={definition.leadingAction.label}
            className={contextualButtonClass}
            onClick={definition.leadingAction.onTrigger}
          >
            <ToolbarIcon icon={definition.leadingAction.icon} />
          </button>
        </ActionTooltip>
      ) : null}
      {content?.kind === 'chat-switcher' ? (
        <ChatSwitcher content={content} />
      ) : content?.kind === 'search' ? (
        <SearchField
          label={content.label}
          placeholder={content.placeholder}
          value={content.value}
          onChange={content.onChange}
        />
      ) : null}
      {menu}
    </>
  );
}

export function AppToolbarSurface({
  mode,
  placement = 'floating',
  children,
}: {
  mode: AppToolbarMode;
  placement?: AppToolbarPlacement;
  children?: ReactNode;
}) {
  if (mode === 'hidden' || !children) return null;
  const visibility = placement === 'docked' ? 'flex' : 'hidden lg:flex';

  return (
    <footer
      aria-label="页面工具栏"
      className={[
        'pointer-events-none fixed inset-x-0 z-40 justify-center transition-all duration-300 ease-out motion-reduce:transition-none',
        visibility,
        placement === 'docked' ? 'bottom-0 px-0' : 'bottom-3 px-3',
      ].join(' ')}
    >
      <div
        className={[
          'pointer-events-auto w-full bg-surface transition-all duration-300 ease-out starting:translate-y-full starting:opacity-0 motion-reduce:transition-none',
          placement === 'docked'
            ? 'h-13 max-w-none border-t border-border-subtle p-1'
            : 'max-w-3xl rounded-overlay border border-border p-1 shadow-md',
        ].join(' ')}
      >
        <div className="mx-auto flex min-h-10 w-full max-w-3xl items-stretch divide-x divide-border-subtle">
          {children}
        </div>
      </div>
    </footer>
  );
}

export function AppToolbar() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { activeEntry } = useAppToolbarContext();
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setHost(document.getElementById('toolbar-root'));
  }, []);

  if (!host) return null;
  const definition = activeEntry?.definition;
  if (!definition || (!definition.leadingAction && !definition.content && !definition.menu)) {
    return null;
  }
  const mode = resolveAppToolbarMode(pathname);
  if (mode === 'hidden') return null;
  return createPortal(
    <AppToolbarSurface key="context-toolbar" mode={mode} placement={definition.placement}>
      <AppToolbarControls definition={definition} />
    </AppToolbarSurface>,
    host,
  );
}
