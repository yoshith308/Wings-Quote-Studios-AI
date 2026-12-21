import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  stripHeavyMediaForPrompt,
  isPublicDocumentPricingHidden,
  stripPricingFieldsForPrompt,
  buildPublicAllowlistedAiContext,
  preparePublicSnapshotForAi,
  PUBLIC_AI_ISOLATION_GUARD,
  HIDDEN_PRICE_SYSTEM_GUARD,
  buildGeminiLiveVadConfig,
  resolveTtsSpeechConfig,
  buildVerbatimTranscriptionPrompt,
  hasSinhalaScript,
} from './aiPromptSanitizer.ts';
import { EndSensitivity, StartSensitivity } from '@google/genai';
import { parseCustomAiHeaders, normalizeAlternatingTurns } from './customAiProxy.ts';
import { issueLiveVoiceTicket, consumeLiveVoiceTicket } from './apiApp.ts';

describe('stripHeavyMediaForPrompt', () => {
  it('strips base64 images, audio, SVGs, standalone >500-char base64 blobs, and long media keys while preserving business text', () => {
    const hugePng = `data:image/png;base64,${'A'.repeat(2500)}`;
    const hugeSvg = `<svg xmlns="http://www.w3.org/2000/svg">${'<path d="M0 0"/>'.repeat(30)}</svg>`;
    const rawBase64Blob = 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo='.repeat(20);
    const input = {
      quoteNumber: 'WE-2026-0042',
      customerName: 'Lanka Industrial Exports',
      rawAttachment: rawBase64Blob,
      payload: {
        customLogoDataUrl: hugePng,
        letterheadDataUrl: hugePng,
        watermarkDataUrl: hugePng,
        bottomBorderSvg: hugeSvg,
        signature: {
          drawnDataUrl: hugePng,
          signerName: 'Kasun Perera',
        },
        lineItems: [
          {
            id: 'li_1',
            name: 'Nitrile Examination Gloves',
            quantity: 500,
            imageDataUrl: hugePng,
          },
        ],
      },
      revisions: [
        { revisionNumber: 1, grandTotal: 150000, snapshot: { huge: hugePng } },
        { revisionNumber: 2, grandTotal: 162000, snapshot: { huge: hugePng } },
      ],
    };

    const stripped = stripHeavyMediaForPrompt(input) as Record<string, unknown>;
    const payload = stripped.payload as Record<string, unknown>;
    const lineItems = payload.lineItems as Array<Record<string, unknown>>;
    const sig = payload.signature as Record<string, unknown>;
    const revisions = stripped.revisions as Record<string, unknown>;

    assert.equal(stripped.quoteNumber, 'WE-2026-0042');
    assert.equal(stripped.customerName, 'Lanka Industrial Exports');
    assert.equal(stripped.rawAttachment, '[omitted-media]');
    assert.equal(payload.customLogoDataUrl, '[omitted-media]');
    assert.equal(payload.letterheadDataUrl, '[omitted-media]');
    assert.equal(payload.watermarkDataUrl, '[omitted-media]');
    assert.equal(payload.bottomBorderSvg, '[omitted-media]');
    assert.equal(sig.drawnDataUrl, '[omitted-media]');
    assert.equal(sig.signerName, 'Kasun Perera');
    assert.equal(lineItems[0].imageDataUrl, '[omitted-media]');
    assert.equal(lineItems[0].name, 'Nitrile Examination Gloves');
    assert.equal(revisions.count, 2);
    assert.equal(JSON.stringify(stripped).includes('data:image/png'), false);
  });

  it('replaces arbitrary raw base64 audio strings outside named media keys', () => {
    const audioPayload = {
      note: `data:audio/webm;base64,${'B'.repeat(400)}`,
      shortLabel: 'OK',
    };
    const res = stripHeavyMediaForPrompt(audioPayload) as Record<string, unknown>;
    assert.equal(res.note, '[omitted-media]');
    assert.equal(res.shortLabel, 'OK');
  });
});

