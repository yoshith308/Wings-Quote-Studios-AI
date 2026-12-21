import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  ArrowUpRight,
  Search,
  Kanban,
} from 'lucide-react';
import { NavTab, UserProfile } from '../types';
import { classifyDockPointerGesture } from '../utils/tabDockEngine';
import { useSafeAvatarUrl } from '../utils/safeAvatar';
import { LiquidGlassVoiceOrb } from './LiquidGlassVoiceOrb';

export interface DockNavItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}

export const NAV_ITEMS: DockNavItem[] = [
  { id: 'builder', label: 'Quote Builder', shortLabel: 'Builder', icon: FileText },
  { id: 'quotations', label: 'Quotations', shortLabel: 'Quotes', icon: FolderKanban },
  { id: 'pipeline', label: 'Sales Pipeline', shortLabel: 'Pipeline', icon: Kanban },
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
  onOpenCommandPalette?: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeTab,
  onSelectTab,
  isDark,
  onToggleTheme,
  profile,
  aiOpen,
  onToggleAi,
  onOpenCommandPalette,
}) => {
  const [scrolled, setScrolled] = useState(false);
  const { safeSrc: safeAvatarSrc, imgRef: avatarImgRef, handleImageError } = useSafeAvatarUrl(
    profile?.photoUrl
  );

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <>
      <div
        aria-hidden="true"
        data-testid="liquid-scroll-edge-top"
        className={`liquid-scroll-edge-top ${scrolled ? 'is-scrolled' : ''}`}
      />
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
              <span className="hidden lg:inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-sky-200/80 whitespace-nowrap">
                <Droplets className="w-3 h-3 text-sky-600 dark:text-sky-300" /> Liquid Glass
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate hidden sm:block">
              {NAV_ITEMS.find((i) => i.id === activeTab)?.label} · Industrial Quotation Studio
            </p>
          </div>
        </motion.button>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 relative z-10">
          {/* Spotlight Command Palette Trigger (Ctrl+K / Cmd+K) */}
          {onOpenCommandPalette && (
            <motion.button
              type="button"
              data-testid="header-command-palette-btn"
              whileHover={{ scale: 1.05, y: -1 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 460, damping: 18 }}
              onClick={onOpenCommandPalette}
              className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer"
              title="Spotlight Search & Quick Commands (Ctrl+K / Cmd+K)"
              aria-label="Open Spotlight Command Palette"
            >
              <Search className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span className="hidden md:inline text-slate-600 dark:text-slate-300 font-medium">
                Search
              </span>
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-mono-num font-semibold bg-slate-900/6 dark:bg-white/10 text-slate-500 dark:text-slate-300">
                ⌘K
              </kbd>
            </motion.button>
          )}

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
            <LiquidGlassVoiceOrb size="xs" phase={aiOpen ? 'listening' : 'idle'} />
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
            {safeAvatarSrc ? (
              <img
                ref={avatarImgRef}
                src={safeAvatarSrc}
                alt={profile?.displayName || 'Account'}
                referrerPolicy="no-referrer"
                onError={handleImageError}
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
    </>
  );
};

interface FloatingDockProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  badges?: Partial<Record<NavTab, number>>;
  detachedTabs?: NavTab[];
  onDetachTab?: (tab: NavTab, dropX: number, dropY: number) => void;
  magneticReattachActive?: boolean;
}

