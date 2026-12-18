import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Behavior, ThinkingLevel } from '@google/genai';
import {
  WORKSPACE_LIVE_TOOL_NAME,
  EXECUTE_WORKSPACE_ACTIONS_DECLARATION,
  buildGemini4LiveConfig,
  sanitizeLiveToolActions,
} from './liveTools.ts';

describe('Gemini 4 Live Workspace Tool Schema & Security Isolation', () => {
  it('declares execute_workspace_actions as Behavior.NON_BLOCKING with actions array schema', () => {
    assert.equal(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.name, WORKSPACE_LIVE_TOOL_NAME);
    assert.equal(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.name, 'execute_workspace_actions');
    assert.equal(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.behavior, Behavior.NON_BLOCKING);
    assert.ok(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.parameters?.properties?.actions);
    assert.deepEqual(EXECUTE_WORKSPACE_ACTIONS_DECLARATION.parameters?.required, ['actions']);
  });

  it('attaches workspace tools and ThinkingLevel.MINIMAL ONLY for signed-in workspace sessions', () => {
    const wsConfig = buildGemini4LiveConfig({
      mode: 'workspace',
      systemInstruction: 'Workspace instruction',
      voiceName: 'Zephyr',
      language: 'si-LK',
    });

    assert.equal(wsConfig.thinkingConfig?.thinkingLevel, ThinkingLevel.MINIMAL);
    assert.ok(Array.isArray(wsConfig.tools));
    assert.equal(wsConfig.tools?.length, 1);
    const decls = (wsConfig.tools?.[0] as { functionDeclarations?: Array<{ name?: string; behavior?: string }> })
      ?.functionDeclarations;
    assert.equal(decls?.[0]?.name, 'execute_workspace_actions');
    assert.equal(decls?.[0]?.behavior, Behavior.NON_BLOCKING);
    assert.equal(wsConfig.speechConfig?.languageCode, 'si-LK');
  });

  it('STRICTLY omits all tools and keeps ThinkingLevel.MINIMAL for Public QR Portal sessions', () => {
    const publicConfig = buildGemini4LiveConfig({
      mode: 'public',
      systemInstruction: 'Public zero-leak instruction',
      voiceName: 'Kore',
      language: 'auto',
    });

    assert.equal(publicConfig.thinkingConfig?.thinkingLevel, ThinkingLevel.MINIMAL);
    assert.equal(publicConfig.tools, undefined);
    assert.equal('tools' in publicConfig, false);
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
});
