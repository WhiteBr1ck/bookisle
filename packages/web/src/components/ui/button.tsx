import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  't-btn inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8 disabled:pointer-events-none disabled:opacity-50 select-none',
  {
    variants: {
      variant: {
        primary: 'bg-gray-12 text-gray-1 border border-gray-12 hover:bg-gray-11 hover:border-gray-11',
        secondary: 'bg-card text-gray-12 border border-gray-6 hover:bg-gray-3 hover:border-gray-7',
        subtle: 'bg-well text-gray-12 border border-transparent hover:bg-gray-4',
        ghost: 'bg-transparent text-gray-11 border border-transparent hover:bg-gray-3 hover:text-gray-12',
        accentSoft: 'bg-well text-gray-12 border border-gray-6 hover:bg-gray-4 hover:border-gray-7',
        destructive: 'bg-gray-12 text-gray-1 border border-gray-12 hover:bg-gray-11',
        destructiveSoft: 'bg-card text-crimson-11 border border-gray-6 hover:bg-gray-3 hover:border-gray-7',
      },
      size: {
        sm: 'h-7 px-2.5 text-xs',
        md: 'h-8 px-3 text-base',
        lg: 'h-9 px-4 text-base',
        icon: 'h-8 w-8 p-0 text-base',
        iconSm: 'h-7 w-7 p-0 text-xs',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
);
Button.displayName = 'Button';
