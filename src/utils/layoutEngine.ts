import type {
  A4SectionId,
  ElementTransform,
  PresetLayoutConfig,
  QrPortalSectionId,
} from '../types';

export const DEFAULT_A4_SECTION_ORDER: A4SectionId[] = [
  'header',
  'client',
  'specs',
  'items',
  'totals',
  'bank',
  'signature',
  'footer',
];

export const A4_SECTION_META: Record<
  A4SectionId,
  { label: string; description: string }
> = {
  header: {
    label: 'Company Header & Quote Meta',
    description: 'Logo, business details, quote number & dates',
  },
  client: {
    label: 'Client & Recipient Details',
    description: 'Prepared For block, contact, phone, VAT & address',
  },
  specs: {
    label: 'Commercial Specs & Custom Fields',
    description: 'PO #, lead time, warranty, Incoterms, packing & custom rows',
  },
  items: {
    label: 'Line Items Table',
    description: 'Products, SKUs, thumbnails, quantities, discounts & totals',
  },
  totals: {
    label: 'Payment Terms, Notes & Totals',
    description: 'Subtotal, VAT, freight, net total, amount in words & sales rep',
  },
  bank: {
    label: 'Bank & Wire Transfer Details',
    description: 'Bank name, branch, account number & SWIFT code',
  },
  signature: {
    label: 'Authorized Signature & Seal',
    description: 'Digital signature canvas/upload & official company stamp',
  },
  footer: {
    label: 'Legal Disclaimer & QR Footer',
    description: 'Footer terms, validity notice & embedded verification QR',
  },
};

export const DEFAULT_QR_SECTION_ORDER: QrPortalSectionId[] = [
  'announcement',
  'kpis',
  'simulator',
  'approval',
  'document',
  'contact',
];

export const QR_SECTION_META: Record<
  QrPortalSectionId,
  { label: string; description: string }
> = {
  announcement: {
    label: 'Announcement Banner',
    description: 'Top frosted broadcast message strip',
  },
  kpis: {
    label: '4-Card Summary KPI Strip',
    description: 'Order volume, net total, dispatch & validity countdown',
  },
  simulator: {
    label: 'Volume & Currency Simulator',
    description: 'Live order multiplier pills & currency switcher',
  },
  approval: {
    label: 'Client Approval & Revision Bar',
    description: 'One-click approve, request revision & WhatsApp buttons',
  },
  document: {
    label: 'Official A4 Quotation & AI Concierge',
    description: 'Verified read-only A4 sheet and AI Q&A sidebar',
  },
  contact: {
    label: 'Direct Contact & Verification Footer',
    description: 'Sales phone, email, WhatsApp & support note',
  },
};

export const DEFAULT_SECTION_LABELS: Required<
  NonNullable<PresetLayoutConfig['sectionLabels']>
> = {
  preparedFor: 'Prepared For',
  clientContact: 'Client Contact & Tax',
  paymentTerms: 'Payment Terms',
  bankDetails: 'Bank & Wire Transfer Details',
  amountInWords: 'Amount in Words',
  salesRep: 'Sales Representative',
  authorizedSignature: 'Authorized Signature',
  subtotal: 'Subtotal',
  netTotal: 'Net Total',
  notes: 'Special Notes',
};

/**
 * Ensures any persisted section order array contains every valid section exactly once,
 * preserving user ordering while safely appending newly introduced sections.
 */
