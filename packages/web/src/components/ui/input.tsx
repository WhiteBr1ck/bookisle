import * as React from 'react';
import { cn } from '../../lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-8 w-full rounded-[6px] border border-gray-6 bg-card px-2.5 text-base text-gray-12 placeholder:text-gray-9 transition-colors duration-150 focus-visible:border-gray-9 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8 disabled:cursor-not-allowed disabled:bg-gray-2 disabled:text-gray-9',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
