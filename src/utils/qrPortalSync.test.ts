import test from 'node:test';
import assert from 'node:assert/strict';
import type { PublicQuoteSnapshot, QrVerificationConfig, Quotation } from '../types';
import { DEFAULT_QR_VERIFICATION } from './defaultPresets';
import { computeQuoteFingerprint, normalizePublicQuoteSnapshot } from './publicQuoteNormalizer';
import {
  applyVerificationConfigToSnapshotMap,
  collectPropagatableShareIds,
  FACTORY_PLACEHOLDER_EMAIL,
  FACTORY_PLACEHOLDER_PHONE,
  FACTORY_PLACEHOLDER_WHATSAPP,
  resolvePortalHeaderBranding,
  resolvePublicPortalContactDetails,
  syncCompanyContactsIntoQrConfig,
} from './qrPortalSync';

function makeSnapshot(
  shareId: string,
  ownerId: string,
  quoteNumber: string,
  mode: 'quotation' | 'invoice' | 'note'
): PublicQuoteSnapshot {
  const snap = normalizePublicQuoteSnapshot({
    shareId,
    ownerId,
    quoteNumber,
    createdAt: '2026-01-10T08:00:00.000Z',
    updatedAt: '2026-01-10T08:00:00.000Z',
    quoteData: {
      id: `doc_${shareId}`,
      ownerId,
      quoteNumber,
      publicShareId: shareId,
      currency: 'LKR',
      exchangeRate: 1,
      grandTotal: 45000,
      grandTotalLkr: 45000,
      payload: {
        documentMode: mode,
        title: mode === 'invoice' ? 'INVOICE' : mode === 'note' ? 'OFFICIAL NOTICE' : 'QUOTATION',
        customerName: 'Primo Lanka',
      } as Quotation['payload'],
    } as Quotation,
    verificationConfig: { ...DEFAULT_QR_VERIFICATION },
  });
  assert.ok(snap);
  return snap;
}

test('collectPropagatableShareIds gathers Quote, Invoice, and Notice shareIds for owner while excluding foreign accounts', () => {
  const localMap: Record<string, PublicQuoteSnapshot> = {
    share_quote_1: makeSnapshot('share_quote_1', 'user_a', 'WE-Q-2612-100001', 'quotation'),
    share_inv_1: makeSnapshot('share_inv_1', 'user_a', 'WE-INV-2612-500001', 'invoice'),
    share_ntc_1: makeSnapshot('share_ntc_1', 'user_a', 'WE-NTC-2612-900001', 'note'),
    share_other_user: makeSnapshot('share_other_user', 'user_b', 'WE-Q-2612-100099', 'quotation'),
  };

  const ids = collectPropagatableShareIds(
    [
      { publicShareId: 'share_quote_1', ownerId: 'user_a' },
      { publicShareId: 'share_extra_cloud', ownerId: 'user_a' },
      { publicShareId: 'share_foreign_record', ownerId: 'user_b' },
    ],
    localMap,
    'user_a'
  );

  assert.deepEqual(ids.sort(), [
    'share_extra_cloud',
    'share_inv_1',
    'share_ntc_1',
    'share_quote_1',
  ]);
});

test('applyVerificationConfigToSnapshotMap updates all Quotes, Invoices, and Notices in-place without altering shareId, createdAt, or authenticity fingerprint', () => {
  const quoteSnap = makeSnapshot('share_q_101', 'user_a', 'WE-Q-2612-100001', 'quotation');
  const invSnap = makeSnapshot('share_i_501', 'user_a', 'WE-INV-2612-500001', 'invoice');
  const ntcSnap = makeSnapshot('share_n_901', 'user_a', 'WE-NTC-2612-900001', 'note');
  const foreignSnap = makeSnapshot('share_foreign', 'user_b', 'WE-Q-2612-100099', 'quotation');

  const beforeFingerprints = {
    q: computeQuoteFingerprint(quoteSnap),
    i: computeQuoteFingerprint(invSnap),
    n: computeQuoteFingerprint(ntcSnap),
  };

  const nextCfg: QrVerificationConfig = {
    ...DEFAULT_QR_VERIFICATION,
    portalTitle: 'Wings Global Export Verification',
    verifiedBadgeText: 'ISO-9001 Verified Live',
    accentColor: '#059669',
    announcementBanner: 'Priority Colombo Port Dispatch Enabled',
    allowClientCsvExport: false,
  };

  const nowIso = '2026-12-07T09:30:00.000Z';
  const result = applyVerificationConfigToSnapshotMap(
    {
      share_q_101: quoteSnap,
      share_i_501: invSnap,
      share_n_901: ntcSnap,
      share_foreign: foreignSnap,
    },
    ['share_q_101', 'share_i_501', 'share_n_901'],
    nextCfg,
    nowIso
  );

  assert.deepEqual(result.updatedShareIds.sort(), ['share_i_501', 'share_n_901', 'share_q_101']);

  for (const [id, prevFp] of [
    ['share_q_101', beforeFingerprints.q],
    ['share_i_501', beforeFingerprints.i],
    ['share_n_901', beforeFingerprints.n],
  ] as const) {
    const updated = result.nextMap[id];
    assert.equal(updated.shareId, id);
    assert.equal(updated.createdAt, '2026-01-10T08:00:00.000Z');
    assert.equal(updated.updatedAt, nowIso);
    assert.equal(updated.verificationConfig.portalTitle, 'Wings Global Export Verification');
    assert.equal(updated.verificationConfig.verifiedBadgeText, 'ISO-9001 Verified Live');
    assert.equal(updated.verificationConfig.accentColor, '#059669');
    assert.equal(
      updated.verificationConfig.announcementBanner,
      'Priority Colombo Port Dispatch Enabled'
    );
    assert.equal(updated.verificationConfig.allowClientCsvExport, false);
    assert.equal(computeQuoteFingerprint(updated), prevFp);
  }

  // Foreign user snapshot must stay completely untouched
  assert.equal(
    result.nextMap.share_foreign.verificationConfig.portalTitle,
    DEFAULT_QR_VERIFICATION.portalTitle
  );
  assert.equal(result.nextMap.share_foreign.updatedAt, '2026-01-10T08:00:00.000Z');
});

