import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  RotateCcw,
  ShoppingCart,
  Upload,
  X,
  Package,
  Sparkles,
  FileSpreadsheet,
  Minus,
  AlertTriangle,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { CatalogItem } from '../types';
import { formatMoney } from '../utils/calculations';
import { hasDuplicateActiveSku, parseCatalogCsv } from '../utils/crmRadar';
import { generateUniqueSku, loadSkuFormatConfig } from '../utils/skuGenerator';
import { compressImageFileToBudget } from '../utils/imageCompression';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_BUTTON_SPRING,
  LIQUID_PANEL_VARIANTS,
} from '../utils/liquidModalMotion';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import { MagneticGlassCard } from './MagneticGlassCard';
import { LiquidSelect } from './LiquidSelect';

interface CatalogViewProps {
  items: CatalogItem[];
  onSaveItem: (
    item: Omit<CatalogItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onSoftDeleteItem: (itemId: string, deleted: boolean) => Promise<void>;
  onAddToQuotation: (item: CatalogItem) => void;
}

const EMPTY_FORM = {
  name: '',
  sku: '',
  category: 'Nitrile Gloves',
  unitPrice: 0,
  unit: 'Pair',
  weight: '',
  material: '',
  stockLevel: 100,
  reorderPoint: 30,
  description: '',
  imageDataUrl: '',
};

const SAMPLE_CSV = `Name, SKU, Category, UnitPrice, UnitType, Weight, Material, StockQty, ReorderPoint
"13G Micro-Foam Nitrile Palm Glove", WE-NIT-13G, Nitrile Gloves, 245, Pair, 62g/pair, "13G Seamless Nylon + NBR Foam Dip", 450, 100
"10G Heavy-Duty Knitted Cotton Glove", WE-KCG-10G, Cotton Gloves, 135, Pair, 75g/pair, "100% Bleached Cotton 7-Thread Knit", 800, 150`;

export const CatalogView: React.FC<CatalogViewProps> = ({
  items,
  onSaveItem,
  onSoftDeleteItem,
  onAddToQuotation,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'updated' | 'priceAsc' | 'priceDesc' | 'name' | 'stockAsc'>(
    'updated'
  );
  const [showArchived, setShowArchived] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState(EMPTY_FORM);
  const [skuManuallyEdited, setSkuManuallyEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvNotice, setCsvNotice] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    items.forEach((i) => {
      if (i.category) set.add(i.category);
    });
    return Array.from(set);
  }, [items]);

