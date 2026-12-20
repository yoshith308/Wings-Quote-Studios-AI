import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import type { ExportOptions, Quotation } from '../types';
import { sanitizeClonedDocumentForHtml2Canvas } from './colorSanitizer';
import { computeBulkPdfExportProgress } from './pdfExportSpring';

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;

/**
 * Ensures all <img> elements inside a DOM subtree are fully decoded before raster capture.
 */
async function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const finish = () => resolve();
        img.addEventListener('load', finish, { once: true });
        img.addEventListener('error', finish, { once: true });
        setTimeout(finish, 2600);
      });
    })
  );
}

/**
 * Captures a single DOM sheet cleanly into an isolated off-screen 794px A4 stage
 * so CSS preview transforms/scaling never distort exported pixels.
 * Uses `sanitizeClonedDocumentForHtml2Canvas` inside `onclone` to convert all
 * Tailwind v4 `oklab()`/`oklch()`/`color-mix()` styles to standard sRGB `rgb()`/`rgba()`.
 */
async function captureSheetCanvas(
  sheetElement: HTMLElement,
  scale = 2
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await (document as Document & { fonts: { ready: Promise<unknown> } }).fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const stage = document.createElement('div');
  stage.style.position = 'fixed';
  stage.style.left = '-14000px';
  stage.style.top = '0';
  stage.style.width = `${A4_WIDTH_PX}px`;
  stage.style.background = '#ffffff';
  stage.style.color = '#0f172a';
  stage.style.zIndex = '-1';
  stage.style.pointerEvents = 'none';

  const clone = sheetElement.cloneNode(true) as HTMLElement;
  clone.style.transform = 'none';
  clone.style.margin = '0';
  clone.style.width = `${A4_WIDTH_PX}px`;
  clone.style.minHeight = `${A4_HEIGHT_PX}px`;
  clone.style.boxShadow = 'none';
  clone.style.borderRadius = '0';
  // Remove interactive edit guides/handles if captured while drag mode is open
  clone.querySelectorAll('[data-export-ignore="true"]').forEach((node) => node.remove());

  stage.appendChild(clone);
  document.body.appendChild(stage);

  try {
    await waitForImages(clone);
    const captureWidth = A4_WIDTH_PX;
    const captureHeight = Math.max(A4_HEIGHT_PX, Math.ceil(clone.scrollHeight));

    const canvas = await html2canvas(clone, {
      scale: Math.max(1, Math.min(3, scale)),
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      width: captureWidth,
      height: captureHeight,
      windowWidth: captureWidth,
      windowHeight: captureHeight,
      scrollX: 0,
      scrollY: 0,
      ignoreElements: (el) => el.getAttribute?.('data-export-ignore') === 'true',
      onclone: (clonedDoc, clonedEl) => {
        sanitizeClonedDocumentForHtml2Canvas(clonedDoc, clonedEl);
      },
    });

    if (!canvas || canvas.width === 0 || canvas.height === 0) {
      throw new Error('Rendered canvas was empty');
    }
    return canvas;
  } finally {
    if (stage.parentNode) {
      stage.parentNode.removeChild(stage);
    }
  }
}

/**
 * Finds discrete A4 pages ([data-a4-page="true"]) inside the preview element,
 * falling back to the preview element itself for legacy single-sheet mounts.
 */
function resolvePreviewPageElements(previewElement: HTMLElement): HTMLElement[] {
  const directPages = Array.from(
    previewElement.querySelectorAll<HTMLElement>('[data-a4-page="true"]')
  );
  if (directPages.length > 0) return directPages;
  return [previewElement];
}

/**
 * Triggers a reliable browser file download via Blob URL (works across iFrames & desktop/mobile).
 */
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export interface ExportProgressMeta {
  currentPage?: number;
  totalPages?: number;
}

export interface ExportProgressCallbacks {
  onProgress?: (percent: number, stage: string, meta?: ExportProgressMeta) => void;
  /** When true, enforces strict single-page A4 containment per sheet (no orphan overflow pages or bottom-border clipping). */
  strictSinglePage?: boolean;
}

