import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import type {
  PdfBrandingConfig,
  PresetLayoutConfig,
  Quotation,
  TemplatePreset,
} from '../types';
import {
  calculateLineItemLkr,
  calculateQuotationTotals,
  formatMoney,
} from '../utils/calculations';
import {
  OFFICIAL_WINGS_BOTTOM_BORDER_PATH,
  OFFICIAL_WINGS_LOGO_PATH,
} from '../utils/defaultPresets';
import { amountToWords } from '../utils/publicQuoteNormalizer';

interface QuotationPreviewA4Props {
  quotation: Quotation;
  preset: TemplatePreset;
  pdfBranding: PdfBrandingConfig;
  publicShareUrl?: string;
  forceShowThumbnails?: boolean;
  elementId?: string;
}

export const QuotationPreviewA4: React.FC<QuotationPreviewA4Props> = ({
  quotation,
  preset,
  pdfBranding,
  publicShareUrl,
  forceShowThumbnails,
  elementId = 'quotation-a4-preview',
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const mergedConfig: PresetLayoutConfig = useMemo(() => {
    const baseLogo = preset.config?.logoTransform || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    const baseWatermark = preset.config?.watermarkTransform || { x: 0, y: 0, scale: 1, rotation: -24, opacity: 0.08 };
    const baseBorder = preset.config?.bottomBorderTransform || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    return {
      ...preset.config,
      ...(quotation.payload.presetOverrides || {}),
      logoTransform: {
        ...baseLogo,
        ...(quotation.payload.presetOverrides?.logoTransform || {}),
      },
      watermarkTransform: {
        ...baseWatermark,
        ...(quotation.payload.presetOverrides?.watermarkTransform || {}),
      },
      bottomBorderTransform: {
        ...baseBorder,
        ...(quotation.payload.presetOverrides?.bottomBorderTransform || {}),
      },
    };
  }, [preset.config, quotation.payload.presetOverrides]);

  const totals = useMemo(
    () => calculateQuotationTotals(quotation.payload, quotation.exchangeRate),
    [quotation.payload, quotation.exchangeRate]
  );

  const showThumbnails =
    forceShowThumbnails !== undefined
      ? forceShowThumbnails
      : mergedConfig.showProductThumbnails;

  const qrTargetUrl = useMemo(() => {
    if (mergedConfig.customQrUrl?.trim()) return mergedConfig.customQrUrl.trim();
    if (publicShareUrl) return publicShareUrl;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const shareId = quotation.publicShareId || quotation.id;
    return `${origin}/?quote=${encodeURIComponent(shareId)}`;
  }, [mergedConfig.customQrUrl, publicShareUrl, quotation.publicShareId, quotation.id]);

  useEffect(() => {
    if (!mergedConfig.showQrCodeFooter) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(qrTargetUrl, {
      width: 240,
      margin: 1,
      color: {
        dark: '#0369a1',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [mergedConfig.showQrCodeFooter, qrTargetUrl]);

  const accent = mergedConfig.accentColorOverride || preset.accentColor || '#0284c7';
  const secondary = mergedConfig.secondaryColorOverride || preset.secondaryColor || '#0c4a6e';
  const companyName =
    quotation.payload.companyName ||
    mergedConfig.companyNameOverride ||
    pdfBranding.companyName;
  const companyAddress =
    quotation.payload.companyAddress ||
    mergedConfig.companyAddressOverride ||
    pdfBranding.companyAddress;
  const companyPhone =
    quotation.payload.companyPhone ||
    mergedConfig.companyPhoneOverride ||
    pdfBranding.companyPhone;
  const companyEmail =
    quotation.payload.companyEmail ||
    mergedConfig.companyEmailOverride ||
    pdfBranding.companyEmail;
  const companyTax =
    quotation.payload.companyTaxNumber ||
    mergedConfig.companyTaxOverride ||
    pdfBranding.taxNumber;

  const logoSrc =
    mergedConfig.logoUrl || pdfBranding.defaultLogoUrl || OFFICIAL_WINGS_LOGO_PATH;

  const resolvedBottomBorderImage =
    mergedConfig.bottomBorderImageUrl || OFFICIAL_WINGS_BOTTOM_BORDER_PATH;

  const bottomBorderHeight = mergedConfig.showBottomBorder
    ? Math.max(36, mergedConfig.bottomBorderHeightPx || 68)
    : 0;

  const topPaddingPx = mergedConfig.emptyLetterheadMode
    ? Math.round((mergedConfig.letterheadTopPaddingMm || 44) * 3.78)
    : 36;
  const bottomPaddingPx = mergedConfig.emptyLetterheadMode
    ? Math.max(bottomBorderHeight + 24, Math.round((mergedConfig.letterheadBottomPaddingMm || 28) * 3.78))
    : bottomBorderHeight + 28;

  const fontStack =
    mergedConfig.fontFamily === 'serif'
      ? "Georgia, 'Times New Roman', serif"
      : mergedConfig.fontFamily === 'mono'
        ? "'JetBrains Mono', ui-monospace, monospace"
        : "'Plus Jakarta Sans', system-ui, sans-serif";

  const tableStyle = mergedConfig.tableStyle || 'modern';

  const sig = quotation.payload.signature || {
    mode: 'none' as const,
    drawnDataUrl: '',
    uploadedDataUrl: '',
    signerName: '',
    signerTitle: '',
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  };
  const sigTransform = sig.transform || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  const showDrawn = (sig.mode === 'drawn' || sig.mode === 'both') && Boolean(sig.drawnDataUrl);
  const showUploaded =
    (sig.mode === 'uploaded' || sig.mode === 'both') && Boolean(sig.uploadedDataUrl);
  const paperFrameStyle = mergedConfig.paperFrameStyle || 'none';
  const layoutDensity = mergedConfig.layoutDensity || 'balanced';
  const cornerStyle = mergedConfig.cornerStyle || 'rounded';
  const showItemNumbers = mergedConfig.showItemNumbers !== false;
  const showSkuColumn = mergedConfig.showSkuColumn !== false;
  const cardRadiusClass =
    cornerStyle === 'sharp' ? 'rounded-none' : cornerStyle === 'pill-headers' ? 'rounded-2xl' : 'rounded-xl';
  const cellPadY =
    layoutDensity === 'compact' ? 'py-1.5' : layoutDensity === 'executive' ? 'py-3.5' : 'py-2.5';
  const bankDetails = quotation.payload.bankDetails;
  const hasBankContent = Boolean(
    bankDetails &&
      (bankDetails.bankName || bankDetails.accountName || bankDetails.accountNumber || bankDetails.branchName)
  );
  const metadataBadges: Array<{ label: string; value: string; mono?: boolean }> = [
    ...(quotation.payload.referencePoNumber
      ? [{ label: 'PO / Reference #', value: quotation.payload.referencePoNumber, mono: true }]
      : []),
    ...(quotation.payload.incoterms
      ? [{ label: 'Incoterms', value: quotation.payload.incoterms }]
      : []),
    ...(quotation.payload.deliveryLeadTime
      ? [{ label: 'Delivery Lead Time', value: quotation.payload.deliveryLeadTime }]
      : []),
    ...(quotation.payload.packingSpec
      ? [{ label: 'Packing Spec', value: quotation.payload.packingSpec }]
      : []),
    ...(quotation.payload.warrantyNote
      ? [{ label: 'Quality & Warranty', value: quotation.payload.warrantyNote }]
      : []),
    ...(quotation.payload.customFields || [])
      .filter((cf) => cf && cf.label?.trim() && cf.value?.trim())
      .map((cf) => ({ label: cf.label.trim(), value: cf.value.trim() })),
  ];

  return (
    <div
      id={elementId}
      data-testid="a4-quotation-preview"
      className="relative bg-white text-slate-900 shadow-2xl overflow-hidden flex flex-col justify-between select-text"
      style={{
        width: '794px',
        minHeight: '1123px',
        fontFamily: fontStack,
        borderTop: paperFrameStyle === 'accent-bar' ? `8px solid ${accent}` : undefined,
      }}
    >
      {/* Decorative Paper Frame Overlay */}
      {paperFrameStyle === 'clean-line' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-3 rounded-lg border"
          style={{ borderColor: `${accent}44`, zIndex: 4 }}
        />
      )}
      {paperFrameStyle === 'double-formal' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-2.5 border-2"
            style={{ borderColor: `${secondary}55`, zIndex: 4 }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-4 border"
            style={{ borderColor: `${accent}66`, zIndex: 4 }}
          />
        </>
      )}
      {paperFrameStyle === 'corner-brackets' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-3 left-3 w-7 h-7 border-t-2 border-l-2 rounded-tl-md"
            style={{ borderColor: accent, zIndex: 4 }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-3 right-3 w-7 h-7 border-t-2 border-r-2 rounded-tr-md"
            style={{ borderColor: accent, zIndex: 4 }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 left-3 w-7 h-7 border-b-2 border-l-2 rounded-bl-md"
            style={{ borderColor: secondary, zIndex: 4 }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 right-3 w-7 h-7 border-b-2 border-r-2 rounded-br-md"
            style={{ borderColor: secondary, zIndex: 4 }}
          />
        </>
      )}

      {/* Optional Status / Stamp Ribbon */}
      {mergedConfig.showStatusRibbon && (
        <div
          data-testid="a4-status-ribbon"
          aria-hidden="true"
          className="pointer-events-none absolute top-5 right-5 z-[5] px-3 py-1 rounded-full text-[10px] font-display font-bold uppercase tracking-widest border shadow-sm"
          style={{
            backgroundColor: `${accent}15`,
            borderColor: `${accent}66`,
            color: secondary,
          }}
        >
          {mergedConfig.statusRibbonText || quotation.status || 'OFFICIAL QUOTE'}
        </div>
      )}
      {/* Optional Full-Bleed Empty Letterhead Background */}
      {mergedConfig.emptyLetterheadMode && mergedConfig.letterheadImageUrl && (
        <img
          src={mergedConfig.letterheadImageUrl}
          alt="Uploaded Letterhead"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          style={{ zIndex: 0 }}
        />
      )}

      {/* Optional Liquid Glass Tint Accent Band for liquid-glass layoutStyle */}
      {!mergedConfig.emptyLetterheadMode && preset.layoutStyle === 'liquid-glass' && (
        <div
          className="absolute inset-x-0 top-0 h-56 pointer-events-none"
          style={{
            background: `radial-gradient(ellipse 85% 90% at 15% 0%, ${accent}22, transparent 70%), radial-gradient(ellipse 75% 85% at 88% 10%, ${secondary}1a, transparent 68%)`,
            zIndex: 0,
          }}
        />
      )}

      {/* Custom Watermark Layer */}
      {mergedConfig.showWatermark &&
        (mergedConfig.watermarkImageUrl || mergedConfig.watermarkText) && (
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden"
            style={{ zIndex: 1 }}
          >
            <div
              style={{
                opacity: mergedConfig.watermarkTransform.opacity,
                transform: `translate(${mergedConfig.watermarkTransform.x}px, ${mergedConfig.watermarkTransform.y}px) rotate(${mergedConfig.watermarkTransform.rotation}deg) scale(${mergedConfig.watermarkTransform.scale})`,
              }}
            >
              {mergedConfig.watermarkImageUrl ? (
                <img
                  src={mergedConfig.watermarkImageUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-80 h-auto object-contain"
                />
              ) : (
                <span
                  className="font-display font-bold tracking-[0.22em] text-5xl whitespace-nowrap"
                  style={{ color: secondary }}
                >
                  {mergedConfig.watermarkText}
                </span>
              )}
            </div>
          </div>
        )}

      {/* Main Document Content Container */}
      <div
        className="relative flex-1 flex flex-col justify-between px-10"
        style={{
          zIndex: 2,
          paddingTop: `${topPaddingPx}px`,
          paddingBottom: `${bottomPaddingPx}px`,
        }}
      >
        <div>
          {/* Top Header Area (hidden when emptyLetterheadMode supplies pre-printed header) */}
          {!mergedConfig.emptyLetterheadMode && (
            <div
              className={`pb-6 mb-6 ${
                mergedConfig.headerBannerStyle === 'top-band'
                  ? 'rounded-2xl p-6 text-white'
                  : mergedConfig.headerBannerStyle === 'frosted-card'
                    ? 'rounded-2xl p-5 border border-sky-200/80 bg-sky-50/55'
                    : 'border-b-2'
              }`}
              style={{
                backgroundColor:
                  mergedConfig.headerBannerStyle === 'top-band' ? secondary : undefined,
                borderColor:
                  mergedConfig.headerBannerStyle === 'split' ||
                  mergedConfig.headerBannerStyle === 'minimal-line'
                    ? accent
                    : undefined,
              }}
            >
              {pdfBranding.customHeaderText && (
                <p
                  className={`text-[10px] font-medium tracking-wider mb-3 ${
                    mergedConfig.headerBannerStyle === 'top-band'
                      ? 'text-sky-200'
                      : 'text-slate-500'
                  }`}
                >
                  {pdfBranding.customHeaderText}
                </p>
              )}

              <div className="flex items-start justify-between gap-6">
                <div className="flex items-start gap-4 max-w-[62%]">
                  {mergedConfig.showLogo && logoSrc && (
                    <div
                      className="shrink-0"
                      style={{
                        opacity: mergedConfig.logoTransform.opacity,
                        transform: `translate(${mergedConfig.logoTransform.x}px, ${mergedConfig.logoTransform.y}px) rotate(${mergedConfig.logoTransform.rotation}deg) scale(${mergedConfig.logoTransform.scale})`,
                        transformOrigin: 'left center',
                      }}
                    >
                      <img
                        src={logoSrc}
                        alt={companyName}
                        referrerPolicy="no-referrer"
                        className="h-16 w-auto max-w-[180px] object-contain"
                      />
                    </div>
                  )}

                  <div className="min-w-0">
                    <h1
                      className="text-xl font-display font-bold tracking-tight leading-tight"
                      style={{
                        color:
                          mergedConfig.headerBannerStyle === 'top-band' ? '#ffffff' : secondary,
                      }}
                    >
                      {companyName}
                    </h1>
                    {companyAddress && (
                      <p
                        className={`mt-1 text-[11px] leading-snug ${
                          mergedConfig.headerBannerStyle === 'top-band'
                            ? 'text-sky-100/90'
                            : 'text-slate-600'
                        }`}
                      >
                        {companyAddress}
                      </p>
                    )}
                    <p
                      className={`mt-1 text-[11px] ${
                        mergedConfig.headerBannerStyle === 'top-band'
                          ? 'text-sky-100/90'
                          : 'text-slate-600'
                      }`}
                    >
                      {[companyPhone, companyEmail].filter(Boolean).join('  ·  ')}
                    </p>
                    {mergedConfig.showCompanyTaxDetails &&
                      mergedConfig.showVatNumber &&
                      quotation.payload.vatEnabled &&
                      companyTax && (
                        <p
                          className={`mt-1 text-[11px] font-mono-num font-medium ${
                            mergedConfig.headerBannerStyle === 'top-band'
                              ? 'text-sky-200'
                              : 'text-sky-800'
                          }`}
                        >
                          VAT / Tax Reg: {companyTax}
                        </p>
                      )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div
                    className="text-2xl font-display font-bold tracking-tight"
                    style={{
                      color:
                        mergedConfig.headerBannerStyle === 'top-band' ? '#7dd3fc' : accent,
                    }}
                  >
                    {quotation.payload.title || mergedConfig.documentTitle || 'QUOTATION'}
                  </div>
                  <div
                    className={`mt-2 space-y-0.5 text-xs font-mono-num ${
                      mergedConfig.headerBannerStyle === 'top-band'
                        ? 'text-sky-100'
                        : 'text-slate-700'
                    }`}
                  >
                    <p>
                      <span className="opacity-70">Quote #: </span>
                      <span className="font-semibold">{quotation.quoteNumber}</span>
                    </p>
                    <p>
                      <span className="opacity-70">Date: </span>
                      <span>{quotation.payload.issueDate}</span>
                    </p>
                    <p>
                      <span className="opacity-70">Valid Until: </span>
                      <span>{quotation.payload.validUntil}</span>
                    </p>
                    <p>
                      <span className="opacity-70">Currency: </span>
                      <span className="font-semibold">{quotation.currency}</span>
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Compact Header Row when Empty Letterhead Mode is active */}
          {mergedConfig.emptyLetterheadMode && (
            <div className="flex items-end justify-between pb-4 mb-5 border-b border-slate-200">
              <div>
                <h1 className="text-2xl font-display font-bold" style={{ color: accent }}>
                  {quotation.payload.title || mergedConfig.documentTitle || 'QUOTATION'}
                </h1>
                {mergedConfig.showVatNumber && quotation.payload.vatEnabled && companyTax && (
                  <p className="text-[11px] font-mono-num text-slate-600 mt-0.5">
                    VAT / Tax Reg: {companyTax}
                  </p>
                )}
              </div>
              <div className="text-right text-xs font-mono-num text-slate-700 space-y-0.5">
                <p className="font-semibold">Quote #: {quotation.quoteNumber}</p>
                <p>Date: {quotation.payload.issueDate}</p>
                <p>Valid Until: {quotation.payload.validUntil}</p>
              </div>
            </div>
          )}

          {/* Client Information Card */}
          <div className={`grid grid-cols-2 gap-6 mb-6 p-4 ${cardRadiusClass} bg-slate-50/90 border border-slate-200/80`}>
            <div>
              <p
                className="text-[11px] font-semibold tracking-wide mb-1.5"
                style={{ color: accent }}
              >
                Prepared For
              </p>
              <p className="text-sm font-display font-bold text-slate-900">
                {quotation.payload.customerName || 'Client / Business Name'}
              </p>
              {quotation.payload.customerContact && (
                <p className="text-xs text-slate-700 mt-0.5">
                  Attn: {quotation.payload.customerContact}
                </p>
              )}
              {quotation.payload.customerAddress && (
                <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                  {quotation.payload.customerAddress}
                </p>
              )}
            </div>
            <div className="text-right text-xs text-slate-600 space-y-1">
              <p
                className="text-[11px] font-semibold tracking-wide mb-1.5"
                style={{ color: accent }}
              >
                Client Contact &amp; Tax
              </p>
              {quotation.payload.customerEmail && <p>{quotation.payload.customerEmail}</p>}
              {quotation.payload.customerPhone && (
                <p className="font-mono-num">{quotation.payload.customerPhone}</p>
              )}
              {mergedConfig.showVatNumber &&
                quotation.payload.vatEnabled &&
                quotation.payload.customerTaxNumber && (
                  <p className="font-mono-num text-slate-800 font-medium">
                    Client VAT/Tax: {quotation.payload.customerTaxNumber}
                  </p>
                )}
            </div>
          </div>

          {/* Optional Commercial Metadata Strip (PO Ref / Incoterms / Lead Time / Packing / Warranty / Custom Fields) */}
          {metadataBadges.length > 0 && (
            <div className="grid grid-cols-3 gap-2.5 mb-5">
              {metadataBadges.map((badge, i) => (
                <div
                  key={`${badge.label}-${i}`}
                  className={`px-3 py-2 ${cardRadiusClass} bg-slate-50 border border-slate-200/80`}
                >
                  <p
                    className="text-[10px] font-semibold uppercase tracking-wider"
                    style={{ color: accent }}
                  >
                    {badge.label}
                  </p>
                  <p
                    className={`text-xs text-slate-800 mt-0.5 ${
                      badge.mono ? 'font-mono-num font-semibold' : 'font-medium'
                    }`}
                  >
                    {badge.value}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Line Items Table */}
          <div className={`${cardRadiusClass} border border-slate-200 overflow-hidden mb-6`}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="text-white text-[11px] font-semibold"
                  style={{ backgroundColor: secondary }}
                >
                  {showItemNumbers && <th className={`${cellPadY} px-3 w-10`}>#</th>}
                  {showThumbnails && <th className={`${cellPadY} px-2 w-14`}>Image</th>}
                  <th className={`${cellPadY} px-3`}>Item &amp; Specification</th>
                  <th className={`${cellPadY} px-3 text-right`}>Qty / Unit</th>
                  <th className={`${cellPadY} px-3 text-right`}>Unit Price</th>
                  {mergedConfig.showDiscountColumn && (
                    <th className={`${cellPadY} px-3 text-right`}>Disc.</th>
                  )}
                  <th className={`${cellPadY} px-3 text-right`}>Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 text-xs">
                {quotation.payload.lineItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={
                        4 +
                        (showItemNumbers ? 1 : 0) +
                        (showThumbnails ? 1 : 0) +
                        (mergedConfig.showDiscountColumn ? 1 : 0)
                      }
                      className="py-8 text-center text-slate-400 italic"
                    >
                      No line items added yet. Select items from your Catalog or add a custom row.
                    </td>
                  </tr>
                ) : (
                  quotation.payload.lineItems.map((item, idx) => {
                    const line = calculateLineItemLkr(item);
                    const unitDisplay = item.unitPriceLkr * quotation.exchangeRate;
                    const lineNetDisplay = line.netLkr * quotation.exchangeRate;
                    return (
                      <tr
                        key={item.id}
                        className={
                          tableStyle === 'bordered'
                            ? 'bg-white [&>td]:border-r [&>td]:border-slate-200/80 [&>td:last-child]:border-r-0'
                            : tableStyle === 'striped'
                              ? idx % 2 === 1
                                ? 'bg-sky-50/75'
                                : 'bg-white'
                              : idx % 2 === 1
                                ? 'bg-slate-50/70'
                                : 'bg-white'
                        }
                      >
                        {showItemNumbers && (
                          <td className={`${cellPadY} px-3 font-mono-num text-slate-500`}>
                            {idx + 1}
                          </td>
                        )}
                        {showThumbnails && (
                          <td className="py-2 px-2">
                            {item.imageDataUrl ? (
                              <img
                                src={item.imageDataUrl}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-lg object-cover border border-slate-200"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] text-slate-400 font-mono-num">
                                SKU
                              </div>
                            )}
                          </td>
                        )}
                        <td className={`${cellPadY} px-3`}>
                          <p className="font-semibold text-slate-900">{item.name}</p>
                          {(showSkuColumn || item.description) && (
                            <p className="text-[10px] text-slate-500 font-mono-num">
                              {showSkuColumn ? item.sku : ''}
                              {showSkuColumn && item.description ? ' · ' : ''}
                              {item.description || ''}
                            </p>
                          )}
                        </td>
                        <td className={`${cellPadY} px-3 text-right font-mono-num whitespace-nowrap`}>
                          {item.quantity} {item.unit}
                          {item.unitMultiplier > 1 && (
                            <span className="block text-[10px] text-slate-400">
                              ({item.quantity * item.unitMultiplier} base)
                            </span>
                          )}
                        </td>
                        <td className={`${cellPadY} px-3 text-right font-mono-num whitespace-nowrap`}>
                          {formatMoney(unitDisplay, quotation.currency)}
                        </td>
                        {mergedConfig.showDiscountColumn && (
                          <td className={`${cellPadY} px-3 text-right font-mono-num text-slate-600`}>
                            {item.discountPercent > 0 ? `${item.discountPercent}%` : '—'}
                          </td>
                        )}
                        <td className={`${cellPadY} px-3 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap`}>
                          {formatMoney(lineNetDisplay, quotation.currency)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Totals + Notes Split */}
          <div className="grid grid-cols-12 gap-6 items-start mb-6">
            <div className="col-span-7 space-y-3">
              {quotation.payload.notes && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-[11px] font-semibold mb-1" style={{ color: accent }}>
                    Notes &amp; Delivery Instructions
                  </p>
                  <p className="text-[11px] text-slate-600 leading-relaxed whitespace-pre-wrap">
                    {quotation.payload.notes}
                  </p>
                </div>
              )}

              {mergedConfig.showPaymentTerms &&
                (quotation.payload.paymentTerms || mergedConfig.paymentTerms) && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <p className="text-[11px] font-semibold mb-1" style={{ color: accent }}>
                      Payment Terms
                    </p>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {quotation.payload.paymentTerms || mergedConfig.paymentTerms}
                    </p>
                  </div>
                )}

              {mergedConfig.showBankDetails && hasBankContent && bankDetails && (
                <div
                  data-testid="a4-bank-details"
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80"
                >
                  <p className="text-[11px] font-semibold mb-1.5" style={{ color: accent }}>
                    Bank &amp; Wire Transfer Details
                  </p>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[10.5px] text-slate-700">
                    {bankDetails.bankName && (
                      <p>
                        <span className="text-slate-500">Bank: </span>
                        <span className="font-semibold">{bankDetails.bankName}</span>
                      </p>
                    )}
                    {bankDetails.branchName && (
                      <p>
                        <span className="text-slate-500">Branch: </span>
                        <span>{bankDetails.branchName}</span>
                      </p>
                    )}
                    {bankDetails.accountName && (
                      <p>
                        <span className="text-slate-500">Account Name: </span>
                        <span className="font-medium">{bankDetails.accountName}</span>
                      </p>
                    )}
                    {bankDetails.accountNumber && (
                      <p className="font-mono-num">
                        <span className="text-slate-500 font-sans">Account #: </span>
                        <span className="font-semibold">{bankDetails.accountNumber}</span>
                      </p>
                    )}
                    {bankDetails.swiftCode && (
                      <p className="font-mono-num col-span-2">
                        <span className="text-slate-500 font-sans">SWIFT / BIC: </span>
                        <span>{bankDetails.swiftCode}</span>
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="col-span-5 space-y-2.5">
              <div className={`${cardRadiusClass} border border-slate-200 overflow-hidden bg-white`}>
                <div className="p-4 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="font-mono-num font-medium text-slate-900">
                      {formatMoney(totals.subtotalDisplay, quotation.currency)}
                    </span>
                  </div>
                  {totals.globalDiscountDisplay > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Global Discount ({quotation.payload.globalDiscountPercent}%)</span>
                      <span className="font-mono-num text-emerald-700">
                        -{formatMoney(totals.globalDiscountDisplay, quotation.currency)}
                      </span>
                    </div>
                  )}
                  {quotation.payload.vatEnabled && (
                    <div className="flex justify-between text-slate-600">
                      <span>VAT / Tax ({quotation.payload.taxRatePercent}%)</span>
                      <span className="font-mono-num text-slate-900">
                        {formatMoney(totals.taxAmountDisplay, quotation.currency)}
                      </span>
                    </div>
                  )}
                  {totals.freightDisplay > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Freight &amp; Logistics</span>
                      <span className="font-mono-num text-slate-900">
                        {formatMoney(totals.freightDisplay, quotation.currency)}
                      </span>
                    </div>
                  )}
                </div>
                <div
                  className="px-4 py-3 text-white flex items-center justify-between"
                  style={{ backgroundColor: accent }}
                >
                  <span className="text-xs font-semibold">Net Total ({quotation.currency})</span>
                  <span className="text-base font-mono-num font-bold">
                    {formatMoney(totals.grandTotalDisplay, quotation.currency)}
                  </span>
                </div>
              </div>

              {mergedConfig.showTotalInWords && (
                <div
                  data-testid="a4-amount-in-words"
                  className={`px-3.5 py-2 ${cardRadiusClass} bg-slate-50 border border-slate-200/80 text-[10.5px] text-slate-700 leading-snug`}
                >
                  <span className="font-semibold uppercase tracking-wider text-[9.5px] block mb-0.5" style={{ color: accent }}>
                    Amount in Words
                  </span>
                  <span className="italic">
                    {amountToWords(totals.grandTotalDisplay, quotation.currency)}
                  </span>
                </div>
              )}

              {mergedConfig.showPreparedBy &&
                (quotation.payload.preparedByName || quotation.payload.preparedByPhone) && (
                  <div
                    className={`px-3.5 py-2 ${cardRadiusClass} bg-slate-50 border border-slate-200/80 text-[10.5px] text-slate-700`}
                  >
                    <span className="font-semibold uppercase tracking-wider text-[9.5px] block" style={{ color: accent }}>
                      Sales Representative
                    </span>
                    <p className="font-semibold text-slate-900 mt-0.5">
                      {quotation.payload.preparedByName || 'Wings Sales Desk'}
                    </p>
                    {quotation.payload.preparedByPhone && (
                      <p className="font-mono-num text-slate-500">{quotation.payload.preparedByPhone}</p>
                    )}
                  </div>
                )}
            </div>
          </div>
        </div>

        {/* Footer: Signature Block + Blue Rounded QR Card + Legal Disclaimer */}
        <div className="pt-4 border-t border-slate-200/90">
          <div className="flex items-end justify-between gap-6">
            {/* Signature Area */}
            <div className="flex-1 min-w-0">
              {mergedConfig.showSignatureBlock && (
                <div className="max-w-sm">
                  <div className="min-h-[66px] flex items-end gap-4 pb-2">
                    {showDrawn && (
                      <img
                        src={sig.drawnDataUrl}
                        alt="Digital Signature"
                        className="h-14 max-w-[160px] object-contain"
                        style={{
                          transform: `translate(${sigTransform.x}px, ${sigTransform.y}px) scale(${sigTransform.scale}) rotate(${sigTransform.rotation}deg)`,
                          opacity: sigTransform.opacity,
                        }}
                      />
                    )}
                    {showUploaded && (
                      <img
                        src={sig.uploadedDataUrl}
                        alt="Authorized PNG Signature"
                        className="h-14 max-w-[160px] object-contain"
                        style={{
                          transform: `translate(${sigTransform.x}px, ${sigTransform.y}px) scale(${sigTransform.scale}) rotate(${sigTransform.rotation}deg)`,
                          opacity: sigTransform.opacity,
                        }}
                      />
                    )}
                    {mergedConfig.showOfficialSeal && (
                      <div className="ml-2 shrink-0 flex items-center justify-center">
                        {mergedConfig.sealImageUrl ? (
                          <img
                            src={mergedConfig.sealImageUrl}
                            alt="Official Company Seal"
                            referrerPolicy="no-referrer"
                            className="h-16 w-16 object-contain opacity-90"
                          />
                        ) : (
                          <div
                            className="h-14 w-14 rounded-full border-2 border-dashed flex flex-col items-center justify-center text-[7px] font-bold uppercase tracking-wider text-center leading-tight px-1"
                            style={{ borderColor: accent, color: secondary }}
                          >
                            <span>OFFICIAL</span>
                            <span>SEAL</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="border-t border-slate-400 pt-1.5">
                    <p className="text-xs font-semibold text-slate-900">
                      {sig.signerName || 'Authorized Signatory'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {sig.signerTitle || companyName}
                    </p>
                  </div>
                </div>
              )}

              {mergedConfig.showFooterDisclaimer &&
                (quotation.payload.footerDisclaimer ||
                  mergedConfig.footerDisclaimer ||
                  pdfBranding.customFooterText) && (
                  <p className="mt-3 text-[10px] text-slate-500 leading-relaxed max-w-lg">
                    {quotation.payload.footerDisclaimer ||
                      mergedConfig.footerDisclaimer ||
                      pdfBranding.customFooterText}
                  </p>
                )}
            </div>

            {/* Embedded QR Code Card (matches uploaded reference style!) */}
            {mergedConfig.showQrCodeFooter && qrDataUrl && (
              <div className="shrink-0 rounded-2xl bg-white border border-slate-200/90 shadow-[0_6px_18px_-6px_rgba(3,105,161,0.22)] px-3 pt-2.5 pb-2 flex flex-col items-center">
                <img
                  src={qrDataUrl}
                  alt="Scan for Live Quote"
                  className="w-24 h-24 object-contain"
                />
                <span className="mt-1 text-[9.5px] font-mono-num text-slate-500 tracking-tight">
                  {mergedConfig.qrLabel || 'Scan for Live Quote'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Custom Bottom Border Layer — rendered full-width edge-to-edge and unclipped at the bottom edge of the A4 sheet */}
      {mergedConfig.showBottomBorder && (
        <div
          data-testid="a4-bottom-border"
          className="absolute inset-x-0 bottom-0 pointer-events-none flex items-end justify-center"
          style={{
            minHeight: `${bottomBorderHeight}px`,
            zIndex: 3,
            opacity: mergedConfig.bottomBorderTransform.opacity,
            transform: `translate(${mergedConfig.bottomBorderTransform.x}px, ${mergedConfig.bottomBorderTransform.y}px) scale(${mergedConfig.bottomBorderTransform.scale}) rotate(${mergedConfig.bottomBorderTransform.rotation}deg)`,
            transformOrigin: 'bottom center',
          }}
        >
          {resolvedBottomBorderImage ? (
            <img
              src={resolvedBottomBorderImage}
              alt="Official Wings Enterprises Bottom Border"
              referrerPolicy="no-referrer"
              className="w-full h-auto block"
              style={{
                maxHeight: `${Math.max(bottomBorderHeight + 56, 128)}px`,
                objectFit: 'fill',
              }}
            />
          ) : mergedConfig.bottomBorderSvg ? (
            <div
              className="w-full"
              style={{ height: `${bottomBorderHeight}px` }}
              dangerouslySetInnerHTML={{ __html: mergedConfig.bottomBorderSvg }}
            />
          ) : (
            <div
              className="w-full"
              style={{
                height: `${bottomBorderHeight}px`,
                background: `linear-gradient(90deg, ${secondary} 0%, ${accent} 100%)`,
              }}
            />
          )}
        </div>
      )}
    </div>
  );
};
