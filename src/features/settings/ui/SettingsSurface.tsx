import { Sun, User } from 'lucide-react';
import type { AppTheme } from '@/lib/appTheme';
import { cn } from '@/lib/classNames';
import type { SpaceCardLayout } from '@/lib/spaceCardLayout';
import type { SettingsSection } from '../model/types';
import { AppearanceSettings } from './AppearanceSettings';
import { ProfileSettings } from './ProfileSettings';

type VisibleSettingsSection = 'profile' | 'appearance';

const navItems: { id: VisibleSettingsSection; label: string; icon: typeof Sun }[] = [
  { id: 'profile', label: '个人中心', icon: User },
  { id: 'appearance', label: '外观与交互', icon: Sun },
];

export function SettingsSurface({
  onThemeChange,
  edgeAutoScroll,
  onEdgeAutoScrollChange,
  autoBracketOoc,
  onAutoBracketOocChange,
  onSpaceCardLayoutChange,
  onSectionChange,
  section,
  spaceCardLayout,
  theme,
}: {
  onThemeChange: (theme: AppTheme) => void;
  edgeAutoScroll: boolean;
  onEdgeAutoScrollChange: (enabled: boolean) => void;
  autoBracketOoc?: boolean;
  onAutoBracketOocChange?: (enabled: boolean) => void;
  onSpaceCardLayoutChange: (layout: SpaceCardLayout) => void;
  onSectionChange: (section: SettingsSection) => void;
  section: SettingsSection;
  spaceCardLayout: SpaceCardLayout;
  theme: AppTheme;
}) {
  const activeSection: VisibleSettingsSection = section === 'behavior' ? 'appearance' : section;
  const activeLabel = navItems.find((item) => item.id === activeSection)?.label ?? '设置';

  const sectionContent =
    activeSection === 'profile' ? (
      <ProfileSettings />
    ) : (
      <AppearanceSettings
        theme={theme}
        onThemeChange={onThemeChange}
        spaceCardLayout={spaceCardLayout}
        onSpaceCardLayoutChange={onSpaceCardLayoutChange}
        edgeAutoScroll={edgeAutoScroll}
        onEdgeAutoScrollChange={onEdgeAutoScrollChange}
        autoBracketOoc={autoBracketOoc}
        onAutoBracketOocChange={onAutoBracketOocChange}
      />
    );

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col bg-surface lg:hidden">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border-subtle bg-surface px-4 py-3">
          <h1 className="text-base font-semibold text-text">设置</h1>
          <nav
            aria-label="设置分区"
            className="inline-flex items-center gap-0.5 rounded-control bg-surface-muted/70 p-0.5"
          >
            {navItems.map(({ id, label }) => {
              const active = activeSection === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSectionChange(id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'cursor-pointer rounded-sm px-3 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                    active ? 'bg-surface text-accent shadow-xs' : 'text-text-muted hover:text-text',
                  )}
                >
                  {label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-auto">
          <div className="px-6 pt-6 pb-24">{sectionContent}</div>
        </div>
      </div>

      <section className="hidden h-full min-h-0 lg:grid lg:grid-cols-[200px_minmax(0,1fr)]">
        <aside className="border-r border-border-subtle bg-app-bg p-4">
          <h1 className="px-2 text-sm font-semibold text-text-muted">设置</h1>
          <nav className="mt-4 grid gap-1" aria-label="设置目录">
            {navItems.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onSectionChange(id)}
                aria-current={activeSection === id ? 'page' : undefined}
                className={cn(
                  'group grid h-10 w-full cursor-pointer grid-cols-[40px_minmax(0,1fr)] items-center overflow-hidden rounded-control text-left text-base font-medium tracking-normal outline-none transition-colors duration-200 hover:bg-surface-muted hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                  activeSection === id ? 'bg-accent/15 text-accent' : 'text-text',
                )}
              >
                <span className="grid size-10 place-items-center">
                  <Icon className="icon-stroke size-5 shrink-0" aria-hidden="true" />
                </span>
                <span className="overflow-hidden whitespace-nowrap">{label}</span>
              </button>
            ))}
          </nav>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-col bg-surface">
          <header className="sticky top-0 z-10 flex h-14 items-center border-b border-border-subtle bg-surface px-6">
            <h1 className="text-base font-semibold text-text">{activeLabel}</h1>
          </header>
          <div className="scroll-thin min-h-0 flex-1 overflow-auto">
            <div className="mx-auto max-w-3xl px-12 pt-6 pb-24">{sectionContent}</div>
          </div>
        </div>
      </section>
    </>
  );
}
