/**
 * Gemini 4 Live Workspace Tool Declarations & Sanitizers (`gemini-4-live`, `v1beta`)
 * Strictly enabled ONLY for signed-in Workspace sessions (`mode === 'workspace'`).
 * Public QR Portal sessions (`mode === 'public'`) NEVER receive internal ERP or web search tools.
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
import type { UniversalUiStep } from '../src/utils/universalDomAgent.js';
import {
  DEFAULT_AI_VOICE,
  getAiVoiceOption,
  resolveRequestedAiVoice,
  sanitizeVoiceName,
  type AiVoiceGender,
  type AiVoiceName,
} from '../src/utils/aiVoiceConfig.js';
import { buildGeminiLiveVadConfig } from './aiPromptSanitizer.js';

export const WORKSPACE_LIVE_TOOL_NAME = 'execute_workspace_actions';
export const WORKSPACE_CONTROL_UI_TOOL_NAME = 'control_ui';
export const WORKSPACE_SEARCH_TOOL_NAME = 'search_web';
export const WORKSPACE_SET_VOICE_TOOL_NAME = 'set_ai_voice';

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
  'publish_qr_link',
  'create_formatted_note',
  'apply_note_draft',
  'new_quotation',
  'new_invoice',
  'click_ui_element',
  'toggle_drag_position_mode',
  'reorder_a4_section',
  'scroll_page',
  'create_crm_client',
  'update_crm_client',
  'create_catalog_item',
  'update_catalog_item',
  'open_saved_document',
  'delete_saved_document',
  'send_document_email',
  'share_document_whatsapp',
  'search_web',
  'set_ai_voice',
]);

export const EXECUTE_WORKSPACE_ACTIONS_DECLARATION: FunctionDeclaration = {
  name: WORKSPACE_LIVE_TOOL_NAME,
  description:
    'Visibly moves the Wings AI Virtual Cursor on screen and executes one or more live ERP workspace actions across the entire app: switching tabs/workspaces, selecting or creating/updating CRM clients (including Physical Address), creating/updating Catalog items, populating Official Notes, adding/removing items, toggling Drag & Position mode and reordering A4 layout sections, smoothly scrolling up/down/stopping, publishing Live QR links, opening/deleting saved documents, sending Email or sharing WhatsApp, or clicking any visible UI button by label.',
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
                'One of: navigate, switch_workspace_mode, select_crm, set_manual_customer, set_note_salutation, set_note_subject, set_note_body, set_note_signoff, add_item, remove_item, toggle_item_prices, set_commercial_terms, set_preset, toggle_theme, save_quote, open_export, open_qr, publish_qr_link, create_formatted_note, apply_note_draft, new_quotation, new_invoice, click_ui_element, toggle_drag_position_mode, reorder_a4_section, scroll_page, create_crm_client, update_crm_client, create_catalog_item, update_catalog_item, open_saved_document, delete_saved_document, send_document_email, share_document_whatsapp',
            },
            label: {
              type: Type.STRING,
              description: 'Short status badge label displayed next to the Virtual Cursor.',
            },
            targetId: {
              type: Type.STRING,
              description:
                'Target ID or name (tab id, mode, CRM client ID/name, catalog item ID/SKU/name, preset ID/name, saved document ID/quoteNumber, or data-ai-target).',
            },
            uiLabel: {
              type: Type.STRING,
              description: 'Visible button/tab/control label or aria-label for click_ui_element.',
            },
            enabled: {
              type: Type.BOOLEAN,
              description: 'Explicit on/off boolean for toggle_drag_position_mode.',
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
            crmClientData: {
              type: Type.OBJECT,
              description:
                'CRM client record for create_crm_client or update_crm_client. ALWAYS store physical street/city address in `address`.',
              properties: {
                id: { type: Type.STRING },
                businessName: { type: Type.STRING },
                contactPerson: { type: Type.STRING },
                email: { type: Type.STRING },
                phone: { type: Type.STRING },
                address: { type: Type.STRING },
                taxNumber: { type: Type.STRING },
                notes: { type: Type.STRING },
              },
            },
            catalogItemData: {
              type: Type.OBJECT,
              description: 'Catalog item record for create_catalog_item or update_catalog_item.',
              properties: {
                id: { type: Type.STRING },
                name: { type: Type.STRING },
                sku: { type: Type.STRING },
                category: { type: Type.STRING },
                unitPrice: { type: Type.NUMBER },
                unit: { type: Type.STRING },
                weight: { type: Type.STRING },
                material: { type: Type.STRING },
                stockLevel: { type: Type.NUMBER },
                reorderPoint: { type: Type.NUMBER },
                description: { type: Type.STRING },
              },
            },
            sectionMove: {
              type: Type.OBJECT,
              description:
                'A4 section reorder instruction for reorder_a4_section (section IDs: header, client, specs, items, totals, bank, signature, footer).',
              properties: {
                sourceSection: { type: Type.STRING },
                targetSection: { type: Type.STRING },
                position: { type: Type.STRING },
              },
            },
            scrollConfig: {
              type: Type.OBJECT,
              description:
                'Smooth scrolling command for scroll_page (direction: down, up, stop, to_top, to_bottom; speed: slow, normal).',
              properties: {
                direction: { type: Type.STRING },
                speed: { type: Type.STRING },
              },
            },
            emailData: {
              type: Type.OBJECT,
              description: 'Email sharing details for send_document_email.',
              properties: {
                to: { type: Type.STRING },
                subject: { type: Type.STRING },
                message: { type: Type.STRING },
                sendDirectly: { type: Type.BOOLEAN },
                quoteId: { type: Type.STRING },
              },
            },
            whatsappData: {
              type: Type.OBJECT,
              description: 'WhatsApp sharing details for share_document_whatsapp.',
              properties: {
                phone: { type: Type.STRING },
                message: { type: Type.STRING },
                openDirectly: { type: Type.BOOLEAN },
                quoteId: { type: Type.STRING },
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
              description:
                'Complete polished formal English Official Note draft for create_formatted_note / apply_note_draft.',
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

export const CONTROL_UI_DECLARATION: FunctionDeclaration = {
  name: WORKSPACE_CONTROL_UI_TOOL_NAME,
  description:
    'Universal Screen-Aware UI Controller for the signed-in Workspace. Sees every visible control on screen via ephemeral IDs (e1, e2, e3...) and executes exact DOM steps: click, type (updates React state), select (native or custom dropdowns), scroll, press_key, or inspect_screen to observe what is currently visible. Returns verified ok/error per step plus an updated live screen snapshot. NEVER click destructive buttons (Delete, Remove, Revoke, Reset) or Send Email without explicit user confirmation.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      steps: {
        type: Type.ARRAY,
        description:
          'Ordered list of up to 10 universal UI steps to execute live on screen.',
        items: {
          type: Type.OBJECT,
          properties: {
            action: {
              type: Type.STRING,
              description:
                'One of: click, type, select, scroll, press_key, inspect_screen.',
            },
            elementId: {
              type: Type.STRING,
              description:
                'Ephemeral element ID from the latest LIVE SCREEN SNAPSHOT (e.g. "e1", "e12"). Required for click, type, select.',
            },
            text: {
              type: Type.STRING,
              description: 'Text to enter when action is "type".',
            },
            clearFirst: {
              type: Type.BOOLEAN,
              description: 'For "type": true (default) replaces existing text; false appends.',
            },
            optionText: {
              type: Type.STRING,
              description: 'Option label or value to pick when action is "select".',
            },
            direction: {
              type: Type.STRING,
              description: 'For "scroll": up, down, top, or bottom.',
            },
            amountPx: {
              type: Type.NUMBER,
              description: 'Optional scroll distance in pixels (80 to 2400) for "scroll".',
            },
            key: {
              type: Type.STRING,
              description: 'For "press_key": Enter, Escape, or Tab.',
            },
            waitMs: {
              type: Type.NUMBER,
              description: 'Optional wait duration in ms (0 to 1500) before re-scanning for "inspect_screen".',
            },
            label: {
              type: Type.STRING,
              description: 'Optional short human label shown beside the Virtual Cursor.',
            },
          },
          required: ['action'],
        },
      },
    },
    required: ['steps'],
  },
};

export const SEARCH_WEB_DECLARATION: FunctionDeclaration = {
  name: WORKSPACE_SEARCH_TOOL_NAME,
  description:
    'Searches the live web and YouTube using Google Search grounding to look up current market prices, exchange rates, industrial suppliers, news, tutorials, YouTube videos, or external facts for the signed-in Workspace user.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'Clear search query (include "YouTube" when searching for videos).',
      },
    },
    required: ['query'],
  },
};

export const SET_AI_VOICE_DECLARATION: FunctionDeclaration = {
  name: WORKSPACE_SET_VOICE_TOOL_NAME,
  description:
    'Switches the Wings AI Assistant voice in real time (Male: Charon [default male], Orion, Fenrir; Female: Zephyr [default female], Kore, Aoede) whenever the user asks in English, Singlish, or Sinhala to change to a male voice, female voice, or a specific named voice. Always refer to the energetic male voice as "Orion" when speaking to the user.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      voiceName: {
        type: Type.STRING,
        description:
          'Optional exact voice name: Charon, Orion, Fenrir (male) or Zephyr, Kore, Aoede (female).',
      },
      gender: {
        type: Type.STRING,
        description: 'Optional requested voice gender: "male" (defaults to Charon) or "female" (defaults to Zephyr).',
      },
    },
  },
};

export function buildWorkspaceLiveTools() {
  return [
    {
      functionDeclarations: [
        EXECUTE_WORKSPACE_ACTIONS_DECLARATION,
        CONTROL_UI_DECLARATION,
        SEARCH_WEB_DECLARATION,
        SET_AI_VOICE_DECLARATION,
      ],
    },
  ];
}

export function buildGemini4LiveConfig(params: {
  mode: 'workspace' | 'public';
  systemInstruction: string;
  voiceName?: string;
  language?: string;
}): LiveConnectConfig {
  const { mode, systemInstruction, voiceName = DEFAULT_AI_VOICE, language = 'auto' } = params;
  const isWorkspace = mode === 'workspace';
  const safeVoice = sanitizeVoiceName(voiceName, DEFAULT_AI_VOICE);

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
        prebuiltVoiceConfig: { voiceName: safeVoice },
      },
    },
    ...(isWorkspace ? { tools: buildWorkspaceLiveTools() } : {}),
    systemInstruction,
  };
}

export function sanitizeSetAiVoiceArgs(
  rawArgs: unknown
): { voiceName: AiVoiceName; gender: AiVoiceGender } | null {
  if (!rawArgs || typeof rawArgs !== 'object') return null;
  const obj = rawArgs as Record<string, unknown>;
  const resolved = resolveRequestedAiVoice({
    voiceName: obj.voiceName ?? obj.voice ?? obj.name,
    gender: obj.gender ?? obj.voiceGender,
  });
  if (!resolved) return null;
  const opt = getAiVoiceOption(resolved);
  return { voiceName: opt.name, gender: opt.gender };
}

function capString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

export function sanitizeSearchWebQuery(rawArgs: unknown): string {
  if (typeof rawArgs === 'string') {
    return capString(rawArgs, 320) || '';
  }
  if (!rawArgs || typeof rawArgs !== 'object') return '';
  const q = capString((rawArgs as { query?: unknown }).query, 320);
  return q || '';
}

const EPHEMERAL_ELEMENT_ID_RE = /^e\d{1,4}$/i;

/**
 * Validates and bounds `control_ui` universal DOM steps from Chat or Gemini 4 Live
 * before sending them to the Workspace browser client.
 */
