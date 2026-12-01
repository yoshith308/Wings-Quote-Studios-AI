import type { CatalogItem, Customer, Quotation } from '../types';

export type FollowUpUrgency = 'high' | 'medium' | 'low';

export interface CrmFollowUpSignal {
  quotationId: string;
  quoteNumber: string;
  customerId?: string;
  customerName: string;
  customerEmail: string;
  contactPerson: string;
  status: 'Draft' | 'Sent';
  ageDays: number;
  grandTotalLkr: number;
  conversionProbability: number;
  urgency: FollowUpUrgency;
  recommendedAction: string;
}

export function computeCrmFollowUpRadar(
  customers: Customer[],
  quotations: Quotation[],
  nowMs: number = Date.now()
): CrmFollowUpSignal[] {
  const customerById = new Map<string, Customer>();
  customers.forEach((c) => customerById.set(c.id, c));

  const signals: CrmFollowUpSignal[] = [];

  for (const q of quotations) {
    if (q.status !== 'Draft' && q.status !== 'Sent') continue;

    const linkedCustomer = q.customerId ? customerById.get(q.customerId) : undefined;
    const refIso = q.updatedAt || q.createdAt || q.payload.issueDate;
    const refMs = Date.parse(refIso);
    const ageDays = Number.isFinite(refMs)
      ? Math.max(0, Math.floor((nowMs - refMs) / (1000 * 60 * 60 * 24)))
      : 0;

    const baseProb = q.status === 'Sent' ? 68 : 48;
    const decay = Math.min(38, ageDays * 3);
    const valueBoost = q.grandTotalLkr >= 500000 ? 8 : q.grandTotalLkr >= 100000 ? 4 : 0;
    const conversionProbability = Math.max(15, Math.min(92, baseProb - decay + valueBoost));

    let urgency: FollowUpUrgency = 'low';
    let recommendedAction = 'Confirm technical specifications and share sample pack.';

    if (ageDays >= 7 || (q.status === 'Sent' && ageDays >= 5)) {
      urgency = 'high';
      recommendedAction =
        q.status === 'Sent'
          ? 'Send executive follow-up before validity expires and offer 2–3% volume incentive.'
          : 'Finalize and dispatch pending draft quotation immediately.';
    } else if (ageDays >= 3 || q.grandTotalLkr >= 250000) {
      urgency = 'medium';
      recommendedAction =
        q.status === 'Sent'
          ? 'Check in on procurement review timeline and delivery lead-time preference.'
          : 'Review line-item pricing and send live QR quotation link to buyer.';
    }

    signals.push({
      quotationId: q.id,
      quoteNumber: q.quoteNumber,
      customerId: q.customerId,
      customerName:
        linkedCustomer?.businessName || q.payload.customerName || 'Unnamed Client',
      customerEmail: linkedCustomer?.email || q.payload.customerEmail || '',
      contactPerson:
        linkedCustomer?.contactPerson || q.payload.customerContact || 'Procurement Team',
      status: q.status,
      ageDays,
      grandTotalLkr: q.grandTotalLkr || 0,
      conversionProbability,
      urgency,
      recommendedAction,
    });
  }

  const weight: Record<FollowUpUrgency, number> = { high: 3, medium: 2, low: 1 };
  return signals.sort((a, b) => {
    if (weight[b.urgency] !== weight[a.urgency]) return weight[b.urgency] - weight[a.urgency];
    return b.grandTotalLkr - a.grandTotalLkr;
  });
}

export interface CsvCatalogRow {
  name: string;
  sku: string;
  category: string;
  unitPrice: number;
  unit: string;
  weight: string;
  material: string;
  stockLevel: number;
  reorderPoint: number;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseCatalogCsv(rawCsv: string): {
  rows: CsvCatalogRow[];
  errors: string[];
} {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rows: CsvCatalogRow[] = [];
  const errors: string[] = [];

  lines.forEach((line, idx) => {
    const cols = splitCsvLine(line);
    // Skip header row automatically
    if (
      idx === 0 &&
      cols[0]?.toLowerCase() === 'name' &&
      cols[1]?.toLowerCase().includes('sku')
    ) {
      return;
    }

    const [
      name = '',
      sku = '',
      category = 'Industrial Gloves',
      priceStr = '0',
      unit = 'Pair',
      weight = '',
      material = '',
      stockStr = '100',
      reorderStr = '25',
    ] = cols;

    if (!name || !sku) {
      errors.push(`Row ${idx + 1}: Product Name and SKU are required.`);
      return;
    }

    const unitPrice = Number(priceStr.replace(/[^0-9.-]/g, ''));
    const stockLevel = Number(stockStr.replace(/[^0-9.-]/g, ''));
    const reorderPoint = Number(reorderStr.replace(/[^0-9.-]/g, ''));

    rows.push({
      name: name.slice(0, 120),
      sku: sku.slice(0, 48),
      category: (category || 'Industrial Gloves').slice(0, 60),
      unitPrice: Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0,
      unit: (unit || 'Pair').slice(0, 24),
      weight: weight.slice(0, 48),
      material: material.slice(0, 140),
      stockLevel: Number.isFinite(stockLevel) && stockLevel >= 0 ? Math.round(stockLevel) : 100,
      reorderPoint:
        Number.isFinite(reorderPoint) && reorderPoint >= 0 ? Math.round(reorderPoint) : 25,
    });
  });

  return { rows, errors };
}

export function hasDuplicateActiveSku(
  items: CatalogItem[],
  sku: string,
  ignoreId?: string
): boolean {
  const normalized = sku.trim().toLowerCase();
  if (!normalized) return false;
  return items.some(
    (item) =>
      !item.deleted &&
      item.id !== ignoreId &&
      item.sku.trim().toLowerCase() === normalized
  );
}
