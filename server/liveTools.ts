/**
 * Gemini 4 Live Workspace Tool Declarations & Sanitizers (`gemini-4-live`, `v1beta`)
 * Strictly enabled ONLY for signed-in Workspace sessions (`mode === 'workspace'`).
 * Public QR Portal sessions (`mode === 'public'`) NEVER receive tools.
 */

import {
  Behavior,
  Modality,
  ThinkingLevel,
  Type,
  type FunctionDeclaration,
  type LiveConnectConfig,
} from '@google/genai';
import type { CursorAction, CursorActionType, DocumentMode } from '../src/types.js';
import { buildGeminiLiveVadConfig } from './aiPromptSanitizer.js';

export const WORKSPACE_LIVE_TOOL_NAME = 'execute_workspace_actions';

export const ALLOWED_CURSOR_ACTION_TYPES: ReadonlySet<CursorActionType> = new Set<CursorActionType>([
  'navigate',
  'switch_workspace_mode',
  'select_crm',
  'set_manual_customer',
  'set_note_salutation',
  'set_note_subject',
  'set_note_body',
  'set_note_signoff',
  'add_item',
  'remove_item',
  'toggle_item_prices',
  'set_commercial_terms',
  'set_preset',
  'toggle_theme',
  'save_quote',
  'open_export',
  'open_qr',
  'create_formatted_note',
  'apply_note_draft',
  'new_quotation',
  'new_invoice',
]);

export const EXECUTE_WORKSPACE_ACTIONS_DECLARATION: FunctionDeclaration = {
  name: WORKSPACE_LIVE_TOOL_NAME,
  description:
    'Visibly moves the Wings AI Virtual Cursor on screen and executes one or more live workspace actions (switching between Quotation/Invoice/Note modes, selecting a CRM client, setting a new recipient, setting Note salutation/subject/formal English body/sign-off, adding/removing catalog items, toggling item prices, updating commercial terms, saving, exporting PDF, or opening Live QR) without wiping previously selected fields.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      actions: {
        type: Type.ARRAY,
        description: 'Ordered list of Virtual Cursor actions to execute live on screen.',
        items: {
          type: Type.OBJECT,
          properties: {
            type: {
              type: Type.STRING,
              description:
                'One of: switch_workspace_mode, select_crm, set_manual_customer, set_note_salutation, set_note_subject, set_note_body, set_note_signoff, add_item, remove_item, toggle_item_prices, set_commercial_terms, set_preset, create_formatted_note, apply_note_draft, save_quote, open_export, open_qr, navigate, new_quotation, new_invoice, toggle_theme',
            },
            label: {
              type: Type.STRING,
              description: 'Short status badge label displayed next to the Virtual Cursor.',
            },
            targetId: {
              type: Type.STRING,
              description:
                'Target ID or name (mode: quotation/invoice/note, CRM client ID/name, catalog item ID/SKU/name, preset ID/name, or nav tab id).',
            },
            documentMode: {
              type: Type.STRING,
              description: 'Workspace mode for switch_workspace_mode: quotation, invoice, or note.',
            },
            value: {
              type: Type.STRING,
              description:
                'Text value for set_note_salutation, set_note_subject, set_note_body, or set_note_signoff.',
            },
            append: {
              type: Type.BOOLEAN,
              description: 'When true with set_note_body, appends to existing Note body instead of replacing.',
            },
            fresh: {
              type: Type.BOOLEAN,
              description: 'Set true ONLY if the user explicitly asks to start a brand-new blank document.',
            },
            quantity: {
              type: Type.NUMBER,
              description: 'Item quantity for add_item.',
            },
            showPrices: {
              type: Type.BOOLEAN,
              description: 'For toggle_item_prices: true to show prices, false to hide prices.',
            },
            discountPercent: {
              type: Type.NUMBER,
              description: 'Optional line item discount percentage for add_item.',
            },
            unitPriceLkr: {
              type: Type.NUMBER,
              description: 'Optional unit price override in LKR for add_item.',
            },
            customerData: {
              type: Type.OBJECT,
              description: 'Manual new client details for set_manual_customer.',
              properties: {
                customerName: { type: Type.STRING },
                customerContact: { type: Type.STRING },
                customerEmail: { type: Type.STRING },
                customerPhone: { type: Type.STRING },
                customerAddress: { type: Type.STRING },
                customerTaxNumber: { type: Type.STRING },
                saveToCrm: { type: Type.BOOLEAN },
              },
            },
            commercialTerms: {
              type: Type.OBJECT,
              description: 'Commercial terms for set_commercial_terms.',
              properties: {
                validUntil: { type: Type.STRING },
                taxRatePercent: { type: Type.NUMBER },
                vatEnabled: { type: Type.BOOLEAN },
                globalDiscountPercent: { type: Type.NUMBER },
                paymentTerms: { type: Type.STRING },
                showBankDetails: { type: Type.BOOLEAN },
              },
            },
            noteDraft: {
              type: Type.OBJECT,
              description: 'Complete polished formal English Official Note draft for create_formatted_note / apply_note_draft.',
              properties: {
                recipientName: { type: Type.STRING },
                recipientContact: { type: Type.STRING },
                subject: { type: Type.STRING },
                salutation: { type: Type.STRING },
                body: { type: Type.STRING },
                signOff: { type: Type.STRING },
              },
            },
          },
          required: ['type', 'label'],
        },
      },
    },
    required: ['actions'],
  },
};