export function normalizeSectionOrder<T extends string>(
  order: readonly T[] | undefined | null,
  defaults: readonly T[]
): T[] {
  if (!Array.isArray(order) || order.length === 0) {
    return [...defaults];
  }
  const validSet = new Set<T>(defaults);
  const seen = new Set<T>();
  const result: T[] = [];
  for (const id of order) {
    if (validSet.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of defaults) {
    if (!seen.has(id)) {
      result.push(id);
    }
  }
  return result;
}

/**
 * Pure immutable drag-and-drop array reorder: moves `sourceId` to the position of `targetId`.
 */
export function reorderSectionList<T extends string>(
  list: readonly T[],
  sourceId: T,
  targetId: T
): T[] {
  if (sourceId === targetId) return [...list];
  const fromIdx = list.indexOf(sourceId);
  const toIdx = list.indexOf(targetId);
  if (fromIdx === -1 || toIdx === -1) return [...list];
  const next = [...list];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

/**
 * Pure step move (for keyboard & accessibility Up/Down buttons).
 */
export function moveSectionByDelta<T extends string>(
  list: readonly T[],
  id: T,
  delta: -1 | 1
): T[] {
  const idx = list.indexOf(id);
  if (idx === -1) return [...list];
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= list.length) return [...list];
  const next = [...list];
  const [moved] = next.splice(idx, 1);
  next.splice(nextIdx, 0, moved);
  return next;
}

export type SnapGridSize = 8 | 16 | 24;
export type BuilderGridRatio = 'balanced' | 'split' | 'canvas-wide' | 'stacked';

export const BUILDER_GRID_RATIO_META: Record<
  BuilderGridRatio,
  { label: string; editorSpan: string; previewSpan: string }
> = {
  balanced: {
    label: '5 : 7',
    editorSpan: 'lg:col-span-5',
    previewSpan: 'lg:col-span-7',
  },
  split: {
    label: '6 : 6',
    editorSpan: 'lg:col-span-6',
    previewSpan: 'lg:col-span-6',
  },
  'canvas-wide': {
    label: '4 : 8',
    editorSpan: 'lg:col-span-4',
    previewSpan: 'lg:col-span-8',
  },
  stacked: {
    label: 'Stacked',
    editorSpan: 'lg:col-span-12',
    previewSpan: 'lg:col-span-12',
  },
};

/**
 * Pure helper snapping any coordinate cleanly to the nearest `gridSize` increment.
 */
export function snapValueToGrid(value: number, gridSize: number): number {
  if (!Number.isFinite(gridSize) || gridSize <= 1) return Math.round(value);
  return Math.round(value / gridSize) * gridSize;
}

/**
 * Snaps a dnd-kit Transform object onto exact `gridSize` pixel increments.
 */
export function snapTransformToGrid<T extends { x: number; y: number }>(
  transform: T,
  gridSize: number,
  enabled = true
): T {
  if (!enabled || !Number.isFinite(gridSize) || gridSize <= 1) {
    return transform;
  }
  return {
    ...transform,
    x: snapValueToGrid(transform.x, gridSize),
    y: snapValueToGrid(transform.y, gridSize),
  };
}

/**
 * Factory producing a `@dnd-kit/core` Modifier that snaps dragged widgets/panels to an alignment grid.
 */
export function createSnapToGridModifier(gridSize: number, enabled = true) {
  return ({ transform }: { transform: { x: number; y: number; scaleX: number; scaleY: number } }) =>
    snapTransformToGrid(transform, gridSize, enabled);
}

/**
 * Converts pointer pixel delta on a scaled A4 preview into a clamped ElementTransform,
 * with magnetic snap-to-zero center guide and optional Snap-to-Grid alignment.
 */
export function applyCanvasDragDelta(
  origin: ElementTransform,
  deltaClientX: number,
  deltaClientY: number,
  previewScale: number,
  bounds: {
    minX?: number;
    maxX?: number;
    minY?: number;
    maxY?: number;
    snapThreshold?: number;
    gridSize?: number;
  } = {}
): { transform: ElementTransform; snappedX: boolean; snappedY: boolean } {
  const safeScale = Number.isFinite(previewScale) && previewScale > 0.1 ? previewScale : 1;
  const minX = bounds.minX ?? -320;
  const maxX = bounds.maxX ?? 320;
  const minY = bounds.minY ?? -360;
  const maxY = bounds.maxY ?? 360;
  const snapThreshold = bounds.snapThreshold ?? 6;
  const gridSize = bounds.gridSize ?? 0;

  let nextX = Math.round(origin.x + deltaClientX / safeScale);
  let nextY = Math.round(origin.y + deltaClientY / safeScale);

  if (gridSize > 1) {
    nextX = snapValueToGrid(nextX, gridSize);
    nextY = snapValueToGrid(nextY, gridSize);
  }

  let snappedX = false;
  let snappedY = false;
  if (Math.abs(nextX) <= snapThreshold) {
    nextX = 0;
    snappedX = true;
  }
  if (Math.abs(nextY) <= snapThreshold) {
    nextY = 0;
    snappedY = true;
  }

  nextX = Math.max(minX, Math.min(maxX, nextX));
  nextY = Math.max(minY, Math.min(maxY, nextY));

  return {
    transform: {
      ...origin,
      x: nextX,
      y: nextY,
    },
    snappedX,
    snappedY,
  };
}

/**
 * Clamps interactive resize drag delta into a clean visual scale factor.
 */
export function applyCanvasScaleDelta(
  origin: ElementTransform,
  deltaClientX: number,
  previewScale: number,
  minScale = 0.4,
  maxScale = 2.4
): ElementTransform {
  const safeScale = Number.isFinite(previewScale) && previewScale > 0.1 ? previewScale : 1;
  const deltaScale = deltaClientX / (160 * safeScale);
  const nextScale = Number(
    Math.max(minScale, Math.min(maxScale, origin.scale + deltaScale)).toFixed(2)
  );
  return {
    ...origin,
    scale: nextScale,
  };
}
