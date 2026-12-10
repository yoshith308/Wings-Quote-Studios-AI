import QRCode from 'qrcode';
import type {
  DocumentMode,
  PublicQuoteSnapshot,
  QrLogoBrandingStyle,
  Quotation,
  TemplatePreset,
} from '../types';
import { DEFAULT_QR_VERIFICATION } from './defaultPresets';
import {
  computeQuoteFingerprint,
  normalizePublicQuoteSnapshot,
} from './publicQuoteNormalizer';
import { buildPublicShareUrl } from './quoteShareState';

export type QrPaletteId = 'ocean' | 'obsidian' | 'emerald';
export type QrErrorCorrectionLevel = 'M' | 'Q' | 'H';

export interface QrLogoBrandingOption {
  id: QrLogoBrandingStyle;
  label: 'Minimal' | 'Classic' | 'Professional';
  tagline: string;
  description: string;
  embedsLogo: boolean;
  showsOuterFrame: boolean;
  centerBadgeScale: number;
}

export const QR_LOGO_BRANDING_STYLES: ReadonlyArray<QrLogoBrandingOption> = [
  {
    id: 'minimal',
    label: 'Minimal',
    tagline: 'Pure Matrix',
    description: 'Clean unobstructed QR code with maximum contrast and zero center overlay.',
    embedsLogo: false,
    showsOuterFrame: false,
    centerBadgeScale: 0,
  },
  {
    id: 'classic',
    label: 'Classic',
    tagline: 'Centered Emblem',
    description: 'Company logo nestled inside a crisp white rounded medallion at QR center.',
    embedsLogo: true,
    showsOuterFrame: false,
    centerBadgeScale: 0.22,
  },
  {
    id: 'professional',
    label: 'Professional',
    tagline: 'Executive Crest',
    description: 'Double-ring accent seal with framed brand borders and precision corner ticks.',
    embedsLogo: true,
    showsOuterFrame: true,
    centerBadgeScale: 0.25,
  },
];

export function getQrLogoBrandingStyle(
  style?: QrLogoBrandingStyle | string | null
): QrLogoBrandingOption {
  return (
    QR_LOGO_BRANDING_STYLES.find((item) => item.id === style) ||
    QR_LOGO_BRANDING_STYLES[1]
  );
}

/**
 * Automatically upgrades QR error correction to Level H (30% recovery) whenever a center logo
 * emblem is overlaid ('classic' or 'professional') so camera scanners remain instant & reliable.
 */
export function resolveEffectiveQrErrorCorrectionLevel(
  requestedLevel: QrErrorCorrectionLevel = 'Q',
  logoStyle: QrLogoBrandingStyle = 'classic'
): QrErrorCorrectionLevel {
  const styleMeta = getQrLogoBrandingStyle(logoStyle);
  if (styleMeta.embedsLogo) return 'H';
  return requestedLevel;
}

export interface QrPalettePreset {
  id: QrPaletteId;
  label: string;
  dark: string;
  light: string;
}

export const QR_PALETTE_PRESETS: ReadonlyArray<QrPalettePreset> = [
  { id: 'ocean', label: 'Liquid Ocean', dark: '#0369a1', light: '#ffffff' },
  { id: 'obsidian', label: 'Executive Ink', dark: '#0f172a', light: '#ffffff' },
  { id: 'emerald', label: 'Verified Seal', dark: '#047857', light: '#ffffff' },
];

export interface QrVerificationMeta {
  shareUrl: string;
  fingerprint: string;
  documentLabel: 'Quotation' | 'Invoice' | 'Notice';
  scanCaption: string;
  downloadFilename: string;
}

export function getQrPalette(id: QrPaletteId): QrPalettePreset {
  return QR_PALETTE_PRESETS.find((p) => p.id === id) || QR_PALETTE_PRESETS[0];
}

export function buildQrDownloadFilename(
  quoteNumber: string,
  documentMode: DocumentMode = 'quotation'
): string {
  const safeNum = (quoteNumber || 'document')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'document';
  const prefix =
    documentMode === 'invoice' ? 'Invoice-QR' : documentMode === 'note' ? 'Notice-QR' : 'Quotation-QR';
  return `${prefix}-${safeNum}.png`;
}

