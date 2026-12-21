import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { LIQUID_MODAL_SPRING } from '../utils/liquidModalMotion';

export interface LiquidSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  disabled?: boolean;
}

interface LiquidSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: LiquidSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  menuClassName?: string;
  ariaLabel?: string;
  id?: string;
  testId?: string;
  align?: 'left' | 'right';
  minMenuWidth?: number;
}

/**
 * Apple Liquid Glass Curved Dropdown Select
 * - Replaces flat/square native OS `<select>` menus with a portal-mounted frosted
 *   Liquid Glass popover featuring refraction, dispersion edge highlight, spring bounce
 *   open/close scaling, and fully curved pill options (`rounded-2xl`).
 */
export const LiquidSelect: React.FC<LiquidSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Select option…',
  disabled = false,
  size = 'md',
  className = '',
  menuClassName = '',
  ariaLabel,
  id,
  testId,
  align = 'left',
  minMenuWidth = 176,
}) => {
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState<number>(-1);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    openUpward: boolean;
  }>({ top: 0, left: 0, width: minMenuWidth, openUpward: false });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const updateMenuPosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 42 + 18, 290);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUpward = spaceBelow < estimatedHeight && rect.top > estimatedHeight + 16;
    const width = Math.max(rect.width, minMenuWidth);

    let left = align === 'right' ? rect.right - width : rect.left;
    if (left + width > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - width - 10);
    }
    if (left < 10) left = 10;

    const top = openUpward ? Math.max(10, rect.top - 8) : rect.bottom + 8;
    setMenuPos({ top, left, width, openUpward });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    const idx = options.findIndex((o) => o.value === value && !o.disabled);
    setHighlightIndex(idx >= 0 ? idx : options.findIndex((o) => !o.disabled));

    const handleReposition = () => updateMenuPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, options.length, value]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightIndex((prev) => {
          for (let step = 1; step <= options.length; step++) {
            const next = (prev + step + options.length) % options.length;
            if (!options[next]?.disabled) return next;
          }
          return prev;
        });
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightIndex((prev) => {
          for (let step = 1; step <= options.length; step++) {
            const next = (prev - step + options.length) % options.length;
            if (!options[next]?.disabled) return next;
          }
          return prev;
        });
      } else if (event.key === 'Enter' || event.key === ' ') {
        if (highlightIndex >= 0 && options[highlightIndex] && !options[highlightIndex].disabled) {
          event.preventDefault();
          onChange(options[highlightIndex].value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, highlightIndex, options, onChange]);

  const sizeClasses =
    size === 'xs'
      ? 'px-3 py-1.5 text-[11px] rounded-full gap-1.5'
      : size === 'sm'
      ? 'px-3.5 py-2 text-xs rounded-2xl gap-2'
      : 'px-4 py-2.5 text-sm rounded-2xl gap-2';

  const handleSelect = (opt: LiquidSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
  };

  return (
    <>
      <motion.button
        ref={triggerRef}
        id={id}
        data-testid={testId}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        aria-label={ariaLabel || placeholder}
        disabled={disabled}
        whileHover={disabled ? undefined : { scale: 1.02 }}
        whileTap={disabled ? undefined : { scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 460, damping: 22, mass: 0.55 }}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`liquid-dropdown-trigger inline-flex items-center justify-between text-left font-medium text-slate-900 dark:text-slate-100 cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/75 ${sizeClasses} ${
          open ? 'liquid-dropdown-trigger-open' : ''
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
      >
        <span className="truncate flex-1 min-w-0">
          {selectedOption ? (
            selectedOption.label
          ) : (
            <span className="text-slate-400 dark:text-slate-500">{placeholder}</span>
          )}
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          className="shrink-0 text-slate-500 dark:text-slate-300"
        >
          <ChevronDown className={size === 'xs' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
        </motion.span>
      </motion.button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                id={listboxId}
                role="listbox"
                aria-label={ariaLabel || placeholder}
                initial={{
                  opacity: 0,
                  scale: 0.96,
                  y: menuPos.openUpward ? 6 : -6,
                }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  y: 0,
                }}
                exit={{
                  opacity: 0,
                  scale: 0.96,
                  y: menuPos.openUpward ? 6 : -6,
                }}
                transition={LIQUID_MODAL_SPRING}
                style={{
                  position: 'fixed',
                  top: menuPos.openUpward ? undefined : menuPos.top,
                  bottom: menuPos.openUpward ? window.innerHeight - menuPos.top : undefined,
                  left: menuPos.left,
                  width: menuPos.width,
                  zIndex: 9999,
                  transformOrigin: menuPos.openUpward ? 'bottom center' : 'top center',
                }}
                className={`liquid-dropdown-menu ios27-panel-refract p-2 rounded-[26px] max-h-[290px] overflow-y-auto ${menuClassName}`}
              >
                <div className="space-y-1">
                  {options.map((opt, index) => {
                    const isSelected = opt.value === value;
                    const isHighlighted = index === highlightIndex;
                    return (
                      <motion.button
                        key={`${opt.value}-${index}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        whileHover={opt.disabled ? undefined : { scale: 1.018, x: 2 }}
                        whileTap={opt.disabled ? undefined : { scale: 0.97 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                        onMouseEnter={() => setHighlightIndex(index)}
                        onClick={() => handleSelect(opt)}
                        className={`liquid-dropdown-option w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl text-left transition-colors ${
                          isSelected
                            ? 'liquid-dropdown-option-active text-sky-900 dark:text-white font-semibold'
                            : isHighlighted
                            ? 'bg-white/65 dark:bg-white/12 text-slate-900 dark:text-white'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-white/55 dark:hover:bg-white/10'
                        } ${opt.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs leading-snug truncate">{opt.label}</div>
                          {opt.description && (
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {opt.description}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {opt.badge && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/15 text-sky-800 dark:text-sky-200">
                              {opt.badge}
                            </span>
                          )}
                          {isSelected && (
                            <span className="w-5 h-5 rounded-full bg-sky-500/20 dark:bg-sky-400/25 flex items-center justify-center text-sky-700 dark:text-sky-200">
                              <Check className="w-3 h-3 stroke-[2.5]" />
                            </span>
                          )}
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
