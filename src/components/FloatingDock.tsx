import React, { useEffect, useRef, useState } from 'react';
import { motion, useSpring } from 'motion/react';
import {
  FileText,
  FolderKanban,
  Package,
  Users,
  LayoutTemplate,
  BarChart3,
  Box,
  Settings,
  Sparkles,
  Sun,
  Moon,
  Droplets,
  ShieldCheck,
} from 'lucide-react';
import { NavTab, UserProfile } from '../types';

export interface DockNavItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}

export const NAV_ITEMS: DockNavItem[] = [
  { id: 'builder', label: 'Quote Builder', shortLabel: 'Builder', icon: FileText },
  { id: 'quotations', label: 'Quotations', shortLabel: 'Quotes', icon: FolderKanban },
  { id: 'catalog', label: 'Item Catalog', shortLabel: 'Catalog', icon: Package },
  { id: 'crm', label: 'CRM Clients', shortLabel: 'CRM', icon: Users },
  { id: 'presets', label: 'A4 Presets', shortLabel: 'Presets', icon: LayoutTemplate },
  { id: 'analytics', label: 'Analytics', shortLabel: 'Analytics', icon: BarChart3 },
  { id: 'studio3d', label: '3D Studio', shortLabel: '3D', icon: Box },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

interface TopHeaderProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  profile: UserProfile | null;
  aiOpen: boolean;
  onToggleAi: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeTab,
  onSelectTab,
  isDark,
  onToggleTheme,
  profile,
  aiOpen,
  onToggleAi,
}) => {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className="sticky top-0 z-40 px-3 sm:px-6 pt-3 pb-2 pointer-events-none">
      <div
        className={`max-w-[1600px] mx-auto liquid-dock-shell rounded-full px-3 sm:px-5 py-2 flex items-center justify-between gap-2 sm:gap-3 pointer-events-auto relative isolate transition-shadow duration-300 ${
          scrolled ? 'liquid-dock-scrolled' : ''
        }`}
      >
        {/* Isolated optical frosted backdrop layer (never nested above child backdrop-filters) */}
        <div
          aria-hidden="true"
          className="liquid-dock-backdrop pointer-events-none absolute inset-0 rounded-full -z-10"
        />
        {/* -45deg directional specular meniscus highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-7 top-[1px] h-[2px] rounded-full bg-gradient-to-r from-white/90 via-white/95 to-sky-200/40 dark:from-white/45 dark:via-white/35 dark:to-sky-300/20"
        />

        {/* Brand Identity */}
        <motion.button
          type="button"
          whileHover={{ scale: 1.035 }}
          whileTap={{ scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 460, damping: 20 }}
          onClick={() => onSelectTab('builder')}
          className="flex items-center gap-2.5 text-left group min-w-0 relative z-10 cursor-pointer"
        >
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gradient-to-br from-sky-400 via-sky-600 to-indigo-900 flex items-center justify-center shadow-lg shadow-sky-500/30 border border-white/60 shrink-0 group-hover:scale-105 transition-transform duration-300">
            <span className="text-white font-display font-bold text-sm sm:text-base tracking-tight">W</span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display font-bold text-sm sm:text-base tracking-tight text-slate-900 dark:text-white truncate">
                {profile?.companyName || 'Wings Enterprises'}
              </span>
              <span className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/75 dark:bg-sky-500/20 text-sky-800 dark:text-sky-200 border border-white/80 dark:border-sky-300/25">
                <Droplets className="w-2.5 h-2.5" /> Liquid Glass
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate hidden sm:block">
              {NAV_ITEMS.find((i) => i.id === activeTab)?.label} · Industrial Quotation Studio
            </p>
          </div>
        </motion.button>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 relative z-10">
          {/* AI Assistant Quick Launch */}
          <motion.button
            type="button"
            data-cursor-id="header-ai-toggle"
            whileHover={{ scale: 1.06, y: -1 }}
            whileTap={{ scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 460, damping: 18 }}
            onClick={onToggleAi}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              aiOpen
                ? 'liquid-btn-primary'
                : 'liquid-btn-ghost text-slate-800 dark:text-slate-100'
            }`}
            title="Autonomous AI Quotation Assistant & Virtual Cursor"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">AI Cursor</span>
          </motion.button>

          {/* Refractive Liquid Glass Droplet Light/Dark Switch */}
          <motion.button
            type="button"
            data-cursor-id="header-theme-toggle"
            role="switch"
            aria-checked={isDark}
            aria-label={isDark ? 'Switch to Light Liquid Glass Theme' : 'Switch to Dark Liquid Glass Theme'}
            whileHover={{ scale: 1.07 }}
            whileTap={{ scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 460, damping: 18 }}
            onClick={onToggleTheme}
            className="liquid-theme-track relative h-9 w-[82px] sm:w-[92px] rounded-full px-2.5 flex items-center justify-between cursor-pointer select-none"
            title={isDark ? 'Switch to Light Liquid Glass Theme' : 'Switch to Dark Liquid Glass Theme'}
          >
            <span
              className={`text-[10px] font-semibold tracking-tight transition-opacity duration-200 z-10 ${
                isDark ? 'opacity-90 text-slate-200' : 'opacity-0'
              }`}
            >
              Dark
            </span>
            <span
              className={`text-[10px] font-semibold tracking-tight transition-opacity duration-200 z-10 ${
                isDark ? 'opacity-0' : 'opacity-95 text-sky-900'
              }`}
            >
              Light
            </span>

            {/* Sliding Refractive Crystal Droplet Lens */}
            <motion.span
              layout
              transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.72 }}
              className={`liquid-theme-droplet absolute top-[-2px] w-10 h-10 rounded-full flex items-center justify-center z-20 ${
                isDark ? 'right-[-2px]' : 'left-[-2px]'
              }`}
            >
              {isDark ? (
                <Moon className="w-4 h-4 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.65)]" />
              ) : (
                <Sun className="w-4 h-4 text-amber-500 drop-shadow-[0_0_8px_rgba(245,158,11,0.5)]" />
              )}
            </motion.span>
          </motion.button>

          {/* Profile Avatar -> Settings */}
          <motion.button
            type="button"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.93 }}
            transition={{ type: 'spring', stiffness: 460, damping: 20 }}
            onClick={() => onSelectTab('settings')}
            className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full liquid-btn-ghost cursor-pointer"
            title="Account & Workspace Settings"
          >
            {profile?.photoUrl ? (
              <img
                src={profile.photoUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover border border-white/80"
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-sky-500 to-cyan-700 text-white text-xs font-bold flex items-center justify-center">
                {(profile?.displayName || 'W')[0].toUpperCase()}
              </div>
            )}
            <span className="hidden md:inline text-xs font-semibold text-slate-800 dark:text-slate-100 max-w-[110px] truncate">
              {profile?.displayName || 'Account'}
            </span>
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 hidden lg:inline" />
          </motion.button>
        </div>
      </div>
    </header>
  );
};

interface FloatingDockProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  badges?: Partial<Record<NavTab, number>>;
}

export const FloatingDock: React.FC<FloatingDockProps> = ({
  activeTab,
  onSelectTab,
  badges = {},
}) => {
  const dockRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Partial<Record<NavTab, HTMLButtonElement | null>>>({});

  const [bouncingTab, setBouncingTab] = useState<NavTab | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [draggingLens, setDraggingLens] = useState<{
    active: boolean;
    x: number;
    width: number;
    targetTab: NavTab;
  } | null>(null);

  const dragOriginRef = useRef<{ startX: number; moved: boolean } | null>(null);

  // Spring physics for the detached refractive glass lens when dragging across tabs
  const lensX = useSpring(0, { stiffness: 460, damping: 28, mass: 0.55 });
  const lensW = useSpring(74, { stiffness: 420, damping: 28, mass: 0.6 });

  const handleSelect = (tab: NavTab) => {
    setBouncingTab(tab);
    onSelectTab(tab);
    window.setTimeout(() => {
      setBouncingTab((prev) => (prev === tab ? null : prev));
    }, 340);
  };

  const findTabAtClientX = (clientX: number): { tab: NavTab; left: number; width: number } | null => {
    const dock = dockRef.current;
    if (!dock) return null;
    const dockRect = dock.getBoundingClientRect();
    let closest: { tab: NavTab; left: number; width: number; dist: number } | null = null;
    for (const item of NAV_ITEMS) {
      const btn = itemRefs.current[item.id];
      if (!btn) continue;
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const dist = Math.abs(clientX - cx);
      if (!closest || dist < closest.dist) {
        closest = {
          tab: item.id,
          left: r.left - dockRect.left,
          width: r.width,
          dist,
        };
      }
    }
    return closest ? { tab: closest.tab, left: closest.left, width: closest.width } : null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragOriginRef.current = { startX: e.clientX, moved: false };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const dock = dockRef.current;
    if (!dock) return;
    const rect = dock.getBoundingClientRect();

    if (dragOriginRef.current && (e.buttons === 1 || e.pointerType === 'touch')) {
      const dx = Math.abs(e.clientX - dragOriginRef.current.startX);
      if (dx > 8 || dragOriginRef.current.moved) {
        dragOriginRef.current.moved = true;
        const hit = findTabAtClientX(e.clientX);
        if (hit) {
          const clampedX = Math.max(
            4,
            Math.min(rect.width - hit.width - 4, e.clientX - rect.left - hit.width / 2)
          );
          lensX.set(clampedX);
          lensW.set(hit.width + 10);
          setDraggingLens({
            active: true,
            x: clampedX,
            width: hit.width + 10,
            targetTab: hit.tab,
          });
        }
      }
    }
  };

  const finishDrag = () => {
    if (draggingLens?.active) {
      handleSelect(draggingLens.targetTab);
    }
    dragOriginRef.current = null;
    setDraggingLens(null);
  };

  return (
    <nav
      aria-label="Primary Workspace Navigation"
      className="fixed bottom-3.5 inset-x-0 z-40 flex justify-center pointer-events-none px-2"
    >
      <div
        ref={dockRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onPointerLeave={() => {
          setHoverIndex(null);
          if (draggingLens?.active) finishDrag();
        }}
        className="liquid-dock-shell pointer-events-auto max-w-[96vw] rounded-full px-2 py-2 flex items-center gap-0.5 sm:gap-1 overflow-x-auto sm:overflow-visible no-scrollbar relative isolate touch-none select-none"
      >
        {/* Isolated full-pill refractive frost layer — NEVER wrapped in ancestor transform or nested above child backdrop-filter */}
        <div
          aria-hidden="true"
          className="liquid-dock-backdrop pointer-events-none absolute inset-0 rounded-full -z-10"
        />

        {/* -45deg directional top optical specular refraction edge */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-[1px] h-[2px] rounded-full bg-gradient-to-r from-white/95 via-white/90 to-sky-200/40 dark:from-white/50 dark:via-white/35 dark:to-sky-300/20"
        />

        {/* Detached Interactive Crystal Lens during drag-scrubbing across dock tabs */}
        {draggingLens?.active && (
          <motion.div
            aria-hidden="true"
            style={{ x: lensX, width: lensW }}
            initial={{ scaleY: 0.94, opacity: 0.7 }}
            animate={{ scaleY: 1.14, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 460, damping: 20 }}
            className="liquid-drag-lens pointer-events-none absolute -top-2 -bottom-2 left-0 rounded-full z-20"
          />
        )}

        {NAV_ITEMS.map((item, idx) => {
          const Icon = item.icon;
          const isActive = draggingLens?.active
            ? draggingLens.targetTab === item.id
            : activeTab === item.id;
          const isBouncing = bouncingTab === item.id;
          const badge = badges[item.id];

          // Smooth macOS/iOS optical magnification curve on hover (no blue glow!)
          const distance = hoverIndex === null ? 99 : Math.abs(hoverIndex - idx);
          const hoverScale =
            hoverIndex === null
              ? 1
              : distance === 0
              ? 1.1
              : distance === 1
              ? 1.035
              : 1;

          return (
            <motion.button
              key={item.id}
              ref={(el) => {
                itemRefs.current[item.id] = el;
              }}
              type="button"
              data-cursor-id={`dock-tab-${item.id}`}
              onMouseEnter={() => setHoverIndex(idx)}
              onClick={() => {
                if (dragOriginRef.current?.moved) return;
                handleSelect(item.id);
              }}
              animate={{
                scale: isBouncing ? 1.12 : hoverScale,
                y: distance === 0 ? -2 : 0,
              }}
              whileTap={{ scale: 0.91 }}
              transition={{ type: 'spring', stiffness: 480, damping: 20, mass: 0.6 }}
              className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 rounded-full text-[11px] sm:text-xs font-semibold shrink-0 cursor-pointer ${
                isActive
                  ? 'text-sky-900 dark:text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              {/* Protruding Crystal Liquid Glass Squircle Lens Indicator */}
              {isActive && !draggingLens?.active && (
                <motion.div
                  layoutId="liquid-dock-jelly-pill"
                  animate={
                    isBouncing
                      ? { scaleX: [1, 1.18, 0.94, 1.04, 1], scaleY: [1, 0.86, 1.12, 0.98, 1] }
                      : { scaleX: 1, scaleY: 1 }
                  }
                  transition={{
                    layout: { type: 'spring', stiffness: 420, damping: 24, mass: 0.7 },
                    duration: 0.34,
                  }}
                  className="absolute -inset-y-1 inset-x-0 rounded-full liquid-jelly-pill pointer-events-none"
                >
                  {/* Specular top glint inside protruding refractive lens */}
                  <span className="absolute inset-x-3 top-[1.5px] h-[2px] rounded-full bg-gradient-to-r from-transparent via-white to-transparent opacity-95" />
                </motion.div>
              )}

              <motion.span
                className="relative z-10 flex items-center"
                animate={{
                  scale: isActive ? 1.12 : 1,
                }}
                transition={{ type: 'spring', stiffness: 460, damping: 22 }}
              >
                <Icon className="w-4 h-4 shrink-0" />
              </motion.span>
              <span className="relative z-10 whitespace-nowrap leading-none">
                {item.shortLabel}
              </span>
              {typeof badge === 'number' && badge > 0 && (
                <span
                  className={`relative z-10 px-1.5 py-0.5 rounded-full text-[9px] font-mono-num leading-none ${
                    isActive
                      ? 'bg-sky-600 text-white dark:bg-sky-400/35 dark:text-white shadow-sm'
                      : 'bg-sky-500/18 text-sky-900 dark:bg-sky-400/20 dark:text-sky-200'
                  }`}
                >
                  {badge}
                </span>
              )}
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
};
