import { cn } from '../lib/utils';

export function BrandLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('h-6 w-6 shrink-0', className)}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="7" fill="var(--gray-12)" />
      <path
        d="M7.5 10.5C7.5 9.6 8.2 8.9 9.1 9C11.4 9.3 13.8 10.1 15.3 11.4V20.5C13.4 19.5 10.8 19 8.5 19.2C7.9 19.3 7.5 18.8 7.5 18.2V10.5Z"
        fill="var(--gray-1)"
      />
      <path
        d="M24.5 10.5C24.5 9.6 23.8 8.9 22.9 9C20.6 9.3 18.2 10.1 16.7 11.4V20.5C18.6 19.5 21.2 19 23.5 19.2C24.1 19.3 24.5 18.8 24.5 18.2V10.5Z"
        fill="var(--gray-4)"
      />
      <path
        d="M8.5 23.8C11 22.7 13.5 22.7 16 23.5C18.5 24.3 21 24.3 23.5 23.2"
        stroke="var(--gray-5)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
