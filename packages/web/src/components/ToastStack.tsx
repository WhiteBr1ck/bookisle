import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useUiStore } from '../store/useUiStore';
import { cn, MOTION_EASE } from '../lib/utils';
import { SuccessCheck } from './ui/transitions';

export function ToastStack() {
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  return (
    <div
      className="pointer-events-none fixed bottom-20 right-4 z-[70] flex flex-col gap-1.5 md:bottom-4"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {toasts.map((item) => (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, x: 10, y: 14, scale: 0.97, filter: 'blur(2px)' }}
            animate={{ opacity: 1, x: 0, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, x: 8, y: 10, scale: 0.97, filter: 'blur(2px)' }}
            transition={{ duration: 0.35, ease: MOTION_EASE }}
            className="t-toast pointer-events-auto flex items-center gap-2 rounded-[8px] border border-gray-6 bg-card px-3 py-2 text-base text-gray-12 shadow-floating"
          >
            {item.tone === 'jade' && <SuccessCheck className="text-jade-11" />}
            <span
              className={cn(
                item.tone === 'crimson' && 'text-crimson-11',
                item.tone === 'amber' && 'text-amber-11',
              )}
            >
              {item.message}
            </span>
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              className="rounded-[4px] p-0.5 text-gray-11 hover:bg-gray-3 hover:text-gray-12"
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
