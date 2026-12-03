import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  addDaysToIso,
  buildMondayFirstMonthGrid,
  formatFriendlyDate,
  getDateRangeRole,
  getTodayIso,
  MONTH_NAMES,
  parseIsoDate,
  WEEKDAY_LABELS_MON_FIRST,
} from '../utils/calendarUtils';

interface LiquidQuickGlanceDatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (nextIsoDate: string) => void;
  /** Optional paired date (e.g., Valid Until when picking Issue Date, or vice versa) to draw the Liquid Glass range pill connector */
  pairedRangeDate?: string;
  /** Default fallback value when clicking Reset */
  resetValue?: string;
  /** Optional time display chip (e.g. "10:00") */
  defaultTime?: string;
  label?: string;
  isDark?: boolean;
  testId?: string;
  compact?: boolean;
}

export const LiquidQuickGlanceDatePicker: React.FC<LiquidQuickGlanceDatePickerProps> = ({
  value,
  onChange,
  pairedRangeDate,
  resetValue,
  defaultTime = '10:00',
  label,
  isDark = false,
  testId,
  compact = false,
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [showMonthPicker, setShowMonthPicker] = useState(false);

  const parsedValue = useMemo(() => parseIsoDate(value) || parseIsoDate(getTodayIso())!, [value]);
  const [viewYear, setViewYear] = useState(parsedValue.year);
  const [viewMonth, setViewMonth] = useState(parsedValue.monthIndex);
  const [draftDate, setDraftDate] = useState(value || getTodayIso());
  const [draftTime, setDraftTime] = useState(defaultTime);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 120, left: 120 });

  useEffect(() => {
    if (open) {
      const p = parseIsoDate(value) || parseIsoDate(getTodayIso())!;
      setViewYear(p.year);
      setViewMonth(p.monthIndex);
      setDraftDate(value || getTodayIso());
      setShowMonthPicker(false);
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const positionPopover = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const popWidth = 316;
      const popHeight = 386;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow >= popHeight + 16
          ? rect.bottom + 8
          : Math.max(12, Math.min(window.innerHeight - popHeight - 12, rect.top - popHeight - 8));
      const left = Math.max(
        12,
        Math.min(window.innerWidth - popWidth - 12, rect.left)
      );
      setCoords({ top, left });
    };

    positionPopover();
    const handleOutside = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', positionPopover);
    window.addEventListener('scroll', positionPopover, true);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('resize', positionPopover);
      window.removeEventListener('scroll', positionPopover, true);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const cells = useMemo(
    () => buildMondayFirstMonthGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleConfirm = () => {
    if (draftDate) {
      onChange(draftDate);
    }
    setOpen(false);
  };

  const handleReset = () => {
    const nextReset = resetValue || getTodayIso();
    setDraftDate(nextReset);
    const parsed = parseIsoDate(nextReset);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.monthIndex);
    }
    onChange(nextReset);
  };

  const handleQuickJump = (deltaDays: number) => {
    const targetIso = addDaysToIso(getTodayIso(), deltaDays);
    setDraftDate(targetIso);
    const parsed = parseIsoDate(targetIso);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.monthIndex);
    }
  };

  const yearOptions = useMemo(() => {
    const base = viewYear;
    return Array.from({ length: 9 }, (_, i) => base - 3 + i);
  }, [viewYear]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid={testId}
        aria-label={label ? `${label}: ${formatFriendlyDate(value)}` : formatFriendlyDate(value)}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`glass-input w-full flex items-center justify-between gap-2 text-left transition-all ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
        } font-semibold rounded-[16px] cursor-pointer hover:border-sky-400/70 focus:outline-none focus:ring-2 focus:ring-sky-400/40`}
      >
        <span className="truncate">{formatFriendlyDate(value)}</span>
        <CalendarIcon className="w-3.5 h-3.5 shrink-0 text-sky-500" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            data-testid={testId ? `${testId}-popover` : 'quick-glance-calendar-popover'}
            role="dialog"
            aria-label={label ? `${label} Calendar` : 'Quick Glance Calendar'}
            className="fixed z-[10040] w-[316px] rounded-[34px] p-5 select-none animate-in fade-in zoom-in-95 duration-150"
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              background: isDark
                ? 'linear-gradient(155deg, rgba(44, 72, 92, 0.78) 0%, rgba(24, 48, 66, 0.84) 100%)'
                : 'linear-gradient(155deg, rgba(114, 152, 174, 0.62) 0%, rgba(74, 120, 146, 0.7) 100%)',
              backdropFilter: 'blur(34px) saturate(195%)',
              WebkitBackdropFilter: 'blur(34px) saturate(195%)',
              border: '1.5px solid rgba(255, 255, 255, 0.44)',
              boxShadow:
                '0 26px 64px rgba(10, 26, 44, 0.34), inset 0 1.5px 1px rgba(255, 255, 255, 0.62), inset 0 -1.5px 2px rgba(255, 255, 255, 0.22)',
              color: '#ffffff',
            }}
          >
            {/* Header: Month Year >    <  > */}
            <div className="flex items-center justify-between mb-3.5 px-0.5">
              <button
                type="button"
                onClick={() => setShowMonthPicker((s) => !s)}
                className="inline-flex items-center gap-1.5 text-[15px] font-bold tracking-tight text-white hover:opacity-90 transition cursor-pointer"
              >
                <span>
                  {MONTH_NAMES[viewMonth]} {viewYear}
                </span>
                <ChevronRight
                  className={`w-4 h-4 text-[#0A84FF] transition-transform duration-200 ${
                    showMonthPicker ? 'rotate-90' : ''
                  }`}
                  strokeWidth={2.6}
                />
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="Previous month"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[#0A84FF] hover:bg-white/15 active:scale-90 transition cursor-pointer"
                >
                  <ChevronLeft className="w-[18px] h-[18px]" strokeWidth={2.6} />
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  aria-label="Next month"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[#0A84FF] hover:bg-white/15 active:scale-90 transition cursor-pointer"
                >
                  <ChevronRight className="w-[18px] h-[18px]" strokeWidth={2.6} />
                </button>
              </div>
            </div>

            {/* Quick Month/Year Matrix when user taps "Month Year >" */}
            {showMonthPicker ? (
              <div className="space-y-2.5 mb-3">
                <div className="grid grid-cols-3 gap-1.5">
                  {MONTH_NAMES.map((mName, idx) => {
                    const active = idx === viewMonth;
                    return (
                      <button
                        key={mName}
                        type="button"
                        onClick={() => {
                          setViewMonth(idx);
                          setShowMonthPicker(false);
                        }}
                        className={`py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                          active
                            ? 'bg-[#0A84FF] text-white shadow-md'
                            : 'bg-white/14 text-white/90 hover:bg-white/24'
                        }`}
                      >
                        {mName.slice(0, 3)}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-1 justify-center pt-1">
                  {yearOptions.map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setViewYear(yr)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                        yr === viewYear
                          ? 'bg-[#0A84FF] text-white'
                          : 'bg-white/12 text-white/85 hover:bg-white/24'
                      }`}
                    >
                      {yr}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {/* MON TUE WED THU FRI SAT SUN */}
                <div className="grid grid-cols-7 mb-2 text-center">
                  {WEEKDAY_LABELS_MON_FIRST.map((day) => (
                    <span
                      key={day}
                      className="text-[10px] font-semibold tracking-wider text-white/62"
                    >
                      {day}
                    </span>
                  ))}
                </div>

                {/* Calendar Day Grid with Liquid Glass Range Bridge */}
                <div className="grid grid-cols-7 gap-y-1.5 text-center">
                  {cells.map((cell) => {
                    const role = getDateRangeRole(cell.isoDate, draftDate, pairedRangeDate);
                    const isDraftExact = cell.isoDate === draftDate;
                    const isRangeEndpoint = role === 'start' || role === 'end' || role === 'single';
                    const isBetween = role === 'between';

                    return (
                      <div
                        key={cell.isoDate}
                        className="relative h-9 flex items-center justify-center"
                      >
                        {/* Translucent range pill connector matching Apple Liquid Glass reference */}
                        {role === 'start' && (
                          <div
                            className="pointer-events-none absolute inset-y-[3px] left-1/2 right-0"
                            style={{ background: 'rgba(255, 255, 255, 0.28)' }}
                          />
                        )}
                        {role === 'end' && (
                          <div
                            className="pointer-events-none absolute inset-y-[3px] left-0 right-1/2"
                            style={{ background: 'rgba(255, 255, 255, 0.28)' }}
                          />
                        )}
                        {isBetween && (
                          <div
                            className="pointer-events-none absolute inset-y-[3px] inset-x-0"
                            style={{ background: 'rgba(255, 255, 255, 0.28)' }}
                          />
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setDraftDate(cell.isoDate);
                            const p = parseIsoDate(cell.isoDate);
                            if (p && (p.monthIndex !== viewMonth || p.year !== viewYear)) {
                              setViewYear(p.year);
                              setViewMonth(p.monthIndex);
                            }
                          }}
                          className={`relative z-10 w-[32px] h-[32px] rounded-full text-[14px] font-medium flex items-center justify-center transition-all duration-150 cursor-pointer ${
                            isRangeEndpoint
                              ? 'bg-[#0A84FF] text-white font-semibold shadow-[0_4px_14px_rgba(10,132,255,0.5)] scale-[1.03]'
                              : isDraftExact
                                ? 'bg-[#0A84FF] text-white font-semibold'
                                : cell.inCurrentMonth
                                  ? 'text-white hover:bg-white/18'
                                  : 'text-white/40 hover:bg-white/12'
                          } ${
                            cell.isToday && !isRangeEndpoint
                              ? 'ring-1 ring-white/65'
                              : ''
                          }`}
                        >
                          {cell.dayNumber}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* Quick Glance Jump Pills */}
            <div className="mt-3 flex items-center justify-between gap-1.5">
              {[
                { label: 'Today', days: 0 },
                { label: '+7d', days: 7 },
                { label: '+14d', days: 14 },
                { label: '+30d', days: 30 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleQuickJump(preset.days)}
                  className="flex-1 py-1 rounded-full text-[10px] font-semibold bg-white/14 hover:bg-white/25 text-white/95 border border-white/20 transition cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Time Row matching reference: Time   [ 10:00 ] */}
            <div className="mt-3.5 pt-2.5 border-t border-white/18 flex items-center justify-between px-0.5">
              <span className="text-[14px] font-medium text-white/95">Time</span>
              <input
                type="time"
                aria-label="Document time"
                value={draftTime}
                onChange={(e) => setDraftTime(e.target.value)}
                style={{ color: '#ffffff', colorScheme: 'dark' }}
                className="px-3 py-1 rounded-[12px] text-[13px] font-semibold text-white bg-white/22 border border-white/30 focus:outline-none focus:ring-2 focus:ring-white/45"
              />
            </div>

            {/* Bottom Actions: [ Reset ]    ( ✓ ) */}
            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={handleReset}
                className="px-5 py-2 rounded-full text-[13px] font-semibold text-white bg-white/22 hover:bg-white/32 border border-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] active:scale-95 transition cursor-pointer"
              >
                Reset
              </button>

              <button
                type="button"
                data-testid={testId ? `${testId}-confirm` : 'quick-glance-calendar-confirm'}
                aria-label="Confirm selected date"
                onClick={handleConfirm}
                className="w-11 h-11 rounded-full bg-[#0A84FF] hover:bg-[#0071E3] text-white flex items-center justify-center shadow-[0_8px_22px_rgba(10,132,255,0.52),inset_0_1px_0_rgba(255,255,255,0.45)] active:scale-92 transition cursor-pointer"
              >
                <Check className="w-5 h-5" strokeWidth={2.8} />
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
