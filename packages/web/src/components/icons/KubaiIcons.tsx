import * as React from 'react';
import { cn } from '../../lib/utils';

export type KubaiIconName =
  | 'ledger'
  | 'overview'
  | 'transactions'
  | 'calendar'
  | 'aa'
  | 'collaboration'
  | 'settings'
  | 'expense'
  | 'income'
  | 'net'
  | 'reimbursement';

/**
 * Tier 1 — Kubai-inspired multi-layer dimensional SVG icons.
 * Back layer: soft vertical gradient + subtle shadow depth.
 * Front layer: crisp elevated geometry + specular top-edge highlight + subtle hover lift.
 * Uses pure monochrome Radix gray tokens (adapts automatically in Dark Mode).
 */
export function KubaiIcon({
  name,
  className,
  size = 20,
}: {
  name: KubaiIconName;
  className?: string;
  size?: number;
}) {
  const uid = React.useId().replace(/:/g, '');
  const backGrad = `kb-back-${uid}`;
  const frontGrad = `kb-front-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('kubai-t1 shrink-0 overflow-visible', className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={backGrad} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--gray-7)" />
          <stop offset="100%" stopColor="var(--gray-9)" />
        </linearGradient>
        <linearGradient id={frontGrad} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--gray-12)" />
          <stop offset="100%" stopColor="var(--gray-10)" />
        </linearGradient>
      </defs>

      {name === 'ledger' && (
        <>
          <rect x="6" y="4.5" width="14.5" height="16.5" rx="3" fill={`url(#${backGrad})`} opacity="0.48" />
          <g className="kubai-front">
            <rect x="3.5" y="3" width="14.5" height="17" rx="3" fill={`url(#${frontGrad})`} />
            <path d="M7.2 3V20" stroke="var(--gray-1)" strokeWidth="1.2" opacity="0.55" />
            <path d="M9.6 8.2H14.8" stroke="var(--gray-1)" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M9.6 11.8H14.8" stroke="var(--gray-1)" strokeWidth="1.5" strokeLinecap="round" opacity="0.82" />
            <path d="M9.6 15.4H12.8" stroke="var(--gray-1)" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
          </g>
        </>
      )}

      {name === 'overview' && (
        <>
          <rect x="3" y="4" width="18" height="16" rx="4" fill={`url(#${backGrad})`} opacity="0.45" />
          <g className="kubai-front">
            <rect x="3" y="3" width="8.5" height="9" rx="2.5" fill={`url(#${frontGrad})`} />
            <rect x="13" y="3" width="8" height="5.5" rx="2" fill={`url(#${frontGrad})`} opacity="0.72" />
            <rect x="13" y="10" width="8" height="10" rx="2.5" fill={`url(#${frontGrad})`} />
            <rect x="3" y="13.5" width="8.5" height="6.5" rx="2" fill={`url(#${frontGrad})`} opacity="0.72" />
            <path d="M5.5 6.5H9" stroke="var(--gray-1)" strokeWidth="1.2" strokeLinecap="round" opacity="0.9" />
          </g>
        </>
      )}

      {name === 'transactions' && (
        <>
          <rect x="5" y="4.5" width="16" height="16" rx="3.5" fill={`url(#${backGrad})`} opacity="0.45" />
          <g className="kubai-front">
            <rect x="3" y="3" width="15.5" height="17" rx="3.5" fill={`url(#${frontGrad})`} />
            <path d="M6.8 8H14.6" stroke="var(--gray-1)" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M6.8 11.8H14.6" stroke="var(--gray-1)" strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
            <path d="M6.8 15.6H11.5" stroke="var(--gray-1)" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
          </g>
        </>
      )}

      {name === 'calendar' && (
        <>
          <rect x="3.5" y="5.5" width="17" height="15.5" rx="3.5" fill={`url(#${backGrad})`} opacity="0.5" />
          <g className="kubai-front">
            <path d="M3.5 9.2C3.5 7 5.2 5.3 7.4 5.3H16.6C18.8 5.3 20.5 7 20.5 9.2V10.5H3.5V9.2Z" fill={`url(#${frontGrad})`} />
            <rect x="7.5" y="2.8" width="2" height="4.2" rx="1" fill="var(--gray-12)" />
            <rect x="14.5" y="2.8" width="2" height="4.2" rx="1" fill="var(--gray-12)" />
            <rect x="6.5" y="13" width="3" height="3" rx="0.9" fill="var(--gray-12)" />
            <rect x="10.8" y="13" width="3" height="3" rx="0.9" fill="var(--gray-11)" opacity="0.65" />
            <rect x="15.1" y="13" width="2.4" height="3" rx="0.9" fill="var(--gray-11)" opacity="0.4" />
          </g>
        </>
      )}

      {name === 'aa' && (
        <>
          <circle cx="15" cy="14.5" r="6.5" fill={`url(#${backGrad})`} opacity="0.5" />
          <g className="kubai-front">
            <circle cx="9.5" cy="10" r="6.5" fill={`url(#${frontGrad})`} />
            <path d="M7.2 10H11.8M9.5 7.7V12.3" stroke="var(--gray-1)" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M13.5 14.5H17.2" stroke="var(--gray-12)" strokeWidth="1.5" strokeLinecap="round" />
          </g>
        </>
      )}

      {name === 'collaboration' && (
        <>
          <circle cx="16.2" cy="8.5" r="3.2" fill={`url(#${backGrad})`} opacity="0.65" />
          <path d="M12.5 19.5C12.5 16.5 14.5 14.6 17.2 14.6C19.5 14.6 21 16 21 18.4V19.5H12.5Z" fill={`url(#${backGrad})`} opacity="0.55" />
          <g className="kubai-front">
            <circle cx="9.2" cy="8.2" r="3.7" fill={`url(#${frontGrad})`} />
            <path d="M3 19.5C3 15.8 5.7 13.5 9.2 13.5C12.7 13.5 15.4 15.8 15.4 19.5H3Z" fill={`url(#${frontGrad})`} />
          </g>
        </>
      )}

      {name === 'settings' && (
        <>
          <circle cx="12" cy="12" r="8.5" fill={`url(#${backGrad})`} opacity="0.4" />
          <g className="kubai-front">
            <path
              d="M10.4 3.5H13.6L14.2 5.9C14.8 6.1 15.4 6.4 15.9 6.8L18.2 5.9L19.8 8.7L18 10.4C18.1 11 18.1 11.7 18.1 12C18.1 12.3 18.1 13 18 13.6L19.8 15.3L18.2 18.1L15.9 17.2C15.4 17.6 14.8 17.9 14.2 18.1L13.6 20.5H10.4L9.8 18.1C9.2 17.9 8.6 17.6 8.1 17.2L5.8 18.1L4.2 15.3L6 13.6C5.9 13 5.9 12.3 5.9 12C5.9 11.7 5.9 11 6 10.4L4.2 8.7L5.8 5.9L8.1 6.8C8.6 6.4 9.2 6.1 9.8 5.9L10.4 3.5Z"
              fill={`url(#${frontGrad})`}
            />
            <circle cx="12" cy="12" r="2.7" fill="var(--gray-1)" />
          </g>
        </>
      )}

      {name === 'expense' && (
        <>
          <rect x="4.5" y="5" width="16.5" height="14.5" rx="3.5" fill={`url(#${backGrad})`} opacity="0.45" />
          <g className="kubai-front">
            <rect x="3" y="4" width="16" height="13.5" rx="3.5" fill={`url(#${frontGrad})`} />
            <path d="M8 13.5L13.8 7.7M13.8 7.7H9.4M13.8 7.7V12.1" stroke="var(--gray-1)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </>
      )}

      {name === 'income' && (
        <>
          <rect x="4.5" y="5" width="16.5" height="14.5" rx="3.5" fill={`url(#${backGrad})`} opacity="0.45" />
          <g className="kubai-front">
            <rect x="3" y="4" width="16" height="13.5" rx="3.5" fill={`url(#${frontGrad})`} />
            <path d="M13.8 7.7L8 13.5M8 13.5H12.4M8 13.5V9.1" stroke="var(--gray-1)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </>
      )}

      {name === 'net' && (
        <>
          <rect x="3" y="4.5" width="18" height="15" rx="3.5" fill={`url(#${backGrad})`} opacity="0.42" />
          <g className="kubai-front">
            <rect x="5" y="11" width="3.2" height="7" rx="1.2" fill={`url(#${frontGrad})`} opacity="0.72" />
            <rect x="10.4" y="7.5" width="3.2" height="10.5" rx="1.2" fill={`url(#${frontGrad})`} />
            <rect x="15.8" y="4.5" width="3.2" height="13.5" rx="1.2" fill={`url(#${frontGrad})`} />
          </g>
        </>
      )}

      {name === 'reimbursement' && (
        <>
          <rect x="5" y="4" width="14" height="16.5" rx="3" fill={`url(#${backGrad})`} opacity="0.45" />
          <g className="kubai-front">
            <path d="M5 5.5C5 4.1 6.1 3 7.5 3H16.5C17.9 3 19 4.1 19 5.5V19.5L16.5 17.8L14 19.5L11.5 17.8L9 19.5L6.5 17.8L5 19V5.5Z" fill={`url(#${frontGrad})`} />
            <path d="M8.5 8.2H15.5M8.5 11.6H13.5" stroke="var(--gray-1)" strokeWidth="1.5" strokeLinecap="round" />
          </g>
        </>
      )}
    </svg>
  );
}

