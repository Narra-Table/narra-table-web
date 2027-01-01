import {
  DoormakerTreeStore,
  WebHost,
  createBlobWorkerHostTransport,
  type HostRpcHandler,
  type HostTransport,
  type WebHostBadgeRenderProps,
  type WebHostButtonRenderProps,
  type WebHostCheckboxRenderProps,
  type WebHostComponentOverrides,
  type WebHostInputRenderProps,
  type WebHostMeterRenderProps,
  type WebHostSelectRenderProps,
  type WebHostTabsRenderProps,
  type WebHostTextareaRenderProps,
} from 'doormaker/host';
import { Check } from 'lucide-react';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/classNames';
import './doormaker-host.css';

type HostTheme = 'light' | 'dark';
type HostStyleTokens = NonNullable<
  Parameters<NonNullable<WebHostComponentOverrides['mapStyleTokens']>>[0]
>;

export interface NarratableDoormakerHostHandle {
  push(topic: string, payload?: unknown): void;
}

export interface NarratableDoormakerHostProps {
  scriptCode?: string;
  transport?: HostTransport;
  initialProps?: Record<string, unknown>;
  onRpcRequest?: HostRpcHandler;
  onReady?: () => void;
  onError?: (error: Error) => void;
  className?: string;
  loadingFallback?: ReactNode;
}

interface ActiveRuntime {
  store: DoormakerTreeStore;
  transport: HostTransport;
}

export const NARRATABLE_SURFACE_TOKEN_MAP: Record<string, string> = {
  bg: '--theme-app-bg',
  'app-bg': '--theme-app-bg',
  surface: '--theme-surface',
  'surface-muted': '--theme-surface-muted',
  text: '--theme-text',
  muted: '--theme-text-muted',
  'text-muted': '--theme-text-muted',
  'text-inverse': '--theme-accent-text',
  primary: '--theme-accent',
  border: '--theme-border',
  'border-subtle': '--theme-border-subtle',
  accent: '--theme-accent',
  'accent-text': '--theme-accent-text',
  success: '--theme-success',
  warning: '--theme-warning',
  danger: '--theme-danger',
  info: '--theme-info',
};

const DISPLAY_CLASS_MAP: Record<NonNullable<HostStyleTokens['display']>, string> = {
  flex: 'flex',
  'inline-flex': 'inline-flex',
  block: 'block',
  grid: 'grid',
};

const DIRECTION_CLASS_MAP: Record<NonNullable<HostStyleTokens['direction']>, string> = {
  row: 'flex-row',
  column: 'flex-col',
};

const ITEMS_CLASS_MAP: Record<NonNullable<HostStyleTokens['items']>, string> = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
};

const JUSTIFY_CLASS_MAP: Record<NonNullable<HostStyleTokens['justify']>, string> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  between: 'justify-between',
};

const GRID_COLS_CLASS_MAP: Record<NonNullable<HostStyleTokens['gridCols']>, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
};

const GAP_CLASS_MAP: Record<NonNullable<HostStyleTokens['gap']>, string> = {
  0: 'gap-0',
  1: 'gap-1',
  2: 'gap-2',
  3: 'gap-3',
  4: 'gap-4',
  5: 'gap-5',
  6: 'gap-6',
};

const P_CLASS_MAP: Record<NonNullable<HostStyleTokens['p']>, string> = {
  0: 'p-0',
  1: 'p-1',
  2: 'p-2',
  3: 'p-3',
  4: 'p-4',
  5: 'p-5',
  6: 'p-6',
};

const PX_CLASS_MAP: Record<NonNullable<HostStyleTokens['px']>, string> = {
  0: 'px-0',
  1: 'px-1',
  2: 'px-2',
  3: 'px-3',
  4: 'px-4',
  5: 'px-5',
  6: 'px-6',
};

const PY_CLASS_MAP: Record<NonNullable<HostStyleTokens['py']>, string> = {
  0: 'py-0',
  1: 'py-1',
  2: 'py-2',
  3: 'py-3',
  4: 'py-4',
  5: 'py-5',
  6: 'py-6',
};

const MT_CLASS_MAP: Record<NonNullable<HostStyleTokens['mt']>, string> = {
  1: 'mt-1',
  2: 'mt-2',
  3: 'mt-3',
  4: 'mt-4',
};