describe('Strict Zero-Leak Allowlist (buildPublicAllowlistedAiContext & preparePublicSnapshotForAi)', () => {
  const sampleQuote = {
    quoteNumber: 'WE-DN-2026-011',
    currency: 'LKR',
    grandTotal: 425000,
    grandTotalLkr: 425000,
    vatAmount: 64830,
    ownerId: 'uid_secret_owner_99',
    ownerEmail: 'private-owner@wings.internal',
    internalNotes: 'SECRET: Client has 38% margin; do not discount below 3900.',
    viewTelemetry: {
      totalViews: 14,
      lastViewerIp: '203.94.12.55',
      lastViewerCity: 'Colombo',
    },
    auditLog: [{ actor: 'admin', action: 'override_margin' }],
    priceBreakdown: [{ label: 'Subtotal', value: 360170 }],
    clientApproval: {
      approved: true,
      signerName: 'Nimal',
      lockedGrandTotal: 425000,
      lockedGrandTotalLkr: 425000,
    },
    revisions: [{ revisionNumber: 1, internalReason: 'Secret cost adjustment' }],
    payload: {
      documentMode: 'quotation',
      documentTitle: 'Quotation',
      customerName: 'Apex Logistics',
      customerContact: 'nimal@apex.lk',
      companyName: 'Wings Enterprises',
      companyPhone: '+94 76 319 2778',
      companyEmail: 'sales@wings.lk',
      issueDate: '2026-05-01',
      validUntil: '2026-05-31',
      vatEnabled: true,
      taxRatePercent: 18,
      globalDiscountPercent: 5,
      freightChargeLkr: 8500,
      internalNotes: 'TOP SECRET INTERNAL PAYLOAD NOTE',
      customLogoDataUrl: `data:image/png;base64,${'L'.repeat(600)}`,
      presetOverrides: {
        showItemDescription: true,
        showItemQty: true,
        showItemUnit: true,
        showItemUnitPrice: true,
        showItemLineTotal: true,
      },
      lineItems: [
        {
          id: '1',
          sku: 'WNG-HDG-100',
          name: 'Heavy Duty Safety Gloves',
          description: 'Cut-resistant industrial latex coated gloves',
          quantity: 100,
          unit: 'Pairs',
          unitPrice: 4250,
          unitPriceLkr: 4250,
          costPrice: 2100,
          costPriceLkr: 2100,
          margin: 50.5,
          marginPercent: 50.5,
          discount: 21250,
          discountPercent: 5,
          lineTotal: 403750,
          imageDataUrl: `data:image/jpeg;base64,${'X'.repeat(500)}`,
        },
      ],
    },
  };

  const sampleVerificationConfig = {
    companyDisplayName: 'Wings Enterprises',
    contactPhone: '+94 76 319 2778',
    contactEmail: 'support@wings.lk',
    contactWhatsApp: '94763192778',
  };

  it('includes allowlisted document fields & publicFooterContact while strictly stripping internal workspace fields', () => {
    const presetData = {
      config: { showItemUnitPrice: true, showItemLineTotal: true },
    };
    assert.equal(isPublicDocumentPricingHidden(sampleQuote, presetData), false);

    const prepared = preparePublicSnapshotForAi({
      quoteData: sampleQuote,
      presetData,
      verificationConfig: sampleVerificationConfig,
    });
    assert.equal(prepared.pricingHidden, false);
    assert.equal(prepared.documentMode, 'quotation');

    const ctx = prepared.allowlistedContext;
    assert.equal(ctx.quoteNumber, 'WE-DN-2026-011');
    assert.equal(ctx.clientName, 'Apex Logistics');
    assert.equal(ctx.totals?.grandTotal, 425000);
    assert.equal(ctx.visibleLineItems.length, 1);
    assert.equal(ctx.visibleLineItems[0].name, 'Heavy Duty Safety Gloves');
    assert.equal(ctx.visibleLineItems[0].unitPrice, 4250);
    assert.equal(ctx.visibleLineItems[0].lineTotal, 403750);
    assert.equal(ctx.publicFooterContact.companyName, 'Wings Enterprises');
    assert.equal(ctx.publicFooterContact.contactPhone, '+94 76 319 2778');
    assert.equal(ctx.publicFooterContact.contactEmail, 'support@wings.lk');
    assert.equal(ctx.publicFooterContact.whatsappNumber, '94763192778');

    const serialized = JSON.stringify(ctx);
    assert.equal(serialized.includes('internalNotes'), false);
    assert.equal(serialized.includes('TOP SECRET'), false);
    assert.equal(serialized.includes('costPrice'), false);
    assert.equal(serialized.includes('2100'), false);
    assert.equal(serialized.includes('margin'), false);
    assert.equal(serialized.includes('50.5'), false);
    assert.equal(serialized.includes('viewTelemetry'), false);
    assert.equal(serialized.includes('203.94.12.55'), false);
    assert.equal(serialized.includes('ownerEmail'), false);
    assert.equal(serialized.includes('private-owner@wings.internal'), false);
    assert.equal(serialized.includes('uid_secret_owner_99'), false);
    assert.equal(serialized.includes('auditLog'), false);
    assert.equal(serialized.includes('Secret cost adjustment'), false);
    assert.equal(serialized.includes('data:image/'), false);
    assert.equal(serialized.includes('imageDataUrl'), false);
  });

  it('respects line-item visibility toggles (hides description/qty/unit when disabled)', () => {
    const ctx = buildPublicAllowlistedAiContext({
      quoteData: {
        ...sampleQuote,
        payload: {
          ...sampleQuote.payload,
          presetOverrides: {
            showItemDescription: false,
            showItemQty: false,
            showItemUnit: false,
            showItemUnitPrice: true,
            showItemLineTotal: true,
          },
        },
      },
      presetData: null,
    });

    assert.equal(ctx.visibleLineItems.length, 1);
    assert.equal(ctx.visibleLineItems[0].name, 'Heavy Duty Safety Gloves');
    assert.equal('description' in ctx.visibleLineItems[0], false);
    assert.equal('quantity' in ctx.visibleLineItems[0], false);
    assert.equal('unit' in ctx.visibleLineItems[0], false);
  });

  it('physically omits ALL pricing fields when showItemUnitPrice is false', () => {
    const hiddenQuote = {
      ...sampleQuote,
      payload: {
        ...sampleQuote.payload,
        presetOverrides: { showItemUnitPrice: false, showItemLineTotal: true },
      },
    };
    const prepared = preparePublicSnapshotForAi({
      quoteData: hiddenQuote,
      presetData: null,
      verificationConfig: sampleVerificationConfig,
    });
    assert.equal(prepared.pricingHidden, true);

    const serialized = JSON.stringify(prepared.allowlistedContext);
    assert.equal(serialized.includes('425000'), false);
    assert.equal(serialized.includes('4250'), false);
    assert.equal(serialized.includes('403750'), false);
    assert.equal(serialized.includes('64830'), false);
    assert.equal(serialized.includes('360170'), false);
    assert.equal(serialized.includes('unitPrice'), false);
    assert.equal(serialized.includes('discount'), false);
    assert.equal(serialized.includes('lineTotal'), false);
    assert.equal(serialized.includes('vatAmount'), false);
    assert.equal(serialized.includes('grandTotal'), false);
    assert.equal(serialized.includes('freightChargeLkr'), false);
    assert.equal(serialized.includes('taxRatePercent'), false);
    assert.equal(serialized.includes('totals'), false);
    assert.equal(serialized.includes('Heavy Duty Safety Gloves'), true);
    assert.equal(serialized.includes('support@wings.lk'), true);
  });

  it('physically omits ALL pricing fields on Delivery Notes and Official Notes without explicit unit prices', () => {
    const deliveryNote = {
      ...sampleQuote,
      payload: {
        ...sampleQuote.payload,
        documentTitle: 'Delivery Note',
      },
    };
    assert.equal(isPublicDocumentPricingHidden(deliveryNote, null), true);
    const dnOut = preparePublicSnapshotForAi({ quoteData: deliveryNote, presetData: null });
    assert.equal(dnOut.pricingHidden, true);
    assert.equal(JSON.stringify(dnOut.allowlistedContext).includes('425000'), false);
    assert.equal('totals' in dnOut.allowlistedContext, false);

    const officialNote = {
      ...sampleQuote,
      payload: {
        ...sampleQuote.payload,
        documentMode: 'note',
        documentTitle: 'Official Notice',
        noteSubject: 'Factory Dispatch Schedule Update',
        noteBody: 'Please note all dispatches occur at 9:00 AM.',
        presetOverrides: {},
      },
    };
    assert.equal(isPublicDocumentPricingHidden(officialNote, null), true);
    const noteOut = preparePublicSnapshotForAi({ quoteData: officialNote, presetData: null });
    assert.equal(noteOut.documentMode, 'note');
    assert.equal(noteOut.allowlistedContext.noteSubject, 'Factory Dispatch Schedule Update');
    assert.equal(JSON.stringify(noteOut.allowlistedContext).includes('425000'), false);

    const strippedDirect = stripPricingFieldsForPrompt(officialNote) as Record<string, unknown>;
    assert.equal('grandTotal' in strippedDirect, false);
    assert.equal('vatAmount' in strippedDirect, false);
    assert.equal('priceBreakdown' in strippedDirect, false);
  });

  it('includes visible bankDetails and commercial/contact metadata while omitting bankDetails when hidden or on Delivery Notes', () => {
    const withBank = {
      ...sampleQuote,
      payload: {
        ...sampleQuote.payload,
        companyAddress: 'No. 42, Industrial Zone, Katunayake, Sri Lanka',
        companyTaxNumber: 'VAT-LK-99210',
        customerAddress: '100 Galle Road, Colombo 03',
        customerPhone: '+94 11 234 5678',
        customerEmail: 'procurement@apex.lk',
        referencePoNumber: 'PO-2026-8841',
        deliveryLeadTime: '7-10 working days',
        deliveryTerms: 'Ex-Works Katunayake',
        showBankDetails: true,
        bankDetails: {
          bankName: 'Commercial Bank of Ceylon PLC',
          branchName: 'Katunayake Branch',
          accountName: 'Wings Enterprises (Pvt) Ltd',
          accountNumber: '1000456789',
          swiftCode: 'CCEYLKLX',
        },
      },
    };
    const ctx = buildPublicAllowlistedAiContext({
      quoteData: withBank,
      presetData: { config: { showBankDetails: true } },
      verificationConfig: sampleVerificationConfig,
    });
    assert.deepEqual(ctx.bankDetails, {
      bankName: 'Commercial Bank of Ceylon PLC',
      branchName: 'Katunayake Branch',
      accountName: 'Wings Enterprises (Pvt) Ltd',
      accountNumber: '1000456789',
      swiftCode: 'CCEYLKLX',
    });
    assert.equal(ctx.companyAddress, 'No. 42, Industrial Zone, Katunayake, Sri Lanka');
    assert.equal(ctx.companyTaxNumber, 'VAT-LK-99210');
    assert.equal(ctx.customerAddress, '100 Galle Road, Colombo 03');
    assert.equal(ctx.customerPhone, '+94 11 234 5678');
    assert.equal(ctx.purchaseOrderNumber, 'PO-2026-8841');
    assert.equal(ctx.leadTime, '7-10 working days');
    assert.equal(ctx.deliveryTerms, 'Ex-Works Katunayake');

    // Explicitly hidden bank details must be omitted
    const hiddenBankCtx = buildPublicAllowlistedAiContext({
      quoteData: {
        ...withBank,
        payload: { ...withBank.payload, showBankDetails: false },
      },
      presetData: { config: { showBankDetails: false } },
    });
    assert.equal('bankDetails' in hiddenBankCtx, false);

    // Delivery Notes must omit bank details even if bankDetails object exists
    const deliveryNoteCtx = buildPublicAllowlistedAiContext({
      quoteData: {
        ...withBank,
        payload: { ...withBank.payload, documentTitle: 'Delivery Note' },
      },
      presetData: { config: { showBankDetails: true } },
    });
    assert.equal('bankDetails' in deliveryNoteCtx, false);
  });

  it('exposes explicit security isolation and hidden-price system prompt guards', () => {
    assert.equal(PUBLIC_AI_ISOLATION_GUARD.includes('ZERO-LEAK'), true);
    assert.equal(HIDDEN_PRICE_SYSTEM_GUARD.includes('intentionally hidden'), true);
  });
});

