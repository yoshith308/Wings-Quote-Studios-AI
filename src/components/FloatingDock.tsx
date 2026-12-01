import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  FileSpreadsheet,
  FolderKanban,
  Package,
  Users,
  LayoutTemplate,
  BarChart3,
  Box,
  Settings,
  Sun,
  Moon,
  Sparkles,
} from 'lucide-react';
import type { NavTab, UserProfile } from '../types';
import { OFFICIAL_WINGS_LOGO_PATH } from '../utils/defaultPresets';

interface FloatingDockProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  profile: UserProfile;
  savedCount: number;
  aiOpen: boolean;
  onToggleAi: () => void;
  isPrintPreview: boolean;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'builder', label: 'Builder', icon: FileSpreadsheet },
  { id: 'quotations', label: 'Saved', icon: FolderKanban },
  { id: 'catalog', label: 'Catalog', icon: Package },
  { id: 'crm', label: 'CRM', icon: Users },
  { id: 'presets', label: 'Presets', icon: LayoutTemplate },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'studio3d', label: '3D Studio', icon: Box },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const TopHeader: React.FC<{
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  profile: UserProfile;
  onToggleAi: () => void;
  aiOpen: boolean;
}> = ({ activeTab, onSelectTab, isDark, onToggleTheme, profile, onToggleAi, aiOpen }) => {
  const activeLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Builder';

  return (
    <header className="sticky top-0 z-30 px-4 sm:px-6 pt-3 pb-2">
      <div className="liquid-dock-lens max-w-[1440px] mx-auto rounded-[24px] px-4 sm:px-6 h-14 flex items-center justify-between gap-6">
        {/* Zone 1: Brand Title */}
        <button
          type="button"
          onClick={() => onSelectTab('builder')}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer group"
        >
          <span className="inline-flex items-center justify-center rounded-xl bg-white/85 dark:bg-white/95 px-1.5 py-0.5 shadow-sm border border-white/75 transition-transform duration-200 group-hover:scale-105">
            <img
              src={OFFICIAL_WINGS_LOGO_PATH}
              alt="Wings Enterprises"
              referrerPolicy="no-referrer"
              className="h-7 w-auto object-contain"
            />
          </span>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-white">
            Wings Enterprises
          </span>
        </button>

        {/* Zone 2: Clean Breadcrumb */}
        <div className="hidden lg:flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
          <span>Workspace</span>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-slate-900 dark:text-white">{activeLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{profile.companyName}</span>
        </div>

        {/* Zone 3: iOS 26/27 Refractive Droplet Light/Dark Switch + AI Agent + Account Avatar */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={isDark}
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to Light Liquid Glass theme' : 'Switch to Dark Liquid Glass theme'}
            data-cursor-target="theme-toggle"
            data-testid="liquid-theme-toggle"
            title={isDark ? 'Dark Liquid Glass (Click for Light)' : 'Light Liquid Glass (Click for Dark)'}
            className="liquid-theme-track relative h-9 w-[86px] rounded-full px-2.5 flex items-center cursor-pointer select-none transition-all duration-300"
          >
            <span
              className={`text-[11px] font-semibold tracking-tight transition-opacity duration-200 ${
                isDark ? 'opacity-90 text-slate-200 ml-0.5' : 'opacity-0'
              }`}
            >
              Dark
            </span>
            <span
              className={`text-[11px] font-semibold tracking-tight transition-opacity duration-200 ml-auto ${
                !isDark ? 'opacity-90 text-slate-700 mr-0.5' : 'opacity-0'
              }`}
            >
              Light
            </span>

            {/* Oversized Protruding Crystal Liquid Glass Droplet Knob */}
            <motion.span
              layout
              transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.72 }}
              style={{
                left: isDark ? '44px' : '2px',
              }}
              className="liquid-theme-droplet absolute top-1/2 -translate-y-1/2 h-10 w-10 rounded-full flex items-center justify-center pointer-events-none"
            >
              <span className="absolute inset-x-2 top-[3px] h-[36%] rounded-full bg-gradient-to-b from-white/75 to-transparent" />
              {isDark ? (
                <Moon className="w-4 h-4 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.85)]" />
              ) : (
                <Sun className="w-4 h-4 text-amber-500 drop-shadow-[0_0_6px_rgba(245,158,11,0.55)]" />
              )}
            </motion.span>
          </button>

          <button
            type="button"
            onClick={onToggleAi}
            data-cursor-target="ai-toggle"
            className={`h-9 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer transition-all ${
              aiOpen
                ? 'liquid-btn-primary'
                : 'liquid-btn-ghost text-sky-900 dark:text-sky-100'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Agent</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            aria-label="Open account settings"
            className="h-9 w-9 rounded-xl overflow-hidden border border-white/70 dark:border-sky-300/30 bg-sky-500/20 backdrop-blur-md shadow-sm flex items-center justify-center shrink-0 cursor-pointer transition-transform duration-200 hover:scale-105"
          >
            {profile.photoUrl ? (
              <img
                src={profile.photoUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xs font-display font-bold text-sky-900 dark:text-sky-100">
                {(profile.displayName || 'W').slice(0, 1).toUpperCase()}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};

interface DragLensState {
  active: boolean;
  startX: number;
  startY: number;
  x: number;
  y: number;
  width: number;
  height: number;
  velX: number;
  hoveredTab: NavTab;
}

export const FloatingDock: React.FC<FloatingDockProps> = ({
  activeTab,
  onSelectTab,
  isDark,
  savedCount,
  isPrintPreview,
}) => {
  const dockRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dragPointerIdRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [glareX, setGlareX] = useState<number>(50);
  const [glareVisible, setGlareVisible] = useState(false);
  const [wobbleSeq, setWobbleSeq] = useState(0);
  const [dragLens, setDragLens] = useState<DragLensState | null>(null);

  if (isPrintPreview) return null;

  const handleSelect = (tab: NavTab) => {
    if (tab !== activeTab) {
      setWobbleSeq((s) => s + 1);
    }
    onSelectTab(tab);
  };

  const findNearestTab = (clientX: number): NavTab => {
    let closest: NavTab = activeTab;
    let bestDist = Infinity;
    for (const item of NAV_ITEMS) {
      const btn = tabRefs.current[item.id];
      if (!btn) continue;
      const rect = btn.getBoundingClientRect();
      const center = rect.left + rect.width / 2;
      const d = Math.abs(clientX - center);
      if (d < bestDist) {
        bestDist = d;
        closest = item.id;
      }
    }
    return closest;
  };

  const handleDockPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const dockEl = dockRef.current;
    if (!dockEl) return;
    const dockRect = dockEl.getBoundingClientRect();
    const pressedTab = findNearestTab(e.clientX);
    const btn = tabRefs.current[pressedTab];
    const btnRect = btn?.getBoundingClientRect();

    dragPointerIdRef.current = e.pointerId;
    suppressClickRef.current = false;

    setDragLens({
      active: false, // becomes true once user drags > 6px so normal clicks stay snappy
      startX: e.clientX,
      startY: e.clientY,
      x: (btnRect ? btnRect.left - dockRect.left : e.clientX - dockRect.left - 44),
      y: 0,
      width: btnRect ? btnRect.width : 88,
      height: btnRect ? btnRect.height : 36,
      velX: 0,
      hoveredTab: pressedTab,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = dockRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    setGlareX(pct);
    setGlareVisible(true);

    if (dragPointerIdRef.current === e.pointerId && dragLens) {
      const dx = e.clientX - dragLens.startX;
      const dy = e.clientY - dragLens.startY;
      const movedEnough = dragLens.active || Math.hypot(dx, dy) > 6;

      if (movedEnough) {
        if (!dragLens.active) {
          suppressClickRef.current = true;
          try {
            el.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture errors in synthetic test events
          }
        }
        const hovered = findNearestTab(e.clientX);
        const targetBtn = tabRefs.current[hovered];
        const targetWidth = targetBtn ? targetBtn.getBoundingClientRect().width : dragLens.width;
        const clampedX = Math.max(
          -8,
          Math.min(rect.width - targetWidth + 8, e.clientX - rect.left - targetWidth / 2)
        );
        const elasticY = Math.max(-18, Math.min(12, dy * 0.35));
        const velX = Math.max(-24, Math.min(24, clampedX - dragLens.x));

        setDragLens({
          ...dragLens,
          active: true,
          x: clampedX,
          y: elasticY,
          width: targetWidth,
          velX,
          hoveredTab: hovered,
        });
      }
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerIdRef.current !== e.pointerId) return;
    const wasDragging = dragLens?.active;
    const targetTab = dragLens?.hoveredTab;

    dragPointerIdRef.current = null;
    try {
      if (dockRef.current?.hasPointerCapture(e.pointerId)) {
        dockRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    setDragLens(null);

    if (wasDragging && targetTab) {
      handleSelect(targetTab);
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    }
  };

  return (
    <nav
      aria-label="Primary Workspace Navigation"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[96vw]"
    >
      <div
        ref={dockRef}
        data-testid="liquid-floating-dock"
        onPointerDown={handleDockPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onPointerLeave={() => {
          if (!dragLens?.active) {
            setHoveredIdx(null);
            setGlareVisible(false);
          }
        }}
        className="liquid-dock-lens relative rounded-[30px] p-1.5 flex items-center gap-1 overflow-visible touch-none select-none"
      >
        {/* Dynamic Optical Caustic Specular Glare tracking cursor */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 rounded-[30px] transition-opacity duration-300"
          style={{
            opacity: glareVisible ? 1 : 0.48,
            background: isDark
              ? `radial-gradient(160px circle at ${glareX}% 15%, rgba(224,242,254,0.28), rgba(56,189,248,0.12) 44%, transparent 72%)`
              : `radial-gradient(160px circle at ${glareX}% 15%, rgba(255,255,255,0.72), rgba(125,211,252,0.18) 42%, transparent 72%)`,
          }}
        />

        {/* Detached Crystal-Clear Magnifying Optical Lens while dragging across tabs */}
        {dragLens?.active && (
          <motion.div
            aria-hidden="true"
            data-testid="liquid-drag-lens"
            animate={{
              x: dragLens.x,
              y: dragLens.y,
              width: dragLens.width + 8,
              height: dragLens.height + 6,
              scaleX: 1.06 + Math.min(0.14, Math.abs(dragLens.velX) * 0.008),
              scaleY: 1.12 - Math.min(0.08, Math.abs(dragLens.velX) * 0.004),
            }}
            transition={{ type: 'spring', stiffness: 520, damping: 26, mass: 0.55 }}
            className="liquid-drag-lens pointer-events-none absolute left-0 top-1 z-20 rounded-[24px] overflow-hidden"
          >
            <span className="absolute inset-x-3 top-[2px] h-[40%] rounded-full bg-gradient-to-b from-white/75 via-white/25 to-transparent" />
            <span className="absolute inset-x-4 bottom-[2px] h-[22%] rounded-full bg-sky-200/40 blur-[2px]" />
          </motion.div>
        )}

        {NAV_ITEMS.map((item, idx) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const isDragTarget = dragLens?.active && dragLens.hoveredTab === item.id;
          const dist = hoveredIdx === null ? 99 : Math.abs(hoveredIdx - idx);
          const magScale = isDragTarget
            ? 1.14
            : dist === 0
              ? 1.08
              : dist === 1
                ? 1.03
                : 1;
          const magLift = isDragTarget ? -3.5 : dist === 0 ? -2 : dist === 1 ? -0.8 : 0;

          return (
            <motion.button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el;
              }}
              type="button"
              data-cursor-target={`nav-${item.id}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onClick={() => {
                if (suppressClickRef.current) return;
                handleSelect(item.id);
              }}
              animate={{ scale: magScale, y: magLift }}
              whileTap={{ scale: 0.94, scaleX: 1.07, scaleY: 0.9 }}
              transition={{ type: 'spring', stiffness: 460, damping: 20, mass: 0.65 }}
              className={`relative z-10 px-3.5 sm:px-4 py-2 rounded-[22px] text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isActive
                  ? 'text-slate-950 dark:text-white'
                  : 'text-slate-700 dark:text-sky-100/80 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              {isActive && !dragLens?.active && (
                <motion.span
                  layoutId="liquid-active-tab"
                  transition={{
                    type: 'spring',
                    stiffness: 350,
                    damping: 19,
                    mass: 0.85,
                  }}
                  className="liquid-jelly-pill absolute inset-0 rounded-[22px]"
                >
                  {/* Viscous Jelly Wobble & Crystal Specular Meniscus Arcs */}
                  <motion.span
                    key={wobbleSeq}
                    initial={{ scaleX: 1.24, scaleY: 0.82 }}
                    animate={{
                      scaleX: [1.24, 0.92, 1.06, 0.98, 1],
                      scaleY: [0.82, 1.14, 0.95, 1.02, 1],
                    }}
                    transition={{ duration: 0.56, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-0 rounded-[22px] overflow-hidden"
                  >
                    <span className="absolute inset-x-2 top-[1.5px] h-[45%] rounded-full bg-gradient-to-b from-white/75 via-white/20 to-transparent pointer-events-none" />
                    <span className="absolute inset-x-4 bottom-[1.5px] h-[22%] rounded-full bg-white/45 dark:bg-sky-200/35 blur-[1.5px] pointer-events-none" />
                  </motion.span>
                </motion.span>
              )}

              <span className="relative z-10 flex items-center gap-1.5">
                <Icon
                  className={`w-4 h-4 transition-transform ${
                    isActive
                      ? 'text-sky-600 dark:text-white drop-shadow-[0_0_8px_rgba(56,189,248,0.45)]'
                      : ''
                  }`}
                />
                <span className="hidden sm:inline">{item.label}</span>
                {item.id === 'quotations' && savedCount > 0 && (
                  <span
                    className={`font-mono-num text-[11px] ${
                      isActive
                        ? 'text-sky-700 dark:text-sky-200 font-bold'
                        : 'text-sky-700/80 dark:text-sky-300/80'
                    }`}
                  >
                    ({savedCount})
                  </span>
                )}
              </span>
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
};