const MB_CLASS_MAP: Record<NonNullable<HostStyleTokens['mb']>, string> = {
  1: 'mb-1',
  2: 'mb-2',
  3: 'mb-3',
  4: 'mb-4',
};

const ROUNDED_CLASS_MAP: Record<NonNullable<HostStyleTokens['rounded']>, string> = {
  sm: 'rounded-sm',
  control: 'rounded-control',
  card: 'rounded-card',
  overlay: 'rounded-overlay',
};

const BG_CLASS_MAP: Record<NonNullable<HostStyleTokens['bg']>, string> = {
  'app-bg': 'bg-app-bg',
  surface: 'bg-surface',
  'surface-muted': 'bg-surface-muted',
  accent: 'bg-accent',
};

const TEXT_SIZE_CLASS_MAP: Record<NonNullable<HostStyleTokens['textSize']>, string> = {
  '2xs': 'text-2xs',
  xs: 'text-xs',
  sm: 'text-sm',
  base: 'text-base',
  lg: 'text-lg',
  xl: 'text-xl',
};

const FONT_WEIGHT_CLASS_MAP: Record<NonNullable<HostStyleTokens['fontWeight']>, string> = {
  normal: 'font-normal',
  medium: 'font-medium',
  semibold: 'font-semibold',
};

const TEXT_COLOR_CLASS_MAP: Record<NonNullable<HostStyleTokens['textColor']>, string> = {
  text: 'text-text',
  'text-muted': 'text-text-muted',
  accent: 'text-accent',
  danger: 'text-danger',
  success: 'text-success',
  warning: 'text-warning',
};

const TEXT_ALIGN_CLASS_MAP: Record<NonNullable<HostStyleTokens['textAlign']>, string> = {
  center: 'text-center',
  right: 'text-right',
};

const BORDER_COLOR_CLASS_MAP: Record<NonNullable<HostStyleTokens['borderColor']>, string> = {
  subtle: 'border-border-subtle',
  default: 'border-border',
};

export function mapStyleTokensToTailwind(tokens: HostStyleTokens | undefined): string {
  if (!tokens) return '';
  const classes: string[] = [];

  if (tokens.display) classes.push(DISPLAY_CLASS_MAP[tokens.display]);
  if (tokens.direction) classes.push(DIRECTION_CLASS_MAP[tokens.direction]);
  if (tokens.wrap) classes.push('flex-wrap');
  if (tokens.items) classes.push(ITEMS_CLASS_MAP[tokens.items]);
  if (tokens.justify) classes.push(JUSTIFY_CLASS_MAP[tokens.justify]);
  if (tokens.gridCols) classes.push(GRID_COLS_CLASS_MAP[tokens.gridCols]);
  if (tokens.colSpan === 2) classes.push('col-span-2');
  if (tokens.width === 'full') classes.push('w-full');
  if (tokens.minWidth === 0) classes.push('min-w-0');
  if (tokens.flex === 1) classes.push('flex-1');
  if (tokens.shrink === 0) classes.push('shrink-0');
  if (tokens.gap !== undefined) classes.push(GAP_CLASS_MAP[tokens.gap]);
  if (tokens.p !== undefined) classes.push(P_CLASS_MAP[tokens.p]);
  if (tokens.px !== undefined) classes.push(PX_CLASS_MAP[tokens.px]);
  if (tokens.py !== undefined) classes.push(PY_CLASS_MAP[tokens.py]);
  if (tokens.mt !== undefined) classes.push(MT_CLASS_MAP[tokens.mt]);
  if (tokens.mb !== undefined) classes.push(MB_CLASS_MAP[tokens.mb]);
  if (tokens.rounded) classes.push(ROUNDED_CLASS_MAP[tokens.rounded]);
  if (tokens.bg) classes.push(BG_CLASS_MAP[tokens.bg]);
  if (tokens.textSize) classes.push(TEXT_SIZE_CLASS_MAP[tokens.textSize]);
  if (tokens.fontWeight) classes.push(FONT_WEIGHT_CLASS_MAP[tokens.fontWeight]);
  if (tokens.textColor) classes.push(TEXT_COLOR_CLASS_MAP[tokens.textColor]);
  if (tokens.textAlign) classes.push(TEXT_ALIGN_CLASS_MAP[tokens.textAlign]);
  if (tokens.truncate) classes.push('truncate');
  if (tokens.overflowY === 'auto') classes.push('overflow-y-auto scroll-thin');
  if (tokens.border) classes.push('border');
  if (tokens.borderColor) classes.push(BORDER_COLOR_CLASS_MAP[tokens.borderColor]);

  return classes.filter(Boolean).join(' ');
}

