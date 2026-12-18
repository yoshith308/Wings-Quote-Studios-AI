import test from 'node:test';
import assert from 'node:assert/strict';
import type { QuotationLineItem } from '../types';
import {
  computeAutoLayoutMetrics,
  computeNoticeItemsReserveLines,
  estimateParagraphLines,
  groupNoteBodyBlocks,
  paginateNoteContent,
  resolveAppRouteLock,
  resolveCertificateBadge,
  resolveStableShareId,
  resolveStrictPersistentShareId,
} from './documentPagination';

function makeItems(count: number): QuotationLineItem[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `li_${idx + 1}`,
    name: `Industrial Glove Model #${idx + 1}`,
    sku: `WE-${100 + idx}`,
    description: '10G Seamless Knit · Natural Latex Coating',
    quantity: 100,
    unit: 'Pair',
    unitMultiplier: 1,
    unitPriceLkr: 240,
    discountPercent: 0,
  }));
}

test('computeAutoLayoutMetrics auto-tightens density for 7–11 items to avoid overflow', () => {
  const result = computeAutoLayoutMetrics(makeItems(8), 'balanced', 1, true, false, false);
  assert.equal(result.effectiveDensity, 'compact');
  assert.equal(result.totalPages, 1);
  assert.equal(result.itemPages.length, 1);
  assert.equal(result.itemPages[0].length, 8);
});

test('computeAutoLayoutMetrics cleanly paginates 18 items across multiple A4 pages', () => {
  const result = computeAutoLayoutMetrics(makeItems(18), 'balanced', 1, true, true, true);
  assert.ok(result.totalPages >= 2, 'Expected 18 items to span at least 2 A4 pages');
  const totalFlattened = result.itemPages.reduce((sum, page) => sum + page.length, 0);
  assert.equal(totalFlattened, 18);
});

test('paginateNoteContent splits long standalone note cleanly across multiple A4 pages', () => {
  const longParagraph =
    'Wings Enterprises (Pvt) Ltd hereby confirms updated production capacity and export lead times for all cotton knitted, nylon knitted, PVC dotted, and open-finger industrial safety gloves manufactured at our Colombo facility. ';
  const extendedNote = Array.from({ length: 14 }, (_, i) => `Section ${i + 1}: ${longParagraph.repeat(2)}`).join('\n\n');

  const pages = paginateNoteContent(extendedNote, {
    charsPerLine: 82,
    firstPageMaxLines: 26,
    continuationPageMaxLines: 40,
    signatureReserveLines: 8,
  });

  assert.ok(pages.length >= 2, `Expected multi-page note pagination, got ${pages.length}`);
  assert.equal(pages[0].isFirstPage, true);
  assert.equal(pages[0].isLastPage, false);
  assert.equal(pages[pages.length - 1].isLastPage, true);
  assert.equal(pages[pages.length - 1].pageNumber, pages.length);
  // All words preserved without truncation
  const combined = pages.flatMap((p) => p.paragraphs).join(' ');
  assert.ok(combined.includes('Section 1:'));
  assert.ok(combined.includes('Section 14:'));
});

