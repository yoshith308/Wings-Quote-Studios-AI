import test from 'node:test';
import assert from 'node:assert/strict';
import type { PublicQuoteSnapshot } from '../types';
import {
  buildPublicShareUrl,
  isInvoiceDocument,
  isNoticeDocument,
  resolveAppRouteLock,
  resolveDocumentMode,
  resolveDynamicQrLabel,
  resolvePublicShareOrigin,
  resolvePublicUnavailableState,
  resolveStrictPersistentShareId,
  setVerifiedPublicShareOrigin,
} from './quoteShareState';

test('resolveStrictPersistentShareId strictly preserves saved shareId across edits', () => {
  let generated = 0;
  const id = resolveStrictPersistentShareId({
    existingSavedShareId: 'share_fixed_001',
    currentShareId: 'share_temp_999',
    isExistingSavedQuotation: true,
    generateId: () => {
      generated += 1;
      return 'share_new_888';
    },
  });
  assert.equal(id, 'share_fixed_001');
  assert.equal(generated, 0);
});

test('resolveStrictPersistentShareId keeps current valid shareId on first save', () => {
  let generated = 0;
  const id = resolveStrictPersistentShareId({
    existingSavedShareId: null,
    currentShareId: 'share_draft_abc',
    isExistingSavedQuotation: false,
    generateId: () => {
      generated += 1;
      return 'share_new_888';
    },
  });
  assert.equal(id, 'share_draft_abc');
  assert.equal(generated, 0);
});

test('resolveStrictPersistentShareId generates fresh id only when none exists', () => {
  let generated = 0;
  const id = resolveStrictPersistentShareId({
    existingSavedShareId: '',
    currentShareId: '',
    isExistingSavedQuotation: false,
    generateId: () => {
      generated += 1;
      return 'share_minted_777';
    },
  });
  assert.equal(id, 'share_minted_777');
  assert.equal(generated, 1);
});

test('resolveAppRouteLock isolates ?quote=, ?invoice=, ?notice= and clean /quote/:id paths and rejects invalid ids', () => {
  assert.deepEqual(resolveAppRouteLock('?quote=share_mx78_abc'), {
    isPublicQuotePortal: true,
    routeKind: 'quote',
    lockedShareId: 'share_mx78_abc',
  });

  assert.deepEqual(resolveAppRouteLock('?invoice=inv_live_404'), {
    isPublicQuotePortal: true,
    routeKind: 'invoice',
    lockedShareId: 'inv_live_404',
  });

  assert.deepEqual(resolveAppRouteLock('?notice=notice_xyz_901'), {
    isPublicQuotePortal: true,
    routeKind: 'notice',
    lockedShareId: 'notice_xyz_901',
  });

  assert.deepEqual(resolveAppRouteLock('', '/quote/share_path_01'), {
    isPublicQuotePortal: true,
    routeKind: 'quote',
    lockedShareId: 'share_path_01',
  });

  assert.deepEqual(resolveAppRouteLock('', '/invoice/inv_path_02/'), {
    isPublicQuotePortal: true,
    routeKind: 'invoice',
    lockedShareId: 'inv_path_02',
  });

  assert.deepEqual(resolveAppRouteLock('', '/notice/notice_path_03'), {
    isPublicQuotePortal: true,
    routeKind: 'notice',
    lockedShareId: 'notice_path_03',
  });

  assert.deepEqual(resolveAppRouteLock('?quote=bad/id<>'), {
    isPublicQuotePortal: false,
    routeKind: null,
    lockedShareId: null,
  });

  assert.deepEqual(resolveAppRouteLock('?autostart=1'), {
    isPublicQuotePortal: false,
    routeKind: null,
    lockedShareId: null,
  });
});

test('buildPublicShareUrl generates isolated ?quote=, ?invoice=, and ?notice= URLs without blindly rewriting to dead 404 ais-pre URLs', () => {
  setVerifiedPublicShareOrigin(null, null);

  assert.equal(
    buildPublicShareUrl('https://wings.example/', 'q_1234', 'quotation'),
    'https://wings.example/?quote=q_1234'
  );
  assert.equal(
    buildPublicShareUrl('https://wings.example/', 'inv_999', 'invoice'),
    'https://wings.example/?invoice=inv_999'
  );
  assert.equal(
    buildPublicShareUrl('https://wings.example', 'n_5678', 'note'),
    'https://wings.example/?notice=n_5678'
  );

  // Keeps active ais-dev-* origin by default so unpublished ais-pre-* hosts NEVER cause 404s
  const devOrigin = 'https://ais-dev-abc123-273248.asia-southeast1.run.app';
  const preOrigin = 'https://ais-pre-abc123-273248.asia-southeast1.run.app';
  assert.equal(resolvePublicShareOrigin(devOrigin), devOrigin);
  assert.equal(
    buildPublicShareUrl(devOrigin, 'q_public_1', 'quotation'),
    `${devOrigin}/?quote=q_public_1`
  );

  // Upgrades to ais-pre-* ONLY after server reachability probe verifies it is live (2xx/3xx)
  setVerifiedPublicShareOrigin(devOrigin, preOrigin);
  assert.equal(resolvePublicShareOrigin(devOrigin), preOrigin);
  assert.equal(
    buildPublicShareUrl(devOrigin, 'q_public_1', 'quotation'),
    `${preOrigin}/?quote=q_public_1`
  );

  // Explicit custom public domain (e.g. Vercel deployment) always takes precedence
  assert.equal(
    buildPublicShareUrl(
      devOrigin,
      'inv_live_2',
      'invoice',
      'https://wings-erp.vercel.app/'
    ),
    'https://wings-erp.vercel.app/?invoice=inv_live_2'
  );

  // Clean up runtime verified state
  setVerifiedPublicShareOrigin(null, null);
  assert.equal(resolvePublicShareOrigin(devOrigin), devOrigin);
});