const BUTTON_VARIANT_MAP: Record<WebHostButtonRenderProps['variant'], ButtonVariant> = {
  primary: 'primary',
  secondary: 'secondary',
  ghost: 'ghost',
  danger: 'destructive',
};

const BUTTON_SIZE_MAP: Record<WebHostButtonRenderProps['size'], ButtonSize> = {
  sm: 'sm',
  md: 'default',
};

const BADGE_VARIANT_MAP: Record<WebHostBadgeRenderProps['tone'], BadgeVariant> = {
  neutral: 'neutral',
  accent: 'info',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
};

const BADGE_DOT_COLOR_MAP: Record<WebHostBadgeRenderProps['tone'], string> = {
  neutral: 'bg-text-muted',
  accent: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

const METER_FILL_MAP: Record<WebHostMeterRenderProps['tone'], string> = {
  default: 'bg-text-muted',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

function NarratableHostTabs({ value, options, className, onChange }: WebHostTabsRenderProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const firstEnabledValue = options.find((opt) => !opt.disabled)?.value;
  const hasSelectedTab = options.some((opt) => opt.value === value && !opt.disabled);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }

    const enabledIndices: number[] = [];
    for (let i = 0; i < options.length; i += 1) {
      if (!options[i]?.disabled) {
        enabledIndices.push(i);
      }
    }
    if (enabledIndices.length === 0) return;

    const currentOptionIndex = options.findIndex((opt) => opt.value === value);
    const currentEnabledPos = enabledIndices.indexOf(currentOptionIndex);

    let targetOptionIndex: number;
    if (event.key === 'Home') {
      targetOptionIndex = enabledIndices[0];
    } else if (event.key === 'End') {
      targetOptionIndex = enabledIndices[enabledIndices.length - 1];
    } else if (event.key === 'ArrowRight') {
      const nextPos =
        currentEnabledPos === -1 ? 0 : (currentEnabledPos + 1) % enabledIndices.length;
      targetOptionIndex = enabledIndices[nextPos];
    } else {
      const prevPos =
        currentEnabledPos === -1
          ? enabledIndices.length - 1
          : (currentEnabledPos - 1 + enabledIndices.length) % enabledIndices.length;
      targetOptionIndex = enabledIndices[prevPos];
    }

    const targetOption = options[targetOptionIndex];
    if (!targetOption) return;

    event.preventDefault();
    tabRefs.current[targetOptionIndex]?.focus();
    if (targetOption.value !== value) {
      onChange(targetOption.value);
    }
  };

  return (
    <div
      role="tablist"
      className={cn(
        'scroll-thin inline-flex w-fit max-w-full self-start items-center gap-0.5 overflow-x-auto rounded-control border border-border-subtle bg-surface-muted p-0.5',
        className,
      )}
      onKeyDown={handleKeyDown}
    >
      {options.map((opt, index) => {
        const isSelected = opt.value === value;
        const isFocusable = hasSelectedTab ? isSelected : opt.value === firstEnabledValue;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isSelected}
            tabIndex={opt.disabled ? -1 : isFocusable ? 0 : -1}
            disabled={opt.disabled}
            onClick={() => {
              if (!opt.disabled && opt.value !== value) {
                onChange(opt.value);
              }
            }}
            className={cn(
              'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs leading-none font-medium whitespace-nowrap transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40',
              isSelected
                ? 'border-border-subtle bg-surface text-text'
                : 'border-transparent bg-transparent text-text-muted hover:text-text',
            )}
          >
            <span>{opt.label}</span>
            {opt.badge !== undefined && opt.badge !== '' ? (
              <span className="font-mono text-2xs tabular-nums text-text-muted">{opt.badge}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function renderHostButton({
  label,
  variant,
  size,
  active,
  disabled,
  className,
  onClick,
  children,
}: WebHostButtonRenderProps) {
  return (
    <Button
      variant={BUTTON_VARIANT_MAP[variant]}
      size={BUTTON_SIZE_MAP[size]}
      disabled={disabled}
      aria-pressed={active || undefined}
      onClick={onClick}
      className={cn(active && 'border-accent/40 bg-accent/15 text-accent', className)}
    >
      {label || children}
    </Button>
  );
}

function renderHostSelect({
  value,
  options,
  placeholder,
  disabled,
  ariaLabel,
  className,
  onChange,
}: WebHostSelectRenderProps) {
  return (
    <Select
      size="sm"
      value={value}
      options={options}
      placeholder={placeholder || undefined}
      disabled={disabled}
      aria-label={ariaLabel || undefined}
      className={cn('w-auto min-w-28', className)}
      onValueChange={onChange}
    />
  );
}

function renderHostInput({
  value,
  type,
  min,
  max,
  step,
  placeholder,
  disabled,
  ariaLabel,
  className,
  onChange,
  onSubmit,
  onFocus,
  onBlur,
}: WebHostInputRenderProps) {
  return (
    <Input
      type={type}
      min={min}
      max={max}
      step={step}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel || placeholder || undefined}
      className={cn('w-auto min-w-16 px-3 py-1.5 text-xs', className)}
      onFocus={onFocus}
      onBlur={onBlur}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onSubmit?.(event.currentTarget.value);
        }
      }}
    />
  );
}

function renderHostTextarea({
  value,
  placeholder,
  rows,
  disabled,
  readOnly,
  ariaLabel,
  className,
  onChange,
  onFocus,
  onBlur,
}: WebHostTextareaRenderProps) {
  return (
    <Textarea
      rows={rows}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      readOnly={readOnly}
      aria-label={ariaLabel || placeholder || undefined}
      className={cn('scroll-thin px-3 py-1.5 text-xs', className)}
      onFocus={onFocus}
      onBlur={onBlur}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function renderHostBadge({ label, tone, dot, className, children }: WebHostBadgeRenderProps) {
  return (
    <Badge variant={BADGE_VARIANT_MAP[tone]} className={cn('gap-1.5', className)}>
      {dot ? (
        <span
          className={cn('size-1.5 shrink-0 rounded-full', BADGE_DOT_COLOR_MAP[tone])}
          aria-hidden="true"
        />
      ) : null}
      <span>{label || children}</span>
    </Badge>
  );
}

function renderHostTabs(props: WebHostTabsRenderProps) {
  return <NarratableHostTabs {...props} />;
}

function renderHostMeter({ label, value, max, tone, unit, className }: WebHostMeterRenderProps) {
  const safeMax = Math.max(1, max);
  const pct = Math.min(100, Math.max(0, (value / safeMax) * 100));

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      className={cn('flex min-w-0 flex-1 flex-col gap-1.5', className)}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-xs font-medium text-text-muted">{label}</span>
        <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-text">
          {value} / {safeMax}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
        <div
          className={cn('h-full rounded-full transition-all duration-150', METER_FILL_MAP[tone])}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function renderHostCheckbox({
  checked,
  label,
  disabled,
  className,
  onChange,
}: WebHostCheckboxRenderProps) {
  return (
    <label
      className={cn(
        'relative inline-flex items-center gap-2 text-xs font-medium text-text select-none',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        className,
      )}
    >
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex size-4 shrink-0 items-center justify-center rounded-xs border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-accent',
          checked
            ? 'border-accent bg-accent text-accent-text'
            : 'border-border bg-surface text-transparent',
        )}
      >
        <Check className="icon-stroke size-3" aria-hidden="true" />
      </span>
      <span className="leading-snug">{label}</span>
    </label>
  );
}

const NARRATABLE_HOST_COMPONENTS: WebHostComponentOverrides = {
  Button: renderHostButton,
  Select: renderHostSelect,
  Input: renderHostInput,
  Textarea: renderHostTextarea,
  Badge: renderHostBadge,
  Tabs: renderHostTabs,
  Meter: renderHostMeter,
  Checkbox: renderHostCheckbox,
  mapStyleTokens: mapStyleTokensToTailwind,
  surfaceTokenVars: NARRATABLE_SURFACE_TOKEN_MAP,
};

function readDocumentHostTheme(): HostTheme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.getAttribute('data-theme') === 'pure-white' ? 'light' : 'dark';
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

export const NarratableDoormakerHost = forwardRef<
  NarratableDoormakerHostHandle,
  NarratableDoormakerHostProps
>(function NarratableDoormakerHost(
  {
    scriptCode,
    transport: externalTransport,
    initialProps,
    onRpcRequest,
    onReady,
    onError,
    className,
    loadingFallback,
  },
  ref,
) {
  const [theme, setTheme] = useState<HostTheme>(readDocumentHostTheme);
  const [runtime, setRuntime] = useState<ActiveRuntime | null>(null);
  const [hasFirstRender, setHasFirstRender] = useState(false);

  const themeRef = useRef<HostTheme>(theme);
  themeRef.current = theme;

  const initialPropsRef = useRef<Record<string, unknown> | undefined>(initialProps);
  initialPropsRef.current = initialProps;

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const runtimeRef = useRef<ActiveRuntime | null>(runtime);
  runtimeRef.current = runtime;

  const lastSentThemeRef = useRef<HostTheme>(theme);

  useImperativeHandle(
    ref,
    () => ({
      push(topic: string, payload?: unknown) {
        const activeTransport = runtimeRef.current?.transport;
        if (!activeTransport) return;
        activeTransport.send({
          kind: 'hostPush',
          topic,
          ...(payload !== undefined ? { payload } : {}),
        });
      },
    }),
    [],
  );

  // Sync host theme with documentElement[data-theme].
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const syncTheme = () => {
      const next = readDocumentHostTheme();
      setTheme((prev) => (prev === next ? prev : next));
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  // Create or bind the active transport & tree store.
  useEffect(() => {
    setHasFirstRender(false);

    if (externalTransport) {
      const store = new DoormakerTreeStore();
      setRuntime({ store, transport: externalTransport });
      return () => {
        setRuntime(null);
      };
    }

    if (!scriptCode) {
      setRuntime(null);
      return;
    }

    let createdTransport: HostTransport;
    try {
      createdTransport = createBlobWorkerHostTransport(scriptCode);
    } catch (err) {
      setRuntime(null);
      onErrorRef.current?.(toError(err));
      return;
    }

    const store = new DoormakerTreeStore();
    setRuntime({ store, transport: createdTransport });

    return () => {
      setRuntime(null);
      createdTransport.close();
    };
  }, [externalTransport, scriptCode]);

  // Attach guest message listener and complete init handshake once WebHost has mounted.
  useEffect(() => {
    if (!runtime) return;

    const { store, transport } = runtime;

    const sendInit = () => {
      const currentTheme = themeRef.current;
      lastSentThemeRef.current = currentTheme;
      const currentProps = initialPropsRef.current;
      transport.send({
        kind: 'init',
        theme: currentTheme,
        ...(currentProps !== undefined ? { initialProps: currentProps } : {}),
      });
    };

    const unsubscribe = transport.subscribe((message) => {
      if (message.kind === 'ready') {
        sendInit();
        onReadyRef.current?.();
        return;
      }

      if (message.kind === 'mutations' || message.kind === 'surface') {
        try {
          store.applyMessage(message);
          if (message.kind === 'mutations') {
            setHasFirstRender(true);
          }
        } catch (err) {
          onErrorRef.current?.(toError(err));
        }
      }
    });

    // Also send init on initial mount in case the guest became ready before subscription.
    sendInit();

    return () => {
      unsubscribe();
    };
  }, [runtime]);

  // Push subsequent theme changes to the guest.
  useEffect(() => {
    if (!runtime) return;
    if (theme === lastSentThemeRef.current) return;
    lastSentThemeRef.current = theme;
    runtime.transport.send({ kind: 'theme', theme });
  }, [runtime, theme]);

  if (!runtime) {
    return loadingFallback ? <>{loadingFallback}</> : null;
  }

  return (
    <>
      {!hasFirstRender && loadingFallback ? loadingFallback : null}
      <WebHost
        store={runtime.store}
        transport={runtime.transport}
        className={cn(!hasFirstRender && loadingFallback ? 'hidden' : undefined, className)}
        components={NARRATABLE_HOST_COMPONENTS}
        surfaceTokenMap={NARRATABLE_SURFACE_TOKEN_MAP}
        onRpcRequest={onRpcRequest}
      />
    </>
  );
});

NarratableDoormakerHost.displayName = 'NarratableDoormakerHost';