test('paginateNoteContent fits a standard full business letter with headings and bullets on 1 A4 page', () => {
  const businessLetter = [
    'Thank you for your recent inquiry regarding industrial hand protection gloves manufactured by **Wings Enterprises (Pvt) Ltd**.',
    '**Samples**',
    '- 10G Natural Cotton Knitted Gloves (650g/doz)',
    '- 13G Nylon PU Palm-Coated Gloves — *Export Grade*',
    '- Heavy-Duty PVC Dotted Grip Gloves',
    '**Delivery & Quality Assurance**',
    'All sample cartons will be dispatched via express courier within 48 hours of confirmation, accompanied by full batch quality reports and material composition sheets.',
    '**Appreciation**',
    'We value our ongoing partnership and look forward to supporting your upcoming quarterly procurement schedule.',
    'Yours faithfully,\nWings Enterprises (Pvt) Ltd',
  ].join('\n\n');

  const pages = paginateNoteContent(businessLetter, {
    charsPerLine: 86,
    firstPageMaxLines: 36,
    continuationPageMaxLines: 48,
    signatureReserveLines: 5,
  });

  assert.equal(pages.length, 1, `Expected standard business letter to fit on 1 page, got ${pages.length}`);
  assert.equal(pages[0].isFirstPage, true);
  assert.equal(pages[0].isLastPage, true);
  // Closing sign-off stays grouped as a single cohesive multi-line block
  assert.equal(
    pages[0].paragraphs[pages[0].paragraphs.length - 1],
    'Yours faithfully,\nWings Enterprises (Pvt) Ltd'
  );

  // Standard 1-page letter + 2 compact/medium catalog items ALSO fits cleanly on 1 A4 page
  const twoItemsReserve = computeNoticeItemsReserveLines(2, 'cards', true, 'md');
  assert.equal(twoItemsReserve, 6);
  const oneLgItemReserve = computeNoticeItemsReserveLines(1, 'cards', true, 'lg');
  const oneXlItemReserve = computeNoticeItemsReserveLines(1, 'cards', true, 'xl');
  assert.ok(oneLgItemReserve < oneXlItemReserve, 'XL thumbnails should reserve slightly more height than LG');

  const pagesWithTwoItems = paginateNoteContent(businessLetter, {
    charsPerLine: 92,
    firstPageMaxLines: 36,
    continuationPageMaxLines: 48,
    signatureReserveLines: 5 + twoItemsReserve,
  });
  assert.equal(
    pagesWithTwoItems.length,
    1,
    `Expected standard letter + 2 items to fit on 1 page, got ${pagesWithTwoItems.length}`
  );
});

test('groupNoteBodyBlocks and estimateParagraphLines keep sign-offs grouped and use fractional spacing', () => {
  const blocks = groupNoteBodyBlocks(
    '**Samples**\n- Cotton Gloves\n- Nitrile Gloves\n\nYours faithfully,\nWings Enterprises'
  );
  assert.deepEqual(blocks, [
    '**Samples**',
    '- Cotton Gloves',
    '- Nitrile Gloves',
    'Yours faithfully,\nWings Enterprises',
  ]);

  assert.equal(estimateParagraphLines('**Samples**', 86), 1.35);
  assert.equal(estimateParagraphLines('- Cotton Gloves', 86), 1.35);
  assert.equal(estimateParagraphLines('Yours faithfully,\nWings Enterprises', 86), 2.55);
});

test('paginateNoteContent prevents orphaned standalone headings at the bottom of Page 1', () => {
  const fillerPara =
    'Wings Enterprises maintains ISO-aligned manufacturing standards across all seamless knitted safety gloves produced for industrial distribution partners across Sri Lanka and export markets.';
  const note = [
    fillerPara,
    fillerPara,
    fillerPara,
    fillerPara,
    fillerPara,
    '**Appreciation**',
    'We sincerely appreciate your prompt feedback and look forward to finalizing your annual supply agreement.',
  ].join('\n\n');

  // Calibrate firstPageMaxLines tight enough that **Appreciation** would land right at the bottom edge of Page 1
  const pages = paginateNoteContent(note, {
    charsPerLine: 86,
    firstPageMaxLines: 19,
    continuationPageMaxLines: 48,
    signatureReserveLines: 4,
  });

  assert.equal(pages.length, 2, `Expected 2 pages, got ${pages.length}`);
  const page1Last = pages[0].paragraphs[pages[0].paragraphs.length - 1];
  assert.notEqual(page1Last, '**Appreciation**', 'Heading must not be left orphaned at bottom of Page 1');
  assert.equal(pages[1].paragraphs[0], '**Appreciation**');
  assert.ok(pages[1].paragraphs[1]?.includes('sincerely appreciate'));
});

