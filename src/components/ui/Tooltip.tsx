import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import type { ComponentProps, ReactNode } from 'react';

export const TooltipProvider = TooltipPrimitive.Provider;
export const TooltipRoot = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;
export const TooltipPortal = TooltipPrimitive.Portal;

export function TooltipContent({
  className = '',
  sideOffset = 6,
  children,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        className={`tooltip-fade-in z-50 select-none rounded-xl bg-[#18221E] dark:bg-[#EEF3F0] px-2.5 py-1.5 text-[11px] font-medium text-[#EEF3F0] dark:text-[#18221E] shadow-md shadow-black/15 ${className}`}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="fill-[#18221E] dark:fill-[#EEF3F0]" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export function AppTooltip({
  label,
  side = 'bottom',
  align = 'center',
  children,
}: {
  label: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  children: ReactNode;
}) {
  return (
    <TooltipRoot>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align}>
        {label}
      </TooltipContent>
    </TooltipRoot>
  );
}