  const filtered = useMemo(() => {
    const list = items.filter((item) => {
      if (Boolean(item.deleted) !== showArchived) return false;
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (lowStockOnly && item.stockLevel > item.reorderPoint) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        (item.material || '').toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortBy === 'priceAsc') sorted.sort((a, b) => a.unitPrice - b.unitPrice);
    if (sortBy === 'priceDesc') sorted.sort((a, b) => b.unitPrice - a.unitPrice);
    if (sortBy === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
    if (sortBy === 'stockAsc') sorted.sort((a, b) => a.stockLevel - b.stockLevel);
    return sorted;
  }, [items, showArchived, categoryFilter, lowStockOnly, search, sortBy]);

  const mintUniqueSku = (category?: string) => {
    const skuCfg = loadSkuFormatConfig();
    return generateUniqueSku({
      config: skuCfg,
      existingSkus: items.map((i) => i.sku),
      category: category ?? EMPTY_FORM.category,
    });
  };

  const openCreateModal = () => {
    const skuCfg = loadSkuFormatConfig();
    const initialSku = skuCfg.autoGenerateOnCreate
      ? generateUniqueSku({
          config: skuCfg,
          existingSkus: items.map((i) => i.sku),
          category: EMPTY_FORM.category,
        })
      : '';
    setEditingId(undefined);
    setSkuManuallyEdited(false);
    setForm({ ...EMPTY_FORM, sku: initialSku });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: CatalogItem) => {
    setEditingId(item.id);
    setSkuManuallyEdited(true);
    setForm({
      name: item.name,
      sku: item.sku,
      category: item.category,
      unitPrice: item.unitPrice,
      unit: item.unit,
      weight: item.weight || '',
      material: item.material || '',
      stockLevel: item.stockLevel,
      reorderPoint: item.reorderPoint,
      description: item.description || '',
      imageDataUrl: item.imageDataUrl || '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    try {
      const result = await compressImageFileToBudget(file, {
        maxDataUrlBytes: 295 * 1024,
        maxDimension: 1000,
      });
      setForm((p) => ({ ...p, imageDataUrl: result.dataUrl }));
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to process image. Choose a PNG, JPG, or WebP file under 8 MB.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleAiEnrichSpecs = async () => {
    if (!form.name.trim()) {
      setFormError('Enter a product name first so AI can enrich technical specs.');
      return;
    }
    setEnriching(true);
    setFormError(null);
    try {
      const resp = await authFetch('/api/ai/catalog-enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          category: form.category.trim(),
          sku: form.sku.trim(),
        }),
      });
      const data = await readJsonResponse<{
        weight?: string;
        materialComposition?: string;
        metadataSummary?: string;
        suggestedUnit?: string;
        error?: string;
      }>(resp, 'AI spec enrichment failed.');
      if (data.error) {
        throw new Error(data.error);
      }
      setForm((p) => ({
        ...p,
        weight: data.weight || p.weight,
        material: data.materialComposition || p.material,
        description: data.metadataSummary || p.description,
        unit: data.suggestedUnit || p.unit,
      }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to enrich product specs.');
    } finally {
      setEnriching(false);
    }
  };

  const handleAdjustStock = async (item: CatalogItem, delta: number) => {
    const nextStock = Math.max(0, (item.stockLevel || 0) + delta);
    await onSaveItem(
      {
        name: item.name,
        sku: item.sku,
        category: item.category,
        unitPrice: item.unitPrice,
        unit: item.unit,
        weight: item.weight || '',
        material: item.material || '',
        stockLevel: nextStock,
        reorderPoint: item.reorderPoint,
        description: item.description || '',
        imageDataUrl: item.imageDataUrl || '',
        deleted: Boolean(item.deleted),
      },
      item.id
    );
  };

  const handleBatchCsvImport = async () => {
    const { rows, errors } = parseCatalogCsv(csvText);
    if (rows.length === 0) {
      setCsvNotice(errors[0] || 'No valid CSV rows detected. Include Name and SKU columns.');
      return;
    }
    setCsvImporting(true);
    setCsvNotice(null);
    let imported = 0;
    const skuCfg = loadSkuFormatConfig();
    const takenSkus = new Set<string>(items.map((i) => i.sku.trim().toUpperCase()).filter(Boolean));
    try {
      for (const row of rows) {
        const rawSku = (row.sku || '').trim();
        const resolvedSku =
          rawSku && !takenSkus.has(rawSku.toUpperCase())
            ? rawSku
            : generateUniqueSku({
                config: skuCfg,
                existingSkus: takenSkus,
                category: row.category,
              });
        takenSkus.add(resolvedSku.toUpperCase());
        await onSaveItem({
          name: row.name,
          sku: resolvedSku,
          category: row.category,
          unitPrice: row.unitPrice,
          unit: row.unit,
          weight: row.weight,
          material: row.material,
          stockLevel: row.stockLevel,
          reorderPoint: row.reorderPoint,
          description: '',
          imageDataUrl: '',
          deleted: false,
        });
        imported += 1;
      }
      setCsvNotice(
        `Imported ${imported} catalog item(s) with unique SKUs${errors.length ? ` (${errors.length} row(s) skipped)` : ''}.`
      );
      if (imported > 0) {
        setTimeout(() => {
          setCsvModalOpen(false);
          setCsvNotice(null);
        }, 1200);
      }
    } catch (err) {
      setCsvNotice(err instanceof Error ? err.message : 'Batch CSV import failed.');
    } finally {
      setCsvImporting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalSku = form.sku.trim() || mintUniqueSku(form.category);
    if (!form.name.trim()) {
      setFormError('Product name is required.');
      return;
    }
    if (hasDuplicateActiveSku(items, finalSku, editingId)) {
      setFormError(`An active catalog item with SKU "${finalSku}" already exists.`);
      return;
    }
    if (finalSku !== form.sku) {
      setForm((p) => ({ ...p, sku: finalSku }));
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveItem(
        {
          name: form.name.trim(),
          sku: form.sku.trim(),
          category: form.category.trim() || 'General',
          unitPrice: Math.max(0, Number(form.unitPrice) || 0),
          unit: form.unit.trim() || 'Pair',
          weight: form.weight.trim(),
          material: form.material.trim(),
          stockLevel: Math.max(0, Number(form.stockLevel) || 0),
          reorderPoint: Math.max(0, Number(form.reorderPoint) || 0),
          description: form.description.trim(),
          imageDataUrl: form.imageDataUrl,
          deleted: false,
        },
        editingId
      );
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save catalog item.');
    } finally {
      setSaving(false);
    }
  };

  const lowStockCount = useMemo(
    () => items.filter((i) => !i.deleted && i.stockLevel <= i.reorderPoint).length,
    [items]
  );

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-28 space-y-5">
      <div className="liquid-glass rounded-[28px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            Item Catalog Management
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            {items.filter((i) => !i.deleted).length} active SKUs · Base currency Sri Lankan Rupees
            (LKR) · Editing an item syncs directly to open quotations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setCsvNotice(null);
              setCsvModalOpen(true);
            }}
            className="liquid-btn-ghost px-3.5 py-2.5 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>Batch CSV Import</span>
          </button>
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="liquid-btn-ghost px-3.5 py-2.5 rounded-full text-xs font-medium cursor-pointer"
          >
            {showArchived ? 'View Active Catalog' : 'View Archived'}
          </button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={LIQUID_BUTTON_SPRING}
            onClick={openCreateModal}
            className="liquid-btn-primary px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Catalog Item</span>
          </motion.button>
        </div>
      </div>

      {/* Search, Category Filter, Low-Stock Filter & Sort */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU, material, or specs…"
            className="liquid-input w-full pl-10 pr-4 py-2.5 rounded-2xl text-sm"
          />
        </div>

        <LiquidSelect
          ariaLabel="Filter by category"
          size="sm"
          minMenuWidth={170}
          value={categoryFilter}
          onChange={setCategoryFilter}
          options={categories.map((cat) => ({ value: cat, label: cat }))}
        />

        <button
          type="button"
          onClick={() => setLowStockOnly((v) => !v)}
          className={`px-4 py-2 rounded-2xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
            lowStockOnly ? 'liquid-btn-primary' : 'liquid-btn-ghost'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Low Stock ({lowStockCount})</span>
        </button>

        <LiquidSelect
          ariaLabel="Sort catalog items"
          size="sm"
          minMenuWidth={195}
          value={sortBy}
          onChange={(val) => setSortBy(val as typeof sortBy)}
          options={[
            { value: 'updated', label: 'Sort: Recently Updated' },
            { value: 'name', label: 'Sort: Name (A–Z)' },
            { value: 'priceAsc', label: 'Sort: Price Low–High' },
            { value: 'priceDesc', label: 'Sort: Price High–Low' },
            { value: 'stockAsc', label: 'Sort: Stock Level' },
          ]}
        />
      </div>

      {/* Catalog Grid */}
      {filtered.length === 0 ? (
        <div className="liquid-glass rounded-[28px] py-16 px-6 text-center">
          <Package className="w-10 h-10 text-sky-600/60 mx-auto mb-3" />
          <p className="text-base font-display font-semibold text-slate-900 dark:text-white">
            {showArchived
              ? 'No archived items'
              : lowStockOnly
              ? 'No low-stock items detected'
              : 'Your catalog starts clean'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {showArchived
              ? 'Soft-deleted items appear here so you can restore them anytime.'
              : 'Add your industrial products, glove lines, SKUs, LKR unit prices, or import in bulk via CSV.'}
          </p>
          {!showArchived && !lowStockOnly && (
            <div className="mt-5 flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={openCreateModal}
                className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
              >
                Add Your First Product
              </button>
              <button
                type="button"
                onClick={() => setCsvModalOpen(true)}
                className="liquid-btn-ghost px-4 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
              >
                Batch CSV Import
              </button>
            </div>
          )}
        </div>
      ) : (
        <div data-ai-target="catalog-list" className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((item) => {
            const lowStock = item.stockLevel <= item.reorderPoint;
            return (
              <MagneticGlassCard
                key={item.id}
                testId="magnetic-catalog-card"
                className="rounded-[26px] p-5"
              >
                <div
                  data-catalog-id={item.id}
                  data-catalog-label={`${item.name} (${item.sku})`}
                  className="h-full flex flex-col justify-between gap-4"
                >
                <div>
                  <div className="flex items-start gap-3.5">
                    {item.imageDataUrl ? (
                      <img
                        src={item.imageDataUrl}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 rounded-2xl object-cover border border-slate-900/10 dark:border-sky-200/15 shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
                        <Package className="w-7 h-7 text-sky-700 dark:text-sky-300" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.category} · <span className="font-mono-num">{item.sku}</span>
                      </p>
                      <h2 className="mt-0.5 text-base font-display font-bold text-slate-900 dark:text-white truncate">
                        {item.name}
                      </h2>
                      <p className="mt-1 text-sm font-mono-num font-bold text-sky-700 dark:text-sky-300">
                        {formatMoney(item.unitPrice, 'LKR')}{' '}
                        <span className="text-xs font-normal text-slate-500">/ {item.unit}</span>
                      </p>
                    </div>
                  </div>

                  {(item.material || item.weight || item.description) && (
                    <div className="mt-3.5 pt-3 border-t border-slate-900/8 dark:border-sky-200/10 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                      {(item.material || item.weight) && (
                        <p>{[item.material, item.weight].filter(Boolean).join(' · ')}</p>
                      )}
                      {item.description && (
                        <p className="text-slate-500 dark:text-slate-400 line-clamp-2">
                          {item.description}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-1.5">
                      {!showArchived && (
                        <button
                          type="button"
                          onClick={() => void handleAdjustStock(item, -1)}
                          aria-label={`Decrease stock for ${item.name}`}
                          className="liquid-btn-ghost w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                      )}
                      <span className="text-slate-600 dark:text-slate-300 font-mono-num px-1">
                        {item.stockLevel} {item.unit}
                      </span>
                      {!showArchived && (
                        <button
                          type="button"
                          onClick={() => void handleAdjustStock(item, 1)}
                          aria-label={`Increase stock for ${item.name}`}
                          className="liquid-btn-ghost w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <span
                      className={`font-medium ${
                        lowStock
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {lowStock ? 'Reorder Soon' : 'In Stock'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-900/8 dark:border-sky-200/10">
                  {!showArchived ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onAddToQuotation(item)}
                        className="liquid-btn-primary flex-1 py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                        <span>Add to Quote</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        aria-label={`Edit ${item.name}`}
                        className="liquid-btn-ghost p-2 rounded-full cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onSoftDeleteItem(item.id, true)}
                        aria-label={`Archive ${item.name}`}
                        className="liquid-btn-ghost p-2 rounded-full text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onSoftDeleteItem(item.id, false)}
                      className="liquid-btn-ghost w-full py-2 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore to Active Catalog</span>
                    </button>
                  )}
                </div>
                </div>
              </MagneticGlassCard>
            );
          })}
        </div>
      )}

      {/* Create / Edit Item Modal */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            key="catalog-item-backdrop"
            variants={LIQUID_BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => {
              if (e.target === e.currentTarget && !saving) setModalOpen(false);
            }}
            className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? 'Edit Catalog Item' : 'Add Catalog Item'}
          >
            <motion.form
              variants={LIQUID_PANEL_VARIANTS}
              onSubmit={handleSubmit}
              className="liquid-glass-strong max-w-xl w-full rounded-[30px] p-6 max-h-[90vh] overflow-y-auto space-y-4"
            >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                {editingId ? 'Edit Catalog Item' : 'Add New Catalog Item'}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={enriching}
                  onClick={() => void handleAiEnrichSpecs()}
                  className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 text-sky-700 dark:text-sky-300 cursor-pointer disabled:opacity-60"
                >
                  {enriching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>AI Auto-Fill Specs</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close item form"
                  className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Product Name *
                </label>
                <input
                  required
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Heavy-Duty Nitrile Palm Coated Gloves"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    SKU * <span className="text-[10px] text-sky-600 dark:text-sky-400">(Auto-Unique)</span>
                  </label>
                  <button
                    type="button"
                    data-testid="catalog-regenerate-sku-btn"
                    onClick={() => {
                      setSkuManuallyEdited(false);
                      setForm((p) => ({ ...p, sku: mintUniqueSku(p.category) }));
                    }}
                    title="Generate a fresh unique SKU code"
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>New SKU</span>
                  </button>
                </div>
                <input
                  required
                  type="text"
                  data-testid="catalog-sku-input"
                  value={form.sku}
                  onChange={(e) => {
                    setSkuManuallyEdited(true);
                    setForm((p) => ({ ...p, sku: e.target.value }));
                  }}
                  placeholder="WINGS-PROD-A7K2-2612"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm font-mono-num"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Category
                </label>
                <input
                  type="text"
                  value={form.category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setForm((p) => {
                      const cfg = loadSkuFormatConfig();
                      const shouldRefresh =
                        !editingId && !skuManuallyEdited && /\[CAT\]/i.test(cfg.pattern);
                      return {
                        ...p,
                        category: nextCat,
                        sku: shouldRefresh ? mintUniqueSku(nextCat) : p.sku,
                      };
                    });
                  }}
                  placeholder="Nitrile Gloves / Knitted / Cotton / PPE"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Unit Price (LKR) *
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  step={1}
                  value={form.unitPrice}
                  onChange={(e) => setForm((p) => ({ ...p, unitPrice: Number(e.target.value) }))}
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm font-mono-num"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Default Unit
                </label>
                <input
                  type="text"
                  value={form.unit}
                  onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))}
                  placeholder="Pair / Box / Carton / Kg"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Material Composition
                </label>
                <input
                  type="text"
                  value={form.material}
                  onChange={(e) => setForm((p) => ({ ...p, material: e.target.value }))}
                  placeholder="100% Nitrile / 13G Nylon Liner"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Weight / Thickness
                </label>
                <input
                  type="text"
                  value={form.weight}
                  onChange={(e) => setForm((p) => ({ ...p, weight: e.target.value }))}
                  placeholder="65g/pair · 6 mil"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Current Stock
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.stockLevel}
                  onChange={(e) => setForm((p) => ({ ...p, stockLevel: Number(e.target.value) }))}
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm font-mono-num"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Reorder Alert Threshold
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.reorderPoint}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, reorderPoint: Number(e.target.value) }))
                  }
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm font-mono-num"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Technical Metadata &amp; Compliance Notes
                </label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="EN388 cut level, chemical resistance, carton packing details…"
                  className="liquid-input w-full px-3.5 py-2 rounded-[24px] text-xs"
                />
              </div>

              <div className="sm:col-span-2">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Product Image
                </span>
                <div className="flex items-center gap-3">
                  <label className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-medium flex items-center gap-2 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Product Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </label>
                  {form.imageDataUrl && (
                    <div className="flex items-center gap-2">
                      <img
                        src={form.imageDataUrl}
                        alt="Preview"
                        className="w-10 h-10 rounded-[22px] object-cover border border-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, imageDataUrl: '' }))}
                        className="text-xs text-red-600 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {formError && <p className="text-xs text-red-600 dark:text-red-300">{formError}</p>}

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving…' : editingId ? 'Save Changes' : 'Add Item to Account'}
              </button>
            </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Batch CSV Import Modal */}
      <AnimatePresence>
        {csvModalOpen && (
          <motion.div
            key="catalog-csv-backdrop"
            variants={LIQUID_BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => {
              if (e.target === e.currentTarget && !csvImporting) setCsvModalOpen(false);
            }}
            className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Batch CSV Catalog Import"
          >
            <motion.div
              variants={LIQUID_PANEL_VARIANTS}
              className="liquid-glass-strong max-w-2xl w-full rounded-[30px] p-6 space-y-4"
            >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                  Batch CSV Catalog Import
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Columns: Name, SKU, Category, UnitPrice, UnitType, Weight, Material, StockQty,
                  ReorderPoint
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                aria-label="Close CSV import dialog"
                className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={8}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="liquid-input w-full p-3.5 rounded-2xl text-xs font-mono-num"
            />

            {csvNotice && (
              <p className="text-xs font-medium text-sky-700 dark:text-sky-300">{csvNotice}</p>
            )}

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={csvImporting}
                onClick={() => void handleBatchCsvImport()}
                className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {csvImporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                )}
                <span>{csvImporting ? 'Importing…' : 'Import CSV Items'}</span>
              </button>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