test('resolvePortalHeaderBranding applies custom user portal settings across Quote, Invoice, and Notice while adapting defaults cleanly', () => {
  const defaultInv = resolvePortalHeaderBranding(DEFAULT_QR_VERIFICATION, 'invoice');
  assert.equal(defaultInv.portalTitle, 'Official Live Invoice Verification');
  assert.equal(defaultInv.verifiedBadgeText, 'Authentic Official Invoice');

  const defaultNote = resolvePortalHeaderBranding(DEFAULT_QR_VERIFICATION, 'note');
  assert.equal(defaultNote.portalTitle, 'Official Live Note Verification');
  assert.equal(defaultNote.verifiedBadgeText, 'Authentic Official Note');

  const customCfg: Partial<QrVerificationConfig> = {
    ...DEFAULT_QR_VERIFICATION,
    portalTitle: 'Wings Enterprise Trade Hub',
    verifiedBadgeText: 'Certified Official Record',
    aiGreeting: 'Hi! Ask me anything about this Wings document.',
  };

  for (const mode of ['quotation', 'invoice', 'note'] as const) {
    const resolved = resolvePortalHeaderBranding(customCfg, mode);
    assert.equal(resolved.portalTitle, 'Wings Enterprise Trade Hub');
    assert.equal(resolved.verifiedBadgeText, 'Certified Official Record');
    assert.equal(resolved.aiGreeting, 'Hi! Ask me anything about this Wings document.');
  }

  // Intentionally cleared header fields stay blank
  const cleared = resolvePortalHeaderBranding(
    { portalTitle: '', verifiedBadgeText: '', aiGreeting: '' },
    'quotation'
  );
  assert.equal(cleared.portalTitle, '');
  assert.equal(cleared.verifiedBadgeText, '');
  assert.equal(cleared.aiGreeting, '');
});

test('resolvePublicPortalContactDetails prefers real user contact details over untouched factory placeholders', () => {
  // Untouched factory phone + custom WhatsApp -> displays custom WhatsApp instead of +94 11 248 9200
  const waOverride = resolvePublicPortalContactDetails(
    {
      contactPhone: FACTORY_PLACEHOLDER_PHONE,
      contactWhatsApp: '+94 76 319 2778',
      contactEmail: FACTORY_PLACEHOLDER_EMAIL,
    },
    '',
    'orders@customcompany.lk'
  );
  assert.equal(waOverride.displayPhone, '+94 76 319 2778');
  assert.equal(waOverride.cleanWhatsAppDigits, '94763192778');
  assert.equal(waOverride.displayEmail, 'orders@customcompany.lk');

  // Explicit custom phone & email always win
  const explicit = resolvePublicPortalContactDetails(
    {
      contactPhone: '+94 71 999 8888',
      contactWhatsApp: '+94 76 319 2778',
      contactEmail: 'support@realbiz.com',
    },
    '+94 11 555 0000',
    'fallback@realbiz.com'
  );
  assert.equal(explicit.displayPhone, '+94 71 999 8888');
  assert.equal(explicit.cleanWhatsAppDigits, '94763192778');
  assert.equal(explicit.displayEmail, 'support@realbiz.com');

  // Empty everywhere stays empty (never hardcodes factory dummy values)
  const empty = resolvePublicPortalContactDetails(
    { contactPhone: '', contactWhatsApp: '', contactEmail: '' },
    '',
    ''
  );
  assert.equal(empty.displayPhone, '');
  assert.equal(empty.displayEmail, '');
  assert.equal(empty.cleanWhatsAppDigits, '');
});

test('syncCompanyContactsIntoQrConfig updates empty or factory-default QR contacts without overwriting custom QR overrides', () => {
  const fromFactory = syncCompanyContactsIntoQrConfig(
    {
      ...DEFAULT_QR_VERIFICATION,
      contactPhone: FACTORY_PLACEHOLDER_PHONE,
      contactWhatsApp: FACTORY_PLACEHOLDER_WHATSAPP,
      contactEmail: FACTORY_PLACEHOLDER_EMAIL,
    },
    '+94 76 319 2778',
    'sales@myfactory.lk'
  );
  assert.equal(fromFactory.contactPhone, '+94 76 319 2778');
  assert.equal(fromFactory.contactWhatsApp, '+94 76 319 2778');
  assert.equal(fromFactory.contactEmail, 'sales@myfactory.lk');

  // Custom QR-specific overrides must NOT be clobbered when Company Profile saves
  const customPreserved = syncCompanyContactsIntoQrConfig(
    {
      ...DEFAULT_QR_VERIFICATION,
      contactPhone: '+94 77 123 4567',
      contactWhatsApp: '+94 77 765 4321',
      contactEmail: 'qr-desk@myfactory.lk',
    },
    '+94 76 319 2778',
    'hq@myfactory.lk'
  );
  assert.equal(customPreserved.contactPhone, '+94 77 123 4567');
  assert.equal(customPreserved.contactWhatsApp, '+94 77 765 4321');
  assert.equal(customPreserved.contactEmail, 'qr-desk@myfactory.lk');
});

