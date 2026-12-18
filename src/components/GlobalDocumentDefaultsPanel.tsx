import React, { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Building2,
  CalendarClock,
  Columns3,
  Hash,
  Palette,
  RotateCcw,
  Save,
  Tag,
} from 'lucide-react';
import type {
  DocumentMode,
  GlobalDocumentDefaults,
  GlobalLayoutStyleDefaults,
  NumberPatternModeConfig,
  ProductThumbnailSize,
  SectionLabelKey,
  ValidityPresetOption,
} from '../types';
import {
  computeValidUntilDate,
  DEFAULT_GLOBAL_DOCUMENT_DEFAULTS,
  DEFAULT_LAYOUT_STYLE_DEFAULTS,
  DEFAULT_NUMBER_GENERATOR_CONFIG,
  formatDocumentNumber,
  normalizeGlobalDocumentDefaults,
  normalizeProductThumbnailSize,
  NUMBER_PATTERN_PRESETS,
  PRODUCT_THUMBNAIL_SIZE_OPTIONS,
} from '../utils/documentSettings';
import { DEFAULT_SECTION_LABELS } from '../utils/layoutEngine';
import { DEFAULT_BANK_DETAILS } from '../utils/publicQuoteNormalizer';
import { LiquidSelect } from './LiquidSelect';
import { LiquidSlider } from './LiquidSlider';
import { LiquidToggleSwitch } from './LiquidToggleSwitch';
import { LiquidInfoTip } from './LiquidInfoTip';

interface GlobalDocumentDefaultsPanelProps {
  defaults: GlobalDocumentDefaults;
  onSaveDefaults: (next: GlobalDocumentDefaults) => Promise<void>;
}

const SECTION_LABEL_FIELDS: ReadonlyArray<[SectionLabelKey, string]> = [
  ['preparedFor', 'Client Block Title'],
  ['clientContact', 'Client Contact Title'],
  ['notes', 'Notes Heading'],
  ['paymentTerms', 'Payment Terms Heading'],
  ['bankDetails', 'Bank Wire Heading'],
  ['subtotal', 'Subtotal Label'],
  ['netTotal', 'Net Total Label'],
  ['amountInWords', 'Amount in Words Title'],
  ['salesRep', 'Sales Rep Title'],
  ['authorizedSignature', 'Signature Heading'],
];

const NUMBER_MODE_TABS: ReadonlyArray<{ id: DocumentMode; label: string; badge: string }> = [
  { id: 'quotation', label: 'Quotations', badge: 'Q' },
  { id: 'invoice', label: 'Invoices', badge: 'INV' },
  { id: 'note', label: 'Notes', badge: 'NTC' },
];

const NUMBER_TOKENS = [
  '[PREFIX]',
  '[YYYY]',
  '[YY]',
  '[MM]',
  '[DD]',
  '[SEQ]',
  '[SUFFIX]',
] as const;

