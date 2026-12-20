import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  FileDown,
  FileText,
  Moon,
  Package,
  Plus,
  Search,
  Settings,
  Sun,
  Users,
  CornerDownLeft,
  X,
} from 'lucide-react';
import type { CatalogItem, Customer, Quotation } from '../types';
import { formatMoney } from '../utils/calculations';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_PANEL_VARIANTS,
} from '../utils/liquidModalMotion';
import { resolveDocumentSubtypeLabel } from '../utils/quoteWorkflows';

export interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  isDark: boolean;
  quotations: Quotation[];
  customers: Customer[];
  items: CatalogItem[];
  onNewQuotation: () => void;
  onExportPdf: () => void;
  onToggleDarkMode: () => void;
  onOpenSettings: () => void;
  onOpenAnalytics: () => void;
  onSelectQuotation: (quote: Quotation) => void;
  onSelectCustomer: (customer: Customer) => void;
  onSelectItem: (item: CatalogItem) => void;
}

interface PaletteEntry {
  id: string;
  section: 'Quick Actions' | 'Saved Quotations' | 'Customers (CRM)' | 'Catalog Items';
  title: string;
  subtitle: string;
  badge?: string;
  keywords: string;
  icon: React.FC<{ className?: string }>;
  onSelect: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  isDark,
  quotations,
  customers,
  items,
  onNewQuotation,
  onExportPdf,
  onToggleDarkMode,
  onOpenSettings,
  onOpenAnalytics,
  onSelectQuotation,
  onSelectCustomer,
  onSelectItem,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  const allEntries = useMemo<PaletteEntry[]>(() => {
    const quickActions: PaletteEntry[] = [
      {
        id: 'action-new-quote',
        section: 'Quick Actions',
        title: 'New Quotation',
        subtitle: 'Start a fresh quotation in the Builder workspace',
        badge: 'Action',
        keywords: 'new create quotation quote document builder',
        icon: Plus,
        onSelect: () => {
          onNewQuotation();
          onClose();
        },
      },
      {
        id: 'action-export-pdf',
        section: 'Quick Actions',
        title: 'Export PDF',
        subtitle: 'Open A4 / Letter PDF export options for active document',
        badge: 'PDF',
        keywords: 'export download print pdf a4 letter document',
        icon: FileDown,
        onSelect: () => {
          onExportPdf();
          onClose();
        },
      },
      {
        id: 'action-toggle-theme',
        section: 'Quick Actions',
        title: 'Toggle Dark Mode',
        subtitle: isDark
          ? 'Switch to Light Liquid Glass theme'
          : 'Switch to Dark Liquid Glass theme',
        badge: isDark ? 'Light' : 'Dark',
        keywords: 'toggle dark light theme mode appearance liquid glass',
        icon: isDark ? Sun : Moon,
        onSelect: () => {
          onToggleDarkMode();
          onClose();
        },
      },
      {
        id: 'action-open-analytics',
        section: 'Quick Actions',
        title: 'Open Analytics',
        subtitle: 'View revenue pipeline, expiring follow-ups & AI inventory forecast',
        badge: 'Tab',
        keywords: 'analytics dashboard charts revenue forecast reminders',
        icon: BarChart3,
        onSelect: () => {
          onOpenAnalytics();
          onClose();
        },
      },
      {
        id: 'action-open-settings',
        section: 'Quick Actions',
        title: 'Open Settings',
        subtitle: 'Manage workspace branding, access control, and audit log',
        badge: 'Tab',
        keywords: 'settings preferences branding security owner audit log',
        icon: Settings,
        onSelect: () => {
          onOpenSettings();
          onClose();
        },
      },
    ];

    const quoteEntries: PaletteEntry[] = quotations.slice(0, 40).map((q) => ({
      id: `quote-${q.id}`,
      section: 'Saved Quotations',
      title: `${q.quoteNumber} · ${q.payload.customerName || 'Unspecified Client'}`,
      subtitle: `${resolveDocumentSubtypeLabel(q)} · ${q.status} · ${formatMoney(q.grandTotal, q.currency)}`,
      badge: q.status,
      keywords: `${q.quoteNumber} ${q.payload.customerName} ${q.payload.title} ${q.status} ${q.currency}`.toLowerCase(),
      icon: FileText,
      onSelect: () => {
        onSelectQuotation(q);
        onClose();
      },
    }));

    const customerEntries: PaletteEntry[] = customers.slice(0, 40).map((c) => ({
      id: `cust-${c.id}`,
      section: 'Customers (CRM)',
      title: c.businessName,
      subtitle: [c.contactPerson, c.email, c.phone].filter(Boolean).join(' · ') || 'CRM Client',
      badge: 'Auto-Fill',
      keywords: `${c.businessName} ${c.contactPerson} ${c.email} ${c.phone} ${c.address}`.toLowerCase(),
      icon: Users,
      onSelect: () => {
        onSelectCustomer(c);
        onClose();
      },
    }));

    const itemEntries: PaletteEntry[] = items
      .filter((i) => !i.deleted)
      .slice(0, 40)
      .map((item) => ({
        id: `item-${item.id}`,
        section: 'Catalog Items',
        title: item.name,
        subtitle: `SKU: ${item.sku} · ${item.category} · ${formatMoney(item.unitPrice, 'LKR')}`,
        badge: 'Add to Quote',
        keywords: `${item.name} ${item.sku} ${item.category} ${item.material}`.toLowerCase(),
        icon: Package,
        onSelect: () => {
          onSelectItem(item);
          onClose();
        },
      }));

    return [...quickActions, ...quoteEntries, ...customerEntries, ...itemEntries];
  }, [
    customers,
    isDark,
    items,
    onClose,
    onExportPdf,
    onNewQuotation,
    onOpenAnalytics,
    onOpenSettings,
    onSelectCustomer,
    onSelectItem,
    onSelectQuotation,
    onToggleDarkMode,
    quotations,
  ]);

