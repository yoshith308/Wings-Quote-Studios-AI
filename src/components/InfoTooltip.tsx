import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

interface InfoTooltipProps {
  title?: string;
  content: string;
  isDark?: boolean;
  testId?: string;
  className?: string;
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({
  title,
  content,
  isDark = false,
  testId,
  className = '',
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean }>({
    top: 0,
    left: 0,
    placeAbove: true,
  });

  const isVisible = hovered || pinned;

  useEffect(() => {
    if (!isVisible) return;
    const updatePos = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const tipWidth = 256;
      const estimatedHeight = 148;
      const placeAbove = rect.top > estimatedHeight + 24;
      const rawTop = placeAbove ? rect.top - 10 : rect.bottom + 10;
      const top = placeAbove
        ? Math.max(estimatedHeight + 12, rawTop)
        : Math.min(window.innerHeight - estimatedHeight - 12, rawTop);
      const rawLeft = rect.left + rect.width / 2 - tipWidth / 2;
      const left = Math.max(12, Math.min(window.innerWidth - tipWidth - 12, rawLeft));
      setCoords({ top, left, placeAbove });
    };
    updatePos();
    const onDocDown = (ev: MouseEvent) => {
      const t = ev.target as Node | null;
      if (!t) return;
      if (triggerRef.current?.contains(t) || popoverRef.current?.contains(t)) return;
      setPinned(false);
      setHovered(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    };
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isVisible]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid={testId}
        aria-label={title ? `Info: ${title}` : 'More information'}
        aria-expanded={isVisible}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((prev) => !prev);
        }}
        className={`inline-flex items-center justify-center w-[17px] h-[17px] rounded-full shrink-0 transition-all duration-150 cursor-pointer ${
          isDark
            ? 'bg-white/12 text-sky-300 border border-white/25 hover:bg-white/22'
            : 'bg-white/75 text-sky-600 border border-sky-200/90 hover:bg-sky-50'
        } shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] ${className}`}
      >
        <Info className="w-[10px] h-[10px]" strokeWidth={2.5} />
      </button>

      {isVisible &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="tooltip"
            data-testid={testId ? `${testId}-popover` : 'info-tooltip-popover'}
            className={`fixed z-[10060] w-[248px] rounded-[18px] px-3.5 py-2.5 text-left pointer-events-auto transition-opacity duration-150 ${
              isDark ? 'text-slate-100' : 'text-slate-800'
            }`}
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              transform: coords.placeAbove ? 'translateY(-100%)' : 'translateY(0)',
              background: isDark
                ? 'linear-gradient(155deg, rgba(22, 36, 58, 0.92), rgba(12, 22, 38, 0.95))'
                : 'linear-gradient(155deg, rgba(255, 255, 255, 0.94), rgba(240, 248, 255, 0.9))',
              backdropFilter: 'blur(24px) saturate(185%)',
              WebkitBackdropFilter: 'blur(24px) saturate(185%)',
              border: isDark
                ? '1px solid rgba(255, 255, 255, 0.24)'
                : '1px solid rgba(255, 255, 255, 0.95)',
              boxShadow: isDark
                ? '0 16px 36px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255,255,255,0.22)'
                : '0 16px 34px rgba(15, 35, 68, 0.16), inset 0 1px 0 rgba(255,255,255,1)',
            }}
          >
            {title && (
              <div
                className={`text-[11px] font-extrabold tracking-tight mb-0.5 ${
                  isDark ? 'text-sky-300' : 'text-sky-700'
                }`}
              >
                {title}
              </div>
            )}
            <p className="text-[11px] leading-relaxed font-medium opacity-90">{content}</p>
          </div>,
          document.body
        )}
    </>
  );
};