export function buildWorkspaceLiveTools() {
  return [{ functionDeclarations: [EXECUTE_WORKSPACE_ACTIONS_DECLARATION] }];
}

export function buildGemini4LiveConfig(params: {
  mode: 'workspace' | 'public';
  systemInstruction: string;
  voiceName?: string;
  language?: string;
}): LiveConnectConfig {
  const { mode, systemInstruction, voiceName = 'Zephyr', language = 'auto' } = params;
  const isWorkspace = mode === 'workspace';

  return {
    responseModalities: [Modality.AUDIO],
    thinkingConfig: {
      thinkingLevel: ThinkingLevel.MINIMAL,
    },
    realtimeInputConfig: buildGeminiLiveVadConfig(),
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    speechConfig: {
      ...(language === 'si-LK' ? { languageCode: 'si-LK' } : {}),
      voiceConfig: {
        prebuiltVoiceConfig: { voiceName },
      },
    },
    ...(isWorkspace ? { tools: buildWorkspaceLiveTools() } : {}),
    systemInstruction,
  };
}

function capString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

/**
 * Validates and bounds `execute_workspace_actions` arguments from Gemini 4 Live
 * before forwarding them over WebSocket to the Workspace browser client.
 */
export function sanitizeLiveToolActions(rawArgs: unknown): CursorAction[] {
  if (!rawArgs || typeof rawArgs !== 'object') return [];
  const rawList = (rawArgs as { actions?: unknown }).actions;
  if (!Array.isArray(rawList)) return [];

  const sanitized: CursorAction[] = [];
  for (const item of rawList.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const type = typeof obj.type === 'string' ? (obj.type.trim() as CursorActionType) : null;
    if (!type || !ALLOWED_CURSOR_ACTION_TYPES.has(type)) continue;

    const label = capString(obj.label, 120) || type.replace(/_/g, ' ');
    const action: CursorAction = { type, label };

    const targetId = capString(obj.targetId, 160);
    if (targetId) action.targetId = targetId;

    const valueCap = type === 'set_note_body' ? 8000 : 400;
    const val = capString(obj.value, valueCap);
    if (val) action.value = val;

    if (typeof obj.append === 'boolean') action.append = obj.append;
    if (typeof obj.fresh === 'boolean') action.fresh = obj.fresh;
    if (typeof obj.showPrices === 'boolean') action.showPrices = obj.showPrices;

    if (typeof obj.documentMode === 'string') {
      const m = obj.documentMode.trim().toLowerCase();
      if (m === 'quotation' || m === 'invoice' || m === 'note') {
        action.documentMode = m as DocumentMode;
      }
    }

    if (typeof obj.quantity === 'number' && Number.isFinite(obj.quantity)) {
      action.quantity = Math.max(1, Math.min(1000000, Math.round(obj.quantity)));
    }
    if (typeof obj.discountPercent === 'number' && Number.isFinite(obj.discountPercent)) {
      action.discountPercent = Math.max(0, Math.min(100, obj.discountPercent));
    }
    if (typeof obj.unitPriceLkr === 'number' && Number.isFinite(obj.unitPriceLkr) && obj.unitPriceLkr >= 0) {
      action.unitPriceLkr = obj.unitPriceLkr;
    }

    if (obj.customerData && typeof obj.customerData === 'object') {
      const cd = obj.customerData as Record<string, unknown>;
      const customerName = capString(cd.customerName, 160);
      if (customerName) {
        action.customerData = {
          customerName,
          customerContact: capString(cd.customerContact, 120),
          customerEmail: capString(cd.customerEmail, 160),
          customerPhone: capString(cd.customerPhone, 60),
          customerAddress: capString(cd.customerAddress, 300),
          customerTaxNumber: capString(cd.customerTaxNumber, 80),
          saveToCrm: Boolean(cd.saveToCrm),
        };
      }
    }

    if (obj.commercialTerms && typeof obj.commercialTerms === 'object') {
      const ct = obj.commercialTerms as Record<string, unknown>;
      action.commercialTerms = {
        validUntil: capString(ct.validUntil, 32),
        taxRatePercent:
          typeof ct.taxRatePercent === 'number' && Number.isFinite(ct.taxRatePercent)
            ? Math.max(0, Math.min(100, ct.taxRatePercent))
            : undefined,
        vatEnabled: typeof ct.vatEnabled === 'boolean' ? ct.vatEnabled : undefined,
        globalDiscountPercent:
          typeof ct.globalDiscountPercent === 'number' && Number.isFinite(ct.globalDiscountPercent)
            ? Math.max(0, Math.min(100, ct.globalDiscountPercent))
            : undefined,
        paymentTerms: capString(ct.paymentTerms, 600),
        showBankDetails: typeof ct.showBankDetails === 'boolean' ? ct.showBankDetails : undefined,
      };
    }

    if (obj.noteDraft && typeof obj.noteDraft === 'object') {
      const nd = obj.noteDraft as Record<string, unknown>;
      const subject = capString(nd.subject, 240);
      const body = capString(nd.body, 8000);
      if (subject || body) {
        action.noteDraft = {
          recipientName: capString(nd.recipientName, 160),
          recipientContact: capString(nd.recipientContact, 160),
          subject: subject || 'Official Note',
          salutation: capString(nd.salutation, 120),
          body: body || '',
          signOff: capString(nd.signOff, 240),
        };
      }
    }

    sanitized.push(action);
  }

  return sanitized;
}