export const GlobalDocumentDefaultsPanel: React.FC<GlobalDocumentDefaultsPanelProps> = ({
  defaults,
  onSaveDefaults,
}) => {
  const [draft, setDraft] = useState<GlobalDocumentDefaults>(() =>
    normalizeGlobalDocumentDefaults(defaults)
  );
  const [activeNumberMode, setActiveNumberMode] = useState<DocumentMode>('quotation');
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  useEffect(() => {
    setDraft(normalizeGlobalDocumentDefaults(defaults));
  }, [defaults]);

  const todayIso = new Date().toISOString().slice(0, 10);
  const activeNumCfg = draft.numberGenerator[activeNumberMode];

  const updateLayout = (patch: Partial<GlobalLayoutStyleDefaults>) => {
    setDraft((prev) => ({
      ...prev,
      layoutStyling: { ...prev.layoutStyling, ...patch },
    }));
  };

  const updateModeNumber = (mode: DocumentMode, patch: Partial<NumberPatternModeConfig>) => {
    setDraft((prev) => ({
      ...prev,
      numberGenerator: {
        ...prev.numberGenerator,
        [mode]: {
          ...prev.numberGenerator[mode],
          ...patch,
        },
      },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setSavedNote(null);
    try {
      const normalized = normalizeGlobalDocumentDefaults(draft);
      setDraft(normalized);
      await onSaveDefaults(normalized);
      setSavedNote(
        'Saved globally to database — applies to all future Quotes, Invoices & Notes and syncs active live previews without changing URLs or QR codes.'
      );
      setTimeout(() => setSavedNote(null), 5000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      data-testid="settings-global-document-defaults"
      className="space-y-6"
      aria-label="Centralized Global Document Configuration"
    >
      {/* Centralized Header & Primary Save Bar */}
      <div className="liquid-glass rounded-[28px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <Palette className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-lg font-display font-bold">
              Global Document Defaults &amp; Numbering Engine
            </h2>
            <LiquidInfoTip
              title="Centralized Workspace Defaults"
              content="Configure Layout, Typography, Colors, Custom Section Headings, Bank & Wire Transfer Details, Number Generator Patterns, and Default Validity Period once. Changes persist to your database and apply permanently across all future Quotes, Invoices, and Notes while keeping per-document Builder overrides available."
            />
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Central hub for all A4 document styling, custom headings, bank wire details, auto-incrementing number patterns, and default validity durations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {savedNote && (
            <span
              data-testid="global-defaults-saved-note"
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 max-w-md"
            >
              {savedNote}
            </span>
          )}
          <button
            type="button"
            data-testid="save-global-document-defaults-btn"
            disabled={saving}
            onClick={() => void handleSave()}
            className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving Defaults…' : 'Save All Document Defaults'}</span>
          </button>
        </div>
      </div>

      {/* Row 1: Configurable Number Generator Engine + Default Valid Until Preset */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Configurable Number Generator Pattern (Quotes, Invoices, Notices) */}
        <div
          data-testid="settings-number-generator-card"
          className="lg:col-span-7 liquid-glass rounded-[28px] p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-900 dark:text-white">
              <Hash className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-base font-display font-bold">
                Configurable Number Generator
              </h3>
            </div>
            <button
              type="button"
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  numberGenerator: {
                    quotation: { ...DEFAULT_NUMBER_GENERATOR_CONFIG.quotation },
                    invoice: { ...DEFAULT_NUMBER_GENERATOR_CONFIG.invoice },
                    note: { ...DEFAULT_NUMBER_GENERATOR_CONFIG.note },
                    autoSyncActivePreview: true,
                  },
                }))
              }
              className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Patterns</span>
            </button>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            Define custom numbering formats and database-backed auto-incrementing sequences for Quotes, Invoices, and Notes. Updating patterns refreshes live previews and existing QR links in-place without changing URLs.
          </p>

          {/* 3-Mode Live Overview Strip */}
          <div className="grid sm:grid-cols-3 gap-2">
            {NUMBER_MODE_TABS.map((tab) => {
              const modeCfg = draft.numberGenerator[tab.id];
              const sample = formatDocumentNumber(modeCfg, modeCfg.nextSequence);
              const isActive = activeNumberMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`numgen-mode-tab-${tab.id}`}
                  onClick={() => setActiveNumberMode(tab.id)}
                  className={`p-3 rounded-[22px] text-left transition-all cursor-pointer border ${
                    isActive
                      ? 'liquid-seg-active border-white/90 dark:border-sky-300/40 shadow-sm'
                      : 'bg-white/40 dark:bg-slate-900/40 border-white/65 dark:border-sky-200/15 hover:bg-white/55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                      {tab.label}
                    </span>
                    <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300">
                      #{modeCfg.nextSequence}
                    </span>
                  </div>
                  <code
                    data-testid={`numgen-preview-${tab.id}`}
                    className="block mt-1 text-xs font-mono-num font-bold text-sky-800 dark:text-sky-300 truncate"
                  >
                    {sample}
                  </code>
                </button>
              );
            })}
          </div>

          {/* Active Mode Pattern Controls */}
          <div className="grid sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label
                htmlFor="numgen-prefix-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Prefix (<code className="font-mono-num">[PREFIX]</code>)
              </label>
              <input
                id="numgen-prefix-input"
                data-testid="numgen-prefix-input"
                type="text"
                value={activeNumCfg.prefix}
                onChange={(e) => updateModeNumber(activeNumberMode, { prefix: e.target.value })}
                placeholder="WE-Q"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
            </div>

            <div>
              <label
                htmlFor="numgen-suffix-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Optional Suffix (<code className="font-mono-num">[SUFFIX]</code>)
              </label>
              <input
                id="numgen-suffix-input"
                data-testid="numgen-suffix-input"
                type="text"
                value={activeNumCfg.suffix}
                onChange={(e) => updateModeNumber(activeNumberMode, { suffix: e.target.value })}
                placeholder="e.g. LK or EXP"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="numgen-pattern-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Number Pattern Template
              </label>
              <input
                id="numgen-pattern-input"
                data-testid="numgen-pattern-input"
                type="text"
                value={activeNumCfg.pattern}
                onChange={(e) => updateModeNumber(activeNumberMode, { pattern: e.target.value })}
                placeholder="[PREFIX]-[YY][MM]-[SEQ]"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {NUMBER_TOKENS.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() =>
                      updateModeNumber(activeNumberMode, {
                        pattern: activeNumCfg.pattern ? `${activeNumCfg.pattern}-${tok}` : tok,
                      })
                    }
                    className="px-2.5 py-1 rounded-full text-[10.5px] font-mono-num font-semibold bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20 hover:bg-sky-500/20 cursor-pointer"
                  >
                    + {tok}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="numgen-seq-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Next Sequence Counter (Auto-Increments)
              </label>
              <input
                id="numgen-seq-input"
                data-testid="numgen-seq-input"
                type="number"
                min={1}
                max={999999999}
                value={activeNumCfg.nextSequence}
                onChange={(e) =>
                  updateModeNumber(activeNumberMode, {
                    nextSequence: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                  })
                }
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
            </div>

            <div>
              <label
                htmlFor="numgen-pad-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Zero-Padding Width ({activeNumCfg.padLength} digits)
              </label>
              <input
                id="numgen-pad-input"
                type="range"
                min={3}
                max={10}
                step={1}
                value={activeNumCfg.padLength}
                onChange={(e) =>
                  updateModeNumber(activeNumberMode, { padLength: Number(e.target.value) })
                }
                className="w-full accent-sky-600 cursor-pointer mt-2"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {NUMBER_PATTERN_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => updateModeNumber(activeNumberMode, { pattern: preset.pattern })}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer border transition-all ${
                  activeNumCfg.pattern === preset.pattern
                    ? 'liquid-btn-primary border-white/60'
                    : 'liquid-btn-ghost border-white/70 dark:border-sky-200/15'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="p-3 rounded-[22px] bg-white/45 dark:bg-slate-900/45 border border-white/70 dark:border-sky-200/15">
            <LiquidToggleSwitch
              size="sm"
              checked={draft.numberGenerator.autoSyncActivePreview !== false}
              onChange={(next) =>
                setDraft((prev) => ({
                  ...prev,
                  numberGenerator: { ...prev.numberGenerator, autoSyncActivePreview: next },
                }))
              }
              label="Auto-update active draft & live QR portal number on pattern change (preserves existing URL & QR)"
            />
          </div>
        </div>

        {/* Default Valid Until Duration Preset (30 Days default, 1 Year, Custom) */}
        <div
          data-testid="settings-validity-defaults-card"
          className="lg:col-span-5 liquid-glass rounded-[28px] p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <CalendarClock className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h3 className="text-base font-display font-bold">
              Default &lsquo;Valid Until&rsquo; Duration
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Sets the default validity window for all newly created Quotations and Invoices. Defaults to 30 days and can be overridden per document in the Builder.
          </p>

          <div
            role="radiogroup"
            aria-label="Default Validity Period Preset"
            className="grid grid-cols-3 gap-2"
          >
            {(
              [
                ['30d', '30 Days', 'Standard Default'],
                ['1y', '1 Year', 'Annual Contract'],
                ['custom', 'Custom', 'Define Days'],
              ] as Array<[ValidityPresetOption, string, string]>
            ).map(([presetKey, title, subtitle]) => {
              const active = draft.validityDefaults.defaultPreset === presetKey;
              return (
                <button
                  key={presetKey}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`settings-validity-preset-${presetKey}`}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      validityDefaults: {
                        ...prev.validityDefaults,
                        defaultPreset: presetKey,
                      },
                    }))
                  }
                  className={`p-3 rounded-[22px] text-left transition-all cursor-pointer border ${
                    active
                      ? 'liquid-seg-active border-white/95 dark:border-sky-300/40 shadow-sm text-slate-900 dark:text-white'
                      : 'bg-white/40 dark:bg-slate-900/40 border-white/65 dark:border-sky-200/15 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <p className="text-xs font-display font-bold">{title}</p>
                  <p className="text-[10px] opacity-75 mt-0.5">{subtitle}</p>
                </button>
              );
            })}
          </div>

          {draft.validityDefaults.defaultPreset === 'custom' && (
            <div>
              <label
                htmlFor="settings-validity-custom-days"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                Custom Validity Duration (Days)
              </label>
              <input
                id="settings-validity-custom-days"
                data-testid="settings-validity-custom-days-input"
                type="number"
                min={1}
                max={3650}
                value={draft.validityDefaults.customDays}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    validityDefaults: {
                      ...prev.validityDefaults,
                      customDays: Math.max(1, Math.min(3650, parseInt(e.target.value || '30', 10) || 30)),
                    },
                  }))
                }
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
            </div>
          )}

          <div className="rounded-[22px] p-3.5 bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 flex items-center justify-between gap-2">
            <div>
              <span className="block text-[10.5px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                Sample Computed Valid Until
              </span>
              <span
                data-testid="settings-validity-preview-date"
                className="text-sm font-mono-num font-bold text-sky-800 dark:text-sky-300"
              >
                {todayIso} →{' '}
                {computeValidUntilDate(
                  todayIso,
                  draft.validityDefaults.defaultPreset,
                  draft.validityDefaults.customDays
                )}
              </span>
            </div>
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-sky-500/12 text-sky-800 dark:text-sky-200">
              {draft.validityDefaults.defaultPreset === '30d'
                ? '+30 days'
                : draft.validityDefaults.defaultPreset === '1y'
                  ? '+1 year'
                  : `+${draft.validityDefaults.customDays} days`}
            </span>
          </div>
        </div>
      </div>

      {/* Row 2: Layout, Frame, Typography & Colors + Custom Section Headings & Labels */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Layout, Frame, Typography & Colors */}
        <div
          data-testid="settings-layout-typography-card"
          className="lg:col-span-6 liquid-glass rounded-[28px] p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-900 dark:text-white">
              <Palette className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-base font-display font-bold">
                Layout, Frame, Typography &amp; Colors
              </h3>
            </div>
            <button
              type="button"
              onClick={() => updateLayout({ ...DEFAULT_LAYOUT_STYLE_DEFAULTS })}
              className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Style</span>
            </button>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            Global visual defaults for A4 headers, frames, typography, tables, and colors across Quotes, Invoices, and Notes.
          </p>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Header Banner Style
              </span>
              <LiquidSelect
                size="sm"
                ariaLabel="Global Header Banner Style"
                value={draft.layoutStyling.headerBannerStyle}
                onChange={(val) =>
                  updateLayout({
                    headerBannerStyle: val as GlobalLayoutStyleDefaults['headerBannerStyle'],
                  })
                }
                options={[
                  { value: 'split', label: 'Split Classic' },
                  { value: 'top-band', label: 'Executive Top Band' },
                  { value: 'frosted-card', label: 'Frosted Header Card' },
                  { value: 'minimal-line', label: 'Minimal Hairline' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Paper Border Frame
              </span>
              <LiquidSelect
                size="sm"
                ariaLabel="Global Paper Border Frame"
                value={draft.layoutStyling.paperFrameStyle}
                onChange={(val) =>
                  updateLayout({
                    paperFrameStyle: val as GlobalLayoutStyleDefaults['paperFrameStyle'],
                  })
                }
                options={[
                  { value: 'none', label: 'None (Clean Bleed)' },
                  { value: 'clean-line', label: 'Clean Inset Line' },
                  { value: 'double-formal', label: 'Double Formal Border' },
                  { value: 'accent-bar', label: 'Top Accent Band' },
                  { value: 'corner-brackets', label: 'Precision Corner Brackets' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Font Family
              </span>
              <LiquidSelect
                size="sm"
                ariaLabel="Global Font Family"
                value={draft.layoutStyling.fontFamily}
                onChange={(val) =>
                  updateLayout({ fontFamily: val as GlobalLayoutStyleDefaults['fontFamily'] })
                }
                options={[
                  { value: 'sans', label: 'Modern Sans' },
                  { value: 'serif', label: 'Executive Serif' },
                  { value: 'mono', label: 'Technical Mono' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Table Style
              </span>
              <LiquidSelect
                size="sm"
                ariaLabel="Global Table Style"
                value={draft.layoutStyling.tableStyle}
                onChange={(val) =>
                  updateLayout({ tableStyle: val as GlobalLayoutStyleDefaults['tableStyle'] })
                }
                options={[
                  { value: 'modern', label: 'Modern Clean' },
                  { value: 'striped', label: 'Zebra Striped' },
                  { value: 'bordered', label: 'Formal Bordered' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Layout Density
              </span>
              <LiquidSelect
                size="sm"
                ariaLabel="Global Layout Density"
                value={draft.layoutStyling.layoutDensity}
                onChange={(val) =>
                  updateLayout({ layoutDensity: val as GlobalLayoutStyleDefaults['layoutDensity'] })
                }
                options={[
                  { value: 'compact', label: 'Compact (More Rows)' },
                  { value: 'balanced', label: 'Balanced Standard' },
                  { value: 'executive', label: 'Executive Spacious' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Corner &amp; Shape Style
              </span>
              <LiquidSelect
                size="sm"
                ariaLabel="Global Corner Style"
                value={draft.layoutStyling.cornerStyle}
                onChange={(val) =>
                  updateLayout({ cornerStyle: val as GlobalLayoutStyleDefaults['cornerStyle'] })
                }
                options={[
                  { value: 'rounded', label: 'Curved Rounded' },
                  { value: 'pill-headers', label: 'Curved Pill Headers' },
                  { value: 'sharp', label: 'Crisp Architectural' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Default Catalog Item Image Size
              </span>
              <LiquidSelect
                size="sm"
                ariaLabel="Default Catalog Item Image Size"
                value={normalizeProductThumbnailSize(draft.layoutStyling.productThumbnailSize)}
                onChange={(val) =>
                  updateLayout({
                    productThumbnailSize: normalizeProductThumbnailSize(val as ProductThumbnailSize),
                  })
                }
                options={PRODUCT_THUMBNAIL_SIZE_OPTIONS.map((opt) => ({
                  value: opt.size,
                  label: `${opt.label} (${opt.px}px)`,
                }))}
              />
            </div>

            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
              <span>Accent Color</span>
              <input
                type="color"
                data-testid="settings-accent-color-input"
                value={draft.layoutStyling.accentColorOverride || '#0284c7'}
                onChange={(e) => updateLayout({ accentColorOverride: e.target.value })}
                className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
              />
            </label>

            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
              <span>Secondary Color</span>
              <input
                type="color"
                value={draft.layoutStyling.secondaryColorOverride || '#0c4a6e'}
                onChange={(e) => updateLayout({ secondaryColorOverride: e.target.value })}
                className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
              />
            </label>

            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
              <span>Paper Bg</span>
              <input
                type="color"
                value={draft.layoutStyling.paperBgColor || '#ffffff'}
                onChange={(e) => updateLayout({ paperBgColor: e.target.value })}
                className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
              />
            </label>

            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
              <span>Table Head</span>
              <input
                type="color"
                value={draft.layoutStyling.tableHeaderBgOverride || '#0c4a6e'}
                onChange={(e) => updateLayout({ tableHeaderBgOverride: e.target.value })}
                className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
              />
            </label>

            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
              <span>Body Ink Color</span>
              <input
                type="color"
                value={draft.layoutStyling.textColorOverride || '#0f172a'}
                onChange={(e) => updateLayout({ textColorOverride: e.target.value })}
                className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
              />
            </label>

            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
              <span className="text-slate-600 dark:text-slate-300 font-medium">Alignment</span>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white/60 dark:bg-slate-800/70">
                {(
                  [
                    ['left', AlignLeft, 'Left'],
                    ['center', AlignCenter, 'Center'],
                    ['right', AlignRight, 'Right'],
                  ] as const
                ).map(([align, Icon, title]) => {
                  const active = draft.layoutStyling.textAlignment === align;
                  return (
                    <button
                      key={align}
                      type="button"
                      aria-label={`Global align text ${title}`}
                      onClick={() => updateLayout({ textAlignment: align })}
                      className={`p-1.5 rounded-full cursor-pointer transition-all ${
                        active
                          ? 'liquid-seg-active text-sky-700 dark:text-white'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-900/10 dark:border-sky-200/15">
            <LiquidSlider
              label="Typography Scale"
              ariaLabel="Global Typography Scale"
              value={draft.layoutStyling.typographyScale}
              min={0.85}
              max={1.2}
              step={0.01}
              valueLabel={`${Math.round(draft.layoutStyling.typographyScale * 100)}%`}
              onChange={(val) => updateLayout({ typographyScale: val })}
            />
            <LiquidSlider
              label="Page Horizontal Padding"
              ariaLabel="Global Page Horizontal Padding"
              value={draft.layoutStyling.paperPaddingPx}
              min={16}
              max={56}
              step={2}
              valueLabel={`${draft.layoutStyling.paperPaddingPx}px`}
              onChange={(val) => updateLayout({ paperPaddingPx: val })}
            />
          </div>

          <div>
            <label
              htmlFor="settings-footer-disclaimer"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              Default Footer Legal Disclaimer
            </label>
            <textarea
              id="settings-footer-disclaimer"
              rows={2}
              value={draft.layoutStyling.footerDisclaimer}
              onChange={(e) => updateLayout({ footerDisclaimer: e.target.value })}
              className="liquid-input w-full px-3.5 py-2 rounded-[22px] text-xs"
            />
          </div>
        </div>

        {/* Right Column: Custom Section Headings & Labels + Bank & Wire Transfer Details */}
        <div className="lg:col-span-6 space-y-6">
          {/* Custom Section Headings & Labels */}
          <div
            data-testid="settings-section-labels-card"
            className="liquid-glass rounded-[28px] p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                <Tag className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-base font-display font-bold">
                  Custom Section Headings &amp; Labels
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    sectionLabels: { ...DEFAULT_SECTION_LABELS },
                  }))
                }
                className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Labels</span>
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Rename standard A4 headings globally across all future Quotes, Invoices, and Notes.
            </p>

            <div className="grid sm:grid-cols-2 gap-2.5">
              {SECTION_LABEL_FIELDS.map(([field, label]) => (
                <div key={field}>
                  <label
                    htmlFor={`settings-label-${field}`}
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {label}
                  </label>
                  <input
                    id={`settings-label-${field}`}
                    data-testid={`settings-section-label-${field}`}
                    type="text"
                    value={draft.sectionLabels[field] || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        sectionLabels: {
                          ...prev.sectionLabels,
                          [field]: e.target.value,
                        },
                      }))
                    }
                    className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Bank & Wire Transfer Details */}
          <div
            data-testid="settings-bank-details-card"
            className="liquid-glass rounded-[28px] p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                <Building2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-base font-display font-bold">
                  Bank &amp; Wire Transfer Details
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    bankDetails: { ...DEFAULT_BANK_DETAILS },
                  }))
                }
                className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Bank</span>
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Corporate bank remittance coordinates applied automatically to Quotes and Invoices.
            </p>

            <div className="p-3 rounded-[22px] bg-white/45 dark:bg-slate-900/45 border border-white/70 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={Boolean(draft.layoutStyling.showBankDetails)}
                onChange={(next) => updateLayout({ showBankDetails: next })}
                label="Display Bank & Wire Transfer block on new documents by default"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="settings-bank-name"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Bank Name
                </label>
                <input
                  id="settings-bank-name"
                  data-testid="settings-bank-name-input"
                  type="text"
                  value={draft.bankDetails.bankName}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      bankDetails: { ...prev.bankDetails, bankName: e.target.value },
                    }))
                  }
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-bank-branch"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Branch Name
                </label>
                <input
                  id="settings-bank-branch"
                  data-testid="settings-bank-branch-input"
                  type="text"
                  value={draft.bankDetails.branchName}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      bankDetails: { ...prev.bankDetails, branchName: e.target.value },
                    }))
                  }
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-bank-account-name"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Account Holder Name
                </label>
                <input
                  id="settings-bank-account-name"
                  data-testid="settings-bank-account-name-input"
                  type="text"
                  value={draft.bankDetails.accountName}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      bankDetails: { ...prev.bankDetails, accountName: e.target.value },
                    }))
                  }
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-bank-account-number"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Account Number
                </label>
                <input
                  id="settings-bank-account-number"
                  data-testid="settings-bank-account-number-input"
                  type="text"
                  value={draft.bankDetails.accountNumber}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      bankDetails: { ...prev.bankDetails, accountNumber: e.target.value },
                    }))
                  }
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="settings-bank-swift"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  SWIFT / BIC Code
                </label>
                <input
                  id="settings-bank-swift"
                  data-testid="settings-bank-swift-input"
                  type="text"
                  value={draft.bankDetails.swiftCode || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      bankDetails: { ...prev.bankDetails, swiftCode: e.target.value },
                    }))
                  }
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Default Item Detail Visibility & Workspace Studio Preferences */}
      <div
        data-testid="settings-item-visibility-workspace-card"
        className="liquid-glass rounded-[28px] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <Columns3 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h3 className="text-base font-display font-bold">
              Default Item Columns &amp; Workspace Preferences
            </h3>
          </div>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Applies across Quotes, Invoices &amp; Notes (overridable per document)
          </span>
        </div>

        <div className="grid lg:grid-cols-12 gap-5">
          {/* Item Detail Visibility Defaults */}
          <div className="lg:col-span-6 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Item Details Shown by Default
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['showItemUnitPrice', 'Unit Price', draft.layoutStyling.showItemUnitPrice !== false],
                  ['showItemQuantity', 'Quantity (Qty)', draft.layoutStyling.showItemQuantity !== false],
                  ['showItemUnit', 'Unit Label', draft.layoutStyling.showItemUnit !== false],
                  ['showItemLineTotal', 'Line Total', draft.layoutStyling.showItemLineTotal !== false],
                  ['showItemDescription', 'Description', draft.layoutStyling.showItemDescription !== false],
                  ['showSkuColumn', 'SKU Code', draft.layoutStyling.showSkuColumn !== false],
                  ['showItemNumbers', 'Row # Column', draft.layoutStyling.showItemNumbers !== false],
                  ['showProductThumbnails', 'Thumbnails', Boolean(draft.layoutStyling.showProductThumbnails)],
                  ['showDiscountColumn', 'Discount %', Boolean(draft.layoutStyling.showDiscountColumn)],
                  ['showFinancialSummary', 'Financial Totals Box', draft.layoutStyling.showFinancialSummary !== false],
                ] as const
              ).map(([field, label, checked]) => (
                <div
                  key={field}
                  data-testid={`settings-item-vis-${field}`}
                  className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15"
                >
                  <LiquidToggleSwitch
                    checked={checked}
                    onChange={(next) => updateLayout({ [field]: next })}
                    label={label}
                    size="sm"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Workspace-Specific Defaults (Note, Invoice, Quotation) */}
          <div className="lg:col-span-6 space-y-3">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Workspace-Specific Defaults
            </p>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Note Items Style
                </span>
                <LiquidSelect
                  size="sm"
                  ariaLabel="Default Note Items Style"
                  value={draft.layoutStyling.noticeItemsLayout || 'cards'}
                  onChange={(val) =>
                    updateLayout({
                      noticeItemsLayout: val as GlobalLayoutStyleDefaults['noticeItemsLayout'],
                    })
                  }
                  options={[
                    { value: 'cards', label: 'Showcase Cards' },
                    { value: 'table', label: 'Structured Table' },
                  ]}
                />
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Note Subject Style
                </span>
                <LiquidSelect
                  size="sm"
                  ariaLabel="Default Note Subject Style"
                  value={draft.layoutStyling.noticeSubjectStyle || 'accent-left'}
                  onChange={(val) =>
                    updateLayout({
                      noticeSubjectStyle: val as GlobalLayoutStyleDefaults['noticeSubjectStyle'],
                    })
                  }
                  options={[
                    { value: 'accent-left', label: 'Accent Left Bar' },
                    { value: 'tinted-card', label: 'Tinted Card' },
                    { value: 'minimal-underline', label: 'Minimal Underline' },
                    { value: 'solid-banner', label: 'Solid Header Band' },
                  ]}
                />
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Note Line Spacing
                </span>
                <LiquidSelect
                  size="sm"
                  ariaLabel="Default Note Line Spacing"
                  value={draft.layoutStyling.noticeLineSpacing || 'comfortable'}
                  onChange={(val) =>
                    updateLayout({
                      noticeLineSpacing: val as GlobalLayoutStyleDefaults['noticeLineSpacing'],
                    })
                  }
                  options={[
                    { value: 'compact', label: 'Compact' },
                    { value: 'comfortable', label: 'Comfortable' },
                    { value: 'relaxed', label: 'Relaxed' },
                  ]}
                />
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Default Invoice Stamp
                </span>
                <LiquidSelect
                  size="sm"
                  ariaLabel="Default Invoice Payment Stamp"
                  value={draft.layoutStyling.invoicePaymentStamp || 'none'}
                  onChange={(val) =>
                    updateLayout({
                      invoicePaymentStamp: val as GlobalLayoutStyleDefaults['invoicePaymentStamp'],
                    })
                  }
                  options={[
                    { value: 'none', label: 'None' },
                    { value: 'UNPAID', label: 'UNPAID' },
                    { value: 'PAID', label: 'PAID' },
                    { value: 'PARTIAL', label: 'PARTIAL' },
                    { value: 'OVERDUE', label: 'OVERDUE' },
                    { value: 'PROFORMA', label: 'PROFORMA' },
                  ]}
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-2">
              <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15">
                <LiquidToggleSwitch
                  checked={draft.layoutStyling.showNoticeRecipientBlock !== false}
                  onChange={(next) => updateLayout({ showNoticeRecipientBlock: next })}
                  label="Note Recipient Card"
                  size="sm"
                />
              </div>
              <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15">
                <LiquidToggleSwitch
                  checked={Boolean(draft.layoutStyling.showNoticeItemsTotal)}
                  onChange={(next) => updateLayout({ showNoticeItemsTotal: next })}
                  label="Note Total Bar"
                  size="sm"
                />
              </div>
              <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15">
                <LiquidToggleSwitch
                  checked={Boolean(draft.layoutStyling.showInvoiceRemittanceStrip)}
                  onChange={(next) => updateLayout({ showInvoiceRemittanceStrip: next })}
                  label="Invoice Remittance Slip"
                  size="sm"
                />
              </div>
              <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15">
                <LiquidToggleSwitch
                  checked={Boolean(draft.layoutStyling.showQuoteAcceptanceBox)}
                  onChange={(next) => updateLayout({ showQuoteAcceptanceBox: next })}
                  label="Quote Acceptance Box"
                  size="sm"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Convenience Save Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-2">
        <button
          type="button"
          onClick={() => setDraft(normalizeGlobalDocumentDefaults(DEFAULT_GLOBAL_DOCUMENT_DEFAULTS))}
          className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Restore Factory Defaults</span>
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="liquid-btn-primary px-6 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving Defaults…' : 'Save All Document Defaults'}</span>
        </button>
      </div>
    </section>
  );
};