describe('parseCustomAiHeaders & normalizeAlternatingTurns', () => {
  it('parses x-byok-* headers cleanly and rejects unsupported providers', () => {
    const parsed = parseCustomAiHeaders({
      'x-byok-provider': 'anthropic',
      'x-byok-model': 'claude-sonnet-4-5',
      'x-byok-key': 'sk-ant-api03-testkeyvalue1234567890',
    });
    assert.deepEqual(parsed, {
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      apiKey: 'sk-ant-api03-testkeyvalue1234567890',
    });

    assert.throws(() =>
      parseCustomAiHeaders({
        'x-byok-provider': 'evil-host',
        'x-byok-model': 'gpt-4o',
        'x-byok-key': 'sk-1234567890abcdefghijkl',
      })
    );
  });

  it('normalizes multi-turn history for Claude by dropping leading assistant greetings and merging consecutive same-role turns', () => {
    const turns = normalizeAlternatingTurns([
      { role: 'assistant', content: 'Hi! How can I help?' },
      { role: 'assistant', content: '   ' },
      { role: 'user', content: 'Create a quotation' },
      { role: 'user', content: 'For Apex Logistics' },
      { role: 'assistant', content: 'Sure, please select the items.' },
      { role: 'assistant', content: 'You can pick from the catalog below.' },
      { role: 'user', content: 'Add 500 pairs of nitrile gloves' },
    ]);

    assert.equal(turns.length, 3);
    assert.equal(turns[0].role, 'user');
    assert.equal(turns[0].content, 'Create a quotation\n\nFor Apex Logistics');
    assert.equal(turns[1].role, 'assistant');
    assert.equal(
      turns[1].content,
      'Sure, please select the items.\n\nYou can pick from the catalog below.'
    );
    assert.equal(turns[2].role, 'user');
    assert.equal(turns[2].content, 'Add 500 pairs of nitrile gloves');
  });

  it('returns fallback user turn when history is empty or only whitespace/assistant turns', () => {
    const emptyTurns = normalizeAlternatingTurns(
      [{ role: 'assistant', content: 'Welcome!' }],
      'Fallback prompt'
    );
    assert.deepEqual(emptyTurns, [{ role: 'user', content: 'Fallback prompt' }]);
  });
});

