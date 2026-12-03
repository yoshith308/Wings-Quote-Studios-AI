import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Info } from 'lucide-react';

interface LiquidInfoTipProps {
  title?: string;
  content: string;
  className?: string;
}

/**
 * Interactive Liquid Glass informational 'i' badge.
 * Reveals a crisp refractive glass tooltip on hover OR click, portal-mounted so it
 * never clips inside scrolled sidebars or modals.
 */
export const LiquidInfoTip: React.FC<LiquidInfoTipProps> = ({
  title,
  content,
  className = '',
}) => {
  const btnRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openAbove: boolean }>({
    top: 0,
    left: 0,
    openAbove: true,
  });

  const isVisible = hovered || pinned;

  const updatePos = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tipWidth = 256;
    const openAbove = rect.top > 120;
    const left = Math.max(
      12,
      Math.min(window.innerWidth - tipWidth - 12, rect.left + rect.width / 2 - tipWidth / 2)
    );
    const top = openAbove ? rect.top - 10 : rect.bottom + 10;
    setCoords({ top, left, openAbove });
  };

  useEffect(() => {
    if (!isVisible) return;
    updatePos();
    const onScroll = () => updatePos();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || tipRef.current?.contains(target)) return;
      setPinned(false);
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [isVisible]);

  return (
    <span className={`inline-flex items-center align-middle ${className}`}>
      <button
        ref={btnRef}
        type="button"
        aria-label={title ? `Info: ${title}` : 'More information'}
        aria-expanded={isVisible}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((v) => !v);
        }}
        className={`w-[18px] h-[18px] rounded-full inline-flex items-center justify-center transition-all cursor-pointer border ${
          isVisible
            ? 'bg-sky-500 text-white border-sky-300 shadow-sm shadow-sky-500/40 scale-110'
            : 'bg-white/65 dark:bg-slate-800/75 text-sky-700 dark:text-sky-300 border-sky-500/30 dark:border-sky-300/25 hover:bg-sky-500/15 hover:scale-105'
        }`}
      >
        <Info className="w-2.5 h-2.5 stroke-[2.6]" />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isVisible && (
              <motion.div
                ref={tipRef}
                role="tooltip"
                initial={{ opacity: 0, scale: 0.92, y: coords.openAbove ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.92, y: coords.openAbove ? 4 : -4 }}
                transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                style={{
                  position: 'fixed',
                  top: `${coords.top}px`,
                  left: `${coords.left}px`,
                  width: '256px',
                  transform: coords.openAbove ? 'translateY(-100%)' : undefined,
                  zIndex: 10000,
                }}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                className="liquid-glass-strong rounded-2xl p-3 text-left pointer-events-auto shadow-2xl"
              >
                {title && (
                  <p className="text-[11px] font-display font-bold text-slate-900 dark:text-white mb-0.5">
                    {title}
                  </p>
                )}
                <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-200">
                  {content}
                </p>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </span>
  );
};
