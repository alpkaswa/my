import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ComponentProps } from 'react';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export function DialogOverlay({
  className = '',
  ...props
}: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      className={`fixed inset-0 z-50 bg-black/45 backdrop-blur-xs transition-opacity duration-150 data-[state=open]:opacity-100 data-[state=closed]:opacity-0 ${className}`}
      {...props}
    />
  );
}

export function DialogContent({
  className = '',
  children,
  preventDismiss = false,
  onEscapeKeyDown,
  onPointerDownOutside,
  onInteractOutside,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
  preventDismiss?: boolean;
}) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none">
        <DialogPrimitive.Content
          onEscapeKeyDown={(e) => {
            if (preventDismiss) e.preventDefault();
            onEscapeKeyDown?.(e);
          }}
          onPointerDownOutside={(e) => {
            if (preventDismiss) e.preventDefault();
            onPointerDownOutside?.(e);
          }}
          onInteractOutside={(e) => {
            if (preventDismiss) e.preventDefault();
            onInteractOutside?.(e);
          }}
          className={`pointer-events-auto w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 shadow-xl overscroll-contain focus:outline-none ${className}`}
          {...props}
        >
          {children}
        </DialogPrimitive.Content>
      </div>
    </DialogPortal>
  );
}

export function DialogTitle({
  className = '',
  ...props
}: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={`font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0] ${className}`}
      {...props}
    />
  );
}

export function DialogDescription({
  className = '',
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={`mt-2.5 text-sm leading-relaxed text-[#52605A] dark:text-[#9EB0A8] ${className}`}
      {...props}
    />
  );
}

export function SheetContent({
  className = '',
  children,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPortal>
      <DialogOverlay className="bg-black/35" />
      <DialogPrimitive.Content
        className={`sheet-slide-right fixed top-0 right-0 bottom-0 z-50 w-full max-w-[340px] sm:max-w-sm bg-white dark:bg-[#19201E] border-l border-[#DCE4DF] dark:border-[#2B3632] h-full overflow-y-auto overscroll-contain p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:p-6 shadow-xl shadow-black/15 focus:outline-none ${className}`}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

