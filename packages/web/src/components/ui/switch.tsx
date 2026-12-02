import * as React from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '../../lib/utils';

export const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={cn(
      'peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-gray-6 bg-gray-4 p-[2px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-gray-12 data-[state=checked]:bg-gray-12',
      className,
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb className="t-toggle-thumb pointer-events-none block h-3.5 w-3.5 rounded-full bg-gray-1 data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0" />
  </SwitchPrimitive.Root>
));
Switch.displayName = 'Switch';
