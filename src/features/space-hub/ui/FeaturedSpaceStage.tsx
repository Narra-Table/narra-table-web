import { useNavigate } from '@tanstack/react-router';
import { AlertTriangle, Archive, ArrowUpRight, Shield } from 'lucide-react';
import { useMediaSource } from '@/features/resources';
import type { SpaceListItem } from '../model/types';
import { SpaceQuickActionsMenu } from './SpaceQuickActionsMenu';

function spaceInitial(name: string): string {
  return (name.trim() || '空').slice(0, 1).toUpperCase();
}

export function FeaturedSpaceStage({
  space,
  pinned,
  onTogglePin,
}: {
  space: SpaceListItem;
  pinned: boolean;
  onTogglePin: () => void;
}) {
  const navigate = useNavigate();
  const coverMedia = useMediaSource(
    space.coverMedia ??
      (space.avatar?.trim() ? { kind: 'external', url: space.avatar.trim() } : undefined),
  );
  const coverUrl = coverMedia.url;
  const initial = spaceInitial(space.name || '');

  function enterSpace() {
    if (!space.spaceId) return;
    void navigate({ to: '/spaces/$spaceId', params: { spaceId: space.spaceId } });
  }

  return (
    <section
      role="link"
      tabIndex={0}
      aria-label={space.name || '未命名空间'}
      onClick={enterSpace}
      onKeyDown={(event) => {
        if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
          event.preventDefault();
          enterSpace();
        }
      }}
      className="group relative isolate min-h-72 cursor-pointer overflow-hidden rounded-home-card border border-border-subtle bg-surface transition-colors hover:border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
    >
      <SpaceQuickActionsMenu pinned={pinned} onTogglePin={onTogglePin} />
      {coverUrl ? (
        <img
          src={coverUrl}
          alt=""
          draggable={false}
          className="absolute inset-0 -z-20 size-full select-none object-cover transition-transform duration-700 group-hover:scale-105"
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-20 overflow-hidden bg-surface-muted transition-transform duration-700 group-hover:scale-105"
        >
          <div className="absolute inset-y-6 right-6 hidden w-56 rounded-card border border-border-subtle bg-surface/85 sm:flex sm:items-center sm:justify-center">
            <span className="grid size-20 place-items-center rounded-card bg-accent/15 text-3xl font-bold text-accent">
              {initial}
            </span>
          </div>
        </div>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-linear-to-r from-app-bg via-app-bg/70 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-full max-w-2xl bg-linear-to-r from-surface via-surface/90 to-transparent"
      />

      <div className="flex min-h-72 max-w-2xl flex-col px-6 py-7 sm:p-8">
        <h2 className="max-w-xl text-3xl/tight font-bold text-text transition-colors group-hover:text-accent">
          {space.name}
        </h2>
        {space.description?.trim() ? (
          <p className="mt-2 max-w-xl line-clamp-2 text-sm text-text-muted">
            {space.description.trim()}
          </p>
        ) : null}
        <div className="mt-auto flex flex-col gap-3 pt-6">
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            {space.pluginId ? (
              <span className="inline-flex items-center gap-1.5 rounded-sm bg-surface/85 px-2.5 py-1 font-medium text-accent backdrop-blur-xs">
                <Shield className="icon-stroke size-4 text-accent" aria-hidden="true" />
                {space.pluginId.toUpperCase()}
                {space.pluginVersion ? ` v${space.pluginVersion}` : ''}
              </span>
            ) : null}
            {space.archived ? (
              <span className="inline-flex items-center gap-1.5 rounded-sm bg-surface-muted/90 px-2.5 py-1 text-text-muted">
                <Archive className="icon-stroke size-4" aria-hidden="true" />
                已归档
              </span>
            ) : null}
            {space.frozen ? (
              <span className="inline-flex items-center gap-1.5 rounded-sm bg-warning/15 px-2.5 py-1 text-warning">
                <AlertTriangle className="icon-stroke size-4" aria-hidden="true" />
                版本冻结
              </span>
            ) : null}
          </div>

          <div>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                enterSpace();
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-control bg-accent px-5 py-2.5 text-sm font-semibold text-accent-text outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
              进入空间
              <ArrowUpRight className="icon-stroke size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