/**
 * Renders one or more discrete A4 page canvases onto an exact A4 (or explicit Letter) jsPDF document.
 * Strictly defaults to A4 (210x297mm) and applies exact aspect-fit per sheet so documents never clip
 * at the bottom border or spill an awkward sliver onto a blank extra page.
 */
function buildPdfFromPageCanvases(
  canvases: HTMLCanvasElement[],
  options: ExportOptions,
  strictSinglePage = true
): jsPDF {
  // Strictly default to A4 unless explicitly overridden to 'letter'
  const format = options.paperSize === 'letter' ? 'letter' : 'a4';
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format,
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const pageSlices: Array<{ imgData: string; w: number; h: number; x: number; y: number }> = [];

  for (const canvas of canvases) {
    const aspectRatio = canvas.height / canvas.width;
    const naturalHeightMm = pageWidth * aspectRatio;

    // Enforce strict A4 page bounds per discrete sheet (or whenever natural height is within 1.45x)
    // so bottom borders and signatures are NEVER clipped or pushed onto a partial extra page.
    if (strictSinglePage || canvases.length > 1 || naturalHeightMm <= pageHeight * 1.45) {
      const fitScale = naturalHeightMm > pageHeight ? pageHeight / naturalHeightMm : 1;
      const drawW = pageWidth * fitScale;
      const drawH = naturalHeightMm * fitScale;
      const drawX = (pageWidth - drawW) / 2;
      const drawY = 0;
      pageSlices.push({
        imgData: canvas.toDataURL('image/jpeg', 0.96),
        w: drawW,
        h: drawH,
        x: drawX,
        y: drawY,
      });
    } else {
      // Genuine long un-paginated sheet when explicitly non-strict: slice cleanly into exact pageHeight increments
      const pxPerMm = canvas.width / pageWidth;
      const slicePxHeight = Math.floor(pageHeight * pxPerMm);
      let offsetY = 0;
      while (offsetY < canvas.height) {
        const remaining = canvas.height - offsetY;
        if (offsetY > 0 && remaining < slicePxHeight * 0.04) break;
        const currentSliceHeight = Math.min(slicePxHeight, remaining);
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = currentSliceHeight;
        const ctx = sliceCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          ctx.drawImage(
            canvas,
            0,
            offsetY,
            canvas.width,
            currentSliceHeight,
            0,
            0,
            canvas.width,
            currentSliceHeight
          );
        }
        const sliceHeightMm = currentSliceHeight / pxPerMm;
        pageSlices.push({
          imgData: sliceCanvas.toDataURL('image/jpeg', 0.96),
          w: pageWidth,
          h: sliceHeightMm,
          x: 0,
          y: 0,
        });
        offsetY += currentSliceHeight;
      }
    }
  }

  pageSlices.forEach((slice, idx) => {
    if (idx > 0) pdf.addPage(format, 'portrait');
    pdf.addImage(slice.imgData, 'JPEG', slice.x, slice.y, slice.w, slice.h, undefined, 'FAST');
  });

  return pdf;
}

/**
 * Stitches multi-page A4 canvases into a single clean vertical PNG/JPG canvas
 * or normalizes a single A4 page to exact crisp A4 proportions with zero clipping.
 */