export type DuotoneIconName =
  | 'overview'
  | 'chart'
  | 'mix'
  | 'list'
  | 'split'
  | 'members'
  | 'calendar'
  | 'templates'
  | 'reimburse'
  | 'batch'
  | 'ledger'
  | 'audit'
  | 'settings'
  | 'export'
  | 'balance'
  | 'simplify'
  | 'pairwise'
  | 'history'
  | 'invite'
  | 'categories'
  | 'accounts'
  | 'tags'
  | 'recurring'
  | 'preferences'
  | 'ai'
  | 'guide';

/**
 * Tier 2 — Duotone medium-stroke icons (`16px`, translucent fill + crisp `1.6px` stroke)
 * Used in Secondary Sidebar links, horizontal sub-tabs, and Card section headers.
 */
export function DuotoneIcon({
  name,
  className,
  size = 16,
}: {
  name: DuotoneIconName;
  className?: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('shrink-0', className)}
      aria-hidden="true"
    >
      {name === 'overview' && (
        <>
          <rect x="2.5" y="2.5" width="6.2" height="6.8" rx="1.6" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.5" />
          <rect x="11.3" y="2.5" width="6.2" height="4.8" rx="1.6" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.5" />
          <rect x="11.3" y="9.7" width="6.2" height="7.8" rx="1.6" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.5" />
          <rect x="2.5" y="11.7" width="6.2" height="5.8" rx="1.6" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.5" />
        </>
      )}

      {name === 'chart' && (
        <>
          <rect x="3" y="10" width="3.5" height="7.5" rx="1" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
          <rect x="8.25" y="4.5" width="3.5" height="13" rx="1" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
          <rect x="13.5" y="7.5" width="3.5" height="10" rx="1" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
        </>
      )}

      {name === 'mix' && (
        <>
          <circle cx="10" cy="10" r="7.2" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 2.8V10H17.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {name === 'list' && (
        <>
          <rect x="3" y="3.5" width="14" height="13" rx="2.5" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M6.5 7.5H13.5M6.5 10.5H13.5M6.5 13.5H10.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {name === 'split' && (
        <>
          <circle cx="7.8" cy="10" r="4.8" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="12.6" cy="10" r="4.8" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeWidth="1.5" />
        </>
      )}

      {name === 'members' && (
        <>
          <circle cx="8" cy="6.8" r="2.8" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3 16.5C3 13.8 5.2 12 8 12C10.8 12 13 13.8 13 16.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="14.2" cy="7.5" r="2" stroke="currentColor" strokeWidth="1.4" />
          <path d="M14.5 12.2C16.2 12.6 17.5 14 17.5 16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </>
      )}

      {name === 'calendar' && (
        <>
          <rect x="2.8" y="4.2" width="14.4" height="13" rx="2.5" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M2.8 8.2H17.2M6.5 2.4V5M13.5 2.4V5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {name === 'templates' && (
        <path
          d="M11 2.5L4.5 11H10L9 17.5L15.5 9H10L11 2.5Z"
          fill="currentColor"
          fillOpacity="0.14"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      )}

      {name === 'reimburse' && (
        <>
          <path d="M4.5 3.5H15.5V16.8L13.2 15.2L10 16.8L6.8 15.2L4.5 16.8V3.5Z" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M7.5 7.5H12.5M7.5 10.8H11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {name === 'batch' && (
        <>
          <rect x="3" y="3" width="11" height="11" rx="2" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.5" />
          <path d="M6.2 8.5L7.9 10.2L11 6.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M7.5 17H15C16.1 17 17 16.1 17 15V7.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {name === 'ledger' && (
        <>
          <rect x="3.5" y="2.8" width="13" height="14.4" rx="2.2" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7 2.8V17.2M10 7.2H13.5M10 10.5H13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {name === 'audit' && (
        <>
          <circle cx="10" cy="10" r="7.2" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 6V10L12.8 11.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {name === 'settings' && (
        <>
          <circle cx="10" cy="10" r="3" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 2.8V4.5M10 15.5V17.2M2.8 10H4.5M15.5 10H17.2M4.9 4.9L6.1 6.1M13.9 13.9L15.1 15.1M15.1 4.9L13.9 6.1M6.1 13.9L4.9 15.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {name === 'export' && (
        <>
          <rect x="3" y="11" width="14" height="6" rx="1.8" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 3V12M10 12L6.8 8.8M10 12L13.2 8.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {name === 'balance' && (
        <>
          <rect x="2.8" y="4" width="14.4" height="12" rx="2.4" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M6.2 10H9.4M7.8 8.4V11.6M11.6 10H14.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {name === 'simplify' && (
        <>
          <circle cx="5.2" cy="10" r="2.4" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="14.8" cy="10" r="2.4" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 10H12M10.4 7.8L12.4 10L10.4 12.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {name === 'pairwise' && (
        <>
          <rect x="2.8" y="3.5" width="14.4" height="13" rx="2.4" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.5" />
          <path d="M6 8H14M12 6L14 8L12 10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M14 12.5H6M8 10.5L6 12.5L8 14.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {name === 'history' && (
        <>
          <rect x="3.5" y="3" width="13" height="14" rx="2.2" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7.2 10.2L9.2 12.2L13 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {name === 'invite' && (
        <>
          <rect x="2.8" y="4.5" width="14.4" height="11" rx="2.2" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3.6 6.2L10 10.6L16.4 6.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {name === 'categories' && (
        <>
          <rect x="3" y="3" width="6" height="6" rx="1.6" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
          <rect x="11" y="3" width="6" height="6" rx="1.6" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.5" />
          <rect x="3" y="11" width="6" height="6" rx="1.6" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.5" />
          <rect x="11" y="11" width="6" height="6" rx="1.6" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.5" />
        </>
      )}

      {name === 'accounts' && (
        <>
          <rect x="2.5" y="4.5" width="15" height="11" rx="2.2" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M2.5 8.5H17.5M12.5 12H14.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {name === 'tags' && (
        <>
          <path d="M3.5 9.8V4.8C3.5 4.1 4.1 3.5 4.8 3.5H9.8L16.5 10.2L10.2 16.5L3.5 9.8Z" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <circle cx="7.2" cy="7.2" r="1" fill="currentColor" />
        </>
      )}

      {name === 'recurring' && (
        <>
          <path d="M4.5 8.5C5.2 5.7 7.6 3.8 10.5 3.8C13.6 3.8 16.1 6.1 16.5 9.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M14.3 7.6L16.5 9.3L17.8 6.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15.5 11.5C14.8 14.3 12.4 16.2 9.5 16.2C6.4 16.2 3.9 13.9 3.5 10.9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M5.7 12.4L3.5 10.7L2.2 13.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="10" cy="10" r="2.2" fill="currentColor" fillOpacity="0.16" />
        </>
      )}

      {name === 'preferences' && (
        <>
          <path d="M3.5 6.2H16.5M3.5 10H16.5M3.5 13.8H16.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="7.5" cy="6.2" r="2" fill="var(--gray-1)" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="13" cy="10" r="2" fill="var(--gray-1)" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="8.5" cy="13.8" r="2" fill="var(--gray-1)" stroke="currentColor" strokeWidth="1.5" />
        </>
      )}

      {name === 'guide' && (
        <>
          <path
            d="M3 4.8C3 4.1 3.6 3.5 4.3 3.5H8.5C9.3 3.5 10 4.2 10 5V16.2C10 15.6 9.3 15.2 8.5 15.2H4.3C3.6 15.2 3 14.6 3 13.9V4.8Z"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M17 4.8C17 4.1 16.4 3.5 15.7 3.5H11.5C10.7 3.5 10 4.2 10 5V16.2C10 15.6 10.7 15.2 11.5 15.2H15.7C16.4 15.2 17 14.6 17 13.9V4.8Z"
            fill="currentColor"
            fillOpacity="0.08"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </>
      )}

      {name === 'ai' && (
        <>
          <rect
            x="2.8"
            y="3.8"
            width="14.4"
            height="12.4"
            rx="2.4"
            fill="currentColor"
            fillOpacity="0.12"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M6.2 8.2L8.4 10L6.2 11.8M10.4 11.8H13.8"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
}
