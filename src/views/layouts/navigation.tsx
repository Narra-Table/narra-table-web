import { Link } from '@tanstack/react-router';
import { Drama, Home, SlidersHorizontal } from 'lucide-react';
import type { ComponentType } from 'react';
import type { User as ApiUser } from '@/api/model';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ActionTooltip } from '@/components/ui/tooltip';
import { useMediaSource } from '@/features/resources';

export type AppNavLink = {
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  to: '/' | '/characters' | '/settings';
};

export const navLinks: AppNavLink[] = [
  { icon: Home, label: '空间大厅', to: '/' },
  { icon: Drama, label: '面具', to: '/characters' },
  { icon: SlidersHorizontal, label: '设置', to: '/settings' },
];

export const mobileLinks = navLinks;

export function RailIdentity({
  compact,
  user,
}: {
  compact: boolean;
  user?: Pick<ApiUser, 'name' | 'username' | 'avatarMedia'>;
}) {
  const displayName = user?.name || user?.username || '调查员';
  const avatarMedia = useMediaSource(user?.avatarMedia);
  return (
    <ActionTooltip content="前往设置" side="right">
      <Link
        to="/settings"
        search={{ section: 'profile' }}
        className={[
          'mt-4 grid h-12 cursor-pointer items-center overflow-hidden rounded-control outline-none transition-[width,background-color] duration-300 ease-out hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
          compact ? 'w-11' : 'w-full',
          compact ? 'grid-cols-[44px_0px]' : 'grid-cols-[44px_minmax(0,1fr)] gap-3',
        ].join(' ')}
        aria-label="前往设置"
      >
        <span className="grid size-11 place-items-center">
          <Avatar className="size-9 rounded-full">
            {avatarMedia.url ? <AvatarImage src={avatarMedia.url} alt="用户头像" /> : null}
            <AvatarFallback className="rounded-full bg-surface-muted text-xs font-semibold text-accent">
              {displayName.slice(0, 1)}
            </AvatarFallback>
          </Avatar>
        </span>
        <span
          className={[
            'overflow-hidden whitespace-nowrap text-left transition-opacity duration-150',
            compact ? 'w-0 opacity-0' : 'w-auto opacity-100 delay-150',
          ].join(' ')}
        >
          <span className="block truncate text-sm font-medium">{displayName}</span>
          {user?.username ? (
            <span className="block truncate text-xs text-text-muted">@{user.username}</span>
          ) : null}
        </span>
      </Link>
    </ActionTooltip>
  );
}

export function RailLink({
  compact = false,
  icon: Icon,
  label,
  to,
}: AppNavLink & { compact?: boolean }) {
  return (
    <ActionTooltip content={compact ? label : undefined} side="right">
      <Link
        to={to}
        preload="intent"
        className={[
          'group grid h-10 items-center overflow-hidden rounded-control text-base font-medium tracking-normal text-text outline-none transition-colors duration-200 hover:bg-surface-muted hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent [&.active]:bg-accent/15 [&.active]:text-accent',
          compact ? 'w-10 grid-cols-[40px_0px]' : 'w-full grid-cols-[40px_minmax(0,1fr)]',
        ].join(' ')}
        aria-label={label}
      >
        <span className="grid size-10 place-items-center">
          <Icon className="icon-stroke size-5 shrink-0" aria-hidden="true" />
        </span>
        <span
          className={[
            'overflow-hidden whitespace-nowrap transition-opacity duration-150',
            compact ? 'w-0 opacity-0' : 'w-auto opacity-100 delay-150',
          ].join(' ')}
        >
          {label}
        </span>
      </Link>
    </ActionTooltip>
  );
}

export function MobileLink({ icon: Icon, label, to }: AppNavLink) {
  return (
    <Link
      to={to}
      preload="intent"
      className="flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-2xs font-medium text-text-muted outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent [&.active]:text-accent"
      aria-label={label}
    >
      <Icon className="icon-stroke size-4" aria-hidden="true" />
      <span className="max-w-full truncate">{label}</span>
    </Link>
  );
}