test('resolveDynamicQrLabel transitions cleanly across Quote, Invoice, and Note modes', () => {
  assert.equal(resolveDynamicQrLabel('Scan for Live Quote', 'invoice'), 'Scan for Live Invoice');
  assert.equal(resolveDynamicQrLabel('', 'invoice'), 'Scan for Live Invoice');
  assert.equal(resolveDynamicQrLabel('Scan for Live Invoice', 'note'), 'Scan for Live Note');
  assert.equal(resolveDynamicQrLabel('Scan for Live Quote', 'note'), 'Scan for Live Note');
  assert.equal(resolveDynamicQrLabel('Scan for Live Notice', 'note'), 'Scan for Live Note');
  assert.equal(resolveDynamicQrLabel('', 'note'), 'Scan for Live Note');
  assert.equal(resolveDynamicQrLabel('Scan for Live Invoice', 'quotation'), 'Scan for Live Quote');
  assert.equal(resolveDynamicQrLabel('Scan for Live Notice', 'quotation'), 'Scan for Live Quote');
  assert.equal(resolveDynamicQrLabel('Scan for Live Note', 'quotation'), 'Scan for Live Quote');
  assert.equal(resolveDynamicQrLabel('Verify Official Document', 'invoice'), 'Verify Official Document');
});

test('resolveDocumentMode / isInvoiceDocument / isNoticeDocument detect document modes accurately', () => {
  assert.equal(resolveDocumentMode('invoice'), 'invoice');
  assert.equal(isInvoiceDocument('invoice'), true);
  assert.equal(isNoticeDocument('invoice'), false);
  assert.equal(resolveDocumentMode(undefined, { config: { documentMode: 'invoice' } as never }), 'invoice');
});

test('resolvePublicUnavailableState enforces strict deletion & cross-route isolation across Quote, Invoice, and Notice', () => {
  const deletedQuote = resolvePublicUnavailableState('quote', null);
  assert.equal(deletedQuote.unavailable, true);
  assert.equal(deletedQuote.title, 'Quotation Unavailable');

  const deletedInvoice = resolvePublicUnavailableState('invoice', null);
  assert.equal(deletedInvoice.unavailable, true);
  assert.equal(deletedInvoice.title, 'Invoice Unavailable');

  const deletedNotice = resolvePublicUnavailableState('notice', null);
  assert.equal(deletedNotice.unavailable, true);
  assert.equal(deletedNotice.title, 'Note Unavailable');

  const makeSnap = (mode: 'quotation' | 'invoice' | 'note') =>
    ({
      shareId: `s_${mode}`,
      ownerId: 'u_1',
      quoteNumber: 'DOC-001',
      quoteData: {
        id: 'q1',
        ownerId: 'u_1',
        quoteNumber: 'DOC-001',
        status: 'Draft',
        currency: 'LKR',
        exchangeRate: 1,
        presetId: 'preset_1',
        grandTotal: 0,
        grandTotalLkr: 0,
        createdAt: '',
        updatedAt: '',
        payload: { documentMode: mode },
      },
      presetData: { config: { documentMode: mode } },
      verificationConfig: {},
    }) as unknown as PublicQuoteSnapshot;

  const invoiceSnap = makeSnap('invoice');
  const noticeSnap = makeSnap('note');
  const quoteSnap = makeSnap('quotation');

  // Matching routes succeed
  assert.equal(resolvePublicUnavailableState('invoice', invoiceSnap).unavailable, false);
  assert.equal(resolvePublicUnavailableState('notice', noticeSnap).unavailable, false);
  assert.equal(resolvePublicUnavailableState('quote', quoteSnap).unavailable, false);

  // Cross-route mismatches fail with exact titles
  assert.equal(resolvePublicUnavailableState('quote', invoiceSnap).title, 'Quotation Unavailable');
  assert.equal(resolvePublicUnavailableState('quote', invoiceSnap).unavailable, true);
  assert.equal(resolvePublicUnavailableState('invoice', quoteSnap).title, 'Invoice Unavailable');
  assert.equal(resolvePublicUnavailableState('invoice', quoteSnap).unavailable, true);
  assert.equal(resolvePublicUnavailableState('invoice', noticeSnap).title, 'Invoice Unavailable');
  assert.equal(resolvePublicUnavailableState('invoice', noticeSnap).unavailable, true);
  assert.equal(resolvePublicUnavailableState('notice', invoiceSnap).title, 'Note Unavailable');
  assert.equal(resolvePublicUnavailableState('notice', invoiceSnap).unavailable, true);
  assert.equal(resolvePublicUnavailableState('quote', noticeSnap).title, 'Quotation Unavailable');
  assert.equal(resolvePublicUnavailableState('quote', noticeSnap).unavailable, true);
});
