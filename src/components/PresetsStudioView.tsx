import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Sparkles,
  Upload,
  Plus,
  Check,
  X,
  Trash2,
  Edit3,
  Eye,
  Tag,
  Image as ImageIcon,
  ShieldCheck,
  Wand2,
  FileCheck2,
  Layers,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronDown,
  Wrench,
  SlidersHorizontal,
  RefreshCw,
} from 'lucide-react';
import type {
  A4SectionId,
  AssetType,
  BrandAsset,
  ElementTransform,
  PdfBrandingConfig,
  PresetLayoutConfig,
  QrPortalSectionId,
  QrVerificationConfig,
  Quotation,
  TemplatePreset,
} from '../types';
import { createSafeId } from '../utils/calculations';
import {
  DEFAULT_BORDER_TRANSFORM,
  DEFAULT_LOGO_TRANSFORM,
  DEFAULT_WATERMARK_TRANSFORM,
  OFFICIAL_WINGS_BOTTOM_BORDER_PATH,
  OFFICIAL_WINGS_LOGO_PATH,
} from '../utils/defaultPresets';
import {
  A4_SECTION_META,
  DEFAULT_A4_SECTION_ORDER,
  DEFAULT_QR_SECTION_ORDER,
  QR_SECTION_META,
  normalizeSectionOrder,
} from '../utils/layoutEngine';
import {
  getAllAvailableFolders,
  groupPresetsByFolder,
  loadCustomFolders,
  normalizeFolderName,
  resolvePresetFolder,
  saveCustomFolders,
} from '../utils/presetFolders';
import { sanitizeSvgMarkup } from '../utils/svgSanitizer';
import { authFetch } from '../utils/safeFetchJson';
import { QuotationPreviewA4 } from './QuotationPreviewA4';
import { LiquidToggleSwitch } from './LiquidToggleSwitch';
import { LiquidSelect } from './LiquidSelect';
import { LiquidInfoTip } from './LiquidInfoTip';
import { SortableSectionList } from './SortableSectionList';
import { QrLogoStylePicker } from './QrLogoStylePicker';

