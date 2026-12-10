import test from 'node:test';
import assert from 'node:assert/strict';
import type { Quotation } from '../types';
import {
  QR_PALETTE_PRESETS,
  QR_LOGO_BRANDING_STYLES,
  getQrPalette,
  getQrLogoBrandingStyle,
  buildQrDownloadFilename,
  buildQrVerificationMeta,
  resolveEffectiveQrErrorCorrectionLevel,
  resolveQrModalVerificationStatus,
} from './qrCodeGenerator';

const SAMPLE_QUOTE: Quotation = {
  id: 'q_test_1',
  ownerId: 'owner_1',
  quoteNumber: 'WE-Q-2612-100042',
  publicShareId: 'share_verify_42',
  presetId: 'preset_official',
  currency: 'LKR',
  exchangeRate: 1,
  grandTotal: 150000,
  grandTotalLkr: 150000,
  status: 'Draft',
  createdAt: '2026-12-06T00:00:00.000Z',
  updatedAt: '2026-12-06T00:00:00.000Z',
  payload: {
    title: 'QUOTATION',
    documentMode: 'quotation',
    companyName: 'Wings Enterprises',
    companyAddress: 'Biyagama EPZ',
    companyPhone: '+94 11 248 9200',
    companyEmail: 'sales@wingsenterprises.lk',
    companyTaxNumber: 'VAT-LK-114892045-7000',
    customerName: 'Primo Lanka',
    customerContact: 'Nimal',
    customerEmail: 'buyer@primolanka.lk',
    customerPhone: '+94 77 000 0000',
    customerAddress: 'Colombo',
    customerTaxNumber: 'VAT-999',
    issueDate: '2026-12-06',
    validUntil: '2026-12-20',
    taxRatePercent: 18,
    vatEnabled: true,
    freightChargeLkr: 0,
    globalDiscountPercent: 0,
    paymentTerms: '50% advance',
    notes: '',
    footerDisclaimer: '',
    lineItems: [],
    signature: {
      mode: 'drawn',
      signerName: 'Wings Operator',
      signerTitle: 'Director',
      drawnDataUrl: '',
      uploadedDataUrl: '',
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    },
    presetOverrides: {},
    auditLog: [],
  },
};

test('getQrPalette returns matching preset and falls back to ocean', () => {
  assert.equal(QR_PALETTE_PRESETS.length, 3);
  assert.equal(getQrPalette('emerald').dark, '#047857');
  assert.equal(getQrPalette('obsidian').dark, '#0f172a');
  assert.equal(getQrPalette('ocean').dark, '#0369a1');
});

test('buildQrDownloadFilename sanitizes quote numbers per workspace mode', () => {
  assert.equal(buildQrDownloadFilename('WE-Q-2612-100042', 'quotation'), 'Quotation-QR-WE-Q-2612-100042.png');
  assert.equal(buildQrDownloadFilename('WE-INV/2026 99', 'invoice'), 'Invoice-QR-WE-INV-2026-99.png');
  assert.equal(buildQrDownloadFilename('WE-NTC-01', 'note'), 'Notice-QR-WE-NTC-01.png');
});

test('buildQrVerificationMeta builds active public share URL and deterministic authenticity fingerprint', () => {
  const meta = buildQrVerificationMeta({
    origin: 'https://ais-dev-example123.asia-southeast1.run.app',
    shareId: 'share_verify_42',
    quotation: SAMPLE_QUOTE,
    documentMode: 'quotation',
  });

  assert.equal(
    meta.shareUrl,
    'https://ais-dev-example123.asia-southeast1.run.app/?quote=share_verify_42'
  );
  assert.match(meta.fingerprint, /^WE-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);
  assert.equal(meta.documentLabel, 'Quotation');
  assert.equal(meta.scanCaption, 'Scan to Verify Live Quote');
  assert.equal(meta.downloadFilename, 'Quotation-QR-WE-Q-2612-100042.png');
});

