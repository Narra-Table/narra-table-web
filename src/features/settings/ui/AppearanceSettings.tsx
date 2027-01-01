import type { AppTheme } from '@/lib/appTheme';
import { cn } from '@/lib/classNames';
import type { SpaceCardLayout } from '@/lib/spaceCardLayout';
import { themeOptions } from '../model/themeOptions';
import { BehaviorSettings } from './BehaviorSettings';
import { ShortcutSettings } from './ShortcutSettings';

export function AppearanceSettings({
  onThemeChange,
  onSpaceCardLayoutChange,
  spaceCardLayout,
  theme,
  edgeAutoScroll,
  onEdgeAutoScrollChange,
  autoBracketOoc,
  onAutoBracketOocChange,
}: {
  onThemeChange: (theme: AppTheme) => void;
  onSpaceCardLayoutChange: (layout: SpaceCardLayout) => void;
  spaceCardLayout: SpaceCardLayout;
  theme: AppTheme;
  edgeAutoScroll?: boolean;
  onEdgeAutoScrollChange?: (enabled: boolean) => void;
  autoBracketOoc?: boolean;
  onAutoBracketOocChange?: (enabled: boolean) => void;
}) {
  return (
    <div className="flex flex-col divide-y divide-border-subtle">
      <section className="pb-8">
        <h2 className="text-lg font-semibold text-text">主题</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          {themeOptions.map((option) => (
            <ThemeOption
              active={theme === option.id}
              backgroundTheme={option.backgroundTheme}
              key={option.id}
              label={option.label}
              onClick={() => onThemeChange(option.id)}
              theme={option.id}
            />
          ))}
        </div>
      </section>

      <section className="py-8">
        <h2 className="text-lg font-semibold text-text">首页卡片布局</h2>
        <div className="mt-4 grid max-w-xl gap-3 sm:grid-cols-2">
          <LayoutOption
            active={spaceCardLayout === 'portrait'}
            label="全部纵向"
            onClick={() => onSpaceCardLayoutChange('portrait')}
            preview="portrait"
          />
          <LayoutOption
            active={spaceCardLayout === 'mixed'}
            label="横竖混排"
            onClick={() => onSpaceCardLayoutChange('mixed')}
            preview="mixed"
          />
        </div>
      </section>

      {edgeAutoScroll !== undefined && onEdgeAutoScrollChange ? (
        <section className="py-8">
          <BehaviorSettings
            edgeAutoScroll={edgeAutoScroll}
            onEdgeAutoScrollChange={onEdgeAutoScrollChange}
            autoBracketOoc={autoBracketOoc}
            onAutoBracketOocChange={onAutoBracketOocChange}
          />
        </section>
      ) : null}

      <section className="pt-8">
        <ShortcutSettings />
      </section>
    </div>
  );
}

function LayoutOption({
  active,
  label,
  onClick,
  preview,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  preview: SpaceCardLayout;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'cursor-pointer rounded-card border p-3.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
        active
          ? 'border-accent bg-surface-muted'
          : 'border-border-subtle bg-surface hover:border-border hover:bg-surface-muted/60',
      )}
    >
      <div className="mb-3 flex h-14 items-start gap-2" aria-hidden="true">
        <span className="h-14 w-8 rounded-xs border border-border bg-app-bg" />
        <span
          className={
            preview === 'mixed'
              ? 'h-9 w-16 rounded-xs border border-border bg-app-bg'
              : 'h-12 w-8 rounded-xs border border-border bg-app-bg'
          }
        />
        <span className="h-10 w-8 rounded-xs border border-border bg-app-bg" />
      </div>
      <span className="block text-sm font-medium text-text">{label}</span>
    </button>
  );
}

function ThemeOption({
  active,
  backgroundTheme,
  label,
  onClick,
  theme,
}: {
  active: boolean;
  backgroundTheme: AppTheme;
  label: string;
  onClick: () => void;
  theme: AppTheme;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex w-32 cursor-pointer flex-col overflow-hidden rounded-card border p-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
        active
          ? 'border-accent bg-surface-muted'
          : 'border-border-subtle bg-surface hover:border-border hover:bg-surface-muted/60',
      )}
    >
      <div
        data-theme={theme}
        aria-hidden="true"
        className="relative h-14 w-full overflow-hidden rounded-control border border-border-subtle"
      >
        <div className="absolute inset-0 bg-app-bg" data-theme={backgroundTheme} />
        <div className="absolute inset-x-3 bottom-2.5 h-1.5 rounded-full bg-accent" />
      </div>
      <span className="mt-2 block truncate px-0.5 text-xs font-medium text-text">{label}</span>
    </button>
  );
}