describe('Patient Live Voice VAD, Sinhala (si-LK) TTS & Verbatim Transcription Helpers', () => {
  it('configures patient automaticActivityDetection with silenceDurationMs >= 1800 and LOW start/end sensitivities', () => {
    const vad = buildGeminiLiveVadConfig();
    assert.equal(vad.automaticActivityDetection.disabled, false);
    assert.equal(
      vad.automaticActivityDetection.startOfSpeechSensitivity,
      StartSensitivity.START_SENSITIVITY_LOW
    );
    assert.equal(
      vad.automaticActivityDetection.endOfSpeechSensitivity,
      EndSensitivity.END_SENSITIVITY_LOW
    );
    assert.equal(vad.automaticActivityDetection.prefixPaddingMs, 350);
    assert.equal(vad.automaticActivityDetection.silenceDurationMs >= 1800, true);
  });

  it('auto-detects Sinhala Unicode script and sets si-LK with calm Sri Lankan Sinhala speaking style', () => {
    const sinhalaText = 'ආයුබෝවන්, මෙම කොටේෂන් පත්‍රයේ මුළු මුදල රුපියල් 425,000 කි.';
    assert.equal(hasSinhalaScript(sinhalaText), true);
    assert.equal(hasSinhalaScript('Hello, the quotation total is LKR 425,000.'), false);

    const autoDetected = resolveTtsSpeechConfig(sinhalaText, 'auto', 'Kore', 1200);
    assert.equal(autoDetected.languageCode, 'si-LK');
    assert.equal(autoDetected.isSinhala, true);
    assert.equal(autoDetected.style.toLowerCase().includes('sinhala'), true);
    assert.equal(autoDetected.style.toLowerCase().includes('calm'), true);

    const explicitSi = resolveTtsSpeechConfig('Total is LKR 425,000', 'si-LK', 'Zephyr', 500);
    assert.equal(explicitSi.languageCode, 'si-LK');
    assert.equal(explicitSi.voiceName, 'Zephyr');

    const english = resolveTtsSpeechConfig('Your quotation is ready for review.', 'en-US', 'Kore', 1200);
    assert.equal(english.languageCode, 'en-US');
    assert.equal(english.isSinhala, false);
    assert.equal(english.style.toLowerCase().includes('calm'), true);

    const cappedPublic = resolveTtsSpeechConfig('A'.repeat(900), 'en-US', 'Kore', 500);
    assert.equal(cappedPublic.cleanText.length, 500);

    const orionAlias = resolveTtsSpeechConfig('Hello from Orion.', 'en-US', 'Orion', 500);
    assert.equal(orionAlias.voiceName, 'Puck');
  });

  it('builds a verbatim transcription prompt preserving Sinhala, Singlish, and complete long sentences', () => {
    const promptSi = buildVerbatimTranscriptionPrompt('si-LK');
    assert.equal(promptSi.includes('සිංහල'), true);
    assert.equal(promptSi.includes('VERBATIM'), true);
    assert.equal(promptSi.includes('Do NOT summarize'), true);
  });

  it('issues single-use server Live voice session tickets and rejects replay or unknown tickets', () => {
    const ticket = issueLiveVoiceTicket({
      mode: 'public',
      systemInstruction: 'Allowlisted public prompt',
      voiceName: 'Kore',
      language: 'si-LK',
    });
    assert.equal(ticket.startsWith('wlive_'), true);
    assert.equal(ticket.length > 30, true);

    const consumed = consumeLiveVoiceTicket(ticket);
    assert.ok(consumed);
    assert.equal(consumed.mode, 'public');
    assert.equal(consumed.voiceName, 'Kore');
    assert.equal(consumed.language, 'si-LK');
    assert.equal(consumed.systemInstruction, 'Allowlisted public prompt');

    // Replay must fail (single-use)
    assert.equal(consumeLiveVoiceTicket(ticket), null);
    // Unknown or blank ticket must fail
    assert.equal(consumeLiveVoiceTicket('wlive_invalid'), null);
    assert.equal(consumeLiveVoiceTicket(''), null);
  });
});
