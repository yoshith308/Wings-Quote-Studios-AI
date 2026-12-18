/**
 * Pure Functional State Reducer for Autonomous Virtual Cursor Actions.
 * Designed to execute inside `setActiveQuotation((prev) => ...)` so chained
 * multi-step cursor sequences (e.g. switch_workspace_mode -> select_crm ->
 * set_note_salutation -> set_note_subject -> set_note_body -> add_item)
 * NEVER overwrite each other with stale React state.
 */

import type {
  CatalogItem,
  CursorAction,
  Customer,
  DocumentMode,
  PresetLayoutConfig,
  Quotation,
  QuotationLineItem,
  TemplatePreset,
} from '../types.ts';
import { calculateQuotationTotals } from './calculations.ts';

export interface CursorActionReducerContext {
  customers: Customer[];
  items: CatalogItem[];
  presets: TemplatePreset[];
  actorName?: string;
  nowIso?: string;
  createFreshModeDoc?: (mode: DocumentMode) => Quotation;
}

export interface CursorActionReducerResult {
  nextQuotation: Quotation;
  changed: boolean;
  summary: string;
  matchedCustomer?: Customer;
  matchedItem?: CatalogItem;
}

function makeAuditId(nowIso: string): string {
  return `aud_${Date.parse(nowIso) || Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function makeLineId(): string {
  return `ln_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function appendAudit(
  prev: Quotation['payload']['auditLog'] | undefined,
  nowIso: string,
  actor: string,
  action: string,
  detail: string
) {
  return [
    {
      id: makeAuditId(nowIso),
      timestamp: nowIso,
      actor,
      action,
      detail,
    },
    ...(prev || []),
  ].slice(0, 60);
}

function matchCustomer(customers: Customer[], query?: string): Customer | undefined {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return undefined;
  return (
    customers.find((c) => c.id.toLowerCase() === q) ||
    customers.find((c) => c.businessName.toLowerCase() === q) ||
    customers.find((c) => c.businessName.toLowerCase().includes(q)) ||
    customers.find((c) => (c.contactPerson || '').toLowerCase().includes(q))
  );
}

function matchCatalogItem(items: CatalogItem[], query?: string): CatalogItem | undefined {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return undefined;
  const active = items.filter((i) => !i.deleted);
  return (
    active.find((i) => i.id.toLowerCase() === q) ||
    active.find((i) => i.sku.toLowerCase() === q) ||
    active.find((i) => i.name.toLowerCase() === q) ||
    active.find(
      (i) => i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q)
    )
  );
}

function resolveModeTitle(mode: DocumentMode, prevTitle?: string): string {
  if (mode === 'invoice') return 'COMMERCIAL INVOICE';
  if (mode === 'note') return 'OFFICIAL NOTE';
  if (prevTitle && !/invoice|note|notice/i.test(prevTitle)) return prevTitle;
  return 'QUOTATION';
}

