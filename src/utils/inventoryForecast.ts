import type { CatalogItem, Quotation } from '../types';

export type StockSeverity = 'Critical' | 'High' | 'Medium' | 'Low';

export interface DeterministicStockWarning {
  itemId: string;
  itemName: string;
  sku: string;
  material: string;
  currentStock: number;
  reorderPoint: number;
  quotedDemand: number;
  daysUntilStockout: number;
  recommendedOrderQty: number;
  severity: StockSeverity;
  warningReason: string;
}

export interface RawMaterialRequirement {
  materialName: string;
  category: string;
  estimatedQuantity: number;
  unit: string;
  targetOrderBy: string;
  linkedProducts: string[];
  rationale: string;
}

export interface InventoryForecastResult {
  summary: string;
  stockOutWarnings: {
    itemName: string;
    sku?: string;
    currentStock?: number;
    quotedDemand?: number;
    severity: StockSeverity;
    daysUntilStockout: number;
    recommendedOrderQty: number;
    warningReason: string;
  }[];
  rawMaterialRequirements: RawMaterialRequirement[];
  procurementRecommendations: string[];
}

export function computeHistoricalDemandMap(quotations: Quotation[]): Map<string, number> {
  const demand = new Map<string, number>();
  for (const q of quotations) {
    if (q.status === 'Declined') continue;
    for (const li of q.payload.lineItems || []) {
      const units = Math.max(0, (li.quantity || 0) * (li.unitMultiplier || 1));
      if (units <= 0) continue;
      const keys = [li.catalogItemId, li.sku?.trim().toLowerCase(), li.name?.trim().toLowerCase()].filter(
        Boolean
      ) as string[];
      for (const k of keys) {
        demand.set(k, (demand.get(k) || 0) + units);
      }
    }
  }
  return demand;
}

export function computeStockOutWarnings(
  items: CatalogItem[],
  quotations: Quotation[]
): DeterministicStockWarning[] {
  const activeItems = items.filter((i) => !i.deleted);
  if (activeItems.length === 0) return [];

  const demandMap = computeHistoricalDemandMap(quotations);

  // Estimate observation window in days from quotation dates (minimum 14 days to avoid spikes)
  let spanDays = 30;
  const timestamps = quotations
    .map((q) => Date.parse(q.payload.issueDate || q.createdAt))
    .filter((t) => Number.isFinite(t));
  if (timestamps.length >= 2) {
    const diffDays = Math.round((Math.max(...timestamps) - Math.min(...timestamps)) / 86_400_000);
    spanDays = Math.max(14, Math.min(90, diffDays || 30));
  }

  const warnings: DeterministicStockWarning[] = [];

  for (const item of activeItems) {
    const quotedDemand =
      demandMap.get(item.id) ??
      demandMap.get(item.sku.trim().toLowerCase()) ??
      demandMap.get(item.name.trim().toLowerCase()) ??
      0;

    const currentStock = Math.max(0, Number(item.stockLevel) || 0);
    const reorderPoint = Math.max(0, Number(item.reorderPoint) || 0);
    const dailyBurn = quotedDemand > 0 ? quotedDemand / spanDays : Math.max(1, reorderPoint / 21);
    const daysUntilStockout =
      currentStock === 0 ? 0 : Math.max(1, Math.round(currentStock / Math.max(0.25, dailyBurn)));

    const isBelowReorder = currentStock <= reorderPoint;
    const isDemandExceedingStock = quotedDemand > currentStock;
    const isTightRunway = daysUntilStockout <= 21;

    if (!isBelowReorder && !isDemandExceedingStock && !isTightRunway) continue;

    let severity: StockSeverity = 'Medium';
    if (currentStock === 0 || daysUntilStockout <= 5 || quotedDemand > currentStock * 1.5) {
      severity = 'Critical';
    } else if (isBelowReorder || daysUntilStockout <= 12) {
      severity = 'High';
    } else if (daysUntilStockout <= 21) {
      severity = 'Medium';
    } else {
      severity = 'Low';
    }

    const targetBuffer = Math.max(reorderPoint * 2, Math.ceil(quotedDemand * 1.25), 50);
    const recommendedOrderQty = Math.max(10, Math.ceil((targetBuffer - currentStock) / 10) * 10);

    const reasons: string[] = [];
    if (currentStock === 0) {
      reasons.push('Out of stock');
    } else if (isBelowReorder) {
      reasons.push(`Stock (${currentStock}) is at or below reorder threshold (${reorderPoint})`);
    }
    if (quotedDemand > 0) {
      reasons.push(`Quoted demand of ${quotedDemand} ${item.unit}s across recent quotes`);
    }

    warnings.push({
      itemId: item.id,
      itemName: item.name,
      sku: item.sku,
      material: item.material || item.category || 'Industrial PPE Blend',
      currentStock,
      reorderPoint,
      quotedDemand,
      daysUntilStockout,
      recommendedOrderQty,
      severity,
      warningReason: reasons.join('. ') || 'Approaching safety stock threshold.',
    });
  }

  const order: Record<StockSeverity, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
  return warnings.sort(
    (a, b) => order[a.severity] - order[b.severity] || a.daysUntilStockout - b.daysUntilStockout
  );
}