function stitchCanvasesForImage(
  canvases: HTMLCanvasElement[],
  strictA4Frame = false
): HTMLCanvasElement {
  if (canvases.length === 1) {
    const single = canvases[0];
    if (!strictA4Frame) return single;
    // Normalize single-sheet PNG/JPG onto exact A4 aspect ratio (794:1123) without clipping bottom border
    const targetWidth = single.width;
    const targetHeight = Math.round((targetWidth * A4_HEIGHT_PX) / A4_WIDTH_PX);
    if (single.height <= targetHeight) {
      return single;
    }
    const fitScale = targetHeight / single.height;
    const drawW = Math.round(single.width * fitScale);
    const drawH = targetHeight;
    const drawX = Math.round((targetWidth - drawW) / 2);
    const framed = document.createElement('canvas');
    framed.width = targetWidth;
    framed.height = targetHeight;
    const ctx = framed.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(single, 0, 0, single.width, single.height, drawX, 0, drawW, drawH);
    }
    return framed;
  }
  const gap = Math.round((canvases[0]?.width || A4_WIDTH_PX) * 0.025);
  const width = Math.max(...canvases.map((c) => c.width));
  const totalHeight =
    canvases.reduce((sum, c) => sum + c.height, 0) + gap * (canvases.length - 1);

  const stitched = document.createElement('canvas');
  stitched.width = width;
  stitched.height = totalHeight;
  const ctx = stitched.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, width, totalHeight);
    let y = 0;
    for (const c of canvases) {
      const x = Math.round((width - c.width) / 2);
      ctx.drawImage(c, x, y);
      y += c.height + gap;
    }
  }
  return stitched;
}

const pauseFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Exports ONLY the live rendered Quotation/Note Preview DOM element to crisp A4 PDF, HD PNG, or JPG,
 * reporting smooth progress updates for the Liquid Glass Ring progress overlay.
 */
export async function exportQuotationPreview(
  previewElement: HTMLElement,
  quoteNumber: string,
  options: ExportOptions,
  callbacks?: ExportProgressCallbacks
): Promise<{ blob: Blob; filename: string; dataUrl?: string }> {
  const report = (pct: number, stage: string, meta?: ExportProgressMeta) => {
    callbacks?.onProgress?.(pct, stage, meta);
  };

  const pageElements = resolvePreviewPageElements(previewElement);
  const totalPages = pageElements.length;

  report(12, 'Preparing A4 layout & typography…', { currentPage: 1, totalPages });
  await pauseFrame();

  const safeName = (quoteNumber || 'Wings-Document').replace(/[^a-zA-Z0-9_-]/g, '_');
  const scale = options.highResScale || 2;

  report(
    26,
    `Capturing ${totalPages} A4 sheet${totalPages > 1 ? 's' : ''} at ${scale}× HD…`,
    { currentPage: 1, totalPages }
  );
  await pauseFrame();

  const canvases: HTMLCanvasElement[] = [];
  for (let i = 0; i < pageElements.length; i += 1) {
    const canvas = await captureSheetCanvas(pageElements[i], scale);
    canvases.push(canvas);
    const capturePct = 28 + Math.round(((i + 1) / pageElements.length) * 46);
    report(
      capturePct,
      totalPages > 1
        ? `Rendered A4 sheet ${i + 1} of ${totalPages}…`
        : 'Rendered crisp A4 canvas…',
      { currentPage: i + 1, totalPages }
    );
    await pauseFrame();
  }

  const strictSinglePage = callbacks?.strictSinglePage ?? pageElements.length === 1;

  if (options.format === 'png' || options.format === 'jpg') {
    report(86, 'Fitting exact A4 image frame…', { currentPage: totalPages, totalPages });
    await pauseFrame();
    const mime = options.format === 'png' ? 'image/png' : 'image/jpeg';
    const quality = options.format === 'png' ? 1 : 0.95;
    const outputCanvas = stitchCanvasesForImage(canvases, strictSinglePage);
    const dataUrl = outputCanvas.toDataURL(mime, quality);
    const blob = await new Promise<Blob>((resolve, reject) => {
      outputCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode preview image'))),
        mime,
        quality
      );
    });
    report(100, 'Image ready for download', { currentPage: totalPages, totalPages });
    const filename = `${safeName}.${options.format}`;
    downloadBlob(blob, filename);
    return { blob, filename, dataUrl };
  }

  report(84, 'Fitting exact A4 page bounds…', { currentPage: totalPages, totalPages });
  await pauseFrame();

  const normalizedOptions: ExportOptions = {
    ...options,
    paperSize: options.paperSize || 'a4',
  };
  const pdf = buildPdfFromPageCanvases(canvases, normalizedOptions, strictSinglePage);
  report(96, 'Packaging PDF file…', { currentPage: totalPages, totalPages });
  await pauseFrame();

  const blob = pdf.output('blob');
  const filename = `${safeName}.pdf`;
  report(100, totalPages > 1 ? `Downloaded ${totalPages}-page A4 PDF` : 'A4 PDF downloaded', {
    currentPage: totalPages,
    totalPages,
  });
  downloadBlob(blob, filename);
  return { blob, filename };
}


