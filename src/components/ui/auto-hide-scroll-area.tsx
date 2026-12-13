import * as ScrollArea from '@radix-ui/react-scroll-area';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/classNames';

export function AutoHideScrollArea({
  children,
  className,
  ...viewportProps
}: ComponentProps<typeof ScrollArea.Viewport>) {
  return (
    <ScrollArea.Root
      type="scroll"
      scrollHideDelay={1200}
      className={cn('relative min-h-0 flex-1 overflow-hidden', className)}
    >
      <ScrollArea.Viewport {...viewportProps} className="size-full [&>div]:block!">
        {children}
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar
        forceMount
        orientation="vertical"
        className="flex w-2 touch-none select-none p-0.5 opacity-0 transition-opacity duration-300 data-[state=hidden]:pointer-events-none data-[state=visible]:opacity-100"
      >
        <ScrollArea.Thumb className="relative flex-1 bg-border" />
      </ScrollArea.Scrollbar>
    </ScrollArea.Root>
  );
}
