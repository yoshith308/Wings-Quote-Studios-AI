import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { GripHorizontal, Maximize2, Minimize2, X } from 'lucide-react';
import type { NavTab } from '../types';
import {
  isPointerInDockReattachZone,
  type DetachedTabWindowState,
} from '../utils/tabDockEngine';

interface DetachedTabWindowProps {
  win: DetachedTabWindowState;
  title: string;
  icon: React.FC<{ className?: string }>;
  onFocus: (tab: NavTab) => void;
  onMove: (tab: NavTab, x: number, y: number) => void;
  onReattach: (tab: NavTab, activateInMain?: boolean) => void;
  onMagneticHoverChange: (active: boolean) => void;
  children: React.ReactNode;
}

export const DetachedTabWindow: React.FC<DetachedTabWindowProps> = ({
  win,
  title,
  icon: Icon,
  onFocus,
  onMove,
  onReattach,
  onMagneticHoverChange,
  children,
}) => {
  const [dragging, setDragging] = useState(false);
  const [overReattach, setOverReattach] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    onFocus(win.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      offsetX: e.clientX - win.x,
      offsetY: e.clientY - win.y,
    };
    setDragging(true);
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    const nextX = e.clientX - dragRef.current.offsetX;
    const nextY = e.clientY - dragRef.current.offsetY;
    onMove(win.id, nextX, nextY);
    const inZone = isPointerInDockReattachZone(e.clientY, window.innerHeight);
    if (inZone !== overReattach) {
      setOverReattach(inZone);
      onMagneticHoverChange(inZone);
    }
  };

  const finishHeaderDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const shouldReattach = isPointerInDockReattachZone(e.clientY, window.innerHeight);
    dragRef.current = null;
    setDragging(false);
    setOverReattach(false);
    onMagneticHoverChange(false);
    if (shouldReattach) {
      onReattach(win.id, true);
    }
  };

  const content = (
    <motion.section
      data-testid={`detached-window-${win.id}`}
      aria-label={`Detached ${title} Workspace`}
      initial={{ opacity: 0, scale: 0.88, y: 36 }}
      animate={{
        opacity: 1,
        scale: overReattach ? 0.94 : dragging ? 1.015 : 1,
        y: 0,
      }}
      exit={{ opacity: 0, scale: 0.86, y: 42 }}
      transition={{ type: 'spring', stiffness: 420, damping: 24, mass: 0.72 }}
      onPointerDown={() => onFocus(win.id)}
      style={{
        position: 'fixed',
        left: win.x,
        top: win.y,
        width: win.width,
        height: win.height,
        zIndex: Math.max(60, win.zIndex),
      }}
      className={`rounded-[28px] overflow-hidden flex flex-col border bg-white/88 dark:bg-slate-900/90 backdrop-blur-2xl shadow-[0_28px_72px_-14px_rgba(12,74,110,0.34),0_8px_24px_-6px_rgba(15,23,42,0.16)] ${
        overReattach
          ? 'border-sky-400 ring-2 ring-sky-400/55'
          : 'border-white/95 dark:border-white/25'
      }`}
    >
      {/* Draggable Liquid Glass Window Title Bar */}
      <div
        data-testid={`detached-header-${win.id}`}
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={finishHeaderDrag}
        onPointerCancel={finishHeaderDrag}
        className="px-4 py-2.5 border-b border-slate-900/10 dark:border-white/15 bg-white/70 dark:bg-slate-900/70 flex items-center justify-between gap-3 cursor-grab active:cursor-grabbing select-none touch-none shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
          <span className="w-7 h-7 rounded-full bg-white/90 dark:bg-white/10 border border-white/95 dark:border-white/20 flex items-center justify-center text-sky-700 dark:text-sky-300 shadow-sm shrink-0">
            <Icon className="w-3.5 h-3.5" />
          </span>
          <span className="font-display font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
            {title}
          </span>
          {overReattach && (
            <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 whitespace-nowrap">
              · Release to attach to dock
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid={`detached-attach-${win.id}`}
            onClick={() => onReattach(win.id, false)}
            title="Attach back into bottom dock"
            className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Minimize2 className="w-3 h-3" />
            <span>Attach</span>
          </button>
          <button
            type="button"
            data-testid={`detached-expand-${win.id}`}
            onClick={() => onReattach(win.id, true)}
            title="Open full view in main workspace"
            className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Expand</span>
          </button>
          <button
            type="button"
            aria-label={`Close detached ${title}`}
            onClick={() => onReattach(win.id, false)}
            className="liquid-btn-ghost w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Live Interactive Workspace View */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 bg-white/35 dark:bg-slate-950/35">
        {children}
      </div>
    </motion.section>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};