test('computeAuthenticityFingerprint matches normalized public portal hash even when customerName is blank', async () => {
  const { computeQuoteFingerprint, normalizePublicQuoteSnapshot } = await import(
    './publicQuoteNormalizer'
  );
  const { computeAuthenticityFingerprint } = await import('./qrCodeGenerator');
  const blankClientQuote: Quotation = {
    ...SAMPLE_QUOTE,
    payload: { ...SAMPLE_QUOTE.payload, customerName: '' },
  };
  const builderHash = computeAuthenticityFingerprint(blankClientQuote, 'share_blank_1');
  const portalSnapshot = normalizePublicQuoteSnapshot({
    shareId: 'share_blank_1',
    ownerId: blankClientQuote.ownerId,
    quoteNumber: blankClientQuote.quoteNumber,
    quoteData: blankClientQuote,
  });
  assert.ok(portalSnapshot);
  assert.equal(builderHash, computeQuoteFingerprint(portalSnapshot));
});

test('resolveQrModalVerificationStatus classifies publishing, active, local, and pending states', () => {
  assert.deepEqual(
    resolveQrModalVerificationStatus({
      publishing: true,
      shareUrl: 'https://wings.example/?quote=q1',
      syncedToCloud: false,
    }),
    {
      state: 'publishing',
      label: 'Syncing Verification…',
      detail: 'Publishing live snapshot to verification portal…',
      canTestScan: false,
    }
  );

  assert.deepEqual(
    resolveQrModalVerificationStatus({
      publishing: false,
      shareUrl: 'https://wings.example/?quote=q1',
      syncedToCloud: true,
    }),
    {
      state: 'active',
      label: 'Verification Active',
      detail: 'Published & verified live on cloud portal.',
      canTestScan: true,
    }
  );

  assert.deepEqual(
    resolveQrModalVerificationStatus({
      publishing: false,
      shareUrl: 'https://wings.example/?quote=q1',
      syncedToCloud: false,
      notice: 'Local preview ready.',
    }),
    {
      state: 'local',
      label: 'Verification Active',
      detail: 'Local preview ready.',
      canTestScan: true,
    }
  );

  assert.deepEqual(
    resolveQrModalVerificationStatus({
      publishing: false,
      shareUrl: '',
      syncedToCloud: false,
    }),
    {
      state: 'pending',
      label: 'Verification Pending',
      detail: 'Publish snapshot to activate scannable QR verification.',
      canTestScan: false,
    }
  );
});

test('QR_LOGO_BRANDING_STYLES provides Minimal, Classic, and Professional options with automatic ECC H protection', async () => {
  assert.deepEqual(
    QR_LOGO_BRANDING_STYLES.map((s) => s.id),
    ['minimal', 'classic', 'professional']
  );
  assert.deepEqual(
    QR_LOGO_BRANDING_STYLES.map((s) => s.label),
    ['Minimal', 'Classic', 'Professional']
  );

  // Minimal keeps requested ECC and does not embed a center logo
  assert.equal(getQrLogoBrandingStyle('minimal').embedsLogo, false);
  assert.equal(resolveEffectiveQrErrorCorrectionLevel('M', 'minimal'), 'M');
  assert.equal(resolveEffectiveQrErrorCorrectionLevel('Q', 'minimal'), 'Q');

  // Classic & Professional embed logos and automatically protect scan reliability with ECC H
  assert.equal(getQrLogoBrandingStyle('classic').embedsLogo, true);
  assert.equal(getQrLogoBrandingStyle('classic').showsOuterFrame, false);
  assert.equal(resolveEffectiveQrErrorCorrectionLevel('M', 'classic'), 'H');

  assert.equal(getQrLogoBrandingStyle('professional').embedsLogo, true);
  assert.equal(getQrLogoBrandingStyle('professional').showsOuterFrame, true);
  assert.equal(resolveEffectiveQrErrorCorrectionLevel('Q', 'professional'), 'H');

  // Unknown value safely falls back to classic
  assert.equal(getQrLogoBrandingStyle('unknown' as never).id, 'classic');

  // normalizeQrVerificationConfig preserves valid styles and defaults invalid ones to classic
  const { normalizeQrVerificationConfig } = await import('./publicQuoteNormalizer');
  assert.equal(normalizeQrVerificationConfig({ qrLogoStyle: 'minimal' }).qrLogoStyle, 'minimal');
  assert.equal(
    normalizeQrVerificationConfig({ qrLogoStyle: 'professional' }).qrLogoStyle,
    'professional'
  );
  assert.equal(normalizeQrVerificationConfig({}).qrLogoStyle, 'classic');
});


