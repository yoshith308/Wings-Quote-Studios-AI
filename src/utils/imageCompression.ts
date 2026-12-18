export const ALLOWED_SCAN_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const MAX_SCAN_IMAGE_RAW_BYTES = 8 * 1024 * 1024;
export const FAST_PASSTHROUGH_MAX_BYTES = 800 * 1024;
export const MAX_SCAN_IMAGE_DIMENSION = 1600;
export const PRIMARY_JPEG_QUALITY = 0.82;
export const FALLBACK_JPEG_QUALITY = 0.7;
export const TARGET_MAX_DATA_URL_BYTES = Math.floor(2.2 * 1024 * 1024);

export interface ScanImageValidationResult {
  valid: boolean;
  error?: string;
}

export interface ScaledDimensions {
  width: number;
  height: number;
  wasResized: boolean;
}

export interface CompressedScanImageResult {
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  compressed: boolean;
}

export function validateScanImageFile(file: { type: string; size: number }): ScanImageValidationResult {
  const mime = String(file.type || '').toLowerCase();
  if (!(ALLOWED_SCAN_IMAGE_TYPES as readonly string[]).includes(mime)) {
    return {
      valid: false,
      error: 'Please choose a PNG, JPG, or WebP photo or screenshot.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      error: 'The selected image appears to be empty.',
    };
  }
  if (file.size > MAX_SCAN_IMAGE_RAW_BYTES) {
    return {
      valid: false,
      error: 'Image must be smaller than 8 MB.',
    };
  }
  return { valid: true };
}

export function computeScaledDimensions(
  naturalWidth: number,
  naturalHeight: number,
  maxDimension: number = MAX_SCAN_IMAGE_DIMENSION,
): ScaledDimensions {
  const safeWidth = Math.max(1, Math.round(naturalWidth || 1));
  const safeHeight = Math.max(1, Math.round(naturalHeight || 1));
  const safeMax = Math.max(1, Math.round(maxDimension || MAX_SCAN_IMAGE_DIMENSION));

  if (safeWidth <= safeMax && safeHeight <= safeMax) {
    return { width: safeWidth, height: safeHeight, wasResized: false };
  }

  const ratio = Math.min(safeMax / safeWidth, safeMax / safeHeight);
  return {
    width: Math.max(1, Math.round(safeWidth * ratio)),
    height: Math.max(1, Math.round(safeHeight * ratio)),
    wasResized: true,
  };
}

export function estimateDataUrlBytes(dataUrl: string): number {
  return new TextEncoder().encode(String(dataUrl || '')).length;
}

export function shouldBypassCompression(
  fileSizeBytes: number,
  naturalWidth: number,
  naturalHeight: number,
  maxDimension: number = MAX_SCAN_IMAGE_DIMENSION,
  fastPassthroughMaxBytes: number = FAST_PASSTHROUGH_MAX_BYTES,
): boolean {
  return (
    Number.isFinite(fileSizeBytes) &&
    fileSizeBytes > 0 &&
    fileSizeBytes < fastPassthroughMaxBytes &&
    naturalWidth > 0 &&
    naturalHeight > 0 &&
    naturalWidth <= maxDimension &&
    naturalHeight <= maxDimension
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode the selected image file.'));
    img.src = src;
  });
}

