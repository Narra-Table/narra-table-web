import { Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMe, type meResponseSuccess } from '@/api';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ActionTooltip } from '@/components/ui/tooltip';
import { NotificationBell } from '@/features/notifications';
import { useMediaSource } from '@/features/resources';
import { initTheme } from '@/lib/appTheme';
import { useShortcutLayer } from '@/lib/shortcuts';
import { APP_SHORTCUT_SCOPE, ensureAppShortcutsRegistered } from './appShortcuts';
import { MobileLink, mobileLinks, navLinks, RailIdentity, RailLink } from './navigation';

export function AppLayout() {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [isCollapsed, setIsCollapsed] = useState(false);

  ensureAppShortcutsRegistered();
  useShortcutLayer({
    scopeId: APP_SHORTCUT_SCOPE.id,
    tier: 'shell',
    handlers: {
      'nav.spaces': () => {
        void navigate({ to: '/' });
        return true;
      },
      'nav.characters': () => {
        void navigate({ to: '/characters' });
        return true;
      },
      'nav.settings': () => {
        void navigate({ to: '/settings', search: { section: 'profile' } });
        return true;
      },
    },
  });
  const currentPageTitle =
    navLinks.find((link) =>
      link.to === '/'
        ? pathname === '/'
        : pathname === link.to || pathname.startsWith(`${link.to}/`),
    )?.label ?? '故桌';
  const { data: user } = useMe({
    query: { select: (res) => (res as meResponseSuccess).data },
  });
  const avatarMedia = useMediaSource(user?.avatarMedia);

  useEffect(() => {
    initTheme();
  }, []);

  return (
    <div className="h-full overflow-hidden bg-app-bg text-text">
      <div className="flex h-full">
        <aside
          className={[
            'hidden shrink-0 overflow-hidden border-r border-border-subtle bg-surface px-3 py-6 text-text transition-[width] duration-300 ease-out lg:flex lg:flex-col',
            isCollapsed ? 'w-17' : 'w-56',
          ].join(' ')}
        >
          <ActionTooltip content={isCollapsed ? '展开侧边栏' : '收起侧边栏'} side="right">
            <button
              type="button"
              onClick={() => setIsCollapsed((c) => !c)}
              className="mb-3 grid size-10 shrink-0 cursor-pointer place-items-center rounded-control text-text-muted outline-none transition-colors duration-200 hover:bg-surface-muted hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              aria-label={isCollapsed ? '展开侧边栏' : '收起侧边栏'}
            >
              {isCollapsed ? (
                <ChevronRight className="icon-stroke size-5" aria-hidden="true" />
              ) : (
                <ChevronLeft className="icon-stroke size-5" aria-hidden="true" />
              )}
            </button>
          </ActionTooltip>

          <nav
            className="scroll-subtle-native-hidden flex flex-1 flex-col gap-2 overflow-y-auto"
            aria-label="主导航"
          >
            {navLinks.map((link) => (
              <RailLink key={`${link.to}-${link.label}`} compact={isCollapsed} {...link} />
            ))}
          </nav>

          <RailIdentity compact={isCollapsed} user={user} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-4 lg:hidden">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium whitespace-nowrap">{currentPageTitle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <NotificationBell variant="topbar" />
              <ActionTooltip content="前往个人资料" side="bottom">
                <Link
                  to="/settings"
                  search={{ section: 'profile' }}
                  aria-label="前往个人资料"
                  className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                >
                  <Avatar className="size-9 rounded-full">
                    {avatarMedia.url ? <AvatarImage src={avatarMedia.url} alt="用户头像" /> : null}
                    <AvatarFallback className="rounded-full bg-surface-muted text-xs font-semibold text-accent">
                      {(user?.name || user?.username || '故').slice(0, 1)}
                    </AvatarFallback>
                  </Avatar>
                </Link>
              </ActionTooltip>
            </div>
          </header>

          <main className="scroll-gutter-stable min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
            <Outlet />
          </main>

          <nav
            className="grid grid-cols-3 border-t border-border-subtle bg-surface lg:hidden"
            aria-label="移动端导航"
          >
            {mobileLinks.map((link) => (
              <MobileLink key={`${link.to}-${link.label}`} {...link} />
            ))}
          </nav>
        </div>
      </div>
    </div>
  );
}