export function sanitizeControlUiSteps(rawArgs: unknown): UniversalUiStep[] {
  const rawList = Array.isArray(rawArgs)
    ? rawArgs
    : rawArgs && typeof rawArgs === 'object'
      ? (rawArgs as { steps?: unknown }).steps
      : null;
  if (!Array.isArray(rawList)) return [];

  const sanitized: UniversalUiStep[] = [];
  for (const item of rawList.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const action = typeof obj.action === 'string' ? obj.action.trim().toLowerCase() : '';
    const label = capString(obj.label, 120);
    const rawElId = typeof obj.elementId === 'string' ? obj.elementId.trim() : '';
    const elementId = EPHEMERAL_ELEMENT_ID_RE.test(rawElId) ? rawElId.toLowerCase() : '';

    if (action === 'click') {
      if (!elementId) continue;
      sanitized.push({
        action: 'click',
        elementId,
        ...(label ? { label } : {}),
      });
    } else if (action === 'type') {
      if (!elementId) continue;
      const text = typeof obj.text === 'string' ? obj.text.slice(0, 8000) : '';
      sanitized.push({
        action: 'type',
        elementId,
        text,
        clearFirst: typeof obj.clearFirst === 'boolean' ? obj.clearFirst : true,
        ...(label ? { label } : {}),
      });
    } else if (action === 'select') {
      const optionText = capString(obj.optionText, 160);
      if (!elementId || !optionText) continue;
      sanitized.push({
        action: 'select',
        elementId,
        optionText,
        ...(label ? { label } : {}),
      });
    } else if (action === 'scroll') {
      const dir = typeof obj.direction === 'string' ? obj.direction.trim().toLowerCase() : '';
      if (dir !== 'up' && dir !== 'down' && dir !== 'top' && dir !== 'bottom') continue;
      const amountPx =
        typeof obj.amountPx === 'number' && Number.isFinite(obj.amountPx)
          ? Math.max(80, Math.min(2400, Math.round(obj.amountPx)))
          : undefined;
      sanitized.push({
        action: 'scroll',
        direction: dir,
        ...(amountPx !== undefined ? { amountPx } : {}),
        ...(elementId ? { elementId } : {}),
        ...(label ? { label } : {}),
      });
    } else if (action === 'press_key') {
      const keyRaw = typeof obj.key === 'string' ? obj.key.trim() : '';
      const key =
        keyRaw === 'Enter' || keyRaw === 'Escape' || keyRaw === 'Tab' ? keyRaw : null;
      if (!key) continue;
      sanitized.push({
        action: 'press_key',
        key,
        ...(elementId ? { elementId } : {}),
        ...(label ? { label } : {}),
      });
    } else if (action === 'inspect_screen') {
      const waitMs =
        typeof obj.waitMs === 'number' && Number.isFinite(obj.waitMs)
          ? Math.max(0, Math.min(1500, Math.round(obj.waitMs)))
          : undefined;
      sanitized.push({
        action: 'inspect_screen',
        ...(waitMs !== undefined ? { waitMs } : {}),
        ...(label ? { label } : {}),
      });
    }
  }

  return sanitized;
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

    const uiLabel = capString(obj.uiLabel, 140);
    if (uiLabel) action.uiLabel = uiLabel;

    if (typeof obj.enabled === 'boolean') action.enabled = obj.enabled;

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
    if (
      typeof obj.unitPriceLkr === 'number' &&
      Number.isFinite(obj.unitPriceLkr) &&
      obj.unitPriceLkr >= 0
    ) {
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

    if (obj.crmClientData && typeof obj.crmClientData === 'object') {
      const c = obj.crmClientData as Record<string, unknown>;
      const businessName = capString(c.businessName, 160);
      if (businessName || capString(c.id, 80)) {
        action.crmClientData = {
          id: capString(c.id, 80),
          businessName: businessName || '',
          contactPerson: capString(c.contactPerson, 120),
          email: capString(c.email, 160),
          phone: capString(c.phone, 60),
          address: capString(c.address, 360),
          taxNumber: capString(c.taxNumber, 80),
          notes: capString(c.notes, 800),
        };
      }
    }

    if (obj.catalogItemData && typeof obj.catalogItemData === 'object') {
      const it = obj.catalogItemData as Record<string, unknown>;
      const name = capString(it.name, 160);
      if (name || capString(it.id, 80)) {
        action.catalogItemData = {
          id: capString(it.id, 80),
          name: name || '',
          sku: capString(it.sku, 80),
          category: capString(it.category, 80),
          unitPrice:
            typeof it.unitPrice === 'number' && Number.isFinite(it.unitPrice) && it.unitPrice >= 0
              ? it.unitPrice
              : undefined,
          unit: capString(it.unit, 40),
          weight: capString(it.weight, 60),
          material: capString(it.material, 120),
          stockLevel:
            typeof it.stockLevel === 'number' && Number.isFinite(it.stockLevel)
              ? Math.max(0, Math.min(10_000_000, Math.round(it.stockLevel)))
              : undefined,
          reorderPoint:
            typeof it.reorderPoint === 'number' && Number.isFinite(it.reorderPoint)
              ? Math.max(0, Math.min(10_000_000, Math.round(it.reorderPoint)))
              : undefined,
          description: capString(it.description, 800),
        };
      }
    }

    if (obj.sectionMove && typeof obj.sectionMove === 'object') {
      const sm = obj.sectionMove as Record<string, unknown>;
      const sourceSection = capString(sm.sourceSection, 80);
      if (sourceSection) {
        const rawPos = typeof sm.position === 'string' ? sm.position.trim().toLowerCase() : undefined;
        const position =
          rawPos === 'top' || rawPos === 'bottom' || rawPos === 'before' || rawPos === 'after'
            ? rawPos
            : undefined;
        action.sectionMove = {
          sourceSection,
          targetSection: capString(sm.targetSection, 80),
          position,
        };
      }
    }

    if (obj.scrollConfig && typeof obj.scrollConfig === 'object') {
      const sc = obj.scrollConfig as Record<string, unknown>;
      const dir = typeof sc.direction === 'string' ? sc.direction.trim().toLowerCase() : '';
      if (
        dir === 'down' ||
        dir === 'up' ||
        dir === 'stop' ||
        dir === 'to_top' ||
        dir === 'to_bottom'
      ) {
        const speed = sc.speed === 'slow' ? 'slow' : 'normal';
        action.scrollConfig = { direction: dir, speed };
      }
    }

    if (obj.emailData && typeof obj.emailData === 'object') {
      const em = obj.emailData as Record<string, unknown>;
      const to = capString(em.to, 180);
      if (to) {
        action.emailData = {
          to,
          subject: capString(em.subject, 240),
          message: capString(em.message, 4000),
          sendDirectly: Boolean(em.sendDirectly),
          quoteId: capString(em.quoteId, 100),
        };
      }
    }

    if (obj.whatsappData && typeof obj.whatsappData === 'object') {
      const wa = obj.whatsappData as Record<string, unknown>;
      action.whatsappData = {
        phone: capString(wa.phone, 40),
        message: capString(wa.message, 2500),
        openDirectly: Boolean(wa.openDirectly),
        quoteId: capString(wa.quoteId, 100),
      };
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
          typeof ct.globalDiscountPercent === 'number' &&
          Number.isFinite(ct.globalDiscountPercent)
            ? Math.max(0, Math.min(100, ct.globalDiscountPercent))
            : undefined,
        paymentTerms: capString(ct.paymentTerms, 600),
        showBankDetails:
          typeof ct.showBankDetails === 'boolean' ? ct.showBankDetails : undefined,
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

    const searchQuery = capString(obj.searchQuery, 320);
    if (searchQuery) action.searchQuery = searchQuery;

    if (action.type === 'set_ai_voice') {
      const resolvedVoice = resolveRequestedAiVoice({
        voiceName: obj.voiceName ?? obj.value ?? obj.targetId,
        gender: obj.voiceGender ?? obj.gender,
      });
      if (resolvedVoice) {
        const opt = getAiVoiceOption(resolvedVoice);
        action.voiceName = opt.name;
        action.voiceGender = opt.gender;
      }
    }

    sanitized.push(action);
  }

  return sanitized;
}