interface PresetsStudioViewProps {
  presets: TemplatePreset[];
  assets: BrandAsset[];
  pdfBranding: PdfBrandingConfig;
  companyPhone?: string;
  companyEmail?: string;
  qrVerificationConfig: QrVerificationConfig;
  sampleQuotation: Quotation;
  ownerId: string;
  onSavePreset: (preset: TemplatePreset, isNew: boolean) => Promise<void>;
  onDeletePreset: (presetId: string) => Promise<void>;
  onApplyPresetToBuilder: (presetId: string) => void;
  onAddAsset: (asset: Omit<BrandAsset, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
  onSaveQrVerificationConfig: (config: QrVerificationConfig) => Promise<number | void>;
}

type StudioSubTab = 'templates' | 'assets' | 'letterhead' | 'qr_portal';

export const PresetsStudioView: React.FC<PresetsStudioViewProps> = ({
  presets,
  assets,
  pdfBranding,
  companyPhone,
  companyEmail,
  qrVerificationConfig,
  sampleQuotation,
  ownerId,
  onSavePreset,
  onDeletePreset,
  onApplyPresetToBuilder,
  onAddAsset,
  onDeleteAsset,
  onSaveQrVerificationConfig,
}) => {
  const [subTab, setSubTab] = useState<StudioSubTab>('templates');
  const [tagFilter, setTagFilter] = useState<string>('All');
  const [folderFilter, setFolderFilter] = useState<string>('All');
  const [customFolders, setCustomFolders] = useState<string[]>(() => loadCustomFolders());
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [movingPresetId, setMovingPresetId] = useState<string | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    presets[0]?.id || 'preset_wings_official'
  );
  const [editingPreset, setEditingPreset] = useState<TemplatePreset | null>(null);
  const [newTagText, setNewTagText] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  // AI Generate Preset state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiStyleHint, setAiStyleHint] = useState('Liquid Glass Executive');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCandidate, setAiCandidate] = useState<{
    preset: TemplatePreset;
    rationale: string;
  } | null>(null);

  // Empty Letterhead AI Analyzer state
  const [analyzingLetterhead, setAnalyzingLetterhead] = useState(false);
  const [letterheadResult, setLetterheadResult] = useState<{
    preset: TemplatePreset;
    summary: string;
  } | null>(null);
  const [letterheadError, setLetterheadError] = useState<string | null>(null);

  // Asset Library upload state
  const [assetType, setAssetType] = useState<AssetType>('logo');
  const [assetName, setAssetName] = useState('');
  const [assetOpacity, setAssetOpacity] = useState(1);

  // Public QR Verification Customization state
  const [qrDraft, setQrDraft] = useState<QrVerificationConfig>(qrVerificationConfig);
  const [savingQrCfg, setSavingQrCfg] = useState(false);
  const [qrSavedNote, setQrSavedNote] = useState<string | null>(null);

  useEffect(() => {
    setQrDraft(qrVerificationConfig);
  }, [qrVerificationConfig]);

  const availableFolders = useMemo(
    () => getAllAvailableFolders(presets, customFolders),
    [presets, customFolders]
  );

  const allTags = useMemo(() => {
    const set = new Set<string>(['All', 'Note', 'Official', 'Formal', 'Draft', 'Client-specific', 'Liquid Glass']);
    presets.forEach((p) => p.tags?.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [presets]);

  const filteredPresets = useMemo(() => {
    return presets.filter((p) => {
      const matchesTag =
        tagFilter === 'All' ||
        p.tags?.includes(tagFilter) ||
        p.category === tagFilter ||
        (tagFilter === 'Note' && p.config?.documentMode === 'note');
      if (!matchesTag) return false;
      if (folderFilter === 'All') return true;
      return resolvePresetFolder(p).toLowerCase() === folderFilter.toLowerCase();
    });
  }, [presets, tagFilter, folderFilter]);

  const folderGroups = useMemo(() => {
    const allGrouped = groupPresetsByFolder(
      filteredPresets,
      folderFilter === 'All' ? customFolders : [],
      folderFilter === 'All'
    );
    if (folderFilter === 'All') return allGrouped;
    return allGrouped.filter(
      (g) => g.name.toLowerCase() === folderFilter.toLowerCase()
    );
  }, [filteredPresets, customFolders, folderFilter]);

  const allFolderCounts = useMemo(() => {
    const counts: Record<string, number> = { All: presets.length };
    for (const folder of availableFolders) {
      counts[folder] = 0;
    }
    for (const preset of presets) {
      const folder = resolvePresetFolder(preset);
      counts[folder] = (counts[folder] || 0) + 1;
    }
    return counts;
  }, [presets, availableFolders]);

  const handleCreateCustomFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeFolderName(newFolderName);
    if (!cleaned) return;
    if (!availableFolders.some((f) => f.toLowerCase() === cleaned.toLowerCase())) {
      const updated = saveCustomFolders([...customFolders, cleaned]);
      setCustomFolders(updated);
    }
    setFolderFilter(cleaned);
    setCollapsedFolders((prev) => ({ ...prev, [cleaned]: false }));
    setNewFolderName('');
    setShowNewFolderInput(false);
  };

  const handleDeleteCustomFolder = async (folderName: string) => {
    const updatedCustom = saveCustomFolders(
      customFolders.filter((f) => f.toLowerCase() !== folderName.toLowerCase())
    );
    setCustomFolders(updatedCustom);
    // Reassign any presets inside this deleted custom folder back to 'Custom'
    const affected = presets.filter(
      (p) => resolvePresetFolder(p).toLowerCase() === folderName.toLowerCase()
    );
    for (const preset of affected) {
      await onSavePreset(
        {
          ...preset,
          config: { ...preset.config, folder: 'Custom' },
          updatedAt: new Date().toISOString(),
        },
        false
      );
    }
    if (folderFilter.toLowerCase() === folderName.toLowerCase()) {
      setFolderFilter('All');
    }
  };

  const handleMovePresetToFolder = async (preset: TemplatePreset, targetFolder: string) => {
    const clean = normalizeFolderName(targetFolder) || 'Custom';
    if (resolvePresetFolder(preset).toLowerCase() === clean.toLowerCase()) return;
    setMovingPresetId(preset.id);
    try {
      await onSavePreset(
        {
          ...preset,
          config: {
            ...preset.config,
            folder: clean,
          },
          updatedAt: new Date().toISOString(),
        },
        false
      );
    } finally {
      setMovingPresetId(null);
    }
  };

  const toggleFolderCollapsed = (folderName: string) => {
    setCollapsedFolders((prev) => ({
      ...prev,
      [folderName]: !prev[folderName],
    }));
  };

  const handleCreateNotePreset = () => {
    const now = new Date().toISOString();
    const blankNote: TemplatePreset = {
      id: createSafeId('preset_note'),
      ownerId,
      name: 'Custom Official Note',
      category: 'Note',
      tags: ['Note', 'Formal'],
      isOfficial: false,
      accentColor: '#0284c7',
      secondaryColor: '#0c4a6e',
      layoutStyle: 'official',
      config: {
        showLogo: true,
        logoUrl: pdfBranding.defaultLogoUrl || OFFICIAL_WINGS_LOGO_PATH,
        logoTransform: { ...DEFAULT_LOGO_TRANSFORM },
        showCompanyTaxDetails: true,
        showVatNumber: false,
        showDiscountColumn: false,
        showProductThumbnails: false,
        showPaymentTerms: false,
        showSignatureBlock: true,
        showFooterDisclaimer: true,
        showQrCodeFooter: false,
        customQrUrl: '',
        qrLabel: 'Verify Official Note',
        showWatermark: false,
        watermarkImageUrl: '',
        watermarkText: 'WINGS ENTERPRISES',
        watermarkTransform: { ...DEFAULT_WATERMARK_TRANSFORM },
        showBottomBorder: true,
        bottomBorderImageUrl: OFFICIAL_WINGS_BOTTOM_BORDER_PATH,
        bottomBorderSvg: '',
        bottomBorderHeightPx: 66,
        bottomBorderTransform: { ...DEFAULT_BORDER_TRANSFORM },
        emptyLetterheadMode: false,
        letterheadImageUrl: '',
        letterheadTopPaddingMm: 36,
        letterheadBottomPaddingMm: 26,
        headerBannerStyle: 'split',
        paymentTerms: '',
        footerDisclaimer: 'Official correspondence issued by Wings Enterprises (Pvt) Ltd.',
        documentTitle: 'OFFICIAL NOTE',
        documentMode: 'note',
        folder: folderFilter !== 'All' ? folderFilter : 'Custom',
        showCertificateBadge: false,
        certificateBadgeText: '',
        autoArrangeLayout: true,
        fontFamily: 'sans',
        layoutDensity: 'balanced',
        paperFrameStyle: 'clean-line',
        cornerStyle: 'rounded',
        typographyScale: 1,
        paperPaddingPx: 40,
      },
      createdAt: now,
      updatedAt: now,
    };
    setEditingPreset(blankNote);
  };

  const activePreviewPreset = useMemo(
    () =>
      editingPreset ||
      presets.find((p) => p.id === selectedPresetId) ||
      presets[0],
    [editingPreset, presets, selectedPresetId]
  );

  const startEditPreset = (p: TemplatePreset) => {
    setSelectedPresetId(p.id);
    setEditingPreset(JSON.parse(JSON.stringify(p)) as TemplatePreset);
  };

  const updateEditConfig = (patch: Partial<PresetLayoutConfig>) => {
    setEditingPreset((prev) =>
      prev ? { ...prev, config: { ...prev.config, ...patch } } : null
    );
  };

  const updateEditTransform = (
    key: 'logoTransform' | 'watermarkTransform' | 'bottomBorderTransform',
    patch: Partial<ElementTransform>
  ) => {
    setEditingPreset((prev) =>
      prev
        ? {
            ...prev,
            config: {
              ...prev.config,
              [key]: { ...prev.config[key], ...patch },
            },
          }
        : null
    );
  };

  const handleSaveEdited = async (saveAsCopy: boolean) => {
    if (!editingPreset) return;
    setSavingPreset(true);
    try {
      const now = new Date().toISOString();
      const sanitizedPreset: TemplatePreset = {
        ...editingPreset,
        config: {
          ...editingPreset.config,
          bottomBorderSvg: sanitizeSvgMarkup(editingPreset.config.bottomBorderSvg),
        },
      };
      const target: TemplatePreset = saveAsCopy
        ? {
            ...sanitizedPreset,
            id: createSafeId('preset'),
            ownerId,
            name: `${sanitizedPreset.name} (Copy)`,
            isOfficial: false,
            createdAt: now,
            updatedAt: now,
          }
        : {
            ...sanitizedPreset,
            updatedAt: now,
          };
      await onSavePreset(target, saveAsCopy);
      setSelectedPresetId(target.id);
      setEditingPreset(null);
    } finally {
      setSavingPreset(false);
    }
  };

  const handleGenerateAiPreset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiGenerating(true);
    setAiError(null);
    try {
      const res = await authFetch('/api/ai/generate-preset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: aiPrompt,
          styleHint: aiStyleHint,
          companyName: pdfBranding.companyName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI generation failed');

      const now = new Date().toISOString();
      const candidate: TemplatePreset = {
        id: createSafeId('preset_ai'),
        ownerId,
        name: data.name || 'AI Industrial Preset',
        category: data.category || 'AI Generated',
        tags: Array.isArray(data.tags) ? data.tags.slice(0, 6) : ['AI Generated', 'Formal'],
        isOfficial: false,
        accentColor: data.accentColor || '#0284c7',
        secondaryColor: data.secondaryColor || '#0c4a6e',
        layoutStyle: (
          ['official', 'liquid-glass', 'executive', 'minimal', 'bold-industrial'].includes(
            data.layoutStyle
          )
            ? data.layoutStyle
            : 'liquid-glass'
        ) as TemplatePreset['layoutStyle'],
        config: {
          showLogo: true,
          logoUrl: pdfBranding.defaultLogoUrl || OFFICIAL_WINGS_LOGO_PATH,
          logoTransform: { ...DEFAULT_LOGO_TRANSFORM },
          showCompanyTaxDetails: true,
          showVatNumber: true,
          showDiscountColumn: true,
          showProductThumbnails: false,
          showPaymentTerms: true,
          showSignatureBlock: true,
          showFooterDisclaimer: true,
          showQrCodeFooter: false,
          customQrUrl: '',
          qrLabel: 'Scan for Live Quote',
          showWatermark: Boolean(data.watermarkText),
          watermarkImageUrl: '',
          watermarkText: data.watermarkText || pdfBranding.companyName.toUpperCase(),
          watermarkTransform: { ...DEFAULT_WATERMARK_TRANSFORM },
          showBottomBorder: true,
          bottomBorderImageUrl: '',
          bottomBorderSvg:
            typeof data.bottomBorderSvg === 'string'
              ? sanitizeSvgMarkup(data.bottomBorderSvg)
              : '',
          bottomBorderHeightPx: 42,
          bottomBorderTransform: { ...DEFAULT_BORDER_TRANSFORM },
          emptyLetterheadMode: false,
          letterheadImageUrl: '',
          letterheadTopPaddingMm: 42,
          letterheadBottomPaddingMm: 28,
          headerBannerStyle: (
            ['split', 'top-band', 'frosted-card', 'minimal-line'].includes(data.headerBannerStyle)
              ? data.headerBannerStyle
              : 'frosted-card'
          ) as PresetLayoutConfig['headerBannerStyle'],
          paymentTerms:
            data.paymentTerms || '50% advance on PO confirmation; balance prior to dispatch.',
          footerDisclaimer:
            data.footerDisclaimer || 'Valid for 14 days from date of quotation issuance.',
          documentTitle: 'QUOTATION',
          folder:
            /engineer|technical|spec|industrial|proforma/i.test(`${aiPrompt} ${aiStyleHint}`)
              ? 'Engineering'
              : 'Custom',
        },
        createdAt: now,
        updatedAt: now,
      };

      setAiCandidate({
        preset: candidate,
        rationale: data.designRationale || 'AI-designed enterprise A4 layout.',
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI preset.');
    } finally {
      setAiGenerating(false);
    }
  };

  const handleConfirmSaveAiCandidate = async (save: boolean) => {
    if (!aiCandidate) return;
    if (save) {
      await onSavePreset(aiCandidate.preset, true);
      setSelectedPresetId(aiCandidate.preset.id);
    }
    setAiCandidate(null);
    setAiPrompt('');
  };

  const handleUploadLetterheadForAi = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAnalyzingLetterhead(true);
    setLetterheadError(null);
    setLetterheadResult(null);

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      try {
        const res = await authFetch('/api/ai/analyze-letterhead', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: dataUrl,
            mimeType: file.type || 'image/png',
            fileName: file.name,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Letterhead analysis failed');

        const now = new Date().toISOString();
        const preset: TemplatePreset = {
          id: createSafeId('preset_lh'),
          ownerId,
          name: data.presetName || file.name.replace(/\.[^.]+$/, ''),
          category: data.category || 'Letterhead',
          tags: Array.isArray(data.tags) ? data.tags.slice(0, 6) : ['Letterhead', 'AI Analyzed'],
          isOfficial: false,
          accentColor: data.accentColor || '#0284c7',
          secondaryColor: data.secondaryColor || '#0c4a6e',
          layoutStyle: 'minimal',
          config: {
            showLogo: false,
            logoUrl: '',
            logoTransform: { ...DEFAULT_LOGO_TRANSFORM },
            showCompanyTaxDetails: false,
            showVatNumber: true,
            showDiscountColumn: true,
            showProductThumbnails: false,
            showPaymentTerms: true,
            showSignatureBlock: true,
            showFooterDisclaimer: false,
            showQrCodeFooter: false,
            customQrUrl: '',
            qrLabel: 'Scan for Live Quote',
            showWatermark: false,
            watermarkImageUrl: '',
            watermarkText: '',
            watermarkTransform: { ...DEFAULT_WATERMARK_TRANSFORM },
            showBottomBorder: false,
            bottomBorderImageUrl: '',
            bottomBorderSvg: '',
            bottomBorderHeightPx: 36,
            bottomBorderTransform: { ...DEFAULT_BORDER_TRANSFORM },
            emptyLetterheadMode: true,
            letterheadImageUrl: dataUrl,
            letterheadTopPaddingMm: Number(data.topPaddingMm) || 44,
            letterheadBottomPaddingMm: Number(data.bottomPaddingMm) || 28,
            headerBannerStyle: 'minimal-line',
            paymentTerms: '50% advance; balance prior to delivery.',
            footerDisclaimer: '',
            documentTitle: 'QUOTATION',
            companyNameOverride: data.detectedCompanyName || undefined,
            companyPhoneOverride: data.detectedPhone || undefined,
            companyEmailOverride: data.detectedEmail || undefined,
            companyAddressOverride: data.detectedAddress || undefined,
          },
          createdAt: now,
          updatedAt: now,
        };

        // Also store letterhead image in Asset Library
        await onAddAsset({
          name: preset.name,
          assetType: 'letterhead',
          dataUrl,
          defaultOpacity: 1,
        });

        setLetterheadResult({
          preset,
          summary: data.layoutSummary || 'Mapped header/footer safe zones automatically.',
        });
      } catch (err) {
        setLetterheadError(err instanceof Error ? err.message : 'Failed to analyze letterhead.');
      } finally {
        setAnalyzingLetterhead(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadLibraryAsset = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      await onAddAsset({
        name: assetName.trim() || file.name.replace(/\.[^.]+$/, ''),
        assetType,
        dataUrl: String(reader.result || ''),
        defaultOpacity: assetOpacity,
      });
      setAssetName('');
    };
    reader.readAsDataURL(file);
  };

  const handleApplyAssetToEditing = (asset: BrandAsset) => {
    const target = editingPreset || activePreviewPreset;
    if (!target) return;
    const copy = JSON.parse(JSON.stringify(target)) as TemplatePreset;
    if (asset.assetType === 'logo') {
      copy.config.showLogo = true;
      copy.config.logoUrl = asset.dataUrl;
    } else if (asset.assetType === 'watermark') {
      copy.config.showWatermark = true;
      copy.config.watermarkImageUrl = asset.dataUrl;
      copy.config.watermarkTransform.opacity = asset.defaultOpacity;
    } else if (asset.assetType === 'border') {
      copy.config.showBottomBorder = true;
      copy.config.bottomBorderImageUrl = asset.dataUrl;
      copy.config.bottomBorderTransform.opacity = asset.defaultOpacity;
    } else if (asset.assetType === 'letterhead') {
      copy.config.emptyLetterheadMode = true;
      copy.config.letterheadImageUrl = asset.dataUrl;
    }
    setEditingPreset(copy);
    setSubTab('templates');
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-28 ws-density-stack">
      {/* Studio Top Bar */}
      <div className="liquid-glass rounded-[30px] ws-density-card flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            A4 Template Presets &amp; Asset Studio
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            Customize Wings Enterprises Official &amp; business layouts, generate new presets with
            AI, convert empty letterheads, and brand your live QR verification portal.
          </p>
        </div>

        <div className="liquid-segmented-track flex flex-wrap items-center gap-1 p-1.5 rounded-full">
          {(
            [
              ['templates', 'Presets Library', Layers],
              ['letterhead', 'Empty Letterhead AI', Wand2],
              ['assets', 'Asset Library', ImageIcon],
              ['qr_portal', 'Public QR Portal', ShieldCheck],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = subTab === id;
            return (
              <motion.button
                key={id}
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.94 }}
                onClick={() => setSubTab(id)}
                className={`relative px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  active
                    ? 'text-sky-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="presets-studio-jelly-tab"
                    transition={{ type: 'spring', stiffness: 440, damping: 24, mass: 0.7 }}
                    className="absolute inset-0 rounded-full liquid-segmented-pill liquid-tab-loop liquid-jelly-loop pointer-events-none"
                  />
                )}
                <Icon className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">{label}</span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* SUB-TAB 1: TEMPLATES LIBRARY + AI GENERATE + EDITOR */}
      {subTab === 'templates' && (
        <div className="grid lg:grid-cols-12 ws-density-grid items-start">
          {/* Left Column: AI Generator + Filter + Folder Groups / Editor */}
          <div className="lg:col-span-6 ws-density-stack">
            {/* AI Generate Preset Box */}
            <form
              onSubmit={handleGenerateAiPreset}
              className="liquid-glass rounded-[28px] ws-density-card space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    AI Generate A4 Preset
                  </h2>
                </div>
                <LiquidSelect
                  ariaLabel="Template style direction"
                  size="xs"
                  minMenuWidth={195}
                  align="right"
                  value={aiStyleHint}
                  onChange={setAiStyleHint}
                  options={[
                    { value: 'Liquid Glass Executive', label: 'Liquid Glass Executive' },
                    { value: 'Industrial Manufacturing', label: 'Industrial Manufacturing' },
                    { value: 'Export Proforma Invoice', label: 'Export Proforma Invoice' },
                    { value: 'Minimalist Swiss Grid', label: 'Minimalist Swiss Grid' },
                  ]}
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Describe your layout (e.g. Deep ocean blue industrial glove export quote with geometric bottom wave)…"
                  className="liquid-input flex-1 px-4 py-2 rounded-full text-xs"
                />
                <button
                  type="submit"
                  disabled={aiGenerating}
                  className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  {aiGenerating ? 'Designing…' : 'Generate'}
                </button>
              </div>
              {aiError && <p className="text-xs text-red-600 dark:text-red-300">{aiError}</p>}
            </form>

            {/* Editing Drawer OR Preset List */}
            {editingPreset ? (
              <div className="liquid-glass-strong rounded-[26px] p-5 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-900/10 dark:border-sky-200/15">
                  <div>
                    <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                      A4 Preset Editor
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Live changes preview immediately on the right
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingPreset(null)}
                    className="liquid-btn-ghost p-2 rounded-full cursor-pointer"
                    aria-label="Close preset editor"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2">
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Preset Name
                      </label>
                      <input
                        type="text"
                        value={editingPreset.name}
                        onChange={(e) =>
                          setEditingPreset((p) => (p ? { ...p, name: e.target.value } : null))
                        }
                        className="liquid-input w-full px-3 py-2 rounded-full text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Category
                      </label>
                      <input
                        type="text"
                        value={editingPreset.category}
                        onChange={(e) =>
                          setEditingPreset((p) => (p ? { ...p, category: e.target.value } : null))
                        }
                        className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Preset Folder
                      </label>
                      <LiquidSelect
                        ariaLabel="Preset Folder"
                        size="sm"
                        className="w-full"
                        value={resolvePresetFolder(editingPreset)}
                        onChange={(val) => updateEditConfig({ folder: val })}
                        options={availableFolders.map((folderName) => ({
                          value: folderName,
                          label: folderName,
                        }))}
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Header Style
                      </label>
                      <LiquidSelect
                        ariaLabel="Header Style"
                        size="sm"
                        className="w-full"
                        value={editingPreset.config.headerBannerStyle}
                        onChange={(val) =>
                          updateEditConfig({
                            headerBannerStyle: val as PresetLayoutConfig['headerBannerStyle'],
                          })
                        }
                        options={[
                          { value: 'split', label: 'Classic Split' },
                          { value: 'frosted-card', label: 'Liquid Glass Card' },
                          { value: 'top-band', label: 'Solid Navy Header Band' },
                          { value: 'minimal-line', label: 'Minimal Hairline' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Primary Accent
                      </label>
                      <input
                        type="color"
                        value={editingPreset.accentColor}
                        onChange={(e) =>
                          setEditingPreset((p) =>
                            p ? { ...p, accentColor: e.target.value } : null
                          )
                        }
                        className="w-full h-9 rounded-full cursor-pointer bg-transparent"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Secondary Navy
                      </label>
                      <input
                        type="color"
                        value={editingPreset.secondaryColor}
                        onChange={(e) =>
                          setEditingPreset((p) =>
                            p ? { ...p, secondaryColor: e.target.value } : null
                          )
                        }
                        className="w-full h-9 rounded-full cursor-pointer bg-transparent"
                      />
                    </div>
                    <div>
                      <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        <span>Document Type</span>
                        <LiquidInfoTip
                          title="Quotation, Invoice, or Note"
                          content="Choose Quotation for itemized pricing offers, Commercial Invoice for billing documents, or Standalone Note for official memos and announcements."
                        />
                      </label>
                      <LiquidSelect
                        ariaLabel="Document Type"
                        size="sm"
                        className="w-full"
                        value={editingPreset.config.documentMode || 'quotation'}
                        onChange={(val) =>
                          updateEditConfig({
                            documentMode: val as 'quotation' | 'invoice' | 'note',
                            documentTitle:
                              val === 'invoice' &&
                              (editingPreset.config.documentTitle === 'QUOTATION' ||
                                editingPreset.config.documentTitle === 'OFFICIAL NOTE' ||
                                editingPreset.config.documentTitle === 'OFFICIAL NOTICE')
                                ? 'INVOICE'
                                : val === 'note' &&
                                    (editingPreset.config.documentTitle === 'QUOTATION' ||
                                      editingPreset.config.documentTitle === 'INVOICE' ||
                                      editingPreset.config.documentTitle === 'OFFICIAL NOTICE')
                                  ? 'OFFICIAL NOTE'
                                  : val === 'quotation' &&
                                      (editingPreset.config.documentTitle === 'INVOICE' ||
                                        editingPreset.config.documentTitle === 'OFFICIAL NOTE' ||
                                        editingPreset.config.documentTitle === 'OFFICIAL NOTICE')
                                    ? 'QUOTATION'
                                    : editingPreset.config.documentTitle,
                          })
                        }
                        options={[
                          { value: 'quotation', label: 'Commercial Quotation' },
                          { value: 'invoice', label: 'Commercial Invoice' },
                          { value: 'note', label: 'Standalone Note / Memo' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Document Title
                      </label>
                      <input
                        type="text"
                        value={editingPreset.config.documentTitle || ''}
                        onChange={(e) => updateEditConfig({ documentTitle: e.target.value })}
                        placeholder="QUOTATION, INVOICE, or OFFICIAL NOTE"
                        className="liquid-input w-full px-3 py-2 rounded-full text-xs"
                      />
                    </div>
                    <div>
                      <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        <span>Font Family</span>
                        <LiquidInfoTip
                          title="Synced Typography"
                          content="Applies identically in Presets Studio, Quotation Builder, exported A4 PDFs, and the Public QR Portal."
                        />
                      </label>
                      <LiquidSelect
                        ariaLabel="Font Family"
                        size="sm"
                        className="w-full"
                        value={editingPreset.config.fontFamily || 'sans'}
                        onChange={(val) =>
                          updateEditConfig({ fontFamily: val as PresetLayoutConfig['fontFamily'] })
                        }
                        options={[
                          { value: 'sans', label: 'Modern Sans (Jakarta)' },
                          { value: 'serif', label: 'Executive Serif (Georgia)' },
                          { value: 'mono', label: 'Technical Mono' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Layout Density
                      </label>
                      <LiquidSelect
                        ariaLabel="Layout Density"
                        size="sm"
                        className="w-full"
                        value={editingPreset.config.layoutDensity || 'balanced'}
                        onChange={(val) =>
                          updateEditConfig({
                            layoutDensity: val as PresetLayoutConfig['layoutDensity'],
                          })
                        }
                        options={[
                          { value: 'compact', label: 'Compact (More Items / Page)' },
                          { value: 'balanced', label: 'Balanced Enterprise' },
                          { value: 'executive', label: 'Executive Spacious' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Paper Frame Style
                      </label>
                      <LiquidSelect
                        ariaLabel="Paper Frame Style"
                        size="sm"
                        className="w-full"
                        value={editingPreset.config.paperFrameStyle || 'none'}
                        onChange={(val) =>
                          updateEditConfig({
                            paperFrameStyle: val as PresetLayoutConfig['paperFrameStyle'],
                          })
                        }
                        options={[
                          { value: 'none', label: 'Clean Borderless' },
                          { value: 'clean-line', label: 'Fine Hairline Frame' },
                          { value: 'accent-bar', label: 'Top Accent Stripe' },
                          { value: 'double-formal', label: 'Double Formal Frame' },
                          { value: 'corner-brackets', label: 'Architectural Brackets' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Table Style &amp; Corners
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <LiquidSelect
                          ariaLabel="Table Style"
                          size="xs"
                          value={editingPreset.config.tableStyle || 'modern'}
                          onChange={(val) =>
                            updateEditConfig({ tableStyle: val as PresetLayoutConfig['tableStyle'] })
                          }
                          options={[
                            { value: 'modern', label: 'Modern' },
                            { value: 'striped', label: 'Striped' },
                            { value: 'bordered', label: 'Grid' },
                            { value: 'minimal', label: 'Minimal' },
                          ]}
                        />
                        <LiquidSelect
                          ariaLabel="Corner Style"
                          size="xs"
                          value={editingPreset.config.cornerStyle || 'rounded'}
                          onChange={(val) =>
                            updateEditConfig({
                              cornerStyle: val as PresetLayoutConfig['cornerStyle'],
                            })
                          }
                          options={[
                            { value: 'rounded', label: 'Rounded' },
                            { value: 'pill-headers', label: 'Soft 2XL' },
                            { value: 'sharp', label: 'Sharp' },
                          ]}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Paper Background
                      </label>
                      <input
                        type="color"
                        value={editingPreset.config.paperBgColor || '#ffffff'}
                        onChange={(e) => updateEditConfig({ paperBgColor: e.target.value })}
                        className="w-full h-8 rounded-full cursor-pointer bg-transparent"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Text Ink Color
                      </label>
                      <input
                        type="color"
                        value={editingPreset.config.textColorOverride || '#0f172a'}
                        onChange={(e) => updateEditConfig({ textColorOverride: e.target.value })}
                        className="w-full h-8 rounded-full cursor-pointer bg-transparent"
                      />
                    </div>
                  </div>

                  {/* Strict Certificate Badge Sync Control (A4 + Public QR Portal) */}
                  <div className="p-3 rounded-2xl bg-sky-500/8 border border-sky-500/20 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          Top Certificate / Quality Badge
                        </span>
                        <LiquidInfoTip
                          title="Strict Badge Sync (A4 & QR Portal)"
                          content="When toggled OFF or cleared, certificate text such as 'ISO 9001:2015' is completely removed from both A4 exports and the live Public QR Portal."
                        />
                      </div>
                      <LiquidToggleSwitch
                        size="sm"
                        checked={editingPreset.config.showCertificateBadge !== false}
                        onChange={(next) =>
                          updateEditConfig({
                            showCertificateBadge: next,
                            certificateBadgeText: next
                              ? editingPreset.config.certificateBadgeText ??
                                'ISO 9001:2015 Quality Assured Manufacturing'
                              : '',
                          })
                        }
                        label=""
                      />
                    </div>
                    {editingPreset.config.showCertificateBadge !== false && (
                      <input
                        type="text"
                        value={editingPreset.config.certificateBadgeText ?? ''}
                        onChange={(e) =>
                          updateEditConfig({ certificateBadgeText: e.target.value })
                        }
                        placeholder="Leave blank to hide badge (e.g. ISO 9001:2015 Certified)"
                        className="liquid-input w-full px-3 py-1.5 rounded-full text-xs"
                      />
                    )}
                  </div>

                  {/* Custom Tags */}
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Custom Tags ({editingPreset.tags.length}/12)
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {editingPreset.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setEditingPreset((p) =>
                              p ? { ...p, tags: p.tags.filter((t) => t !== tag) } : null
                            )
                          }
                          className="text-[11px] px-2.5 py-1 rounded-full bg-sky-500/12 text-sky-800 dark:text-sky-200 flex items-center gap-1 cursor-pointer"
                        >
                          <span>{tag}</span>
                          <X className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newTagText}
                        onChange={(e) => setNewTagText(e.target.value)}
                        placeholder="Add tag (e.g. Note, Formal, Draft, Client-specific)"
                        className="liquid-input flex-1 px-3 py-1.5 rounded-full text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const t = newTagText.trim();
                          if (!t || editingPreset.tags.includes(t)) return;
                          setEditingPreset((p) =>
                            p ? { ...p, tags: [...p.tags, t].slice(0, 12) } : null
                          );
                          setNewTagText('');
                        }}
                        className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
                      >
                        Add Tag
                      </button>
                    </div>
                  </div>

                  {/* Explicit Feature Toggles (Fluid Liquid Glass Toggle Switches) */}
                  <div className="pt-2 border-t border-slate-900/10 dark:border-sky-200/15 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Preset Visibility &amp; Layout Toggles
                      </p>
                      <LiquidInfoTip
                        title="Synced Visibility Controls"
                        content="Every toggle here is synchronized with the Quotation Builder Design tab and persists cleanly across templates."
                      />
                    </div>
                    {(
                      [
                        ['autoArrangeLayout', 'Auto-Arrange Multi-Item & Page Flow'],
                        ['showLogo', 'Header Logo'],
                        ['showCompanyTaxDetails', 'Company Tax Details'],
                        ['showVatNumber', 'Show VAT / Tax Registration Number'],
                        ['showItemNumbers', 'Line Item Row Numbers (#)'],
                        ['showSkuColumn', 'Show SKU Sub-codes'],
                        ['showDiscountColumn', 'Itemized Discount Column'],
                        ['showProductThumbnails', 'Product Image Thumbnails'],
                        ['showPaymentTerms', 'Payment Terms Block'],
                        ['showTotalInWords', 'Net Total in Words'],
                        ['showPreparedBy', 'Prepared By (Sales Rep)'],
                        ['showBankDetails', 'Bank & Wire Transfer Details'],
                        ['showStatusRibbon', 'Top-Right Status Stamp Ribbon'],
                        ['showSignatureBlock', 'Signature Block'],
                        ['showOfficialSeal', 'Official Company Seal Stamp'],
                        ['showFooterDisclaimer', 'Footer Legal Disclaimer'],
                        ['showQrCodeFooter', 'Enable QR Code Footer (Live Web Link)'],
                        ['showWatermark', 'Watermark Overlay'],
                        ['showBottomBorder', 'Custom Bottom Border'],
                        ['emptyLetterheadMode', 'Empty Letterhead Overlay Mode'],
                      ] as const
                    ).map(([key, label]) => (
                      <div
                        key={key}
                        className="px-3 py-2 rounded-[22px] bg-white/40 dark:bg-slate-900/35 border border-white/65 dark:border-sky-200/10"
                      >
                        <LiquidToggleSwitch
                          size="sm"
                          checked={
                            key === 'autoArrangeLayout' ||
                            key === 'showItemNumbers' ||
                            key === 'showSkuColumn'
                              ? editingPreset.config[key] !== false
                              : Boolean(editingPreset.config[key])
                          }
                          onChange={(next) => updateEditConfig({ [key]: next })}
                          label={label}
                        />
                      </div>
                    ))}
                  </div>

                  {/* Custom QR URL inside Preset */}
                  {editingPreset.config.showQrCodeFooter && (
                    <div className="space-y-2 p-3 rounded-[24px] bg-sky-500/8 border border-sky-500/20">
                      <input
                        type="text"
                        value={editingPreset.config.qrLabel}
                        onChange={(e) => updateEditConfig({ qrLabel: e.target.value })}
                        placeholder="QR Caption (e.g. Scan for Live Quote)"
                        className="liquid-input w-full px-3 py-1.5 rounded-full text-xs"
                      />
                      <input
                        type="url"
                        value={editingPreset.config.customQrUrl}
                        onChange={(e) => updateEditConfig({ customQrUrl: e.target.value })}
                        placeholder="Optional custom QR target URL (blank = auto quote link)"
                        className="liquid-input w-full px-3 py-1.5 rounded-full text-xs"
                      />
                    </div>
                  )}

                  {/* Typography Scale, Margins, Watermark Opacity & Border Height */}
                  <div className="grid grid-cols-2 gap-3 text-[11px] pt-2 border-t border-slate-900/10 dark:border-sky-200/15">
                    <label>
                      Typography Scale ({Math.round((editingPreset.config.typographyScale || 1) * 100)}%)
                      <input
                        type="range"
                        min={0.85}
                        max={1.2}
                        step={0.02}
                        value={editingPreset.config.typographyScale || 1}
                        onChange={(e) =>
                          updateEditConfig({ typographyScale: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Page Margins ({editingPreset.config.paperPaddingPx ?? 40}px)
                      <input
                        type="range"
                        min={20}
                        max={52}
                        step={2}
                        value={editingPreset.config.paperPaddingPx ?? 40}
                        onChange={(e) =>
                          updateEditConfig({ paperPaddingPx: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Logo Scale ({editingPreset.config.logoTransform.scale.toFixed(2)}x)
                      <input
                        type="range"
                        min={0.5}
                        max={2}
                        step={0.05}
                        value={editingPreset.config.logoTransform.scale}
                        onChange={(e) =>
                          updateEditTransform('logoTransform', { scale: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Watermark Opacity ({Math.round(editingPreset.config.watermarkTransform.opacity * 100)}%)
                      <input
                        type="range"
                        min={0.02}
                        max={0.45}
                        step={0.01}
                        value={editingPreset.config.watermarkTransform.opacity}
                        onChange={(e) =>
                          updateEditTransform('watermarkTransform', {
                            opacity: Number(e.target.value),
                          })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Bottom Border Height ({editingPreset.config.bottomBorderHeightPx}px)
                      <input
                        type="range"
                        min={24}
                        max={110}
                        value={editingPreset.config.bottomBorderHeightPx}
                        onChange={(e) =>
                          updateEditConfig({ bottomBorderHeightPx: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Bottom Border Opacity ({Math.round(editingPreset.config.bottomBorderTransform.opacity * 100)}%)
                      <input
                        type="range"
                        min={0.2}
                        max={1}
                        step={0.05}
                        value={editingPreset.config.bottomBorderTransform.opacity}
                        onChange={(e) =>
                          updateEditTransform('bottomBorderTransform', {
                            opacity: Number(e.target.value),
                          })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                  </div>

                  {/* Drag & Drop A4 Section Order (Synced with Quotation Builder) */}
                  {editingPreset.config.documentMode !== 'note' && (
                    <div className="pt-2 border-t border-slate-900/10 dark:border-sky-200/15 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          A4 Section Order (Drag &amp; Drop)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateEditConfig({ sectionOrder: [...DEFAULT_A4_SECTION_ORDER] })
                          }
                          className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          Reset Order
                        </button>
                      </div>
                      <SortableSectionList<A4SectionId>
                        compact
                        items={normalizeSectionOrder(
                          editingPreset.config.sectionOrder,
                          DEFAULT_A4_SECTION_ORDER
                        ).map((id) => ({
                          id,
                          label: A4_SECTION_META[id].label,
                          description: A4_SECTION_META[id].description,
                        }))}
                        onReorder={(nextOrder) => updateEditConfig({ sectionOrder: nextOrder })}
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-900/10 dark:border-sky-200/15">
                  <button
                    type="button"
                    disabled={savingPreset}
                    onClick={() => void handleSaveEdited(true)}
                    className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer"
                  >
                    Save as New Copy
                  </button>
                  <button
                    type="button"
                    disabled={savingPreset}
                    onClick={() => void handleSaveEdited(false)}
                    className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold cursor-pointer"
                  >
                    {savingPreset ? 'Saving…' : 'Save Preset Changes'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="ws-density-stack">
                {/* Categorized Folder Filter Bar + New Folder Creator */}
                <div
                  data-testid="preset-folder-bar"
                  className="liquid-glass rounded-[28px] ws-density-card space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <FolderOpen className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <h2 className="text-xs font-display font-bold text-slate-900 dark:text-white">
                        Preset Folders
                      </h2>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                        {availableFolders.length} folders · {presets.length} presets
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="create-folder-btn"
                        onClick={() => setShowNewFolderInput((v) => !v)}
                        className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>New Folder</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateNotePreset}
                        className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>+ Note Preset</span>
                      </button>
                    </div>
                  </div>

                  {/* Folder Pill Switcher */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(['All', ...availableFolders] as string[]).map((folderName) => {
                      const active = folderFilter.toLowerCase() === folderName.toLowerCase();
                      const count = allFolderCounts[folderName] ?? 0;
                      const FolderIcon =
                        folderName === 'Engineering'
                          ? Wrench
                          : folderName === 'Custom'
                            ? SlidersHorizontal
                            : folderName === 'A4 Standard'
                              ? Layers
                              : Folder;
                      return (
                        <button
                          key={folderName}
                          type="button"
                          data-testid={`preset-folder-tab-${folderName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                          onClick={() => setFolderFilter(folderName)}
                          className={`relative px-3.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all ${
                            active
                              ? 'liquid-btn-primary text-white shadow-sm'
                              : 'liquid-btn-ghost text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <FolderIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{folderName === 'All' ? 'All Folders' : folderName}</span>
                          <span
                            className={`text-[10.5px] font-mono-num ${
                              active ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Inline New Custom Folder Creator */}
                  <AnimatePresence initial={false}>
                    {showNewFolderInput && (
                      <motion.form
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                        onSubmit={handleCreateCustomFolder}
                        className="overflow-hidden"
                      >
                        <div className="pt-2 flex items-center gap-2">
                          <input
                            type="text"
                            data-testid="new-folder-name-input"
                            value={newFolderName}
                            onChange={(e) => setNewFolderName(e.target.value)}
                            placeholder="Folder name (e.g. Export Tenders, Client VIP, ISO QA)…"
                            className="liquid-input flex-1 px-4 py-2 rounded-full text-xs"
                          />
                          <button
                            type="submit"
                            data-testid="confirm-create-folder-btn"
                            className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Create Folder
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowNewFolderInput(false);
                              setNewFolderName('');
                            }}
                            className="liquid-btn-ghost p-2 rounded-full cursor-pointer"
                            aria-label="Cancel folder creation"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </motion.form>
                    )}
                  </AnimatePresence>

                  {/* Secondary Tag Filter Strip */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-slate-900/10 dark:border-sky-200/10">
                    <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-0.5" />
                    {allTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setTagFilter(tag)}
                        className={`px-3 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          tagFilter === tag
                            ? 'bg-sky-600 text-white shadow-sm'
                            : 'liquid-btn-ghost text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Categorized Collapsible Preset Folder Groups */}
                <div data-testid="preset-folder-groups" className="ws-density-stack">
                  {folderGroups.map((group) => {
                    const isCollapsed = Boolean(collapsedFolders[group.name]);
                    const GroupIcon =
                      group.name === 'Engineering'
                        ? Wrench
                        : group.name === 'Custom'
                          ? SlidersHorizontal
                          : group.name === 'A4 Standard'
                            ? Layers
                            : isCollapsed
                              ? Folder
                              : FolderOpen;

                    return (
                      <div
                        key={group.id}
                        data-testid={`preset-folder-group-${group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                        className="liquid-glass rounded-[28px] overflow-hidden"
                      >
                        {/* Folder Accordion Header */}
                        <div className="px-4 py-3.5 flex items-center justify-between gap-3 border-b border-slate-900/8 dark:border-sky-200/12">
                          <button
                            type="button"
                            onClick={() => toggleFolderCollapsed(group.name)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                          >
                            <span className="w-9 h-9 rounded-full bg-sky-500/15 dark:bg-sky-400/15 border border-sky-500/20 flex items-center justify-center text-sky-700 dark:text-sky-300 shrink-0 transition-transform group-hover:scale-105">
                              <GroupIcon className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white truncate">
                                  {group.name}
                                </h3>
                                <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                                  · {group.presets.length}{' '}
                                  {group.presets.length === 1 ? 'preset' : 'presets'}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {group.description}
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {!group.isSystem && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteCustomFolder(group.name)}
                                title={`Remove "${group.name}" folder (presets move to Custom)`}
                                aria-label={`Delete folder ${group.name}`}
                                className="liquid-btn-ghost p-2 rounded-full text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleFolderCollapsed(group.name)}
                              aria-label={isCollapsed ? `Expand ${group.name}` : `Collapse ${group.name}`}
                              className="liquid-btn-ghost p-2 rounded-full cursor-pointer"
                            >
                              <ChevronDown
                                className={`w-4 h-4 transition-transform duration-300 ${
                                  isCollapsed ? '-rotate-90' : 'rotate-0'
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        {/* Folder Contents */}
                        <AnimatePresence initial={false}>
                          {!isCollapsed && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                              className="overflow-hidden"
                            >
                              <div className="ws-density-card space-y-2.5">
                                {group.presets.length === 0 ? (
                                  <div className="py-5 px-4 rounded-[22px] bg-white/30 dark:bg-white/5 border border-dashed border-slate-900/12 dark:border-sky-200/15 text-center text-xs text-slate-500 dark:text-slate-400">
                                    No presets in <span className="font-semibold">{group.name}</span>{' '}
                                    yet. Move any preset here using its folder menu or create a new
                                    preset.
                                  </div>
                                ) : (
                                  group.presets.map((preset) => {
                                    const isSelected = activePreviewPreset?.id === preset.id;
                                    const currentFolder = resolvePresetFolder(preset);
                                    return (
                                      <div
                                        key={preset.id}
                                        data-testid={`preset-card-${preset.id}`}
                                        className={`rounded-[24px] p-3.5 transition-all bg-white/45 dark:bg-white/[0.06] border ${
                                          isSelected
                                            ? 'border-sky-500/70 ring-2 ring-sky-500/35 shadow-[0_6px_18px_rgba(2,132,199,0.14)]'
                                            : 'border-slate-900/8 dark:border-white/10 hover:bg-white/65 dark:hover:bg-white/10'
                                        }`}
                                      >
                                        <div className="flex items-start justify-between gap-3">
                                          <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2">
                                              <span
                                                className="w-3 h-3 rounded-full shrink-0"
                                                style={{ backgroundColor: preset.accentColor }}
                                              />
                                              <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white truncate">
                                                {preset.name}
                                              </h4>
                                              {preset.isOfficial && (
                                                <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 shrink-0">
                                                  · Official
                                                </span>
                                              )}
                                            </div>
                                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                                              {preset.category} ·{' '}
                                              {(preset.tags || []).join(' / ') || 'Standard'}
                                            </p>
                                          </div>

                                          <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                                            <div className="w-[126px]">
                                              <LiquidSelect
                                                ariaLabel={`Move ${preset.name} to folder`}
                                                size="xs"
                                                align="right"
                                                minMenuWidth={155}
                                                disabled={movingPresetId === preset.id}
                                                value={currentFolder}
                                                onChange={(targetFolder) =>
                                                  void handleMovePresetToFolder(preset, targetFolder)
                                                }
                                                options={availableFolders.map((f) => ({
                                                  value: f,
                                                  label: f,
                                                }))}
                                              />
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => setSelectedPresetId(preset.id)}
                                              title="Preview template"
                                              aria-label={`Preview ${preset.name}`}
                                              className="liquid-btn-ghost p-2 rounded-full cursor-pointer"
                                            >
                                              <Eye className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => startEditPreset(preset)}
                                              title="Edit preset"
                                              aria-label={`Edit ${preset.name}`}
                                              className="liquid-btn-ghost p-2 rounded-full cursor-pointer"
                                            >
                                              <Edit3 className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => onApplyPresetToBuilder(preset.id)}
                                              className="liquid-btn-primary px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                                            >
                                              Use
                                            </button>
                                            {!preset.isOfficial && (
                                              <button
                                                type="button"
                                                onClick={() => void onDeletePreset(preset.id)}
                                                aria-label={`Delete ${preset.name}`}
                                                className="liquid-btn-ghost p-2 rounded-full text-red-600 cursor-pointer"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live A4 Preview of Selected / Editing Preset */}
          <div className="lg:col-span-6">
            <div className="flex items-center justify-between mb-2.5 px-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Live Template Preview · {activePreviewPreset?.name}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                QR Footer: {activePreviewPreset?.config.showQrCodeFooter ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="liquid-glass rounded-[28px] p-4 flex justify-center overflow-x-auto">
              {activePreviewPreset && (
                <div style={{ width: '524px', minHeight: '741px' }}>
                  <div style={{ transform: 'scale(0.66)', transformOrigin: 'top left' }}>
                    <QuotationPreviewA4
                      quotation={{
                        ...sampleQuotation,
                        presetId: activePreviewPreset.id,
                        payload: { ...sampleQuotation.payload, presetOverrides: {} },
                      }}
                      preset={activePreviewPreset}
                      pdfBranding={pdfBranding}
                      elementId="preset-studio-preview"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: EMPTY LETTERHEAD -> AI AUTO-QUOTATION */}
      {subTab === 'letterhead' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 liquid-glass rounded-[28px] p-6 space-y-4">
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
              Empty Letterhead to Live Quotation (AI Vision)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Have a pre-printed or blank company letterhead image? Upload it below and Gemini will
              automatically measure the header/footer artwork, extract brand colors, and convert it
              into an editable A4 Quotation Template ready for instant content creation.
            </p>

            <label className="flex flex-col items-center justify-center gap-3 p-8 rounded-3xl border-2 border-dashed border-sky-500/40 bg-sky-500/5 hover:bg-sky-500/10 transition-colors cursor-pointer text-center">
              <Upload className="w-8 h-8 text-sky-600 dark:text-sky-400" />
              <div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {analyzingLetterhead
                    ? 'Analyzing Letterhead Layout with Gemini…'
                    : 'Upload Empty Letterhead Image (JPG / PNG)'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Header and footer zones are detected automatically without copying sample text
                </p>
              </div>
              <input
                type="file"
                accept="image/*"
                disabled={analyzingLetterhead}
                onChange={(e) => void handleUploadLetterheadForAi(e)}
                className="hidden"
              />
            </label>

            {letterheadError && (
              <p className="text-xs text-red-600 dark:text-red-300">{letterheadError}</p>
            )}

            {letterheadResult && (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-3">
                <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
                  <FileCheck2 className="w-4 h-4" />
                  <span>AI Layout Analysis Complete</span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-200">
                  {letterheadResult.summary}
                </p>
                <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  Safe zones: Top {letterheadResult.preset.config.letterheadTopPaddingMm}mm · Bottom{' '}
                  {letterheadResult.preset.config.letterheadBottomPaddingMm}mm · Accent{' '}
                  {letterheadResult.preset.accentColor}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onSavePreset(letterheadResult.preset, true);
                      onApplyPresetToBuilder(letterheadResult.preset.id);
                    }}
                    className="liquid-btn-primary flex-1 py-2 px-4 rounded-full text-xs font-semibold cursor-pointer"
                  >
                    Save Preset &amp; Open in Quotation Builder
                  </button>
                  <button
                    type="button"
                    onClick={() => setLetterheadResult(null)}
                    className="liquid-btn-ghost px-3 py-2 rounded-full text-xs cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 liquid-glass rounded-[28px] p-4 flex justify-center overflow-x-auto">
            {letterheadResult ? (
              <div style={{ width: '524px', minHeight: '741px' }}>
                <div style={{ transform: 'scale(0.66)', transformOrigin: 'top left' }}>
                  <QuotationPreviewA4
                    quotation={{
                      ...sampleQuotation,
                      presetId: letterheadResult.preset.id,
                      payload: { ...sampleQuotation.payload, presetOverrides: {} },
                    }}
                    preset={letterheadResult.preset}
                    pdfBranding={pdfBranding}
                    elementId="letterhead-ai-preview"
                  />
                </div>
              </div>
            ) : (
              <div className="py-24 text-center text-xs text-slate-500 dark:text-slate-400">
                Upload an empty letterhead image to preview how your live quotation sits cleanly
                inside your stationery margins.
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: ASSET LIBRARY */}
      {subTab === 'assets' && (
        <div className="space-y-5">
          <div className="liquid-glass rounded-[26px] p-5 flex flex-wrap items-end gap-4">
            <div className="min-w-[160px]">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Asset Category
              </label>
              <LiquidSelect
                ariaLabel="Asset Category"
                size="sm"
                className="w-full"
                value={assetType}
                onChange={(val) => {
                  const next = val as AssetType;
                  setAssetType(next);
                  setAssetOpacity(next === 'watermark' ? 0.08 : 1);
                }}
                options={[
                  { value: 'logo', label: 'Company Logo' },
                  { value: 'watermark', label: 'Watermark PNG' },
                  { value: 'border', label: 'Bottom Border Image' },
                  { value: 'signature', label: 'Signature PNG' },
                  { value: 'letterhead', label: 'Blank Letterhead' },
                ]}
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Asset Name
              </label>
              <input
                type="text"
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                placeholder="e.g. Wings Gold Watermark"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
              />
            </div>
            <div className="w-44">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Default Opacity ({Math.round(assetOpacity * 100)}%)
              </label>
              <input
                type="range"
                min={0.04}
                max={1}
                step={0.02}
                value={assetOpacity}
                onChange={(e) => setAssetOpacity(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>
            <label className="liquid-btn-primary px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer">
              <Plus className="w-4 h-4" />
              <span>Upload Asset</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleUploadLibraryAsset}
                className="hidden"
              />
            </label>
          </div>

          {assets.length === 0 ? (
            <div className="liquid-glass rounded-[26px] py-14 text-center text-xs text-slate-500 dark:text-slate-400">
              No custom brand assets uploaded yet. Upload logos, watermarks, bottom borders, or PNG
              signatures above to reuse them across all A4 templates.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {assets.map((asset) => (
                <div
                  key={asset.id}
                  className="liquid-glass rounded-[22px] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="h-28 rounded-[22px] bg-white border border-slate-200 p-3 flex items-center justify-center overflow-hidden">
                    <img
                      src={asset.dataUrl}
                      alt={asset.name}
                      style={{ opacity: asset.defaultOpacity }}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {asset.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {asset.assetType} · {Math.round(asset.defaultOpacity * 100)}% opacity
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleApplyAssetToEditing(asset)}
                      className="liquid-btn-primary flex-1 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                    >
                      Apply to Preset
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteAsset(asset.id)}
                      aria-label={`Delete asset ${asset.name}`}
                      className="liquid-btn-ghost p-1.5 rounded-full text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 4: PUBLIC QR VERIFICATION PORTAL CUSTOMIZATION (Saved to Firestore!) */}
      {subTab === 'qr_portal' && (
        <div className="liquid-glass rounded-[28px] p-6 max-w-2xl space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                Public QR Website &amp; Verification Customization
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Customize how customers experience your live QR quotation verification page. Saved to
                your database and applied automatically across all live QR links.
              </p>
            </div>
            <button
              type="button"
              data-testid="sync-qr-from-company-profile-btn"
              onClick={() => {
                const resolvedPhone = (companyPhone || pdfBranding.companyPhone || '').trim();
                const resolvedEmail = (companyEmail || pdfBranding.companyEmail || '').trim();
                setQrDraft((p) => ({
                  ...p,
                  contactPhone: resolvedPhone,
                  contactWhatsApp: resolvedPhone,
                  contactEmail: resolvedEmail,
                }));
                setQrSavedNote(
                  'Copied phone, WhatsApp & email from Company Profile — click Save to update all live QR links.'
                );
                setTimeout(() => setQrSavedNote(null), 4500);
              }}
              className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              title="Copy your Company Profile phone and email into the Public QR contact fields"
            >
              <RefreshCw className="w-3.5 h-3.5 text-sky-600 dark:text-sky-300" />
              <span>Sync from Company Profile</span>
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Verification Portal Headline
              </label>
              <input
                type="text"
                data-testid="qr-portal-title-input"
                value={qrDraft.portalTitle}
                onChange={(e) => setQrDraft((p) => ({ ...p, portalTitle: e.target.value }))}
                placeholder="Leave blank to hide headline"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Verification Status Label
              </label>
              <input
                type="text"
                data-testid="qr-portal-badge-input"
                value={qrDraft.verifiedBadgeText}
                onChange={(e) => setQrDraft((p) => ({ ...p, verifiedBadgeText: e.target.value }))}
                placeholder="Leave blank to hide badge"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Portal Accent Color
              </label>
              <input
                type="color"
                value={qrDraft.accentColor}
                onChange={(e) => setQrDraft((p) => ({ ...p, accentColor: e.target.value }))}
                className="w-full h-10 rounded-full cursor-pointer bg-transparent"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Customer Support Note
              </label>
              <textarea
                rows={2}
                value={qrDraft.supportNote}
                onChange={(e) => setQrDraft((p) => ({ ...p, supportNote: e.target.value }))}
                placeholder="Leave blank to hide support note"
                className="liquid-input w-full px-3.5 py-2 rounded-[24px] text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Live Public AI Agent Greeting
              </label>
              <textarea
                rows={2}
                value={qrDraft.aiGreeting}
                onChange={(e) => setQrDraft((p) => ({ ...p, aiGreeting: e.target.value }))}
                placeholder="Leave blank to hide default AI greeting"
                className="liquid-input w-full px-3.5 py-2 rounded-[24px] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Direct Support Phone
              </label>
              <input
                type="text"
                data-testid="qr-portal-contact-phone-input"
                value={qrDraft.contactPhone || ''}
                onChange={(e) => setQrDraft((p) => ({ ...p, contactPhone: e.target.value }))}
                placeholder="+94 76 319 2778"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Direct Support Email
              </label>
              <input
                type="email"
                data-testid="qr-portal-contact-email-input"
                value={qrDraft.contactEmail || ''}
                onChange={(e) => setQrDraft((p) => ({ ...p, contactEmail: e.target.value }))}
                placeholder="e.g. orders@yourcompany.com"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                WhatsApp Business Number
              </label>
              <input
                type="text"
                data-testid="qr-portal-whatsapp-input"
                value={qrDraft.contactWhatsApp || ''}
                onChange={(e) => setQrDraft((p) => ({ ...p, contactWhatsApp: e.target.value }))}
                placeholder="+94 76 319 2778"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Support Section Heading
              </label>
              <input
                type="text"
                data-testid="qr-portal-inquiry-heading-input"
                value={qrDraft.inquiryHeading ?? ''}
                onChange={(e) => setQrDraft((p) => ({ ...p, inquiryHeading: e.target.value }))}
                placeholder="Direct Commercial Support"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Footer Headline / Subtitle
              </label>
              <input
                type="text"
                data-testid="qr-portal-banner-subtitle-input"
                value={qrDraft.bannerSubtitle ?? ''}
                onChange={(e) => setQrDraft((p) => ({ ...p, bannerSubtitle: e.target.value }))}
                placeholder="Leave blank to hide footer headline"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Footer Verification Badge Text
              </label>
              <input
                type="text"
                data-testid="qr-portal-footer-badge-input"
                value={qrDraft.footerEncryptionBadge ?? ''}
                onChange={(e) =>
                  setQrDraft((p) => ({ ...p, footerEncryptionBadge: e.target.value }))
                }
                placeholder="Leave blank to hide footer verification badge"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Default Portal Theme
              </label>
              <LiquidSelect
                ariaLabel="Default Portal Theme"
                size="sm"
                className="w-full"
                value={qrDraft.portalThemePreference || 'match-user'}
                onChange={(val) =>
                  setQrDraft((p) => ({
                    ...p,
                    portalThemePreference: val as QrVerificationConfig['portalThemePreference'],
                  }))
                }
                options={[
                  { value: 'match-user', label: 'Follow Visitor Preference' },
                  { value: 'light-glass', label: 'Always Light Liquid Glass' },
                  { value: 'dark-glass', label: 'Always Dark Liquid Glass' },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Portal Header Layout
              </label>
              <LiquidSelect
                ariaLabel="Portal Header Layout"
                size="sm"
                className="w-full"
                value={qrDraft.portalHeaderStyle || 'glass-pill'}
                onChange={(val) =>
                  setQrDraft((p) => ({
                    ...p,
                    portalHeaderStyle: val as QrVerificationConfig['portalHeaderStyle'],
                  }))
                }
                options={[
                  { value: 'glass-pill', label: 'Rounded Liquid Glass Card' },
                  { value: 'centered-executive', label: 'Centered Executive Header' },
                  { value: 'compact-bar', label: 'Compact Floating Pill Bar' },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Portal Glass Tint Mood
              </label>
              <LiquidSelect
                ariaLabel="Portal Glass Tint Mood"
                size="sm"
                className="w-full"
                value={qrDraft.portalTintStyle || 'crystal'}
                onChange={(val) =>
                  setQrDraft((p) => ({
                    ...p,
                    portalTintStyle: val as QrVerificationConfig['portalTintStyle'],
                  }))
                }
                options={[
                  { value: 'crystal', label: 'Crystal Clear Frost' },
                  { value: 'ocean', label: 'Deep Ocean Blue' },
                  { value: 'emerald', label: 'Verified Emerald' },
                  { value: 'slate', label: 'Executive Slate' },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Portal Glass Frost Intensity
              </label>
              <LiquidSelect
                ariaLabel="Portal Glass Frost Intensity"
                size="sm"
                className="w-full"
                value={qrDraft.portalGlassIntensity || 'crystal'}
                onChange={(val) =>
                  setQrDraft((p) => ({
                    ...p,
                    portalGlassIntensity: val as QrVerificationConfig['portalGlassIntensity'],
                  }))
                }
                options={[
                  { value: 'subtle', label: 'Ultra Clear Glass' },
                  { value: 'crystal', label: 'Crystal Balanced' },
                  { value: 'deep', label: 'Deep Frosted Glass' },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Portal Button Corner Shape
              </label>
              <LiquidSelect
                ariaLabel="Portal Button Corner Shape"
                size="sm"
                className="w-full"
                value={qrDraft.portalButtonRadius || 'pill'}
                onChange={(val) =>
                  setQrDraft((p) => ({
                    ...p,
                    portalButtonRadius: val as QrVerificationConfig['portalButtonRadius'],
                  }))
                }
                options={[
                  { value: 'pill', label: 'Full Pill (Liquid Glass)' },
                  { value: 'rounded', label: 'Smooth Rounded' },
                  { value: 'soft', label: 'Soft Architectural' },
                ]}
              />
            </div>

            <div className="sm:col-span-2">
              <QrLogoStylePicker
                value={qrDraft.qrLogoStyle || 'classic'}
                onChange={(nextStyle) =>
                  setQrDraft((p) => ({ ...p, qrLogoStyle: nextStyle }))
                }
                logoUrl={pdfBranding.defaultLogoUrl || OFFICIAL_WINGS_LOGO_PATH}
                accentColor={qrDraft.accentColor || '#0284c7'}
                testIdPrefix="qr-logo-style"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Hero Quality Badge
              </label>
              <input
                type="text"
                value={qrDraft.customHeroBadge || ''}
                onChange={(e) => setQrDraft((p) => ({ ...p, customHeroBadge: e.target.value }))}
                placeholder="e.g. ISO 9001:2015 Certified Manufacturing"
                className="liquid-input w-full px-3.5 py-2 rounded-2xl text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Top Announcement Banner (Optional)
              </label>
              <input
                type="text"
                data-testid="qr-portal-banner-input"
                value={qrDraft.announcementBanner || ''}
                onChange={(e) => setQrDraft((p) => ({ ...p, announcementBanner: e.target.value }))}
                placeholder="e.g. Special Bulk Export Pricing — Free Factory Sample Dispatch Included"
                className="liquid-input w-full px-3.5 py-2 rounded-2xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Custom CTA Button Label
              </label>
              <input
                type="text"
                value={qrDraft.customCtaLabel || ''}
                onChange={(e) => setQrDraft((p) => ({ ...p, customCtaLabel: e.target.value }))}
                placeholder="e.g. Request Factory Sample"
                className="liquid-input w-full px-3.5 py-2 rounded-2xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Custom CTA Link (https://…)
              </label>
              <input
                type="url"
                value={qrDraft.customCtaUrl || ''}
                onChange={(e) => setQrDraft((p) => ({ ...p, customCtaUrl: e.target.value }))}
                placeholder="https://wingsenterprises.lk/samples"
                className="liquid-input w-full px-3.5 py-2 rounded-2xl text-xs"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.allowClientPdfDownload}
                onChange={(next) => setQrDraft((p) => ({ ...p, allowClientPdfDownload: next }))}
                label="Allow Client PDF Download"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.allowClientPngDownload ?? true}
                onChange={(next) => setQrDraft((p) => ({ ...p, allowClientPngDownload: next }))}
                label="Allow Client HD PNG Download"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.allowClientCsvExport ?? true}
                onChange={(next) => setQrDraft((p) => ({ ...p, allowClientCsvExport: next }))}
                label="Allow Procurement CSV Export"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.showValidityCountdown ?? true}
                onChange={(next) => setQrDraft((p) => ({ ...p, showValidityCountdown: next }))}
                label="Live Validity Countdown Badge"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.showQuickSummaryCards ?? true}
                onChange={(next) => setQrDraft((p) => ({ ...p, showQuickSummaryCards: next }))}
                label="Show 4-Card Quick Summary Strip"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.allowVolumeSimulator ?? true}
                onChange={(next) => setQrDraft((p) => ({ ...p, allowVolumeSimulator: next }))}
                label="Interactive Order Volume Simulator"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.allowCurrencySwitch ?? true}
                onChange={(next) => setQrDraft((p) => ({ ...p, allowCurrencySwitch: next }))}
                label="Multi-Currency Client Switcher"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.enableClientResponseActions ?? true}
                onChange={(next) =>
                  setQrDraft((p) => ({ ...p, enableClientResponseActions: next }))
                }
                label="Client Approve & Revision Actions"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.showVerificationHash ?? true}
                onChange={(next) => setQrDraft((p) => ({ ...p, showVerificationHash: next }))}
                label="Document Verification Fingerprint Hash"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
              <LiquidToggleSwitch
                size="sm"
                checked={qrDraft.enablePublicAiAgent}
                onChange={(next) => setQrDraft((p) => ({ ...p, enablePublicAiAgent: next }))}
                label="Public AI Q&A Concierge Agent"
              />
            </div>
          </div>

          {/* Drag & Drop QR Website Section Order */}
          <div className="rounded-3xl p-4 bg-white/45 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  QR Website Section Order (Drag &amp; Drop)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Drag handles or use arrow buttons to arrange how sections appear on the live client QR page.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setQrDraft((p) => ({
                    ...p,
                    qrSectionOrder: [...DEFAULT_QR_SECTION_ORDER],
                  }))
                }
                className="liquid-btn-ghost px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer shrink-0"
              >
                Reset Order
              </button>
            </div>
            <SortableSectionList<QrPortalSectionId>
              items={normalizeSectionOrder<QrPortalSectionId>(
                qrDraft.qrSectionOrder,
                DEFAULT_QR_SECTION_ORDER
              ).map((id) => ({
                id,
                label: QR_SECTION_META[id].label,
                description: QR_SECTION_META[id].description,
              }))}
              onReorder={(nextOrder) =>
                setQrDraft((p) => ({
                  ...p,
                  qrSectionOrder: nextOrder,
                }))
              }
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            {qrSavedNote ? (
              <span
                data-testid="presets-qr-saved-note"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-300"
              >
                {qrSavedNote}
              </span>
            ) : (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Saving updates every existing Quotation, Invoice, and Note link live — no new URL or QR code needed.
              </span>
            )}
            <button
              type="button"
              data-testid="save-qr-portal-settings-btn"
              disabled={savingQrCfg}
              onClick={async () => {
                setSavingQrCfg(true);
                try {
                  const updatedCount = await onSaveQrVerificationConfig(qrDraft);
                  setQrSavedNote(
                    typeof updatedCount === 'number' && updatedCount > 0
                      ? `Saved & synced live across ${updatedCount} existing QR link${updatedCount === 1 ? '' : 's'} (URLs & QR codes unchanged).`
                      : 'Saved to database — applies automatically to all Quotes, Invoices & Notes.'
                  );
                  setTimeout(() => setQrSavedNote(null), 4500);
                } finally {
                  setSavingQrCfg(false);
                }
              }}
              className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingQrCfg ? 'Syncing All Live Links…' : 'Save & Apply to All Live Links'}
            </button>
          </div>
        </div>
      )}

      {/* Interactive Yes / No Confirmation Modal for AI Generated Preset */}
      {aiCandidate && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Save AI Generated Template Preset"
        >
          <div className="liquid-glass-strong max-w-3xl w-full rounded-[32px] p-6 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                  AI Layout Generated
                </p>
                <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                  Save “{aiCandidate.preset.name}” to your Templates tab?
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  {aiCandidate.rationale}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleConfirmSaveAiCandidate(false)}
                aria-label="Close AI preset preview"
                className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-900/5 dark:bg-white/5 p-4 flex justify-center overflow-x-auto">
              <div style={{ width: '436px', minHeight: '618px' }}>
                <div style={{ transform: 'scale(0.55)', transformOrigin: 'top left' }}>
                  <QuotationPreviewA4
                    quotation={{
                      ...sampleQuotation,
                      presetId: aiCandidate.preset.id,
                      payload: { ...sampleQuotation.payload, presetOverrides: {} },
                    }}
                    preset={aiCandidate.preset}
                    pdfBranding={pdfBranding}
                    elementId="ai-candidate-preview"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => void handleConfirmSaveAiCandidate(false)}
                className="liquid-btn-ghost px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
              >
                No, Discard Design
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSaveAiCandidate(true)}
                className="liquid-btn-primary px-6 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Yes, Save to Templates Tab</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
