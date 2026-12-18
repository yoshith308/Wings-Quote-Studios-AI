import test from 'node:test';
import assert from 'node:assert/strict';
import {
  amountToWords,
  computeQuoteFingerprint,
  computeValidityCountdown,
  normalizePublicQuoteSnapshot,
  normalizeQrVerificationConfig,
} from './publicQuoteNormalizer';
import { PublicQuoteSnapshot } from '../types';

test('normalizePublicQuoteSnapshot returns null for empty or invalid input', () => {
  assert.equal(normalizePublicQuoteSnapshot(null), null);
  assert.equal(normalizePublicQuoteSnapshot(undefined), null);
  assert.equal(normalizePublicQuoteSnapshot({ shareId: 'q_123' }), null);
});

test('normalizePublicQuoteSnapshot safely hydrates legacy partial snapshots without throwing', () => {
  const legacyRaw = {
    shareId: 'q_legacy_01',
    quoteNumber: 'WE-Q-2611-0009',
    quoteData: {
      id: 'qt_1',
      quoteNumber: 'WE-Q-2611-0009',
      currency: 'LKR',
      payload: {
        customerName: 'Lanka Safety Supplies',
        lineItems: [
          {
            id: 'li_1',
            name: '13G Nylon Grip Glove',
            sku: 'WE-NYL-13G',
            quantity: 500,
            unit: 'Pair',
            unitPriceLkr: 240,
          },
        ],
      },
    },
    presetData: {
      id: 'preset_legacy',
      name: 'Legacy Official',
      config: {
        showLogo: true,
      },
    },
  } as unknown as Partial<PublicQuoteSnapshot>;

  const normalized = normalizePublicQuoteSnapshot(legacyRaw);
  assert.ok(normalized);
  assert.equal(normalized.shareId, 'q_legacy_01');
  assert.equal(normalized.quoteData.exchangeRate, 1);
  assert.equal(normalized.quoteData.payload.lineItems.length, 1);
  assert.equal(normalized.quoteData.payload.lineItems[0].unitMultiplier, 1);
  assert.equal(normalized.quoteData.payload.signature.transform.scale, 1);
  assert.equal(normalized.presetData.config.logoTransform.opacity, 1);
  assert.equal(normalized.presetData.config.bottomBorderTransform.scale, 1);
  assert.equal(normalized.presetData.config.layoutDensity, 'balanced');
  assert.equal(normalized.presetData.config.cornerStyle, 'rounded');
  assert.equal(normalized.presetData.config.showItemNumbers, true);
  assert.equal(normalized.presetData.config.showSkuColumn, true);
  assert.equal(normalized.verificationConfig.allowVolumeSimulator, true);
  assert.equal(normalized.verificationConfig.enableClientResponseActions, true);
  assert.equal(normalized.verificationConfig.showVerificationHash, true);
  assert.equal(normalized.verificationConfig.allowClientCsvExport, true);
  assert.equal(normalized.verificationConfig.showValidityCountdown, true);
  assert.equal(normalized.verificationConfig.showQuickSummaryCards, true);
  assert.equal(normalized.verificationConfig.portalHeaderStyle, 'glass-pill');
  assert.equal(normalized.verificationConfig.portalTintStyle, 'crystal');
});