/**
 * Computes the exact same FNV-1a authenticity fingerprint displayed on the
 * live public verification portal for any quotation + shareId pair.
 */
export function computeAuthenticityFingerprint(
  quotation: Quotation,
  shareId?: string | null
): string {
  const effectiveShareId = (shareId || quotation.publicShareId || quotation.id || '').trim();
  const rawSnapshot: PublicQuoteSnapshot = {
    shareId: effectiveShareId,
    ownerId: quotation.ownerId,
    quoteNumber: quotation.quoteNumber,
    quoteData: quotation,
    presetData: {} as TemplatePreset,
    verificationConfig: DEFAULT_QR_VERIFICATION,
    createdAt: quotation.createdAt,
    updatedAt: quotation.updatedAt,
  };
  const normalized = normalizePublicQuoteSnapshot(rawSnapshot) || rawSnapshot;
  return computeQuoteFingerprint(normalized);
}

/**
 * Builds deterministic public QR verification metadata so the Builder modal,
 * embedded A4 QR stamp, and live verification portal always display identical
 * verification URLs and authenticity fingerprints.
 */
export function buildQrVerificationMeta(input: {
  origin: string;
  shareId: string;
  quotation: Quotation;
  documentMode: DocumentMode;
  customPublicOrigin?: string | null;
}): QrVerificationMeta {
  const shareUrl = buildPublicShareUrl(
    input.origin,
    input.shareId,
    input.documentMode,
    input.customPublicOrigin
  );
  const fingerprint = computeAuthenticityFingerprint(input.quotation, input.shareId);
  const documentLabel =
    input.documentMode === 'invoice'
      ? 'Invoice'
      : input.documentMode === 'note'
        ? 'Notice'
        : 'Quotation';
  const scanCaption =
    input.documentMode === 'invoice'
      ? 'Scan to Verify Live Invoice'
      : input.documentMode === 'note'
        ? 'Scan to Verify Live Notice'
        : 'Scan to Verify Live Quote';

  return {
    shareUrl,
    fingerprint,
    documentLabel,
    scanCaption,
    downloadFilename: buildQrDownloadFilename(input.quotation.quoteNumber, input.documentMode),
  };
}

export type QrModalVerificationState = 'publishing' | 'active' | 'local' | 'pending';

export interface QrModalVerificationStatus {
  state: QrModalVerificationState;
  label: string;
  detail: string;
  canTestScan: boolean;
}

/**
 * Resolves the live visual status indicator and Test Scan availability for the
 * Quotation Builder QR Verification Modal.
 */
export function resolveQrModalVerificationStatus(input: {
  publishing: boolean;
  shareUrl?: string | null;
  syncedToCloud: boolean;
  notice?: string | null;
}): QrModalVerificationStatus {
  const cleanUrl = (input.shareUrl || '').trim();
  if (input.publishing) {
    return {
      state: 'publishing',
      label: 'Syncing Verification…',
      detail: 'Publishing live snapshot to verification portal…',
      canTestScan: false,
    };
  }
  if (!cleanUrl) {
    return {
      state: 'pending',
      label: 'Verification Pending',
      detail: input.notice?.trim() || 'Publish snapshot to activate scannable QR verification.',
      canTestScan: false,
    };
  }
  if (input.syncedToCloud) {
    return {
      state: 'active',
      label: 'Verification Active',
      detail: 'Published & verified live on cloud portal.',
      canTestScan: true,
    };
  }
  return {
    state: 'local',
    label: 'Verification Active',
    detail: input.notice?.trim() || 'Live portal ready for instant verification.',
    canTestScan: true,
  };
}

const browserImageCache = new Map<string, Promise<CanvasImageSource | null>>();

