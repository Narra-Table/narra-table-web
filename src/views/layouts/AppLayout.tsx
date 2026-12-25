import { Outlet, useLocation } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMe, type meResponseSuccess } from '@/api';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { NotificationBell } from '@/features/notifications';
import { useMediaSource } from '@/features/resources';
import { initTheme } from '@/lib/appTheme';
import { MobileLink, mobileLinks, navLinks, RailIdentity, RailLink } from './navigation';

export function AppLayout() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const [isCollapsed, setIsCollapsed] = useState(false);
  const currentPageTitle =
    navLinks.find((link) =>
      link.to === '/'
        ? pathname === '/'
        : pathname === link.to || pathname.startsWith(`${link.to}/`),
    )?.label ?? 'NarraTable';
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
            isCollapsed ? 'w-17' : 'w-[16%] min-w-44 max-w-64',
          ].join(' ')}
        >
          <button
            type="button"
            onClick={() => setIsCollapsed((c) => !c)}
            className="mb-3 grid size-10 shrink-0 cursor-pointer place-items-center rounded-control text-text-muted transition-colors duration-200 hover:bg-surface-muted hover:text-text"
            aria-label={isCollapsed ? '展开侧边栏' : '收起侧边栏'}
            title={isCollapsed ? '展开侧边栏' : '收起侧边栏'}
          >
            {isCollapsed ? (
              <ChevronRight className="icon-stroke size-5" aria-hidden="true" />
            ) : (
              <ChevronLeft className="icon-stroke size-5" aria-hidden="true" />
            )}
          </button>

          <nav className="flex flex-1 flex-col gap-2" aria-label="主导航">
            {navLinks.map((link) => (
              <RailLink key={`${link.to}-${link.label}`} compact={isCollapsed} {...link} />
            ))}
          </nav>

          <RailIdentity compact={isCollapsed} user={user} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 items-center justify-between border-b border-border-subtle bg-surface px-4 lg:hidden">
            <div>
              <p className="text-sm font-medium">{currentPageTitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <NotificationBell variant="topbar" />
              <Avatar className="size-9 rounded-full">
                {avatarMedia.url ? <AvatarImage src={avatarMedia.url} alt="用户头像" /> : null}
                <AvatarFallback className="rounded-full bg-surface-muted text-xs font-semibold text-accent">
                  {(user?.name || user?.username || '故').slice(0, 1)}
                </AvatarFallback>
              </Avatar>
            </div>
          </header>

          <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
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
