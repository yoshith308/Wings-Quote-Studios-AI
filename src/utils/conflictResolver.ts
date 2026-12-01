import type { ConflictStrategy, EmailTemplate, Quotation } from '../types';

export interface TimestampedRecord {
  id: string;
  updatedAt: string;
}

/**
 * Pure domain conflict resolution between a local offline record and a cloud record.
 * - local-wins: prefers local mutation
 * - cloud-wins: prefers cloud server state
 * - smart-merge: merges non-empty fields favoring the fresher timestamp
 */
export function resolveRecordConflict<T extends TimestampedRecord>(
  local: T,
  cloud: T,
  strategy: ConflictStrategy
): T {
  if (strategy === 'local-wins') return { ...local };
  if (strategy === 'cloud-wins') return { ...cloud };

  const localTs = new Date(local.updatedAt || 0).getTime();
  const cloudTs = new Date(cloud.updatedAt || 0).getTime();
  const primary = localTs >= cloudTs ? local : cloud;
  const secondary = localTs >= cloudTs ? cloud : local;

  const merged = { ...secondary, ...primary } as Record<string, unknown>;
  for (const key of Object.keys(secondary)) {
    const pVal = merged[key];
    const sVal = (secondary as Record<string, unknown>)[key];
    if ((pVal === '' || pVal === undefined || pVal === null) && sVal !== '' && sVal !== undefined && sVal !== null) {
      merged[key] = sVal;
    }
  }
  return merged as T;
}

/**
 * Smart quotation conflict resolution that merges line items by ID/SKU so offline
 * additions are never silently discarded during cloud sync.
 */
export function resolveQuotationConflict(
  local: Quotation,
  cloud: Quotation,
  strategy: ConflictStrategy
): Quotation {
  if (strategy === 'local-wins') return { ...local };
  if (strategy === 'cloud-wins') return { ...cloud };

  const base = resolveRecordConflict(local, cloud, 'smart-merge');
  const localLines = local.payload.lineItems || [];
  const cloudLines = cloud.payload.lineItems || [];
  const localNewer = new Date(local.updatedAt || 0).getTime() >= new Date(cloud.updatedAt || 0).getTime();

  const mergedMap = new Map<string, Quotation['payload']['lineItems'][number]>();
  const firstPass = localNewer ? cloudLines : localLines;
  const secondPass = localNewer ? localLines : cloudLines;

  for (const line of firstPass) {
    mergedMap.set(line.id || line.sku, line);
  }
  for (const line of secondPass) {
    mergedMap.set(line.id || line.sku, line);
  }

  return {
    ...base,
    payload: {
      ...(localNewer ? cloud.payload : local.payload),
      ...(localNewer ? local.payload : cloud.payload),
      lineItems: Array.from(mergedMap.values()),
    },
  };
}

export interface EmailTemplateVariables {
  customerName: string;
  contactPerson: string;
  quoteNumber: string;
  grandTotal: string;
  validUntil: string;
  companyName: string;
  publicQuoteUrl: string;
  senderName: string;
  senderPosition: string;
}

/**
 * Renders an EmailTemplate with dynamic {{token}} placeholders and respects
 * the includeQuoteNumber toggle.
 */
export function renderEmailTemplate(
  template: Pick<EmailTemplate, 'subject' | 'body' | 'includeQuoteNumber'>,
  vars: EmailTemplateVariables,
  overrideIncludeQuoteNumber?: boolean
): { subject: string; body: string } {
  const showQuoteNum =
    overrideIncludeQuoteNumber !== undefined
      ? overrideIncludeQuoteNumber
      : template.includeQuoteNumber;

  const map: Record<string, string> = {
    customerName: vars.customerName || 'Valued Client',
    contactPerson: vars.contactPerson || vars.customerName || 'Valued Client',
    quoteNumber: showQuoteNum ? vars.quoteNumber : '',
    grandTotal: vars.grandTotal,
    validUntil: vars.validUntil,
    companyName: vars.companyName || 'Wings Enterprises',
    publicQuoteUrl: vars.publicQuoteUrl || 'Available upon request',
    senderName: vars.senderName || 'Sales Team',
    senderPosition: vars.senderPosition || 'Authorized Signatory',
  };

  const replaceTokens = (raw: string): string => {
    let out = raw.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) => map[key] ?? '');
    if (!showQuoteNum) {
      out = out
        .replace(/\s*#\s*(?=\b|[-–|.,:\n]|$)/g, ' ')
        .replace(/Quotation\s+from/gi, 'Quotation from')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
    }
    return out;
  };

  return {
    subject: replaceTokens(template.subject),
    body: replaceTokens(template.body),
  };
}