function loadBrowserImage(
  src: string,
  options?: { cacheKey?: boolean; maxDim?: number }
): Promise<CanvasImageSource | null> {
  if (typeof Image === 'undefined' || !src) return Promise.resolve(null);
  const shouldCache = options?.cacheKey !== false && !src.startsWith('data:image/png;base64,iVBORw0KGgo');
  const cacheKey = `${src}::${options?.maxDim || 0}`;
  if (shouldCache) {
    const cached = browserImageCache.get(cacheKey);
    if (cached) return cached;
  }

  const promise = new Promise<CanvasImageSource | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => {
      if (shouldCache) browserImageCache.delete(cacheKey);
      resolve(null);
    }, 5000);
    img.onload = () => {
      clearTimeout(timer);
      const maxDim = options?.maxDim;
      if (
        maxDim &&
        typeof document !== 'undefined' &&
        (img.naturalWidth > maxDim || img.naturalHeight > maxDim)
      ) {
        try {
          const scale = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight);
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const offscreen = document.createElement('canvas');
          offscreen.width = w;
          offscreen.height = h;
          const offCtx = offscreen.getContext('2d');
          if (offCtx) {
            offCtx.drawImage(img, 0, 0, w, h);
            resolve(offscreen);
            return;
          }
        } catch {
          // Fall back to original image if offscreen scaling fails
        }
      }
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      if (shouldCache) browserImageCache.delete(cacheKey);
      resolve(null);
    };
    img.src = src;
  });

  if (shouldCache) {
    browserImageCache.set(cacheKey, promise);
  }
  return promise;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export interface RenderBrandedQrOptions {
  url: string;
  width?: number;
  margin?: number;
  darkColor?: string;
  lightColor?: string;
  errorCorrectionLevel?: QrErrorCorrectionLevel;
  logoStyle?: QrLogoBrandingStyle;
  logoUrl?: string;
  monogram?: string;
}

/**
 * Generates a scannable QR code data URL styled with the selected branding preset:
 * - `minimal`: pure high-contrast QR matrix (no center overlay)
 * - `classic`: centered company logo medallion in a clean white rounded badge (ECC Level H)
 * - `professional`: double-ring executive crest with framed brand borders & corner brackets (ECC Level H)
 */