test('normalizePublicQuoteSnapshot preserves custom commercial fields and QR portal options', () => {
  const rich = normalizePublicQuoteSnapshot({
    shareId: 'q_rich_99',
    quoteNumber: 'WE-Q-2612-0099',
    quoteData: {
      id: 'qt_99',
      ownerId: 'u_1',
      quoteNumber: 'WE-Q-2612-0099',
      status: 'Sent',
      currency: 'USD',
      exchangeRate: 0.0033,
      customerId: 'c_1',
      presetId: 'preset_official_wings',
      publicShareId: 'q_rich_99',
      grandTotal: 4500,
      grandTotalLkr: 1363636,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      payload: {
        customerName: 'Global PPE Distributors',
        incoterms: 'FOB Colombo Port',
        packingSpec: '12 pairs/polybag, 300/carton',
        preparedByName: 'Kasun Perera',
        preparedByPhone: '+94 77 248 9200',
        customFields: [{ label: 'HS Code', value: '6116.92' }],
        lineItems: [],
      } as unknown as PublicQuoteSnapshot['quoteData']['payload'],
    },
    presetData: {
      id: 'p_1',
      name: 'Executive',
      config: {
        paperFrameStyle: 'corner-brackets',
        layoutDensity: 'executive',
        cornerStyle: 'pill-headers',
        showTotalInWords: true,
        showPreparedBy: true,
      },
    } as unknown as PublicQuoteSnapshot['presetData'],
    verificationConfig: {
      portalTitle: 'Wings Export Portal',
      announcementBanner: 'Priority Air Freight Ready',
      customCtaLabel: 'Download QA Spec',
      customCtaUrl: 'https://wingsenterprises.lk/spec',
      portalHeaderStyle: 'centered-executive',
      portalTintStyle: 'ocean',
      allowClientCsvExport: true,
      showValidityCountdown: true,
      showQuickSummaryCards: true,
    } as unknown as PublicQuoteSnapshot['verificationConfig'],
  });

  assert.ok(rich);
  assert.equal(rich.quoteData.payload.incoterms, 'FOB Colombo Port');
  assert.equal(rich.quoteData.payload.packingSpec, '12 pairs/polybag, 300/carton');
  assert.equal(rich.quoteData.payload.preparedByName, 'Kasun Perera');
  assert.equal(rich.quoteData.payload.customFields?.[0]?.label, 'HS Code');
  assert.equal(rich.presetData.config.paperFrameStyle, 'corner-brackets');
  assert.equal(rich.presetData.config.layoutDensity, 'executive');
  assert.equal(rich.presetData.config.cornerStyle, 'pill-headers');
  assert.equal(rich.presetData.config.showTotalInWords, true);
  assert.equal(rich.verificationConfig.announcementBanner, 'Priority Air Freight Ready');
  assert.equal(rich.verificationConfig.portalHeaderStyle, 'centered-executive');
  assert.equal(rich.verificationConfig.portalTintStyle, 'ocean');
});

