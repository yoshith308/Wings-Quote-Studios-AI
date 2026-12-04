import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar as CalendarIcon, Check, ChevronLeft, ChevronRight } from 'lucide-react';

export interface LiquidDatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (nextIsoDate: string) => void;
  /** Optional companion date to render the translucent Liquid Glass range band (e.g. Issue Date <-> Valid Until) */
  rangeCompanionDate?: string;
  rangeRole?: 'start' | 'end';
  ariaLabel?: string;
  placeholder?: string;
  quickOffsets?: Array<{ label: string; daysFromToday?: number; daysFromCompanion?: number }>;
  className?: string;
  testId?: string;
}

const WEEKDAYS_MON = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parseIsoDate(iso?: string): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatReadableDate(iso?: string): string {
  const dt = parseIsoDate(iso);
  if (!dt) return iso || 'Select date';
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

export const LiquidDatePicker: React.FC<LiquidDatePickerProps> = ({
  value,
  onChange,
  rangeCompanionDate,
  rangeRole,
  ariaLabel = 'Choose date',
  placeholder = 'Select date',
  quickOffsets,
  className = '',
  testId,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [showMonthYearPicker, setShowMonthYearPicker] = useState(false);
  const [draftIso, setDraftIso] = useState<string>(value || toIsoDate(new Date()));
  const [coords, setCoords] = useState<{ top: number; left: number; openAbove: boolean }>({
    top: 0,
    left: 0,
    openAbove: false,
  });

  const parsedDraft = useMemo(() => parseIsoDate(draftIso) || new Date(), [draftIso]);
  const [viewYear, setViewYear] = useState(parsedDraft.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsedDraft.getMonth());

  useEffect(() => {
    if (value) {
      setDraftIso(value);
      const parsed = parseIsoDate(value);
      if (parsed) {
        setViewYear(parsed.getFullYear());
        setViewMonth(parsed.getMonth());
      }
    }
  }, [value]);

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popWidth = 312;
    const popHeight = 372;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < popHeight + 16 && rect.top > popHeight + 16;
    const left = Math.max(12, Math.min(window.innerWidth - popWidth - 12, rect.left));
    const top = openAbove ? rect.top - popHeight - 10 : rect.bottom + 10;
    setCoords({ top, left, openAbove });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onResize = () => updatePosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  // Build Monday-first calendar cells
  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // JS getDay(): 0=Sun..6=Sat -> convert to Monday=0..Sunday=6
    const startOffset = (firstOfMonth.getDay() + 6) % 7;

    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ iso: `empty-pre-${i}`, day: 0, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toIsoDate(new Date(viewYear, viewMonth, d));
      cells.push({ iso, day: d, inMonth: true });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const companionDate = useMemo(() => parseIsoDate(rangeCompanionDate), [rangeCompanionDate]);

  const rangeBounds = useMemo(() => {
    const active = parseIsoDate(draftIso);
    if (!active || !companionDate) return null;
    const startIso =
      rangeRole === 'end'
        ? toIsoDate(companionDate)
        : toIsoDate(active);
    const endIso =
      rangeRole === 'end'
        ? toIsoDate(active)
        : toIsoDate(companionDate);
    if (startIso > endIso) {
      return { startIso: endIso, endIso: startIso };
    }
    return { startIso, endIso };
  }, [draftIso, companionDate, rangeRole]);

  const todayIso = useMemo(() => toIsoDate(new Date()), []);

  const stepMonth = (delta: number) => {
    let nextMonth = viewMonth + delta;
    let nextYear = viewYear;
    if (nextMonth < 0) {
      nextMonth = 11;
      nextYear -= 1;
    } else if (nextMonth > 11) {
      nextMonth = 0;
      nextYear += 1;
    }
    setViewMonth(nextMonth);
    setViewYear(nextYear);
  };

  const handleConfirm = () => {
    if (draftIso) {
      onChange(draftIso);
    }
    setOpen(false);
    setShowMonthYearPicker(false);
  };

  const handleReset = () => {
    const resetTarget =
      rangeRole === 'end' && companionDate
        ? toIsoDate(addDays(companionDate, 14))
        : todayIso;
    setDraftIso(resetTarget);
    const parsed = parseIsoDate(resetTarget)!;
    setViewYear(parsed.getFullYear());
    setViewMonth(parsed.getMonth());
    onChange(resetTarget);
  };

  const applyQuickOffset = (daysFromToday?: number, daysFromCompanion?: number) => {
    const base =
      daysFromCompanion !== undefined && companionDate ? companionDate : new Date();
    const offset = daysFromCompanion !== undefined ? daysFromCompanion : (daysFromToday ?? 0);
    const nextIso = toIsoDate(addDays(base, offset));
    setDraftIso(nextIso);
    const parsed = parseIsoDate(nextIso)!;
    setViewYear(parsed.getFullYear());
    setViewMonth(parsed.getMonth());
    onChange(nextIso);
  };

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        data-testid={testId}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          setShowMonthYearPicker(false);
        }}
        className="liquid-input w-full px-3 py-2 rounded-2xl text-sm font-mono-num flex items-center justify-between gap-2 text-left cursor-pointer hover:border-sky-400/70 transition-all"
      >
        <span className="truncate text-slate-900 dark:text-white">
          {value ? formatReadableDate(value) : placeholder}
        </span>
        <span className="w-6 h-6 rounded-full bg-sky-500/12 dark:bg-sky-400/20 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
          <CalendarIcon className="w-3.5 h-3.5" />
        </span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={popoverRef}
                role="dialog"
                aria-label={`${ariaLabel} calendar`}
                data-testid={testId ? `${testId}-popover` : 'liquid-calendar-popover'}
                initial={{ opacity: 0, scale: 0.92, y: coords.openAbove ? 10 : -10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.93, y: coords.openAbove ? 8 : -8 }}
                transition={{ type: 'spring', stiffness: 460, damping: 28, mass: 0.7 }}
                style={{
                  position: 'fixed',
                  top: `${coords.top}px`,
                  left: `${coords.left}px`,
                  width: '312px',
                  zIndex: 9999,
                }}
                className="liquid-calendar-sheet rounded-[30px] p-4 select-none"
              >
                {/* -45deg Top Specular Rim */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-7 top-[1.5px] h-[2px] rounded-full bg-gradient-to-r from-white/95 via-white/80 to-sky-200/35 dark:from-white/55 dark:via-white/35 dark:to-sky-300/20"
                />

                {/* Month & Year Header */}
                <div className="flex items-center justify-between px-1 mb-3.5">
                  <button
                    type="button"
                    onClick={() => setShowMonthYearPicker((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-[15px] font-display font-bold tracking-tight text-slate-900 dark:text-white hover:opacity-80 cursor-pointer"
                  >
                    <span>
                      {MONTH_NAMES[viewMonth]} {viewYear}
                    </span>
                    <ChevronRight
                      className={`w-4 h-4 text-[#007aff] dark:text-[#38bdf8] transition-transform duration-200 ${
                        showMonthYearPicker ? 'rotate-90' : ''
                      }`}
                    />
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => stepMonth(-1)}
                      aria-label="Previous month"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-[#007aff] dark:text-[#38bdf8] hover:bg-sky-500/12 active:scale-90 transition-all cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepMonth(1)}
                      aria-label="Next month"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-[#007aff] dark:text-[#38bdf8] hover:bg-sky-500/12 active:scale-90 transition-all cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Inline Month / Year Switcher OR Monday–Sunday Day Grid */}
                {showMonthYearPicker ? (
                  <div className="space-y-3 py-1">
                    <div className="flex items-center justify-between px-1">
                      <button
                        type="button"
                        onClick={() => setViewYear((y) => y - 1)}
                        className="liquid-btn-ghost px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer"
                      >
                        − {viewYear - 1}
                      </button>
                      <span className="font-mono-num font-bold text-sm text-slate-900 dark:text-white">
                        {viewYear}
                      </span>
                      <button
                        type="button"
                        onClick={() => setViewYear((y) => y + 1)}
                        className="liquid-btn-ghost px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer"
                      >
                        {viewYear + 1} +
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {MONTH_NAMES.map((mName, mIdx) => {
                        const isCur = mIdx === viewMonth;
                        return (
                          <button
                            key={mName}
                            type="button"
                            onClick={() => {
                              setViewMonth(mIdx);
                              setShowMonthYearPicker(false);
                            }}
                            className={`py-2 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
                              isCur
                                ? 'bg-[#007aff] text-white shadow-md shadow-sky-500/35'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-white/50 dark:hover:bg-white/10'
                            }`}
                          >
                            {mName.slice(0, 3)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Weekday Headers (MON–SUN) */}
                    <div className="grid grid-cols-7 mb-1.5 text-center">
                      {WEEKDAYS_MON.map((wd) => (
                        <span
                          key={wd}
                          className="text-[10px] font-semibold tracking-wider text-slate-500/90 dark:text-slate-300/65 py-1"
                        >
                          {wd}
                        </span>
                      ))}
                    </div>

                    {/* Calendar Days Grid */}
                    <div className="grid grid-cols-7 gap-y-1 text-center">
                      {calendarCells.map((cell) => {
                        if (!cell.inMonth) {
                          return <div key={cell.iso} className="h-9" />;
                        }
                        const isSelected = cell.iso === draftIso;
                        const isCompanion =
                          rangeCompanionDate && cell.iso === rangeCompanionDate;
                        const isInRange =
                          rangeBounds &&
                          rangeBounds.startIso !== rangeBounds.endIso &&
                          cell.iso > rangeBounds.startIso &&
                          cell.iso < rangeBounds.endIso;
                        const isRangeStart =
                          rangeBounds &&
                          rangeBounds.startIso !== rangeBounds.endIso &&
                          cell.iso === rangeBounds.startIso;
                        const isRangeEnd =
                          rangeBounds &&
                          rangeBounds.startIso !== rangeBounds.endIso &&
                          cell.iso === rangeBounds.endIso;
                        const isToday = cell.iso === todayIso;

                        return (
                          <div
                            key={cell.iso}
                            className="relative h-9 flex items-center justify-center"
                          >
                            {/* Translucent Liquid Glass Range Connector Pill */}
                            {(isInRange || isRangeStart || isRangeEnd) && (
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none absolute inset-y-1 bg-sky-500/18 dark:bg-white/16 ${
                                  isRangeStart
                                    ? 'left-1/2 right-0'
                                    : isRangeEnd
                                      ? 'left-0 right-1/2'
                                      : 'inset-x-0'
                                }`}
                              />
                            )}
                            <motion.button
                              type="button"
                              whileHover={{ scale: 1.1 }}
                              whileTap={{ scale: 0.9 }}
                              onClick={() => {
                                setDraftIso(cell.iso);
                                onChange(cell.iso);
                              }}
                              className={`relative z-10 w-8 h-8 rounded-full text-[13px] font-mono-num flex items-center justify-center transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-[#007aff] text-white font-bold shadow-[0_6px_16px_-2px_rgba(0,122,255,0.62)] ring-1 ring-white/45'
                                  : isCompanion
                                    ? 'bg-[#007aff]/80 text-white font-semibold shadow-sm'
                                    : isToday
                                      ? 'bg-sky-500/18 text-sky-700 dark:text-sky-200 font-semibold ring-1 ring-sky-400/50'
                                      : 'text-slate-800 dark:text-white/95 hover:bg-white/60 dark:hover:bg-white/14 font-medium'
                              }`}
                            >
                              {cell.day}
                            </motion.button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* Quick Validity / Reference Strip (matches reference glass pill bar) */}
                <div className="mt-3.5 pt-3 border-t border-slate-900/10 dark:border-white/12 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-200/80">
                    {quickOffsets && quickOffsets.length > 0 ? 'Quick Set' : 'Selected'}
                  </span>
                  {quickOffsets && quickOffsets.length > 0 ? (
                    <div className="flex items-center gap-1">
                      {quickOffsets.map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() =>
                            applyQuickOffset(opt.daysFromToday, opt.daysFromCompanion)
                          }
                          className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/55 dark:bg-white/14 text-slate-800 dark:text-white border border-white/70 dark:border-white/18 hover:bg-white/80 dark:hover:bg-white/22 transition-colors cursor-pointer"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="px-2.5 py-1 rounded-[22px] text-[11px] font-mono-num font-semibold bg-white/55 dark:bg-white/14 text-slate-800 dark:text-white border border-white/70 dark:border-white/18">
                      {draftIso}
                    </span>
                  )}
                </div>

                {/* Bottom Action Row: Frosted Reset Pill + Vibrant Blue Checkmark Circle */}
                <div className="mt-3.5 flex items-center justify-between">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.04 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={handleReset}
                    className="px-4 py-2 rounded-full text-xs font-semibold bg-white/60 dark:bg-white/16 text-slate-800 dark:text-white border border-white/75 dark:border-white/20 shadow-sm hover:bg-white/80 dark:hover:bg-white/24 transition-all cursor-pointer"
                  >
                    Reset
                  </motion.button>

                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.08 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={handleConfirm}
                    aria-label="Confirm date"
                    className="w-10 h-10 rounded-full bg-[#007aff] text-white flex items-center justify-center shadow-[0_8px_20px_-2px_rgba(0,122,255,0.65)] ring-1 ring-white/45 cursor-pointer"
                  >
                    <Check className="w-4 h-4 stroke-[2.6]" />
                  </motion.button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