export async function renderBrandedQrDataUrl(options: RenderBrandedQrOptions): Promise<string> {
  const width = options.width || 360;
  const darkColor = options.darkColor || '#0369a1';
  const lightColor = options.lightColor || '#ffffff';
  const styleMeta = getQrLogoBrandingStyle(options.logoStyle);
  const effectiveEcc = resolveEffectiveQrErrorCorrectionLevel(
    options.errorCorrectionLevel || 'Q',
    styleMeta.id
  );
  const margin = options.margin ?? (styleMeta.showsOuterFrame ? 2 : 1);

  const baseQrUrl = await QRCode.toDataURL(options.url, {
    width,
    margin,
    errorCorrectionLevel: effectiveEcc,
    color: { dark: darkColor, light: lightColor },
  });

  if (!styleMeta.embedsLogo || typeof document === 'undefined') {
    return baseQrUrl;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = width;
    const ctx = canvas.getContext('2d');
    if (!ctx) return baseQrUrl;

    const qrImg = await loadBrowserImage(baseQrUrl, { cacheKey: false });
    if (!qrImg) return baseQrUrl;

    // Background fill
    ctx.fillStyle = lightColor;
    ctx.fillRect(0, 0, width, width);

    if (styleMeta.showsOuterFrame) {
      // Professional framed QR with subtle inner padding & executive corner accents
      const pad = Math.round(width * 0.045);
      const innerSize = width - pad * 2;
      ctx.drawImage(qrImg, pad, pad, innerSize, innerSize);

      // Subtle executive outer hairline frame
      ctx.save();
      drawRoundedRectPath(ctx, 4, 4, width - 8, width - 8, Math.round(width * 0.06));
      ctx.strokeStyle = `${darkColor}40`;
      ctx.lineWidth = Math.max(2, Math.round(width * 0.006));
      ctx.stroke();

      // Precision L-shaped corner brackets
      const bracketLen = Math.round(width * 0.085);
      const inset = Math.round(width * 0.02);
      ctx.strokeStyle = darkColor;
      ctx.lineWidth = Math.max(3, Math.round(width * 0.011));
      ctx.lineCap = 'round';

      // Top-left
      ctx.beginPath();
      ctx.moveTo(inset, inset + bracketLen);
      ctx.lineTo(inset, inset);
      ctx.lineTo(inset + bracketLen, inset);
      // Top-right
      ctx.moveTo(width - inset - bracketLen, inset);
      ctx.lineTo(width - inset, inset);
      ctx.lineTo(width - inset, inset + bracketLen);
      // Bottom-left
      ctx.moveTo(inset, width - inset - bracketLen);
      ctx.lineTo(inset, width - inset);
      ctx.lineTo(inset + bracketLen, width - inset);
      // Bottom-right
      ctx.moveTo(width - inset - bracketLen, width - inset);
      ctx.lineTo(width - inset, width - inset);
      ctx.lineTo(width - inset, width - inset - bracketLen);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.drawImage(qrImg, 0, 0, width, width);
    }

    // Center logo medallion
    const center = width / 2;
    const badgeSize = Math.round(width * styleMeta.centerBadgeScale);
    const logoImg = options.logoUrl
      ? await loadBrowserImage(options.logoUrl, { cacheKey: true, maxDim: 192 })
      : null;

    if (styleMeta.id === 'professional') {
      const radius = badgeSize / 2;
      // Outer white knockout halo
      ctx.save();
      ctx.beginPath();
      ctx.arc(center, center, radius + Math.round(width * 0.018), 0, Math.PI * 2);
      ctx.fillStyle = lightColor;
      ctx.fill();

      // Accent double ring
      ctx.beginPath();
      ctx.arc(center, center, radius + Math.round(width * 0.008), 0, Math.PI * 2);
      ctx.strokeStyle = darkColor;
      ctx.lineWidth = Math.max(2.5, Math.round(width * 0.009));
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(center, center, radius - Math.round(width * 0.006), 0, Math.PI * 2);
      ctx.strokeStyle = `${darkColor}55`;
      ctx.lineWidth = Math.max(1.5, Math.round(width * 0.004));
      ctx.stroke();

      // Clip interior circle
      ctx.beginPath();
      ctx.arc(center, center, radius - Math.round(width * 0.01), 0, Math.PI * 2);
      ctx.fillStyle = lightColor;
      ctx.fill();
      ctx.clip();

      if (logoImg) {
        const inner = badgeSize * 0.72;
        ctx.drawImage(logoImg, center - inner / 2, center - inner / 2, inner, inner);
      } else {
        ctx.fillStyle = darkColor;
        ctx.font = `700 ${Math.round(badgeSize * 0.44)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((options.monogram || 'W').slice(0, 2).toUpperCase(), center, center + 1);
      }
      ctx.restore();
    } else {
      // Classic rounded square medallion
      const x = center - badgeSize / 2;
      const y = center - badgeSize / 2;
      const halo = Math.round(width * 0.016);

      ctx.save();
      drawRoundedRectPath(
        ctx,
        x - halo,
        y - halo,
        badgeSize + halo * 2,
        badgeSize + halo * 2,
        Math.round(badgeSize * 0.28)
      );
      ctx.fillStyle = lightColor;
      ctx.fill();

      drawRoundedRectPath(ctx, x, y, badgeSize, badgeSize, Math.round(badgeSize * 0.24));
      ctx.fillStyle = lightColor;
      ctx.fill();
      ctx.strokeStyle = `${darkColor}55`;
      ctx.lineWidth = Math.max(1.5, Math.round(width * 0.006));
      ctx.stroke();
      ctx.clip();

      if (logoImg) {
        const pad = Math.round(badgeSize * 0.14);
        ctx.drawImage(logoImg, x + pad, y + pad, badgeSize - pad * 2, badgeSize - pad * 2);
      } else {
        ctx.fillStyle = darkColor;
        ctx.font = `700 ${Math.round(badgeSize * 0.48)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((options.monogram || 'W').slice(0, 2).toUpperCase(), center, center + 1);
      }
      ctx.restore();
    }

    return canvas.toDataURL('image/png');
  } catch {
    // Graceful fallback if an external logo URL taints canvas or drawing fails
    return baseQrUrl;
  }
}


