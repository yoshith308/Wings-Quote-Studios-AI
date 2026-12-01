import type { CurrencyCode, QuotationLineItem, QuotationPayload } from '../types';

export const CURRENCY_META: Record<CurrencyCode, { symbol: string; label: string; decimals: number }> = {
  LKR: { symbol: 'Rs.', label: 'Sri Lankan Rupee (LKR)', decimals: 2 },
  USD: { symbol: '$', label: 'US Dollar (USD)', decimals: 2 },
  EUR: { symbol: '€', label: 'Euro (EUR)', decimals: 2 },
  GBP: { symbol: '£', label: 'British Pound (GBP)', decimals: 2 },
  AED: { symbol: 'AED ', label: 'UAE Dirham (AED)', decimals: 2 },
  INR: { symbol: '₹', label: 'Indian Rupee (INR)', decimals: 2 },
  SGD: { symbol: 'S$', label: 'Singapore Dollar (SGD)', decimals: 2 },
  AUD: { symbol: 'A$', label: 'Australian Dollar (AUD)', decimals: 2 },
  JPY: { symbol: '¥', label: 'Japanese Yen (JPY)', decimals: 0 },
};

export const UNIT_CONVERSIONS: { unit: string; multiplier: number }[] = [
  { unit: 'Pair', multiplier: 1 },
  { unit: 'Unit', multiplier: 1 },
  { unit: 'Dozen (12)', multiplier: 12 },
  { unit: 'Box (50)', multiplier: 50 },
  { unit: 'Box (100)', multiplier: 100 },
  { unit: 'Carton (500)', multiplier: 500 },
  { unit: 'Pallet (2000)', multiplier: 2000 },
];

export interface QuotationTotals {
  grossSubtotalLkr: number;
  lineDiscountTotalLkr: number;
  subtotalAfterLineDiscountsLkr: number;
  globalDiscountAmountLkr: number;
  taxableAmountLkr: number;
  taxAmountLkr: number;
  freightChargeLkr: number;
  grandTotalLkr: number;
  // Converted to active currency
  subtotalDisplay: number;
  lineDiscountDisplay: number;
  globalDiscountDisplay: number;
  taxAmountDisplay: number;
  freightDisplay: number;
  grandTotalDisplay: number;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function calculateLineItemLkr(item: QuotationLineItem): {
  grossLkr: number;
  discountLkr: number;
  netLkr: number;
} {
  const qty = Math.max(0, Number.isFinite(item.quantity) ? item.quantity : 0);
  const mult = Math.max(1, Number.isFinite(item.unitMultiplier) ? item.unitMultiplier : 1);
  const unitPrice = Math.max(0, Number.isFinite(item.unitPriceLkr) ? item.unitPriceLkr : 0);
  const discountPct = clamp(item.discountPercent ?? 0, 0, 100);

  const grossLkr = qty * mult * unitPrice;
  const discountLkr = grossLkr * (discountPct / 100);
  const netLkr = grossLkr - discountLkr;
  return { grossLkr, discountLkr, netLkr };
}

export function calculateQuotationTotals(
  payload: Pick<
    QuotationPayload,
    'lineItems' | 'taxRatePercent' | 'vatEnabled' | 'freightChargeLkr' | 'globalDiscountPercent'
  >,
  exchangeRate: number = 1
): QuotationTotals {
  const safeRate = Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : 1;

  let grossSubtotalLkr = 0;
  let lineDiscountTotalLkr = 0;

  for (const item of payload.lineItems) {
    const line = calculateLineItemLkr(item);
    grossSubtotalLkr += line.grossLkr;
    lineDiscountTotalLkr += line.discountLkr;
  }

  const subtotalAfterLineDiscountsLkr = Math.max(0, grossSubtotalLkr - lineDiscountTotalLkr);
  const globalDiscountPct = clamp(payload.globalDiscountPercent ?? 0, 0, 100);
  const globalDiscountAmountLkr = subtotalAfterLineDiscountsLkr * (globalDiscountPct / 100);
  const taxableAmountLkr = Math.max(0, subtotalAfterLineDiscountsLkr - globalDiscountAmountLkr);
  const taxPct = payload.vatEnabled ? clamp(payload.taxRatePercent ?? 0, 0, 100) : 0;
  const taxAmountLkr = taxableAmountLkr * (taxPct / 100);
  const freightChargeLkr = Math.max(
    0,
    Number.isFinite(payload.freightChargeLkr) ? payload.freightChargeLkr : 0
  );
  const grandTotalLkr = taxableAmountLkr + taxAmountLkr + freightChargeLkr;

  return {
    grossSubtotalLkr,
    lineDiscountTotalLkr,
    subtotalAfterLineDiscountsLkr,
    globalDiscountAmountLkr,
    taxableAmountLkr,
    taxAmountLkr,
    freightChargeLkr,
    grandTotalLkr,
    subtotalDisplay: subtotalAfterLineDiscountsLkr * safeRate,
    lineDiscountDisplay: lineDiscountTotalLkr * safeRate,
    globalDiscountDisplay: globalDiscountAmountLkr * safeRate,
    taxAmountDisplay: taxAmountLkr * safeRate,
    freightDisplay: freightChargeLkr * safeRate,
    grandTotalDisplay: grandTotalLkr * safeRate,
  };
}

export function formatMoney(amount: number, currency: CurrencyCode = 'LKR'): string {
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.LKR;
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${meta.symbol} ${safe.toLocaleString('en-US', {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  })}`;
}

export function generateQuoteNumber(existingCount: number): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const seq = String(existingCount + 1).padStart(4, '0');
  return `WE-Q-${yy}${mm}-${seq}`;
}

export function createSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
