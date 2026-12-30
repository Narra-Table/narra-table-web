import { Pin, PinOff } from 'lucide-react';
import { ActionTooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/classNames';

export function SpaceQuickActionsMenu({
  pinned,
  onTogglePin,
}: {
  pinned: boolean;
  onTogglePin: () => void;
}) {
  const label = pinned ? '取消置顶' : '置顶空间';

  return (
    <div className="absolute top-3 right-3 z-20" onClick={(event) => event.stopPropagation()}>
      <ActionTooltip content={label}>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pinned}
          onClick={onTogglePin}
          className={cn(
            'grid size-8 cursor-pointer place-items-center rounded-control border transition-colors focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
            pinned
              ? 'border-accent/40 bg-surface/95 text-accent opacity-100 hover:bg-surface'
              : 'border-border-subtle bg-surface/85 text-text-muted opacity-100 hover:border-border hover:bg-surface hover:text-text sm:opacity-75 sm:group-hover:opacity-100',
          )}
        >
          {pinned ? (
            <PinOff className="icon-stroke size-4" aria-hidden="true" />
          ) : (
            <Pin className="icon-stroke size-4" aria-hidden="true" />
          )}
        </button>
      </ActionTooltip>
    </div>
  );
}
