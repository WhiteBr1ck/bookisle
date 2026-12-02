import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { cn, MOTION_EASE } from '../../lib/utils';

const RESIZE_TRANSITION = {
  duration: 0.3,
  ease: MOTION_EASE,
};

const TEXT_SWAP_TRANSITION = {
  duration: 0.15,
  ease: 'easeInOut' as const,
};

const PANEL_TRANSITION = {
  duration: 0.25,
  ease: MOTION_EASE,
};

/**
 * P4 — Smooth height container resize (transitions.dev `t-card-resize`).
 * Animates height smoothly whenever child content grows or shrinks.
 */
export function CardResize({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const innerRef = React.useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = React.useState<number | 'auto'>('auto');

  React.useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const next = Math.ceil(entry.contentRect.height);
      setHeight(next);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <motion.div
      animate={{ height }}
      transition={RESIZE_TRANSITION}
      className={cn('t-card-resize overflow-hidden', className)}
    >
      <div ref={innerRef}>{children}</div>
    </motion.div>
  );
}

/**
 * Collapsible container with smooth height + opacity/blur transition
 * (for AA split expansion, batch edit bar, optional sub-sections).
 */
export function SmoothCollapse({
  open,
  children,
  className,
}: {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0, filter: 'blur(2px)' }}
          animate={{ height: 'auto', opacity: 1, filter: 'blur(0px)' }}
          exit={{ height: 0, opacity: 0, filter: 'blur(2px)' }}
          transition={RESIZE_TRANSITION}
          className={cn('t-card-resize overflow-hidden', className)}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * P9 / P35 — Monetary digit pop-in transition (`t-digit-group`).
 * Renders immediately on mount; animates changed digit slots with subtle
 * vertical shift + blur-stagger when the formatted monetary value updates.
 */
export function AnimatedMoney({
  value,
  className,
  'data-testid': dataTestId,
}: {
  value: string;
  className?: string;
  'data-testid'?: string;
}) {
  const chars = React.useMemo(() => Array.from(value), [value]);
  const prevValueRef = React.useRef<string>(value);
  const direction = React.useMemo(() => {
    const parseDigits = (s: string) => {
      const neg = s.trim().startsWith('-');
      const digits = s.replace(/\D/g, '');
      const val = digits ? BigInt(digits) : 0n;
      return neg ? -val : val;
    };
    return parseDigits(value) >= parseDigits(prevValueRef.current) ? 1 : -1;
  }, [value]);

  React.useEffect(() => {
    prevValueRef.current = value;
  }, [value]);

  return (
    <span
      className={cn('t-digit-group money-num', className)}
      aria-label={value}
      data-testid={dataTestId}
    >
      {chars.map((ch, idx) => {
        const rightSlot = chars.length - 1 - idx;
        const isDigit = ch >= '0' && ch <= '9';
        if (!isDigit) {
          return (
            <span key={`sep-${rightSlot}-${ch}`} aria-hidden="true">
              {ch}
            </span>
          );
        }
        return (
          <span
            key={`slot-${rightSlot}`}
            className="relative inline-block overflow-hidden align-baseline"
            aria-hidden="true"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={`${rightSlot}-${ch}`}
                initial={{
                  opacity: 0,
                  y: direction > 0 ? 5 : -5,
                  filter: 'blur(2px)',
                }}
                animate={{
                  opacity: 1,
                  y: 0,
                  filter: 'blur(0px)',
                }}
                exit={{
                  opacity: 0,
                  y: direction > 0 ? -5 : 5,
                  filter: 'blur(2px)',
                }}
                transition={{
                  duration: 0.28,
                  delay: Math.min(idx * 0.018, 0.1),
                  ease: MOTION_EASE,
                }}
                className="inline-block"
              >
                {ch}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
}

/**
 * P6 — In-place blur/cross-fade text state swap (`t-text-swap`).
 */
export function TextSwap({
  textKey,
  children,
  className,
}: {
  textKey: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('t-text-swap relative inline-flex items-center', className)}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={textKey}
          initial={{ opacity: 0, y: 4, filter: 'blur(2px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -4, filter: 'blur(2px)' }}
          transition={TEXT_SWAP_TRANSITION}
          className="inline-flex items-center gap-1"
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/**
 * P10 — SVG stroke-drawing success checkmark (`t-success-check`).
 */
export function SuccessCheck({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('t-success-check h-4 w-4 shrink-0', className)}
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.25" strokeOpacity="0.35" />
      <path
        d="M5 8.2L7.1 10.3L11.2 5.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * P3 — Contextual right panel reveal (`t-panel`).
 */
export function PanelReveal({
  panelKey,
  children,
  className,
}: {
  panelKey: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      key={panelKey}
      initial={{ opacity: 0, x: 10, filter: 'blur(2px)' }}
      animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
      transition={PANEL_TRANSITION}
      className={cn('t-panel flex h-full flex-col', className)}
    >
      {children}
    </motion.div>
  );
}
