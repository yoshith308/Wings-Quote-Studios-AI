import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  stripHeavyMediaForPrompt,
  isPublicDocumentPricingHidden,
  stripPricingFieldsForPrompt,
  preparePublicSnapshotForAi,
} from './aiPromptSanitizer.ts';
import { parseCustomAiHeaders } from './customAiProxy.ts';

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

describe('isPublicDocumentPricingHidden & preparePublicSnapshotForAi', () => {
  const sampleQuote = {
    quoteNumber: 'WE-DN-2026-011',
    currency: 'LKR',
    grandTotal: 425000,
    grandTotalLkr: 425000,
    vatAmount: 64830,
    priceBreakdown: [{ label: 'Subtotal', value: 360170 }],
    clientApproval: {
      approved: true,
      signerName: 'Nimal',
      lockedGrandTotal: 425000,
      lockedGrandTotalLkr: 425000,
    },
    payload: {
      documentMode: 'quotation',
      documentTitle: 'Quotation',
      customerName: 'Apex Logistics',
      taxRatePercent: 18,
      globalDiscountPercent: 5,
      freightChargeLkr: 8500,
      presetOverrides: {
        showItemUnitPrice: true,
        showItemLineTotal: true,
      },
      lineItems: [
        {
          id: '1',
          name: 'Heavy Duty Safety Gloves',
          quantity: 100,
          unit: 'Pairs',
          unitPrice: 4250,
          unitPriceLkr: 4250,
          discount: 21250,
          discountPercent: 5,
          lineTotal: 403750,
          imageDataUrl: `data:image/jpeg;base64,${'X'.repeat(500)}`,
        },
      ],
    },
  };

  it('preserves pricing on standard quotations when unit prices and totals are visible', () => {
    const presetData = {
      config: { showItemUnitPrice: true, showItemLineTotal: true },
    };
    assert.equal(isPublicDocumentPricingHidden(sampleQuote, presetData), false);

    const prepared = preparePublicSnapshotForAi({ quoteData: sampleQuote, presetData });
    assert.equal(prepared.pricingHidden, false);
    const quoteOut = prepared.safeQuoteData as Record<string, unknown>;
    assert.equal(quoteOut.grandTotal, 425000);
    const items = (quoteOut.payload as Record<string, unknown>).lineItems as Array<
      Record<string, unknown>
    >;
    assert.equal(items[0].unitPrice, 4250);
    assert.equal(items[0].imageDataUrl, '[omitted-media]');
  });

  it('physically deletes ALL pricing fields when showItemUnitPrice is false', () => {
    const hiddenQuote = {
      ...sampleQuote,
      payload: {
        ...sampleQuote.payload,
        presetOverrides: { showItemUnitPrice: false, showItemLineTotal: true },
      },
    };
    const prepared = preparePublicSnapshotForAi({ quoteData: hiddenQuote, presetData: null });
    assert.equal(prepared.pricingHidden, true);

    const serialized = JSON.stringify(prepared.safeQuoteData);
    assert.equal(serialized.includes('425000'), false);
    assert.equal(serialized.includes('4250'), false);
    assert.equal(serialized.includes('64830'), false);
    assert.equal(serialized.includes('360170'), false);
    assert.equal(serialized.includes('unitPrice'), false);
    assert.equal(serialized.includes('discount'), false);
    assert.equal(serialized.includes('lineTotal'), false);
    assert.equal(serialized.includes('vatAmount'), false);
    assert.equal(serialized.includes('priceBreakdown'), false);
    assert.equal(serialized.includes('grandTotal'), false);
    assert.equal(serialized.includes('freightChargeLkr'), false);
    assert.equal(serialized.includes('taxRatePercent'), false);
    assert.equal(serialized.includes('lockedGrandTotal'), false);
    assert.equal(serialized.includes('Heavy Duty Safety Gloves'), true);
  });

  it('physically deletes ALL pricing fields on Delivery Notes and Official Notes without explicit unit prices', () => {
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
    assert.equal(JSON.stringify(dnOut.safeQuoteData).includes('425000'), false);

    const officialNote = {
      ...sampleQuote,
      payload: {
        ...sampleQuote.payload,
        documentMode: 'note',
        documentTitle: 'Official Notice',
        presetOverrides: {},
      },
    };
    assert.equal(isPublicDocumentPricingHidden(officialNote, null), true);
    const strippedDirect = stripPricingFieldsForPrompt(officialNote) as Record<string, unknown>;
    assert.equal('grandTotal' in strippedDirect, false);
    assert.equal('vatAmount' in strippedDirect, false);
    assert.equal('priceBreakdown' in strippedDirect, false);
  });
});

describe('parseCustomAiHeaders', () => {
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
});