test('resolveCertificateBadge strictly removes ISO 9001:2015 when disabled or cleared', () => {
  // Disabled in preset -> MUST return empty string even when pdfBranding / qrHero have ISO fallback
  assert.equal(
    resolveCertificateBadge(
      { showCertificateBadge: false, certificateBadgeText: 'ISO 9001:2015 Certified' },
      'ISO 9001:2015 Quality Assured Manufacturing',
      'ISO 9001:2015 Certified Manufacturing'
    ),
    ''
  );

  // Enabled, but text explicitly cleared -> MUST return empty string (no fallback!)
  assert.equal(
    resolveCertificateBadge(
      { showCertificateBadge: true, certificateBadgeText: '' },
      'ISO 9001:2015 Quality Assured Manufacturing',
      'ISO 9001:2015 Certified Manufacturing'
    ),
    ''
  );

  // Custom badge text set in preset -> returns custom badge
  assert.equal(
    resolveCertificateBadge(
      { showCertificateBadge: true, certificateBadgeText: 'EN388 Export Certified' },
      'ISO 9001:2015 Quality Assured Manufacturing',
      'ISO 9001:2015 Certified Manufacturing'
    ),
    'EN388 Export Certified'
  );
});

test('resolveStableShareId always preserves existing saved quotation shareId on edit/save', () => {
  let generated = 0;
  const gen = () => `share_new_${++generated}`;

  assert.equal(resolveStableShareId('share_existing_01', '', gen), 'share_existing_01');
  assert.equal(resolveStableShareId('share_existing_01', 'share_other', gen), 'share_existing_01');
  assert.equal(resolveStableShareId('', 'share_draft_99', gen), 'share_draft_99');
  assert.equal(resolveStableShareId('', '', gen), 'share_new_1');
  assert.equal(generated, 1);
});

test('resolveStrictPersistentShareId never regenerates shareId for an existing saved quotation', () => {
  let minted = 0;
  const gen = () => `share_minted_${++minted}`;

  assert.equal(
    resolveStrictPersistentShareId({
      existingSavedShareId: 'share_locked_42',
      currentShareId: 'share_other_99',
      candidatePublishShareId: 'q_collision_77',
      isExistingSavedQuotation: true,
      generateId: gen,
    }),
    'share_locked_42'
  );
  assert.equal(minted, 0);

  assert.equal(
    resolveStrictPersistentShareId({
      existingSavedShareId: '',
      currentShareId: '',
      candidatePublishShareId: '',
      isExistingSavedQuotation: false,
      generateId: gen,
    }),
    'share_minted_1'
  );
  assert.equal(minted, 1);
});

test('resolveAppRouteLock locks PublicQuoteView on valid ?quote=, ?invoice=, or ?notice= and rejects invalid ids', () => {
  assert.deepEqual(resolveAppRouteLock('?quote=share_abc-123'), {
    isPublicQuotePortal: true,
    routeKind: 'quote',
    lockedShareId: 'share_abc-123',
  });
  assert.deepEqual(resolveAppRouteLock('?invoice=inv_abc-456'), {
    isPublicQuotePortal: true,
    routeKind: 'invoice',
    lockedShareId: 'inv_abc-456',
  });
  assert.deepEqual(resolveAppRouteLock('?notice=notice_xyz-999'), {
    isPublicQuotePortal: true,
    routeKind: 'notice',
    lockedShareId: 'notice_xyz-999',
  });
  assert.deepEqual(resolveAppRouteLock('?autostart=1'), {
    isPublicQuotePortal: false,
    routeKind: null,
    lockedShareId: null,
  });
  assert.deepEqual(resolveAppRouteLock('?quote=bad/path?hack=1'), {
    isPublicQuotePortal: false,
    routeKind: null,
    lockedShareId: null,
  });
});