  const filteredEntries = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) {
      // Show all quick actions plus top 4 from each entity category for clean Spotlight scannability
      const grouped: PaletteEntry[] = [];
      const caps: Record<PaletteEntry['section'], number> = {
        'Quick Actions': 5,
        'Saved Quotations': 4,
        'Customers (CRM)': 3,
        'Catalog Items': 3,
      };
      const counts: Record<string, number> = {};
      for (const entry of allEntries) {
        const c = counts[entry.section] || 0;
        if (c < caps[entry.section]) {
          grouped.push(entry);
          counts[entry.section] = c + 1;
        }
      }
      return grouped;
    }
    return allEntries
      .filter(
        (entry) =>
          entry.title.toLowerCase().includes(term) ||
          entry.subtitle.toLowerCase().includes(term) ||
          entry.keywords.includes(term) ||
          entry.section.toLowerCase().includes(term)
      )
      .slice(0, 24);
  }, [allEntries, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filteredEntries.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredEntries.length === 0 ? 0 : (prev + 1) % filteredEntries.length
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredEntries.length === 0
            ? 0
            : (prev - 1 + filteredEntries.length) % filteredEntries.length
        );
      } else if (e.key === 'Enter') {
        const chosen = filteredEntries[activeIndex];
        if (chosen) {
          e.preventDefault();
          chosen.onSelect();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, filteredEntries, onClose, open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-palette-index="${activeIndex}"]`);
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open]);

  // Group filtered entries while preserving global flat index for keyboard highlight
  const sections: Array<{ name: PaletteEntry['section']; rows: Array<{ entry: PaletteEntry; flatIndex: number }> }> = [];
  const sectionMap = new Map<PaletteEntry['section'], Array<{ entry: PaletteEntry; flatIndex: number }>>();
  if (open) {
    filteredEntries.forEach((entry, flatIndex) => {
      const arr = sectionMap.get(entry.section) || [];
      arr.push({ entry, flatIndex });
      if (!sectionMap.has(entry.section)) {
        sectionMap.set(entry.section, arr);
        sections.push({ name: entry.section, rows: arr });
      }
    });
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="command-palette-backdrop"
          variants={LIQUID_BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          role="dialog"
          aria-modal="true"
          aria-label="Spotlight Command Palette"
          data-testid="command-palette-modal"
          className="fixed inset-0 z-[110] flex items-start justify-center pt-[10vh] sm:pt-[14vh] px-4 bg-slate-950/35 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            variants={LIQUID_PANEL_VARIANTS}
            className="liquid-glass-strong w-full max-w-2xl rounded-[30px] border border-white/85 dark:border-sky-200/20 shadow-2xl overflow-hidden flex flex-col max-h-[74vh]"
          >
        {/* Spotlight Search Bar */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-900/10 dark:border-white/10">
          <Search className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search quotations, CRM clients, catalog SKUs, or run a command…"
            aria-label="Search workspace commands and records"
            data-testid="command-palette-input"
            className="flex-1 bg-transparent text-sm sm:text-base text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-lg text-[10.5px] font-mono-num font-semibold bg-slate-900/6 dark:bg-white/10 text-slate-500 dark:text-slate-300 border border-slate-900/10 dark:border-white/10">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div ref={listRef} className="overflow-y-auto px-3 py-3 space-y-4 flex-1">
          {filteredEntries.length === 0 ? (
            <div className="py-12 text-center space-y-1.5">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                No matching commands or records
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Try searching by quotation number, client name, SKU, or action like “Export PDF”.
              </p>
            </div>
          ) : (
            sections.map((section) => (
              <div key={section.name} className="space-y-1">
                <p className="px-3 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {section.name}
                </p>
                {section.rows.map(({ entry, flatIndex }) => {
                  const Icon = entry.icon;
                  const isActive = flatIndex === activeIndex;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      data-palette-index={flatIndex}
                      data-testid={`palette-item-${entry.id}`}
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={entry.onSelect}
                      className={`w-full text-left px-3.5 py-2.5 rounded-2xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-sky-500/15 dark:bg-sky-400/18 text-slate-950 dark:text-white border border-sky-500/30'
                          : 'border border-transparent text-slate-800 dark:text-slate-200 hover:bg-white/45 dark:hover:bg-white/8'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                            isActive
                              ? 'bg-sky-500/20 border-sky-500/35 text-sky-700 dark:text-sky-200'
                              : 'bg-white/60 dark:bg-slate-900/50 border-slate-900/8 dark:border-white/10 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold truncate">{entry.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {entry.subtitle}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {entry.badge && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-900/6 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                            {entry.badge}
                          </span>
                        )}
                        {isActive && (
                          <CornerDownLeft className="w-3.5 h-3.5 text-sky-600 dark:text-sky-300" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer Keyboard Hints */}
        <div className="px-5 py-2.5 border-t border-slate-900/8 dark:border-white/10 bg-white/40 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-slate-900/6 dark:bg-white/10 font-mono-num text-[10px]">
                ↑
              </kbd>
              <kbd className="px-1.5 py-0.5 rounded bg-slate-900/6 dark:bg-white/10 font-mono-num text-[10px]">
                ↓
              </kbd>
              Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-slate-900/6 dark:bg-white/10 font-mono-num text-[10px]">
                ↵
              </kbd>
              Select
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-slate-900/6 dark:bg-white/10 font-mono-num text-[10px]">
                Esc
              </kbd>
              Close
            </span>
          </div>
          <span className="font-mono-num text-[10.5px]">Wings Spotlight · ⌘K / Ctrl+K</span>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