function applyWorkspaceModeNonDestructive(
  prev: Quotation,
  nextMode: DocumentMode,
  nowIso: string,
  actor: string
): Quotation {
  const prevMode = prev.payload.documentMode || 'quotation';
  const prevOverrides = prev.payload.presetOverrides || {};
  const nextOverrides: Partial<PresetLayoutConfig> = {
    ...prevOverrides,
    documentMode: nextMode,
  };

  let nextVatEnabled = prev.payload.vatEnabled;
  if (nextMode === 'note') {
    nextVatEnabled = false;
    nextOverrides.showVatNumber = false;
    nextOverrides.showDiscountColumn = false;
    nextOverrides.showBankDetails = false;
    nextOverrides.showTotalInWords = false;
  } else if (nextMode === 'invoice') {
    nextVatEnabled = prev.payload.savedInvoiceVatEnabled ?? false;
    nextOverrides.showVatNumber = nextVatEnabled;
    nextOverrides.showBankDetails = prevOverrides.showBankDetails ?? true;
    nextOverrides.showPaymentTerms = prevOverrides.showPaymentTerms ?? true;
    nextOverrides.showDiscountColumn = prevOverrides.showDiscountColumn ?? false;
  } else {
    nextVatEnabled = prev.payload.savedQuotationVatEnabled ?? prev.payload.vatEnabled;
    nextOverrides.showVatNumber = nextVatEnabled;
    nextOverrides.showDiscountColumn = prevOverrides.showDiscountColumn ?? true;
  }

  const nextPayload: Quotation['payload'] = {
    ...prev.payload,
    documentMode: nextMode,
    title: resolveModeTitle(nextMode, prev.payload.title),
    vatEnabled: nextVatEnabled,
    noteSalutation:
      nextMode === 'note'
        ? prev.payload.noteSalutation?.trim() || 'Dear Sir,'
        : prev.payload.noteSalutation,
    noteSignOff:
      nextMode === 'note'
        ? prev.payload.noteSignOff?.trim() || 'Yours sincerely,\nWings Enterprises Management'
        : prev.payload.noteSignOff,
    presetOverrides: nextOverrides,
    auditLog:
      prevMode === nextMode
        ? prev.payload.auditLog
        : appendAudit(
            prev.payload.auditLog,
            nowIso,
            actor,
            'Workspace Mode Switched',
            `Switched active workspace to ${nextMode} while preserving client & items`
          ),
  };

  const totals = calculateQuotationTotals(nextPayload, prev.exchangeRate);
  return {
    ...prev,
    payload: nextPayload,
    grandTotal: totals.grandTotalDisplay,
    grandTotalLkr: totals.grandTotalLkr,
    updatedAt: nowIso,
  };
}

/**
 * Purely applies a single CursorAction to the active Quotation state.
 * Preserves previously populated client, items, and unrelated fields unless explicitly replaced.
 */