/**
 * Captures the live preview as a base64 A4 PDF string for real Gmail API attachment.
 */
export async function exportQuotationPreviewToBase64Pdf(
  previewElement: HTMLElement,
  paperSize: 'a4' | 'letter' = 'a4'
): Promise<string> {
  const pageElements = resolvePreviewPageElements(previewElement);
  const canvases: HTMLCanvasElement[] = [];
  for (const pageEl of pageElements) {
    canvases.push(await captureSheetCanvas(pageEl, 2));
  }
  const pdf = buildPdfFromPageCanvases(canvases, {
    format: 'pdf',
    paperSize,
    includeProductThumbnails: true,
    highResScale: 2,
  });
  const dataUri = pdf.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  return commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
}

export const generatePdfBase64Only = exportQuotationPreviewToBase64Pdf;

/**
 * Bulk PDF exporter that compiles multiple rendered quotation previews into a single clean A4 PDF document.
 */
export async function exportBulkQuotationsPdf(
  previewElements: HTMLElement[],
  filenamePrefix = `Wings-Bulk-Quotations-${new Date().toISOString().slice(0, 10)}`,
  callbacks?: ExportProgressCallbacks
): Promise<void> {
  const report = (pct: number, stage: string, meta?: ExportProgressMeta) => {
    callbacks?.onProgress?.(pct, stage, meta);
  };

  const sheetQueue: HTMLElement[] = [];
  for (const el of previewElements) {
    if (!el) continue;
    sheetQueue.push(...resolvePreviewPageElements(el));
  }

  if (sheetQueue.length === 0) {
    throw new Error('No quotations could be rendered for bulk PDF export.');
  }

  const totalPages = sheetQueue.length;
  report(10, 'Preparing bulk A4 document queue…', { currentPage: 1, totalPages });
  await pauseFrame();

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  report(16, `Capturing ${totalPages} A4 sheet${totalPages > 1 ? 's' : ''} at 2× HD…`, {
    currentPage: 1,
    totalPages,
  });
  await pauseFrame();

  let pageCount = 0;
  for (let i = 0; i < sheetQueue.length; i += 1) {
    const sheetEl = sheetQueue[i];
    const canvas = await captureSheetCanvas(sheetEl, 2);
    const naturalHeightMm = (canvas.height * pageWidth) / canvas.width;
    const fitScale = naturalHeightMm > pageHeight ? pageHeight / naturalHeightMm : 1;
    const drawW = pageWidth * fitScale;
    const drawH = naturalHeightMm * fitScale;
    const drawX = (pageWidth - drawW) / 2;
    if (pageCount > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(
      canvas.toDataURL('image/jpeg', 0.94),
      'JPEG',
      drawX,
      0,
      drawW,
      drawH,
      undefined,
      'FAST'
    );
    pageCount++;
    const pct = computeBulkPdfExportProgress(pageCount, totalPages);
    report(pct, `Rendered A4 sheet ${pageCount} of ${totalPages}…`, {
      currentPage: pageCount,
      totalPages,
    });
    await pauseFrame();
  }

  report(95, 'Packaging combined A4 PDF bundle…', { currentPage: totalPages, totalPages });
  await pauseFrame();

  const blob = pdf.output('blob');
  const safePrefix = filenamePrefix.replace(/[^a-zA-Z0-9_-]/g, '_');
  report(100, `Downloaded ${pageCount} A4 sheets`, { currentPage: pageCount, totalPages });
  downloadBlob(blob, `${safePrefix}.pdf`);
}