export const FloatingDock: React.FC<FloatingDockProps> = ({
  activeTab,
  onSelectTab,
  badges = {},
  detachedTabs = [],
  onDetachTab,
  magneticReattachActive = false,
}) => {
  const dockRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Partial<Record<NavTab, HTMLButtonElement | null>>>({});

  const [bouncingTab, setBouncingTab] = useState<NavTab | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [compactOnScroll, setCompactOnScroll] = useState(false);
  const lastScrollYRef = useRef(0);

  // iOS 27 scroll-down compact floating tab bar (expands cleanly on scroll up)
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastScrollYRef.current;
      if (y < 64) {
        setCompactOnScroll(false);
      } else if (delta > 14) {
        setCompactOnScroll(true);
      } else if (delta < -10) {
        setCompactOnScroll(false);
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const [draggingLens, setDraggingLens] = useState<{
    active: boolean;
    x: number;
    width: number;
    targetTab: NavTab;
    scaleX: number;
    scaleY: number;
    skewX: number;
  } | null>(null);

  const [detachGhost, setDetachGhost] = useState<{
    tab: NavTab;
    clientX: number;
    clientY: number;
    originX: number;
    originY: number;
    ready: boolean;
    progress: number;
  } | null>(null);

  const dragOriginRef = useRef<{
    pointerId: number;
    sourceTab: NavTab;
    startX: number;
    startY: number;
    lastX: number;
    moved: boolean;
    detached: boolean;
  } | null>(null);

  // Spring physics for the clear crystal lens gliding smoothly across the fixed bottom dock
  const lensX = useSpring(0, { stiffness: 460, damping: 24, mass: 0.52 });
  const lensW = useSpring(76, { stiffness: 420, damping: 24, mass: 0.56 });

  const handleSelect = (tab: NavTab) => {
    setBouncingTab(tab);
    onSelectTab(tab);
    window.setTimeout(() => {
      setBouncingTab((prev) => (prev === tab ? null : prev));
    }, 380);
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
    const hit = findTabAtClientX(e.clientX);
    if (!hit) return;
    dragOriginRef.current = {
      pointerId: e.pointerId,
      sourceTab: hit.tab,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      moved: false,
      detached: false,
    };
    // Instant tactile iOS 27 crystal droplet lens expansion on press & hold
    const dock = dockRef.current;
    if (dock) {
      const rect = dock.getBoundingClientRect();
      const clampedX = Math.max(4, Math.min(rect.width - hit.width - 4, hit.left));
      lensX.set(clampedX);
      lensW.set(hit.width + 8);
      setDraggingLens({
        active: true,
        x: clampedX,
        width: hit.width + 8,
        targetTab: hit.tab,
        scaleX: 1.05,
        scaleY: 1.06,
        skewX: 0,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const dock = dockRef.current;
    const origin = dragOriginRef.current;
    if (!dock || !origin || origin.pointerId !== e.pointerId) return;
    if (e.buttons !== 1 && e.pointerType === 'mouse') return;

    const dx = e.clientX - origin.startX;
    const dy = e.clientY - origin.startY;
    const vx = e.clientX - origin.lastX;
    origin.lastX = e.clientX;

    const metrics = classifyDockPointerGesture(dx, dy, vx);
    if (metrics.phase === 'idle' && !origin.moved) return;

    if (!origin.moved) {
      origin.moved = true;
      try {
        dock.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture fallback
      }
    }

    if (metrics.phase === 'detach' && onDetachTab) {
      origin.detached = true;
      setDraggingLens(null);
      setDetachGhost({
        tab: origin.sourceTab,
        clientX: e.clientX,
        clientY: e.clientY,
        originX: origin.startX,
        originY: origin.startY,
        ready: true,
        progress: 1,
      });
      return;
    }

    origin.detached = false;
    setDetachGhost(
      metrics.detachProgress > 0.35 && onDetachTab
        ? {
            tab: origin.sourceTab,
            clientX: e.clientX,
            clientY: e.clientY,
            originX: origin.startX,
            originY: origin.startY,
            ready: false,
            progress: metrics.detachProgress,
          }
        : null
    );

    const rect = dock.getBoundingClientRect();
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
        scaleX: metrics.scaleX,
        scaleY: metrics.scaleY,
        skewX: metrics.skewXDeg,
      });
    }
  };

  const finishDrag = (e?: React.PointerEvent<HTMLDivElement>) => {
    const dock = dockRef.current;
    const origin = dragOriginRef.current;
    if (dock && origin && e && dock.hasPointerCapture(origin.pointerId)) {
      try {
        dock.releasePointerCapture(origin.pointerId);
      } catch {
        // ignore
      }
    }

    if (origin?.detached && onDetachTab && e) {
      onDetachTab(origin.sourceTab, e.clientX, e.clientY);
    } else if (draggingLens?.active && origin?.moved) {
      handleSelect(draggingLens.targetTab);
    }

    // Brief micro-delay before clearing moved so onClick ignores drag release
    const wasMoved = Boolean(origin?.moved);
    dragOriginRef.current = null;
    setDraggingLens(null);
    setDetachGhost(null);
    if (wasMoved) {
      window.setTimeout(() => {
        dragOriginRef.current = null;
      }, 0);
    }
  };

  const ghostSpec = detachGhost ? NAV_ITEMS.find((i) => i.id === detachGhost.tab) : null;

  return (
    <>
      <nav
        aria-label="Primary Workspace Navigation"
        data-testid="liquid-floating-dock"
        className="fixed bottom-3.5 inset-x-0 z-[80] flex justify-center pointer-events-none px-2"
      >
        <div
          ref={dockRef}
          data-compact={compactOnScroll ? 'true' : 'false'}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onPointerLeave={() => {
            setHoverIndex(null);
          }}
          className={`liquid-dock-shell lg-group pointer-events-auto max-w-[96vw] rounded-full flex items-center overflow-x-auto sm:overflow-visible no-scrollbar relative isolate touch-none select-none transition-all duration-300 ${
            compactOnScroll ? 'px-1.5 py-1.5 gap-0.5 scale-[0.94]' : 'px-2 py-2 gap-0.5 sm:gap-1'
          } ${
            magneticReattachActive ? 'liquid-dock-reattach-active scale-[1.03]' : ''
          }`}
        >
          {/* Layer 1: Isolated full-pill refractive frost & two-layer gooey shape backdrop (never filters text!) */}
          <div
            aria-hidden="true"
            className="liquid-dock-backdrop lg-goo-layer pointer-events-none absolute inset-0 rounded-full -z-10"
          />

          {/* -45deg directional top optical specular refraction edge */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-[1px] h-[2px] rounded-full bg-gradient-to-r from-white/95 via-white/90 to-sky-200/40 dark:from-white/50 dark:via-white/35 dark:to-sky-300/20"
          />

          {/* Detached Interactive Crystal-Clear iOS 27 Optical Lens (0px blur, expanded 6px above/below track) */}
          {draggingLens?.active && (
            <motion.div
              aria-hidden="true"
              data-testid="liquid-dock-drag-lens"
              style={{ x: lensX, width: lensW }}
              initial={{ scaleX: 0.96, scaleY: 0.92, opacity: 0.8 }}
              animate={{
                scaleX: draggingLens.scaleX,
                scaleY: draggingLens.scaleY * 1.06,
                skewX: draggingLens.skewX,
                opacity: 1,
              }}
              transition={{ type: 'spring', stiffness: 420, damping: 20, mass: 0.72 }}
              className="liquid-drag-lens pointer-events-none absolute -top-1.5 -bottom-1.5 left-0 rounded-full z-20"
            />
          )}

          {NAV_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            const isActive = draggingLens?.active
              ? draggingLens.targetTab === item.id
              : activeTab === item.id;
            const isFocusedByLens = draggingLens?.active && draggingLens.targetTab === item.id;
            const isBouncing = bouncingTab === item.id;
            const isDetached = detachedTabs.includes(item.id);
            const badge = badges[item.id];

            // Smooth optical magnification curve on hover or active drag-lens focus (1.13x under lens)
            const distance = hoverIndex === null ? 99 : Math.abs(hoverIndex - idx);
            const hoverScale = isFocusedByLens
              ? 1.13
              : hoverIndex === null
              ? 1
              : distance === 0
              ? 1.09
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
                aria-label={item.label}
                data-testid={`dock-tab-${item.id}`}
                data-cursor-id={`dock-tab-${item.id}`}
                title={`${item.label} — Click to switch or drag up to detach floating view`}
                onMouseEnter={() => setHoverIndex(idx)}
                onClick={() => {
                  if (dragOriginRef.current?.moved) return;
                  handleSelect(item.id);
                }}
                animate={{
                  scale: isBouncing ? 1.13 : hoverScale,
                  y: isFocusedByLens ? -1.5 : distance === 0 ? -2 : 0,
                }}
                whileTap={{ scale: 1.08 }}
                transition={{ type: 'spring', stiffness: 420, damping: 20, mass: 0.72 }}
                className={`lg-pressable relative z-10 flex flex-col sm:flex-row items-center justify-center rounded-full text-[11px] sm:text-xs font-semibold shrink-0 cursor-pointer transition-colors duration-200 ${
                  compactOnScroll
                    ? isActive
                      ? 'px-3 sm:px-3.5 py-2 gap-1.5'
                      : 'px-2.5 sm:px-3 py-2 gap-0'
                    : 'gap-1 sm:gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5'
                } ${
                  isActive
                    ? 'text-slate-950 dark:text-white'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {/* Crisp White/Clear iOS 27 Liquid Glass Active Pill with Spring Stretch (damped liquid jelly settle) */}
                {isActive && !draggingLens?.active && (
                  <motion.div
                    layoutId="liquid-dock-jelly-pill"
                    data-testid="liquid-dock-active-indicator"
                    animate={
                      isBouncing
                        ? {
                            scaleX: [1, 1.14, 0.95, 1.04, 0.99, 1],
                            scaleY: [1, 0.9, 1.07, 0.98, 1.01, 1],
                          }
                        : { scaleX: 1, scaleY: 1 }
                    }
                    transition={{
                      layout: { type: 'spring', stiffness: 420, damping: 20, mass: 0.72 },
                      duration: 0.48,
                    }}
                    className="absolute -inset-y-1 inset-x-0 rounded-full liquid-jelly-pill pointer-events-none"
                  >
                    {/* Crisp convex specular top glint & subtle bottom caustic edge inside clear glass droplet */}
                    <span className="absolute inset-x-3 top-[1.5px] h-[1.5px] rounded-full bg-gradient-to-r from-transparent via-white to-transparent opacity-95" />
                    <span className="absolute inset-x-4 bottom-[1.5px] h-[1.5px] rounded-full bg-gradient-to-r from-transparent via-white/65 to-transparent dark:via-white/35 opacity-80" />
                  </motion.div>
                )}

                <motion.span
                  className="relative z-10 flex items-center"
                  animate={{
                    scale: isFocusedByLens ? 1.06 : isActive ? 1.1 : 1,
                  }}
                  transition={{ type: 'spring', stiffness: 420, damping: 20, mass: 0.72 }}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                </motion.span>
                {(!compactOnScroll || isActive) && (
                  <span className="relative z-10 whitespace-nowrap leading-none">
                    {item.shortLabel}
                  </span>
                )}
                {isDetached && (
                  <span
                    aria-label="Open in floating window"
                    className="relative z-10 w-2 h-2 rounded-full border border-sky-600 dark:border-sky-300 bg-white/80 dark:bg-sky-400/30"
                  />
                )}
                {typeof badge === 'number' && badge > 0 && (
                  <span
                    className={`relative z-10 text-[10px] font-mono-num leading-none ${
                      isActive
                        ? 'text-sky-700 dark:text-sky-200 font-bold'
                        : 'text-slate-500 dark:text-slate-400 font-semibold'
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

      {/* Real-time Detach Trigger Portal Ghost & Optical Tether */}
      {detachGhost &&
        ghostSpec &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[95] pointer-events-none">
            <svg className="absolute inset-0 w-full h-full overflow-visible">
              <line
                x1={detachGhost.originX}
                y1={detachGhost.originY}
                x2={detachGhost.clientX}
                y2={detachGhost.clientY}
                stroke={detachGhost.ready ? 'rgba(56,189,248,0.68)' : 'rgba(255,255,255,0.55)'}
                strokeWidth={detachGhost.ready ? 2.5 : 1.5}
                strokeDasharray="6 5"
              />
            </svg>
            <motion.div
              initial={{ scale: 0.9, opacity: 0.75 }}
              animate={{
                scale: detachGhost.ready ? 1.08 : 0.98,
                opacity: 1,
              }}
              transition={{ type: 'spring', stiffness: 480, damping: 20 }}
              style={{
                position: 'fixed',
                left: detachGhost.clientX,
                top: detachGhost.clientY,
                transform: 'translate(-50%, -50%)',
              }}
              className="liquid-drag-lens rounded-full px-4 py-2.5 flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white shadow-2xl"
            >
              <ghostSpec.icon className="w-4 h-4 text-sky-600 dark:text-sky-300" />
              <span className="whitespace-nowrap">{ghostSpec.label}</span>
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                <ArrowUpRight className="w-3.5 h-3.5" />
                {detachGhost.ready ? 'Release to Detach' : 'Pull Up'}
              </span>
            </motion.div>
          </div>,
          document.body
        )}
    </>
  );
};
