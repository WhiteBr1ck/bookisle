import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { motion } from 'motion/react';
import { cn, MOTION_TRANSITION } from '../../lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export const DialogOverlay = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      't-overlay fixed inset-0 z-50 bg-black/25 backdrop-blur-md dark:bg-black/55',
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = 'DialogOverlay';

export interface DialogContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  size?: 'sm' | 'md' | 'lg';
}

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, size = 'md', ...props }, ref) => {
  const widthClass =
    size === 'sm' ? 'max-w-[400px]' : size === 'lg' ? 'max-w-[640px]' : 'max-w-[480px]';

  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none focus:outline-none"
        {...props}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, filter: 'blur(2px)' }}
          animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
          exit={{ opacity: 0, scale: 0.96, filter: 'blur(2px)' }}
          transition={MOTION_TRANSITION}
          className={cn(
            't-modal pointer-events-auto relative flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-[8px] border border-gray-6 bg-card shadow-floating',
            widthClass,
            className,
          )}
        >
          {children}
        </motion.div>
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});
DialogContent.displayName = 'DialogContent';

export function DialogHeader({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-gray-6 bg-rail px-4 py-3">
      <DialogPrimitive.Title className="truncate text-base font-semibold text-gray-12">
        {title}
      </DialogPrimitive.Title>
      <div className="flex items-center gap-1.5">
        {children}
        <DialogPrimitive.Close
          onClick={onClose}
          className="t-btn inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-gray-11 hover:bg-gray-4 hover:text-gray-12 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8"
          aria-label="Close"
        >
          <X className="h-4 w-4" strokeWidth={1.6} />
        </DialogPrimitive.Close>
      </div>
    </div>
  );
}

export const DialogDescription = DialogPrimitive.Description;
