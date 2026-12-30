import { Check, ChevronDown } from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/classNames';
import { registerTopOverlay } from './dialog';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  description?: string;
}

export interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  name?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  size?: 'sm' | 'default';
  className?: string;
  contentClassName?: string;
  emptyText?: string;
}

interface MenuPosition {
  left: number;
  top?: number;
  bottom?: number;
  minWidth: number;
  placement: 'bottom' | 'top';
}

const VIEWPORT_MARGIN = 8;
const MENU_OFFSET = 6;
const ESTIMATED_MAX_HEIGHT = 248;
const MAX_MENU_WIDTH_PX = 384;

function findFirstEnabledIndex(options: readonly SelectOption[]): number {
  return options.findIndex((option) => !option.disabled);
}

function findLastEnabledIndex(options: readonly SelectOption[]): number {
  for (let index = options.length - 1; index >= 0; index -= 1) {
    if (!options[index].disabled) return index;
  }
  return -1;
}

function findAdjacentEnabledIndex(
  options: readonly SelectOption[],
  currentIndex: number,
  direction: 1 | -1,
): number {
  if (options.length === 0) return -1;
  if (currentIndex < 0) {
    return direction === 1 ? findFirstEnabledIndex(options) : findLastEnabledIndex(options);
  }
  for (
    let index = currentIndex + direction;
    index >= 0 && index < options.length;
    index += direction
  ) {
    if (!options[index].disabled) return index;
  }
  return currentIndex;
}

function computeMenuPosition(trigger: HTMLElement, menu: HTMLElement | null): MenuPosition {
  const triggerRect = trigger.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const maxAllowedWidth = Math.min(
    MAX_MENU_WIDTH_PX,
    Math.max(0, viewportWidth - VIEWPORT_MARGIN * 2),
  );
  const minWidth = Math.min(triggerRect.width, maxAllowedWidth);
  const measuredWidth = menu ? menu.offsetWidth : 0;
  const effectiveWidth = Math.min(Math.max(minWidth, measuredWidth), maxAllowedWidth);

  const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - VIEWPORT_MARGIN - effectiveWidth);
  const left = Math.min(Math.max(triggerRect.left, VIEWPORT_MARGIN), maxLeft);

  const measuredHeight = menu ? menu.offsetHeight : 0;
  const estimatedHeight =
    measuredHeight > 0 ? Math.min(measuredHeight, ESTIMATED_MAX_HEIGHT) : ESTIMATED_MAX_HEIGHT;

  const spaceBelow = viewportHeight - triggerRect.bottom - MENU_OFFSET - VIEWPORT_MARGIN;
  const spaceAbove = triggerRect.top - MENU_OFFSET - VIEWPORT_MARGIN;
  const flipUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

  if (flipUp) {
    const bottom = Math.max(VIEWPORT_MARGIN, viewportHeight - triggerRect.top + MENU_OFFSET);
    return { left, bottom, minWidth, placement: 'top' };
  }

  const maxTop = Math.max(VIEWPORT_MARGIN, viewportHeight - VIEWPORT_MARGIN - estimatedHeight);
  const top = Math.min(Math.max(triggerRect.bottom + MENU_OFFSET, VIEWPORT_MARGIN), maxTop);
  return { left, top, minWidth, placement: 'bottom' };
}

