import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import * as React from 'react';
import { cn } from '@/lib/classNames';

const TooltipProviderPresenceContext = React.createContext(false);

function TooltipProvider({
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipProviderPresenceContext value={true}>
      <TooltipPrimitive.Provider {...props}>{children}</TooltipPrimitive.Provider>
    </TooltipProviderPresenceContext>
  );
}

const Tooltip = TooltipPrimitive.Root;

const TooltipTrigger = TooltipPrimitive.Trigger;

const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 6, children, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn(
        'z-60 origin-(--radix-tooltip-content-transform-origin) rounded-control border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text shadow-md animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
        className,
      )}
      {...props}
    >
      {children}
    </TooltipPrimitive.Content>
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = TooltipPrimitive.Content.displayName;

export interface ActionTooltipProps {
  content?: React.ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  disabled?: boolean;
  children: React.ReactElement;
}

function ActionTooltip({
  content,
  side = 'top',
  align = 'center',
  disabled = false,
  children,
}: ActionTooltipProps) {
  const hasProvider = React.useContext(TooltipProviderPresenceContext);

  if (!content || disabled) {
    return children;
  }

  const tooltip = (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align}>
        {content}
      </TooltipContent>
    </Tooltip>
  );

  if (hasProvider) {
    return tooltip;
  }

  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={120}>
      {tooltip}
    </TooltipProvider>
  );
}

export { ActionTooltip, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
