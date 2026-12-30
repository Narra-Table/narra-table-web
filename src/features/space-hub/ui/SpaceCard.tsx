import { useNavigate } from '@tanstack/react-router';
import { AlertTriangle, Archive, Shield } from 'lucide-react';
import { useMediaSource } from '@/features/resources';
import type { SpaceCardLayout } from '@/lib/spaceCardLayout';
import type { SpaceListItem } from '../model/types';
import { SpaceQuickActionsMenu } from './SpaceQuickActionsMenu';

const COVER_ACCENTS = [
  'bg-accent/15 text-accent',
  'bg-info/15 text-info',
  'bg-success/15 text-success',
  'bg-warning/15 text-warning',
] as const;

function spaceInitial(name: string): string {
  return (name.trim() || '空').slice(0, 1).toUpperCase();
}

export function SpaceCard({
  space,
  layoutHash,
  cardLayout,
  fallbackLandscape,
  pinned,
  onTogglePin,
}: {
  space: SpaceListItem;
  layoutHash: number;
  cardLayout: SpaceCardLayout;
  fallbackLandscape: boolean;
  pinned: boolean;
  onTogglePin: () => void;
}) {
  const navigate = useNavigate();
  const coverMedia = useMediaSource(
    space.coverMedia ??
      (space.avatar?.trim() ? { kind: 'external', url: space.avatar.trim() } : undefined),
  );
  const coverUrl = coverMedia.url;
  const isLandscape = cardLayout === 'mixed' && fallbackLandscape;
  const cardAspect = (
    isLandscape
      ? ['aspect-[4/3]', 'aspect-[3/2]', 'aspect-[16/10]']
      : ['aspect-[3/4]', 'aspect-[2/3]', 'aspect-[4/5]']
  )[Math.floor(layoutHash / 2) % 3];
  const cardWidth =
    'w-full sm:w-[calc((100%-24px)/2)] lg:w-[calc((100%-48px)/3)] min-[1440px]:w-[calc((100%-72px)/4)]';
  const accentVariant = COVER_ACCENTS[Math.abs(layoutHash) % COVER_ACCENTS.length]!;
  const initial = spaceInitial(space.name || '');

  function enter() {
    if (!space.spaceId) return;
    void navigate({ to: '/spaces/$spaceId', params: { spaceId: space.spaceId } });
  }

  return (
    <article
      data-space-card
      role="link"
      tabIndex={0}
      aria-label={space.name || '未命名空间'}
      onClick={() => enter()}
      onKeyDown={(event) => {
        if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
          event.preventDefault();
          enter();
        }
      }}
      className={`group relative mb-6 cursor-pointer overflow-hidden rounded-home-card border border-border-subtle bg-surface transition-colors duration-200 hover:border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${cardWidth} ${cardAspect}`}
    >
      {coverUrl ? (
        <img
          src={coverUrl}
          alt={space.name || '空间封面'}
          loading="lazy"
          draggable={false}
          className="absolute inset-0 size-full select-none object-cover transition-transform duration-500 group-hover:scale-105"
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 overflow-hidden bg-surface-muted transition-transform duration-500 group-hover:scale-105"
        >
          <div className="absolute -top-8 -right-8 size-36 rounded-full bg-surface/60" />
          <div className="absolute inset-0 grid place-items-center pb-10">
            <div
              className={`grid size-20 place-items-center rounded-card text-3xl font-bold ${accentVariant}`}
            >
              {initial}
            </div>
          </div>
        </div>
      )}
      <div className="absolute inset-0 bg-linear-to-b from-transparent via-transparent to-app-bg/40" />

      <SpaceQuickActionsMenu pinned={pinned} onTogglePin={onTogglePin} />

      <div className="absolute inset-x-0 bottom-0 z-10 bg-linear-to-t from-app-bg via-app-bg/85 to-transparent px-4 pt-20 pb-4">
        <div className="flex items-center gap-1.5">
          <h2 className="min-w-0 truncate text-xl font-semibold text-text transition-colors group-hover:text-accent">
            {space.name || '未命名空间'}
          </h2>
        </div>

        {space.description?.trim() ? (
          <p className="mt-1.5 line-clamp-2 text-xs text-text-muted">{space.description.trim()}</p>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-muted">
          {space.pluginId ? (
            <span className="inline-flex items-center gap-1 rounded-sm bg-surface/85 px-2 py-0.5 font-medium text-accent backdrop-blur-xs">
              <Shield className="icon-stroke size-3.5" aria-hidden="true" />
              {space.pluginId.toUpperCase()}
              {space.pluginVersion ? ` v${space.pluginVersion}` : ''}
            </span>
          ) : null}
          {space.archived ? (
            <span className="inline-flex items-center gap-1 rounded-sm bg-surface-muted/90 px-2 py-0.5 text-text-muted">
              <Archive className="icon-stroke size-3.5" aria-hidden="true" />
              已归档
            </span>
          ) : null}
          {space.frozen ? (
            <span className="inline-flex items-center gap-1 rounded-sm bg-warning/15 px-2 py-0.5 text-warning">
              <AlertTriangle className="icon-stroke size-3.5" aria-hidden="true" />
              版本冻结
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}
