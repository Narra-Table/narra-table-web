import { Slash } from 'lucide-react';
import { ActionTooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/classNames';
import { THEME_BG_CLASS, THEME_COLORS } from '../../model/richText';
import { BACKGROUND_PRESETS, COLOR_LABEL } from './colorMenuModel';

export function BackgroundPresets({
  background,
  onPick,
  onClear,
}: {
  background: string;
  onPick: (hex: string) => void;
  onClear: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-6 shrink-0 text-2xs text-text-muted">底色</span>
      <div role="group" aria-label="底色预设" className="flex items-center gap-1.5">
        {BACKGROUND_PRESETS.map((preset) => (
          <ActionTooltip key={preset.hex} content={preset.label}>
            <button
              type="button"
              aria-label={`底色设为${preset.label}`}
              aria-pressed={background === preset.hex}
              onClick={() => onPick(preset.hex)}
              className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'block size-5',
                  background === preset.hex ? 'ring-2 ring-text' : 'ring-1 ring-border',
                )}
                style={{ background: preset.hex }}
              />
            </button>
          </ActionTooltip>
        ))}
        <ActionTooltip content="无底色">
          <button
            type="button"
            aria-label="清除底色"
            aria-pressed={!background}
            onClick={onClear}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span
              aria-hidden="true"
              className={cn(
                'grid size-5 place-items-center border text-text-muted',
                !background ? 'border-text ring-2 ring-text' : 'border-border',
              )}
            >
              <Slash className="icon-stroke size-3" />
            </span>
          </button>
        </ActionTooltip>
      </div>
    </div>
  );
}

export function QuickPresets({
  label,
  active,
  onPick,
}: {
  label: string;
  active: string;
  onPick: (theme: (typeof THEME_COLORS)[number]) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-6 shrink-0 text-2xs text-text-muted">{label}</span>
      <div role="group" aria-label={`${label}预设颜色`} className="flex items-center gap-1.5">
        {THEME_COLORS.map((theme) => (
          <ActionTooltip key={theme} content={`${COLOR_LABEL[theme]}色`}>
            <button
              type="button"
              aria-label={`${label}设为${COLOR_LABEL[theme]}色`}
              aria-pressed={active === theme}
              onClick={() => onPick(theme)}
              className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'block size-5',
                  THEME_BG_CLASS[theme],
                  active === theme ? 'ring-2 ring-text' : 'ring-1 ring-border',
                )}
              />
            </button>
          </ActionTooltip>
        ))}
      </div>
    </div>
  );
}

export function TargetTab({
  label,
  active,
  fill,
  onClick,
}: {
  label: string;
  active: boolean;
  fill?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'flex items-center justify-center gap-1.5 rounded-control px-2 py-1.5 text-xs font-medium transition-colors',
        active ? 'bg-surface text-text' : 'text-text-muted hover:text-text',
      )}
      onClick={onClick}
    >
      <span
        aria-hidden="true"
        className="size-3 border border-border"
        style={{ background: fill ?? 'var(--theme-surface)' }}
      />
      {label}
    </button>
  );
}