test('computeQuoteFingerprint produces deterministic WE-XXXX-XXXX-XXXX verification code', () => {
  const snap = normalizePublicQuoteSnapshot({
    shareId: 'q_verify_77',
    quoteNumber: 'WE-Q-2612-0042',
    quoteData: {
      id: 'qt_42',
      ownerId: 'u_1',
      quoteNumber: 'WE-Q-2612-0042',
      status: 'Sent',
      currency: 'LKR',
      exchangeRate: 1,
      customerId: 'c_1',
      presetId: 'preset_official_wings',
      publicShareId: 'q_verify_77',
      grandTotal: 120000,
      grandTotalLkr: 120000,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      payload: {
        customerName: 'Colombo Port Logistics',
        lineItems: [
          {
            id: 'li_1',
            name: '7G Cotton Knitted Glove',
            sku: 'WE-COT-7G',
            quantity: 1000,
            unit: 'Pair',
            unitMultiplier: 1,
            unitPriceLkr: 120,
            discountPercent: 0,
          },
        ],
      } as PublicQuoteSnapshot['quoteData']['payload'],
    },
  });

  assert.ok(snap);
  const hash1 = computeQuoteFingerprint(snap);
  const hash2 = computeQuoteFingerprint(snap);
  assert.equal(hash1, hash2);
  assert.match(hash1, /^WE-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
});

test('computeValidityCountdown classifies active, expiring, and expired dates accurately', () => {
  const now = new Date('2026-12-01T12:00:00.000Z');
  const active = computeValidityCountdown('2026-12-15', now);
  assert.equal(active.status, 'active');
  assert.equal(active.daysRemaining, 14);

  const soon = computeValidityCountdown('2026-12-03', now);
  assert.equal(soon.status, 'expiring');
  assert.equal(soon.daysRemaining, 2);

  const expired = computeValidityCountdown('2026-11-28', now);
  assert.equal(expired.status, 'expired');
  assert.ok(expired.daysRemaining < 0);
});

test('amountToWords converts currency totals into readable commercial text', () => {
  assert.equal(amountToWords(125000, 'LKR'), 'LKR One Hundred Twenty-Five Thousand Only');
  assert.equal(amountToWords(42.5, 'USD'), 'USD Forty-Two and 50/100 Only');
  assert.equal(amountToWords(0, 'LKR'), 'LKR Zero Only');
});

test('normalizePublicQuoteSnapshot preserves invoice documentMode, invoice metadata, and textAlignment', () => {
  const inv = normalizePublicQuoteSnapshot({
    shareId: 'inv_live_01',
    quoteNumber: 'WE-INV-2612-0008',
    quoteData: {
      id: 'inv_8',
      ownerId: 'u_1',
      quoteNumber: 'WE-INV-2612-0008',
      status: 'Sent',
      currency: 'LKR',
      exchangeRate: 1,
      customerId: 'c_1',
      presetId: 'preset_wings_official_invoice',
      publicShareId: 'inv_live_01',
      grandTotal: 14500,
      grandTotalLkr: 14500,
      createdAt: '2026-12-03T00:00:00.000Z',
      updatedAt: '2026-12-03T00:00:00.000Z',
      payload: {
        title: 'INVOICE',
        documentMode: 'invoice',
        invoiceNumber: 'WE-INV-2612-0008',
        invoiceDueDate: '2026-12-17',
        invoicePoNumber: 'PO-INV-2612-0008',
        showPoNumberOnInvoice: true,
        showDueDateOnInvoice: true,
        vatEnabled: false,
        customerName: 'Apex Industrial Buyers',
        lineItems: [],
      } as unknown as PublicQuoteSnapshot['quoteData']['payload'],
    },
    presetData: {
      id: 'preset_wings_official_invoice',
      name: 'Wings Official Commercial Invoice',
      config: {
        documentMode: 'invoice',
        textAlignment: 'center',
        showBankDetails: true,
        showVatNumber: false,
      },
    } as unknown as PublicQuoteSnapshot['presetData'],
  });

  assert.ok(inv);
  assert.equal(inv.quoteData.payload.documentMode, 'invoice');
  assert.equal(inv.quoteData.payload.invoiceNumber, 'WE-INV-2612-0008');
  assert.equal(inv.quoteData.payload.invoiceDueDate, '2026-12-17');
  assert.equal(inv.quoteData.payload.invoicePoNumber, 'PO-INV-2612-0008');
  assert.equal(inv.quoteData.payload.showPoNumberOnInvoice, true);
  assert.equal(inv.quoteData.payload.showDueDateOnInvoice, true);
  assert.equal(inv.presetData.config.documentMode, 'invoice');
  assert.equal(inv.presetData.config.textAlignment, 'center');
});

test('normalizeQrVerificationConfig preserves intentionally cleared empty strings instead of reverting to hardcoded defaults', () => {
  const cleared = normalizeQrVerificationConfig({
    portalTitle: '',
    verifiedBadgeText: '',
    supportNote: '',
    inquiryHeading: '',
    bannerSubtitle: '',
    footerEncryptionBadge: '',
    aiGreeting: '',
    contactPhone: '',
    contactEmail: '',
    contactWhatsApp: '',
  });

  assert.equal(cleared.portalTitle, '');
  assert.equal(cleared.verifiedBadgeText, '');
  assert.equal(cleared.supportNote, '');
  assert.equal(cleared.inquiryHeading, '');
  assert.equal(cleared.bannerSubtitle, '');
  assert.equal(cleared.footerEncryptionBadge, '');
  assert.equal(cleared.aiGreeting, '');
  assert.equal(cleared.contactPhone, '');
  assert.equal(cleared.contactEmail, '');
  assert.equal(cleared.contactWhatsApp, '');

  const omitted = normalizeQrVerificationConfig({});
  assert.ok(omitted.portalTitle.length > 0);
  assert.ok(omitted.verifiedBadgeText.length > 0);
  assert.ok(omitted.supportNote.length > 0);
  assert.ok(omitted.inquiryHeading && omitted.inquiryHeading.length > 0);
  assert.ok(omitted.bannerSubtitle && omitted.bannerSubtitle.length > 0);
  assert.ok(omitted.footerEncryptionBadge && omitted.footerEncryptionBadge.length > 0);
  assert.equal(omitted.contactPhone, '');
  assert.equal(omitted.contactEmail, '');
  assert.equal(omitted.contactWhatsApp, '');
});