function renderJpegDataUrl(
  img: HTMLImageElement,
  width: number,
  height: number,
  quality: number,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image compression canvas is unavailable.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function compressImageFileForAiScan(file: File): Promise<CompressedScanImageResult> {
  const validation = validateScanImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || 'Unsupported image file.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);
  const naturalWidth = img.naturalWidth || img.width || 1;
  const naturalHeight = img.naturalHeight || img.height || 1;

  if (shouldBypassCompression(file.size, naturalWidth, naturalHeight)) {
    return {
      dataUrl: rawDataUrl,
      mimeType: file.type,
      width: naturalWidth,
      height: naturalHeight,
      compressed: false,
    };
  }

  const scaled = computeScaledDimensions(naturalWidth, naturalHeight, MAX_SCAN_IMAGE_DIMENSION);
  let outputDataUrl = renderJpegDataUrl(img, scaled.width, scaled.height, PRIMARY_JPEG_QUALITY);
  let finalWidth = scaled.width;
  let finalHeight = scaled.height;

  if (estimateDataUrlBytes(outputDataUrl) > TARGET_MAX_DATA_URL_BYTES) {
    outputDataUrl = renderJpegDataUrl(img, scaled.width, scaled.height, FALLBACK_JPEG_QUALITY);
  }

  if (estimateDataUrlBytes(outputDataUrl) > TARGET_MAX_DATA_URL_BYTES) {
    const compact = computeScaledDimensions(naturalWidth, naturalHeight, 1280);
    finalWidth = compact.width;
    finalHeight = compact.height;
    outputDataUrl = renderJpegDataUrl(img, compact.width, compact.height, FALLBACK_JPEG_QUALITY);
  }

  return {
    dataUrl: outputDataUrl,
    mimeType: 'image/jpeg',
    width: finalWidth,
    height: finalHeight,
    compressed: true,
  };
}

export interface BudgetCompressionOptions {
  maxDataUrlBytes: number;
  maxDimension?: number;
  preserveTransparency?: boolean;
}

/**
 * Compresses an uploaded image strictly below `maxDataUrlBytes` (e.g. 170 KB for profile photos
 * or 300 KB for catalog items / company logos) so Firestore field-size limits are never violated.
 */
export async function compressImageFileToBudget(
  file: File,
  options: BudgetCompressionOptions
): Promise<CompressedScanImageResult> {
  const validation = validateScanImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || 'Please upload a PNG, JPG, or WebP image under 8 MB.');
  }

  const maxBytes = Math.max(24 * 1024, Math.floor(options.maxDataUrlBytes));
  const initialMaxDim = Math.max(160, Math.floor(options.maxDimension || 1000));
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);
  const naturalWidth = img.naturalWidth || img.width || 1;
  const naturalHeight = img.naturalHeight || img.height || 1;

  // Preserve original lossless file if it is already strictly under the Firestore byte budget & dimensions
  if (
    estimateDataUrlBytes(rawDataUrl) <= maxBytes &&
    naturalWidth <= initialMaxDim &&
    naturalHeight <= initialMaxDim
  ) {
    return {
      dataUrl: rawDataUrl,
      mimeType: file.type,
      width: naturalWidth,
      height: naturalHeight,
      compressed: false,
    };
  }

  const renderCanvas = (
    w: number,
    h: number,
    mime: 'image/jpeg' | 'image/webp' | 'image/png',
    quality: number
  ): string => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image compression canvas is unavailable.');
    }
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    return mime === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL(mime, quality);
  };

  // For logos with transparency, try WebP first so transparent edges remain crisp under budget
  const dimensionSteps = [
    initialMaxDim,
    Math.round(initialMaxDim * 0.78),
    Math.round(initialMaxDim * 0.58),
    Math.round(initialMaxDim * 0.42),
    320,
  ];
  const qualitySteps = [0.84, 0.74, 0.62, 0.5, 0.38];

  let bestDataUrl = '';
  let bestMime = 'image/jpeg';
  let bestW = naturalWidth;
  let bestH = naturalHeight;

  const preferredMimes: Array<'image/webp' | 'image/jpeg'> =
    options.preserveTransparency && file.type === 'image/png'
      ? ['image/webp', 'image/jpeg']
      : ['image/jpeg'];

  for (const mime of preferredMimes) {
    for (const dim of dimensionSteps) {
      const scaled = computeScaledDimensions(naturalWidth, naturalHeight, dim);
      for (const q of qualitySteps) {
        const candidate = renderCanvas(scaled.width, scaled.height, mime, q);
        bestDataUrl = candidate;
        bestMime = mime;
        bestW = scaled.width;
        bestH = scaled.height;
        if (estimateDataUrlBytes(candidate) <= maxBytes) {
          return {
            dataUrl: candidate,
            mimeType: mime,
            width: scaled.width,
            height: scaled.height,
            compressed: true,
          };
        }
      }
    }
  }

  return {
    dataUrl: bestDataUrl,
    mimeType: bestMime,
    width: bestW,
    height: bestH,
    compressed: true,
  };
}