export function applyCursorActionToQuotation(
  prev: Quotation,
  action: CursorAction,
  ctx: CursorActionReducerContext
): CursorActionReducerResult {
  const nowIso = ctx.nowIso || new Date().toISOString();
  const actor = ctx.actorName || 'Wings AI Agent';

  switch (action.type) {
    case 'switch_workspace_mode': {
      const targetModeRaw = (action.documentMode || action.targetId || '').toLowerCase();
      const targetMode: DocumentMode =
        targetModeRaw === 'invoice'
          ? 'invoice'
          : targetModeRaw === 'note' || targetModeRaw === 'notice'
            ? 'note'
            : 'quotation';

      if (action.fresh && ctx.createFreshModeDoc) {
        const fresh = ctx.createFreshModeDoc(targetMode);
        return {
          nextQuotation: fresh,
          changed: true,
          summary: `Created fresh ${targetMode} workspace`,
        };
      }
      const next = applyWorkspaceModeNonDestructive(prev, targetMode, nowIso, actor);
      return {
        nextQuotation: next,
        changed: true,
        summary: `Switched to ${targetMode} workspace (client & items preserved)`,
      };
    }

    case 'select_crm': {
      const cust = matchCustomer(ctx.customers, action.targetId || action.value);
      if (!cust) {
        return {
          nextQuotation: prev,
          changed: false,
          summary: `No matching CRM client found for "${action.targetId || action.value || ''}"`,
        };
      }
      const next: Quotation = {
        ...prev,
        customerId: cust.id,
        updatedAt: nowIso,
        payload: {
          ...prev.payload,
          customerName: cust.businessName,
          customerContact: cust.contactPerson,
          customerEmail: cust.email,
          customerPhone: cust.phone,
          customerAddress: cust.address,
          customerTaxNumber: cust.taxNumber,
          auditLog: appendAudit(
            prev.payload.auditLog,
            nowIso,
            actor,
            'CRM Auto-Fill',
            `Selected client "${cust.businessName}"`
          ),
        },
      };
      return {
        nextQuotation: next,
        changed: true,
        matchedCustomer: cust,
        summary: `Selected CRM client "${cust.businessName}"`,
      };
    }

    case 'set_manual_customer': {
      const data = action.customerData;
      const name = (data?.customerName || action.value || action.targetId || '').trim();
      if (!name) {
        return {
          nextQuotation: prev,
          changed: false,
          summary: 'Manual customer name was empty',
        };
      }
      const next: Quotation = {
        ...prev,
        customerId: undefined,
        updatedAt: nowIso,
        payload: {
          ...prev.payload,
          customerName: name,
          customerContact:
            data?.customerContact !== undefined
              ? data.customerContact.trim()
              : prev.payload.customerContact,
          customerEmail:
            data?.customerEmail !== undefined
              ? data.customerEmail.trim()
              : prev.payload.customerEmail,
          customerPhone:
            data?.customerPhone !== undefined
              ? data.customerPhone.trim()
              : prev.payload.customerPhone,
          customerAddress:
            data?.customerAddress !== undefined
              ? data.customerAddress.trim()
              : prev.payload.customerAddress,
          customerTaxNumber:
            data?.customerTaxNumber !== undefined
              ? data.customerTaxNumber.trim()
              : prev.payload.customerTaxNumber,
          auditLog: appendAudit(
            prev.payload.auditLog,
            nowIso,
            actor,
            'Manual Client Populated',
            `Set client "${name}"`
          ),
        },
      };
      return {
        nextQuotation: next,
        changed: true,
        summary: `Set client to "${name}"`,
      };
    }

    case 'set_note_salutation': {
      const val = (action.value || action.targetId || 'Dear Sir,').trim();
      const base =
        prev.payload.documentMode === 'note'
          ? prev
          : applyWorkspaceModeNonDestructive(prev, 'note', nowIso, actor);
      const next: Quotation = {
        ...base,
        updatedAt: nowIso,
        payload: {
          ...base.payload,
          documentMode: 'note',
          noteSalutation: val,
          auditLog: appendAudit(
            base.payload.auditLog,
            nowIso,
            actor,
            'Note Salutation Updated',
            `Set salutation to "${val}"`
          ),
        },
      };
      return {
        nextQuotation: next,
        changed: true,
        summary: `Set Note salutation to "${val}"`,
      };
    }

    case 'set_note_subject': {
      const val = (action.value || action.targetId || '').trim();
      if (!val) {
        return { nextQuotation: prev, changed: false, summary: 'Note subject was empty' };
      }
      const base =
        prev.payload.documentMode === 'note'
          ? prev
          : applyWorkspaceModeNonDestructive(prev, 'note', nowIso, actor);
      const next: Quotation = {
        ...base,
        updatedAt: nowIso,
        payload: {
          ...base.payload,
          documentMode: 'note',
          noteSubject: val,
          auditLog: appendAudit(
            base.payload.auditLog,
            nowIso,
            actor,
            'Note Subject Updated',
            `Set subject to "${val}"`
          ),
        },
      };
      return {
        nextQuotation: next,
        changed: true,
        summary: `Set Note subject to "${val}"`,
      };
    }

    case 'set_note_body': {
      const incoming = (action.value || '').trim();
      if (!incoming) {
        return { nextQuotation: prev, changed: false, summary: 'Note body was empty' };
      }
      const base =
        prev.payload.documentMode === 'note'
          ? prev
          : applyWorkspaceModeNonDestructive(prev, 'note', nowIso, actor);
      const nextBody =
        action.append && base.payload.noteBody?.trim()
          ? `${base.payload.noteBody.trim()}\n\n${incoming}`
          : incoming;
      const next: Quotation = {
        ...base,
        updatedAt: nowIso,
        payload: {
          ...base.payload,
          documentMode: 'note',
          noteBody: nextBody,
          auditLog: appendAudit(
            base.payload.auditLog,
            nowIso,
            actor,
            action.append ? 'Note Body Appended' : 'Note Body Updated',
            `Applied formal English Note body (${nextBody.length} chars)`
          ),
        },
      };
      return {
        nextQuotation: next,
        changed: true,
        summary: action.append ? 'Appended polished text to Note body' : 'Updated formal Note body',
      };
    }

    case 'set_note_signoff': {
      const val = (action.value || 'Yours sincerely,\nWings Enterprises Management').trim();
      const base =
        prev.payload.documentMode === 'note'
          ? prev
          : applyWorkspaceModeNonDestructive(prev, 'note', nowIso, actor);
      const next: Quotation = {
        ...base,
        updatedAt: nowIso,
        payload: {
          ...base.payload,
          documentMode: 'note',
          noteSignOff: val,
          auditLog: appendAudit(
            base.payload.auditLog,
            nowIso,
            actor,
            'Note Sign-Off Updated',
            `Set sign-off to "${val.replace(/\n/g, ' / ')}"`
          ),
        },
      };
      return {
        nextQuotation: next,
        changed: true,
        summary: 'Updated Note sign-off',
      };
    }

    case 'add_item': {
      const item = matchCatalogItem(ctx.items, action.targetId || action.value);
      if (!item) {
        return {
          nextQuotation: prev,
          changed: false,
          summary: `No matching catalog item found for "${action.targetId || action.value || ''}"`,
        };
      }
      const qty = Math.max(1, Number(action.quantity) || 1);
      const existingIdx = prev.payload.lineItems.findIndex(
        (li) => li.catalogItemId === item.id || (item.sku && li.sku === item.sku)
      );

      let nextLineItems: QuotationLineItem[];
      if (existingIdx >= 0) {
        nextLineItems = prev.payload.lineItems.map((li, idx) => {
          if (idx !== existingIdx) return li;
          return {
            ...li,
            quantity: qty,
            ...(typeof action.discountPercent === 'number'
              ? { discountPercent: Math.max(0, Math.min(100, action.discountPercent)) }
              : {}),
            ...(typeof action.unitPriceLkr === 'number' && action.unitPriceLkr >= 0
              ? { unitPriceLkr: action.unitPriceLkr }
              : {}),
          };
        });
      } else {
        const newLine: QuotationLineItem = {
          id: makeLineId(),
          catalogItemId: item.id,
          name: item.name,
          sku: item.sku,
          description: [item.material, item.weight, item.description].filter(Boolean).join(' · '),
          quantity: qty,
          unit: item.unit || 'Pair',
          unitMultiplier: 1,
          unitPriceLkr:
            typeof action.unitPriceLkr === 'number' && action.unitPriceLkr >= 0
              ? action.unitPriceLkr
              : item.unitPrice,
          discountPercent:
            typeof action.discountPercent === 'number'
              ? Math.max(0, Math.min(100, action.discountPercent))
              : 0,
          imageDataUrl: item.imageDataUrl || '',
        };
        nextLineItems = [...prev.payload.lineItems, newLine];
      }

      const nextPayload: Quotation['payload'] = {
        ...prev.payload,
        lineItems: nextLineItems,
        auditLog: appendAudit(
          prev.payload.auditLog,
          nowIso,
          actor,
          existingIdx >= 0 ? 'Item Updated' : 'Item Added',
          `${qty} × ${item.name} (${item.sku})`
        ),
      };
      const totals = calculateQuotationTotals(nextPayload, prev.exchangeRate);
      return {
        nextQuotation: {
          ...prev,
          payload: nextPayload,
          grandTotal: totals.grandTotalDisplay,
          grandTotalLkr: totals.grandTotalLkr,
          updatedAt: nowIso,
        },
        changed: true,
        matchedItem: item,
        summary: `${existingIdx >= 0 ? 'Updated' : 'Added'} ${qty} × ${item.name}`,
      };
    }

    case 'remove_item': {
      const q = String(action.targetId || action.value || '').trim().toLowerCase();
      if (!q) {
        return { nextQuotation: prev, changed: false, summary: 'No item identifier provided to remove' };
      }
      const nextLineItems = prev.payload.lineItems.filter(
        (li) =>
          li.id.toLowerCase() !== q &&
          (li.catalogItemId || '').toLowerCase() !== q &&
          li.sku.toLowerCase() !== q &&
          !li.name.toLowerCase().includes(q)
      );
      if (nextLineItems.length === prev.payload.lineItems.length) {
        return {
          nextQuotation: prev,
          changed: false,
          summary: `Item "${action.targetId || action.value}" was not in the active document`,
        };
      }
      const nextPayload: Quotation['payload'] = {
        ...prev.payload,
        lineItems: nextLineItems,
        auditLog: appendAudit(
          prev.payload.auditLog,
          nowIso,
          actor,
          'Item Removed',
          `Removed line item matching "${action.targetId || action.value}"`
        ),
      };
      const totals = calculateQuotationTotals(nextPayload, prev.exchangeRate);
      return {
        nextQuotation: {
          ...prev,
          payload: nextPayload,
          grandTotal: totals.grandTotalDisplay,
          grandTotalLkr: totals.grandTotalLkr,
          updatedAt: nowIso,
        },
        changed: true,
        summary: `Removed item matching "${action.targetId || action.value}"`,
      };
    }

    case 'toggle_item_prices': {
      const show =
        typeof action.showPrices === 'boolean'
          ? action.showPrices
          : action.value === 'true'
            ? true
            : action.value === 'false'
              ? false
              : !(prev.payload.presetOverrides?.showItemUnitPrice ?? true);
      const nextOverrides: Partial<PresetLayoutConfig> = {
        ...(prev.payload.presetOverrides || {}),
        showItemUnitPrice: show,
        showItemLineTotal: show,
        showNoticeItemsTotal: show,
        showFinancialSummary: show,
      };
      const next: Quotation = {
        ...prev,
        updatedAt: nowIso,
        payload: {
          ...prev.payload,
          presetOverrides: nextOverrides,
          auditLog: appendAudit(
            prev.payload.auditLog,
            nowIso,
            actor,
            'Item Pricing Visibility Toggled',
            show ? 'Enabled item prices on document' : 'Hidden item prices on document'
          ),
        },
      };
      return {
        nextQuotation: next,
        changed: true,
        summary: show ? 'Enabled item prices on document' : 'Hidden item prices on document',
      };
    }

    case 'set_commercial_terms': {
      const terms = action.commercialTerms || {};
      const nextOverrides: Partial<PresetLayoutConfig> = {
        ...(prev.payload.presetOverrides || {}),
      };
      let nextVatEnabled = prev.payload.vatEnabled;
      let nextTaxRate = prev.payload.taxRatePercent;
      if (typeof terms.vatEnabled === 'boolean') {
        nextVatEnabled = terms.vatEnabled;
        nextOverrides.showVatNumber = terms.vatEnabled;
      }
      if (typeof terms.taxRatePercent === 'number' && Number.isFinite(terms.taxRatePercent)) {
        nextTaxRate = Math.max(0, Math.min(100, terms.taxRatePercent));
        if (terms.vatEnabled === undefined) {
          nextVatEnabled = nextTaxRate > 0;
          nextOverrides.showVatNumber = nextVatEnabled;
        }
      }
      if (typeof terms.showBankDetails === 'boolean') {
        nextOverrides.showBankDetails = terms.showBankDetails;
      }
      const nextPayload: Quotation['payload'] = {
        ...prev.payload,
        ...(terms.validUntil ? { validUntil: terms.validUntil.trim() } : {}),
        ...(typeof terms.globalDiscountPercent === 'number' &&
        Number.isFinite(terms.globalDiscountPercent)
          ? { globalDiscountPercent: Math.max(0, Math.min(100, terms.globalDiscountPercent)) }
          : {}),
        ...(typeof terms.paymentTerms === 'string' && terms.paymentTerms.trim()
          ? { paymentTerms: terms.paymentTerms.trim() }
          : {}),
        vatEnabled: nextVatEnabled,
        taxRatePercent: nextTaxRate,
        presetOverrides: nextOverrides,
        auditLog: appendAudit(
          prev.payload.auditLog,
          nowIso,
          actor,
          'Commercial Terms Updated',
          'Updated validity, tax/discount, payment terms, or bank details'
        ),
      };
      const totals = calculateQuotationTotals(nextPayload, prev.exchangeRate);
      return {
        nextQuotation: {
          ...prev,
          payload: nextPayload,
          grandTotal: totals.grandTotalDisplay,
          grandTotalLkr: totals.grandTotalLkr,
          updatedAt: nowIso,
        },
        changed: true,
        summary: 'Updated commercial terms and recalculated totals',
      };
    }

    case 'set_preset': {
      const q = String(action.targetId || action.value || '').trim().toLowerCase();
      const preset =
        ctx.presets.find((p) => p.id.toLowerCase() === q) ||
        ctx.presets.find((p) => p.name.toLowerCase().includes(q));
      if (!preset) {
        return {
          nextQuotation: prev,
          changed: false,
          summary: `No matching A4 preset found for "${action.targetId || ''}"`,
        };
      }
      return {
        nextQuotation: {
          ...prev,
          presetId: preset.id,
          updatedAt: nowIso,
        },
        changed: true,
        summary: `Applied A4 preset "${preset.name}"`,
      };
    }

    case 'create_formatted_note':
    case 'apply_note_draft': {
      const draft = action.noteDraft;
      // Preserve existing selected customer & line items unless explicitly starting fresh
      const base =
        action.fresh && ctx.createFreshModeDoc
          ? ctx.createFreshModeDoc('note')
          : applyWorkspaceModeNonDestructive(prev, 'note', nowIso, actor);

      const recipientQuery = (draft?.recipientName || '').trim();
      const matchedCust = recipientQuery ? matchCustomer(ctx.customers, recipientQuery) : undefined;

      const resolvedCustomerId = matchedCust
        ? matchedCust.id
        : recipientQuery && recipientQuery.toLowerCase() !== (base.payload.customerName || '').trim().toLowerCase()
          ? undefined
          : base.customerId;

      const nextPayload: Quotation['payload'] = {
        ...base.payload,
        documentMode: 'note',
        title: resolveModeTitle('note', base.payload.title),
        customerName: matchedCust?.businessName || recipientQuery || base.payload.customerName,
        customerContact:
          draft?.recipientContact?.trim() ||
          matchedCust?.contactPerson ||
          base.payload.customerContact,
        customerEmail: matchedCust?.email || base.payload.customerEmail,
        customerPhone: matchedCust?.phone || base.payload.customerPhone,
        customerAddress: matchedCust?.address || base.payload.customerAddress,
        customerTaxNumber: matchedCust?.taxNumber || base.payload.customerTaxNumber,
        noteSubject: draft?.subject?.trim() || base.payload.noteSubject,
        noteSalutation:
          draft?.salutation?.trim() || base.payload.noteSalutation?.trim() || 'Dear Sir,',
        noteBody: draft?.body?.trim() || base.payload.noteBody,
        noteSignOff:
          draft?.signOff?.trim() ||
          base.payload.noteSignOff?.trim() ||
          'Yours sincerely,\nWings Enterprises Management',
        auditLog: appendAudit(
          base.payload.auditLog,
          nowIso,
          actor,
          'AI Note Draft Applied',
          draft?.subject?.trim()
            ? `Populated formal Official Note: ${draft.subject.trim()}`
            : 'Populated formal Official Note while preserving client & items'
        ),
      };
      const totals = calculateQuotationTotals(nextPayload, base.exchangeRate);
      return {
        nextQuotation: {
          ...base,
          customerId: resolvedCustomerId,
          payload: nextPayload,
          grandTotal: totals.grandTotalDisplay,
          grandTotalLkr: totals.grandTotalLkr,
          updatedAt: nowIso,
        },
        changed: true,
        matchedCustomer: matchedCust,
        summary: draft?.subject?.trim()
          ? `Applied Official Note: "${draft.subject.trim()}"`
          : 'Applied formatted Official Note in Builder',
      };
    }

    default:
      return {
        nextQuotation: prev,
        changed: false,
        summary: `Handled ${action.type}`,
      };
  }
}
