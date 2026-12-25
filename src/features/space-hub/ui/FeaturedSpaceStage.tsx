import { useNavigate } from '@tanstack/react-router';
import { AlertTriangle, Archive, ArrowUpRight, Shield } from 'lucide-react';
import { useMediaSource } from '@/features/resources';
import type { SpaceListItem } from '../model/types';
import { SpaceQuickActionsMenu } from './SpaceQuickActionsMenu';

function spaceInitial(name: string): string {
  return (name.trim() || '空').slice(0, 1).toUpperCase();
}

function spaceCode(spaceId: string): string {
  const cleaned = spaceId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return cleaned ? `#${cleaned.slice(-4).padStart(4, '0')}` : '#0000';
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
  const code = spaceCode(space.spaceId);

  function enterSpace() {
    if (!space.spaceId) return;
    void navigate({ to: '/spaces/$spaceId', params: { spaceId: space.spaceId } });
  }

  return (
    <section
      onClick={enterSpace}
      className="group relative isolate min-h-72 cursor-pointer overflow-hidden rounded-home-card border border-border-subtle bg-surface transition-colors hover:border-border"
    >
      <SpaceQuickActionsMenu pinned={pinned} onTogglePin={onTogglePin} />
      {coverUrl ? (
        <img
          src={coverUrl}
          alt=""
          className="absolute inset-0 -z-20 size-full object-cover transition-transform duration-700 group-hover:scale-105"
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-20 overflow-hidden bg-surface-muted transition-transform duration-700 group-hover:scale-105"
        >
          <div className="absolute inset-y-6 right-6 hidden w-56 rounded-card border border-border-subtle bg-surface/85 sm:flex sm:flex-col sm:items-center sm:justify-center sm:gap-2">
            <span className="grid size-20 place-items-center rounded-card bg-accent/15 text-3xl font-bold text-accent">
              {initial}
            </span>
            <span className="text-2xs font-medium tracking-widest text-text-muted">{code}</span>
          </div>
        </div>
      )}
      <div className="absolute inset-0 -z-10 bg-linear-to-r from-app-bg via-app-bg/70 to-transparent" />

      <div className="flex min-h-72 max-w-2xl flex-col px-6 pt-8 pb-10 sm:px-8 sm:pt-10 sm:pb-12">
        <h2 className="max-w-xl text-3xl/tight font-bold text-text transition-colors group-hover:text-accent">
          {space.name}
        </h2>
        {space.description?.trim() ? (
          <p className="mt-2 max-w-xl line-clamp-2 text-sm text-text-muted">
            {space.description.trim()}
          </p>
        ) : null}
        <div className="mt-auto translate-y-5">
          <div className="mt-3 flex flex-wrap items-center gap-2.5 text-xs text-text-muted">
            {space.pluginId ? (
              <span className="flex items-center gap-1.5 rounded-control bg-surface/85 px-2.5 py-1 font-medium text-accent backdrop-blur-xs">
                <Shield className="icon-stroke size-4 text-accent" />
                主规则：{space.pluginId.toUpperCase()}
                {space.pluginVersion ? ` v${space.pluginVersion}` : ''}
              </span>
            ) : null}
            {space.archived ? (
              <span className="flex items-center gap-1.5 rounded-control bg-surface-muted/90 px-2.5 py-1 text-text-muted">
                <Archive className="icon-stroke size-4" />
                已归档
              </span>
            ) : null}
            {space.frozen ? (
              <span className="flex items-center gap-1.5 rounded-control bg-warning/15 px-2.5 py-1 text-warning">
                <AlertTriangle className="icon-stroke size-4" />
                插件版本不兼容，当前仅历史可读
              </span>
            ) : null}
          </div>

          <div className="mt-3">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                enterSpace();
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-control bg-accent px-5 py-2.5 text-sm font-semibold text-accent-text transition-opacity hover:opacity-90"
            >
              进入空间
              <ArrowUpRight className="icon-stroke size-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