export const Select = forwardRef<HTMLButtonElement, SelectProps>(
  (
    {
      value,
      onValueChange,
      options,
      placeholder = '请选择',
      disabled = false,
      id,
      name,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      size = 'default',
      className,
      contentClassName,
      emptyText = '暂无可选项',
    },
    forwardedRef,
  ) => {
    const [open, setOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [position, setPosition] = useState<MenuPosition | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const listboxId = useId();

    const setTriggerNode = useCallback(
      (node: HTMLButtonElement | null) => {
        triggerRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef],
    );

    const selectedIndex = useMemo(
      () => options.findIndex((option) => option.value === value),
      [options, value],
    );
    const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

    const closeMenu = useCallback((restoreFocus = false) => {
      setOpen(false);
      if (restoreFocus) {
        triggerRef.current?.focus();
      }
    }, []);

    const openMenu = useCallback(
      (preferEdge?: 'first' | 'last') => {
        if (disabled) return;
        let initialIndex = -1;
        if (preferEdge === 'last') {
          initialIndex = findLastEnabledIndex(options);
        } else if (
          preferEdge !== 'first' &&
          selectedIndex >= 0 &&
          !options[selectedIndex]?.disabled
        ) {
          initialIndex = selectedIndex;
        } else {
          initialIndex = findFirstEnabledIndex(options);
        }
        setActiveIndex(initialIndex);
        if (triggerRef.current) {
          setPosition(computeMenuPosition(triggerRef.current, menuRef.current));
        }
        setOpen(true);
      },
      [disabled, options, selectedIndex],
    );

    const selectOption = useCallback(
      (option: SelectOption) => {
        if (option.disabled) return;
        onValueChange(option.value);
        closeMenu(true);
      },
      [closeMenu, onValueChange],
    );

    const updatePosition = useCallback(() => {
      if (!triggerRef.current) return;
      setPosition(computeMenuPosition(triggerRef.current, menuRef.current));
    }, []);

    useLayoutEffect(() => {
      if (!open) return;
      updatePosition();
    }, [open, options.length, updatePosition]);

    useEffect(() => {
      if (!open) return;
      const unregisterEscape = registerTopOverlay(() => {
        closeMenu(true);
      });

      const handlePointerDown = (event: PointerEvent) => {
        const target = event.target as Node;
        if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
          return;
        }
        closeMenu(false);
      };

      const handleViewportChange = () => {
        updatePosition();
      };

      document.addEventListener('pointerdown', handlePointerDown);
      window.addEventListener('resize', handleViewportChange);
      window.addEventListener('scroll', handleViewportChange, true);
      return () => {
        unregisterEscape();
        document.removeEventListener('pointerdown', handlePointerDown);
        window.removeEventListener('resize', handleViewportChange);
        window.removeEventListener('scroll', handleViewportChange, true);
      };
    }, [closeMenu, open, updatePosition]);

    useEffect(() => {
      if (disabled && open) {
        setOpen(false);
      }
    }, [disabled, open]);

    const safeActiveIndex =
      activeIndex >= 0 && activeIndex < options.length && !options[activeIndex]?.disabled
        ? activeIndex
        : findFirstEnabledIndex(options);

    useEffect(() => {
      if (!open || safeActiveIndex < 0) return;
      optionRefs.current[safeActiveIndex]?.scrollIntoView?.({ block: 'nearest' });
    }, [open, safeActiveIndex]);

    const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return;

      if (!open) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          openMenu(selectedIndex >= 0 ? undefined : 'first');
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          openMenu(selectedIndex >= 0 ? undefined : 'last');
          return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openMenu();
        }
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) =>
          findAdjacentEnabledIndex(
            options,
            prev >= 0 && prev < options.length ? prev : safeActiveIndex,
            1,
          ),
        );
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) =>
          findAdjacentEnabledIndex(
            options,
            prev >= 0 && prev < options.length ? prev : safeActiveIndex,
            -1,
          ),
        );
        return;
      }
      if (event.key === 'Home') {
        event.preventDefault();
        setActiveIndex(findFirstEnabledIndex(options));
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        setActiveIndex(findLastEnabledIndex(options));
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        const option = safeActiveIndex >= 0 ? options[safeActiveIndex] : undefined;
        if (option && !option.disabled) {
          selectOption(option);
        } else {
          closeMenu(true);
        }
        return;
      }
      if (event.key === 'Tab') {
        closeMenu(false);
      }
    };

    const activeOptionId =
      open && safeActiveIndex >= 0 ? `${listboxId}-option-${safeActiveIndex}` : undefined;

    return (
      <>
        {name ? <input type="hidden" name={name} value={value} disabled={disabled} /> : null}
        <button
          ref={setTriggerNode}
          id={id}
          type="button"
          role="combobox"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-activedescendant={activeOptionId}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          onClick={() => {
            if (open) closeMenu(false);
            else openMenu();
          }}
          onKeyDown={handleTriggerKeyDown}
          className={cn(
            'inline-flex w-full cursor-pointer items-center justify-between gap-2 rounded-control border border-border bg-surface text-text outline-none transition-colors hover:bg-surface-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50',
            size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm',
            className,
          )}
        >
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-left font-medium',
              !selectedOption && 'text-text-muted',
            )}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          <ChevronDown
            className={cn(
              'icon-stroke size-4 shrink-0 text-text-muted transition-transform duration-150',
              open && 'rotate-180',
            )}
            aria-hidden="true"
          />
        </button>

        {open && position
          ? createPortal(
              <div
                ref={menuRef}
                style={{
                  left: position.left,
                  top: position.placement === 'bottom' ? position.top : undefined,
                  bottom: position.placement === 'top' ? position.bottom : undefined,
                  minWidth: position.minWidth,
                  maxWidth: 'min(24rem, calc(100vw - 1rem))',
                }}
                className={cn(
                  'fixed z-60 rounded-overlay border border-border bg-surface p-1 shadow-md',
                  contentClassName,
                )}
              >
                <div
                  id={listboxId}
                  role="listbox"
                  aria-label={ariaLabel}
                  aria-labelledby={ariaLabelledBy}
                  className="scroll-thin max-h-60 overflow-y-auto"
                >
                  {options.length === 0 ? (
                    <div className="px-3 py-2 text-center text-xs text-text-muted">{emptyText}</div>
                  ) : (
                    options.map((option, index) => {
                      const isSelected = option.value === value;
                      const isActive = index === safeActiveIndex && !option.disabled;
                      const optionId = `${listboxId}-option-${index}`;
                      return (
                        <button
                          key={option.value}
                          ref={(node) => {
                            optionRefs.current[index] = node;
                          }}
                          id={optionId}
                          type="button"
                          role="option"
                          tabIndex={-1}
                          disabled={option.disabled}
                          aria-selected={isSelected}
                          aria-disabled={option.disabled || undefined}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() => {
                            if (!option.disabled) setActiveIndex(index);
                          }}
                          onClick={() => selectOption(option)}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-left font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                            size === 'sm' ? 'text-xs' : 'text-sm',
                            option.disabled
                              ? 'cursor-not-allowed text-text-muted opacity-50'
                              : cn(
                                  'cursor-pointer text-text',
                                  isActive ? 'bg-surface-muted' : 'hover:bg-surface-muted/60',
                                ),
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{option.label}</span>
                            {option.description ? (
                              <span className="block truncate text-xs font-normal text-text-muted">
                                {option.description}
                              </span>
                            ) : null}
                          </span>
                          {isSelected ? (
                            <Check
                              className="icon-stroke size-4 shrink-0 text-accent"
                              aria-hidden="true"
                            />
                          ) : null}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>,
              document.body,
            )
          : null}
      </>
    );
  },
);
Select.displayName = 'Select';
