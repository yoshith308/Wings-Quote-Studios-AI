import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Behavior, ThinkingLevel } from '@google/genai';
import {
  WORKSPACE_LIVE_TOOL_NAME,
  WORKSPACE_CONTROL_UI_TOOL_NAME,
  WORKSPACE_SEARCH_TOOL_NAME,
  WORKSPACE_SET_VOICE_TOOL_NAME,
  EXECUTE_WORKSPACE_ACTIONS_DECLARATION,
  CONTROL_UI_DECLARATION,
  SEARCH_WEB_DECLARATION,
  SET_AI_VOICE_DECLARATION,
  buildGemini4LiveConfig,
  sanitizeLiveToolActions,
  sanitizeControlUiSteps,
  sanitizeSearchWebQuery,
  sanitizeSetAiVoiceArgs,
} from './liveTools.ts';

describe('Gemini 4 Live Workspace Tool Schema & Security Isolation', () => {
  it('declares execute_workspace_actions, control_ui, search_web, and set_ai_voice as Behavior.NON_BLOCKING', () => {
    assert.equal(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.name, WORKSPACE_LIVE_TOOL_NAME);
    assert.equal(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.name, 'execute_workspace_actions');
    assert.equal(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.behavior, Behavior.NON_BLOCKING);
    assert.ok(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.parameters?.properties?.actions);
    assert.deepEqual(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.parameters?.required, ['actions']);

    assert.equal(CONTROL_UI_DECLARATION.name, WORKSPACE_CONTROL_UI_TOOL_NAME);
    assert.equal(CONTROL_UI_DECLARATION.name, 'control_ui');
    assert.equal(CONTROL_UI_DECLARATION.behavior, Behavior.NON_BLOCKING);
    assert.deepEqual(CONTROL_UI_DECLARATION.parameters?.required, ['steps']);

    assert.equal(SEARCH_WEB_DECLARATION.name, WORKSPACE_SEARCH_TOOL_NAME);
    assert.equal(SEARCH_WEB_DECLARATION.name, 'search_web');
    assert.equal(SEARCH_WEB_DECLARATION.behavior, Behavior.NON_BLOCKING);
    assert.deepEqual(SEARCH_WEB_DECLARATION.parameters?.required, ['query']);

    assert.equal(SET_AI_VOICE_DECLARATION.name, WORKSPACE_SET_VOICE_TOOL_NAME);
    assert.equal(SET_AI_VOICE_DECLARATION.name, 'set_ai_voice');
    assert.equal(SET_AI_VOICE_DECLARATION.behavior, Behavior.NON_BLOCKING);
  });

  it('attaches workspace tools (actions + control_ui + search_web + set_ai_voice) and ThinkingLevel.MINIMAL ONLY for signed-in workspace sessions', () => {
    const wsConfig = buildGemini4LiveConfig({
      mode: 'workspace',
      systemInstruction: 'Workspace instruction',
      voiceName: 'Charon',
      language: 'si-LK',
    });

    assert.equal(wsConfig.thinkingConfig?.thinkingLevel, ThinkingLevel.MINIMAL);
    assert.ok(Array.isArray(wsConfig.tools));
    assert.equal(wsConfig.tools?.length, 1);
    const decls = (wsConfig.tools?.[0] as { functionDeclarations?: Array<{ name?: string; behavior?: string }> })
      ?.functionDeclarations;
    assert.equal(decls?.length, 4);
    assert.equal(decls?.[0]?.name, 'execute_workspace_actions');
    assert.equal(decls?.[0]?.behavior, Behavior.NON_BLOCKING);
    assert.equal(decls?.[1]?.name, 'control_ui');
    assert.equal(decls?.[1]?.behavior, Behavior.NON_BLOCKING);
    assert.equal(decls?.[2]?.name, 'search_web');
    assert.equal(decls?.[2]?.behavior, Behavior.NON_BLOCKING);
    assert.equal(decls?.[3]?.name, 'set_ai_voice');
    assert.equal(decls?.[3]?.behavior, Behavior.NON_BLOCKING);
    assert.equal(wsConfig.speechConfig?.languageCode, 'si-LK');
    assert.equal(wsConfig.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName, 'Charon');
  });

  it('STRICTLY omits all tools (including control_ui, search_web, and set_ai_voice) and keeps ThinkingLevel.MINIMAL for Public QR Portal sessions', () => {
    const publicConfig = buildGemini4LiveConfig({
      mode: 'public',
      systemInstruction: 'Public zero-leak instruction',
      voiceName: 'Kore',
      language: 'auto',
    });

    assert.equal(publicConfig.thinkingConfig?.thinkingLevel, ThinkingLevel.MINIMAL);
    assert.equal(publicConfig.tools, undefined);
    assert.equal('tools' in publicConfig, false);
    assert.equal(publicConfig.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName, 'Kore');
  });

  it('sanitizes set_ai_voice tool arguments for male/female defaults and explicit Gemini voices', () => {
    assert.deepEqual(sanitizeSetAiVoiceArgs({ gender: 'male' }), {
      voiceName: 'Charon',
      gender: 'male',
    });
    assert.deepEqual(sanitizeSetAiVoiceArgs({ gender: 'female' }), {
      voiceName: 'Zephyr',
      gender: 'female',
    });
    assert.deepEqual(sanitizeSetAiVoiceArgs({ voiceName: 'fenrir' }), {
      voiceName: 'Fenrir',
      gender: 'male',
    });
    assert.equal(sanitizeSetAiVoiceArgs({ voiceName: 'UnknownVoice' }), null);
    assert.equal(sanitizeSetAiVoiceArgs(null), null);
  });

  it('sanitizes search_web queries safely for both tool objects and raw strings', () => {
    assert.equal(
      sanitizeSearchWebQuery({ query: '  LKR to USD exchange rate today  ' }),
      'LKR to USD exchange rate today'
    );
    assert.equal(
      sanitizeSearchWebQuery('  EN 374 nitrile safety gloves  '),
      'EN 374 nitrile safety gloves'
    );
    assert.equal(sanitizeSearchWebQuery({ query: '   ' }), '');
    assert.equal(sanitizeSearchWebQuery('   '), '');
    assert.equal(sanitizeSearchWebQuery(null), '');
  });

  it('sanitizes and bounds tool arguments, dropping unknown action types and capping count/ranges', () => {
    const raw = {
      actions: [
        { type: 'drop_database', label: 'Malicious' },
        {
          type: 'switch_workspace_mode',
          documentMode: 'note',
          label: 'Switch to Official Note',
        },
        {
          type: 'add_item',
          targetId: 'WNG-NIT-100',
          label: 'Add Nitrile Gloves',
          quantity: 5000000,
          discountPercent: 150,
          unitPriceLkr: -50,
        },
        {
          type: 'set_manual_customer',
          label: 'New Recipient',
          customerData: {
            customerName: '  Oceanic Exports  ',
            customerEmail: 'info@oceanic.lk',
            saveToCrm: true,
          },
        },
        {
          type: 'set_commercial_terms',
          label: 'Apply Terms',
          commercialTerms: {
            validUntil: '2027-01-31',
            vatEnabled: true,
            taxRatePercent: 18,
            globalDiscountPercent: 200,
            showBankDetails: true,
          },
        },
        {
          type: 'apply_note_draft',
          label: 'Apply Note',
          noteDraft: {
            subject: 'Factory Holiday Notice',
            salutation: 'Dear Sir,',
            body: 'Our factory will be closed on Friday.',
          },
        },
        // Add extra actions to verify max-12 cap
        ...Array.from({ length: 12 }, (_, idx) => ({
          type: 'set_note_salutation',
          value: `Dear Client ${idx},`,
          label: `Step ${idx}`,
        })),
      ],
    };

    const sanitized = sanitizeLiveToolActions(raw);
    // Input had 18 entries; slice(0, 12) processes first 12, drops 'drop_database' -> 11 valid actions
    assert.equal(sanitized.length, 11);
    assert.equal(sanitized[0].type, 'switch_workspace_mode');
    assert.equal(sanitized[0].documentMode, 'note');

    // add_item bounds
    assert.equal(sanitized[1].type, 'add_item');
    assert.equal(sanitized[1].quantity, 1000000);
    assert.equal(sanitized[1].discountPercent, 100);
    assert.equal(sanitized[1].unitPriceLkr, undefined);

    // customerData trimmed
    assert.equal(sanitized[2].customerData?.customerName, 'Oceanic Exports');
    assert.equal(sanitized[2].customerData?.saveToCrm, true);

    // commercialTerms clamped
    assert.equal(sanitized[3].commercialTerms?.globalDiscountPercent, 100);
    assert.equal(sanitized[3].commercialTerms?.vatEnabled, true);
    assert.equal(sanitized[3].commercialTerms?.showBankDetails, true);

    // noteDraft preserved
    assert.equal(sanitized[4].noteDraft?.subject, 'Factory Holiday Notice');
    assert.equal(sanitized[4].noteDraft?.salutation, 'Dear Sir,');

    // Invalid payloads return empty array
    assert.deepEqual(sanitizeLiveToolActions(null), []);
    assert.deepEqual(sanitizeLiveToolActions({ actions: 'not-an-array' }), []);
  });

  it('sanitizes universal ERP actions including CRM physical address, Catalog item, A4 reorder, scroll, QR, Email, and WhatsApp', () => {
    const sanitized = sanitizeLiveToolActions({
      actions: [
        {
          type: 'create_crm_client',
          label: 'Add Kelani Tyre',
          crmClientData: {
            businessName: '  Kelani Tyre Corp  ',
            contactPerson: 'Saman Kumara',
            email: 'sales@kelanityre.lk',
            phone: '+94 11 291 1223',
            address: '  No. 42, Kandy Road, Kelaniya  ',
          },
        },
        {
          type: 'create_catalog_item',
          label: 'Add Kevlar Gloves',
          catalogItemData: {
            name: 'Kevlar Cut-Resistant Gloves',
            sku: 'WNG-KEV-500',
            category: 'Cut Resistant',
            unitPrice: 2450,
            unit: 'Pair',
            stockLevel: 120,
          },
        },
        {
          type: 'reorder_a4_section',
          label: 'Move header below client',
          sectionMove: {
            sourceSection: 'header',
            targetSection: 'client',
            position: 'after',
          },
        },
        {
          type: 'scroll_page',
          label: 'Scroll down slowly',
          scrollConfig: { direction: 'down', speed: 'slow' },
        },
        {
          type: 'publish_qr_link',
          label: 'Generate Live QR Link',
        },
        {
          type: 'send_document_email',
          label: 'Email Quotation',
          emailData: {
            to: 'buyer@kelanityre.lk',
            subject: 'Quotation WE-2026-0001',
            message: 'Please review the attached quotation.',
            sendDirectly: true,
          },
        },
        {
          type: 'share_document_whatsapp',
          label: 'Share on WhatsApp',
          whatsappData: {
            phone: '+94771234567',
            message: 'Hello, sharing our latest quote.',
            openDirectly: true,
          },
        },
      ],
    });

    assert.equal(sanitized.length, 7);
    assert.equal(sanitized[0].type, 'create_crm_client');
    assert.equal(sanitized[0].crmClientData?.businessName, 'Kelani Tyre Corp');
    assert.equal(sanitized[0].crmClientData?.address, 'No. 42, Kandy Road, Kelaniya');

    assert.equal(sanitized[1].type, 'create_catalog_item');
    assert.equal(sanitized[1].catalogItemData?.sku, 'WNG-KEV-500');
    assert.equal(sanitized[1].catalogItemData?.unitPrice, 2450);

    assert.equal(sanitized[2].type, 'reorder_a4_section');
    assert.equal(sanitized[2].sectionMove?.sourceSection, 'header');
    assert.equal(sanitized[2].sectionMove?.targetSection, 'client');
    assert.equal(sanitized[2].sectionMove?.position, 'after');

    assert.equal(sanitized[3].type, 'scroll_page');
    assert.equal(sanitized[3].scrollConfig?.direction, 'down');
    assert.equal(sanitized[3].scrollConfig?.speed, 'slow');

    assert.equal(sanitized[4].type, 'publish_qr_link');

    assert.equal(sanitized[5].type, 'send_document_email');
    assert.equal(sanitized[5].emailData?.to, 'buyer@kelanityre.lk');
    assert.equal(sanitized[5].emailData?.sendDirectly, true);

    assert.equal(sanitized[6].type, 'share_document_whatsapp');
    assert.equal(sanitized[6].whatsappData?.phone, '+94771234567');
  });

  it('sanitizes control_ui steps, dropping invalid actions/keys and capping length', () => {
    const steps = sanitizeControlUiSteps({
      steps: [
        { action: 'exec_shell', elementId: 'e1' },
        { action: 'click', elementId: 'e12', label: 'Save Quote' },
        { action: 'type', elementId: 'e4', text: 'Kelani Tyre Corp', clearFirst: true },
        { action: 'select', elementId: 'e7', optionText: 'USD' },
        { action: 'scroll', direction: 'down', amountPx: 99999 },
        { action: 'press_key', key: 'Enter', elementId: 'e4' },
        { action: 'press_key', key: 'Alt+F4' }, // dropped
        { action: 'inspect_screen', waitMs: 5000 },
      ],
    });

    assert.equal(steps.length, 6);
    assert.deepEqual(steps[0], { action: 'click', elementId: 'e12', label: 'Save Quote' });
    assert.deepEqual(steps[1], {
      action: 'type',
      elementId: 'e4',
      text: 'Kelani Tyre Corp',
      clearFirst: true,
    });
    assert.deepEqual(steps[2], { action: 'select', elementId: 'e7', optionText: 'USD' });
    assert.equal(steps[3].action, 'scroll');
    assert.equal(steps[3].amountPx, 2400);
    assert.equal(steps[4].action, 'press_key');
    assert.equal(steps[4].key, 'Enter');
    assert.equal(steps[5].action, 'inspect_screen');
    assert.equal(steps[5].waitMs, 1500);
  });
});
