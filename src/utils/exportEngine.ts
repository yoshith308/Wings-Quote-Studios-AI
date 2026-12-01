import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type { ExportOptions } from '../types';

async function waitForImagesAndFonts(element: HTMLElement): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise<void>((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch {
      // Ignore font loading timeout
    }
  }

  const imgs = Array.from(element.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        setTimeout(done, 2500);
      });
    })
  );
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function capturePreviewCanvas(
  element: HTMLElement,
  scale: number = 2
): Promise<HTMLCanvasElement> {
  await waitForImagesAndFonts(element);

  // Clone into an isolated pure-white A4 stage so parent CSS zoom/glass transforms never distort captures
  const clone = element.cloneNode(true) as HTMLElement;
  const stage = document.createElement('div');
  stage.style.position = 'fixed';
  stage.style.left = '-10000px';
  stage.style.top = '0';
  stage.style.width = '794px';
  stage.style.background = '#ffffff';
  stage.style.color = '#0f172a';
  stage.style.zIndex = '-1';
  stage.style.pointerEvents = 'none';

  clone.style.transform = 'none';
  clone.style.width = '794px';
  clone.style.minHeight = '1123px';
  clone.style.boxShadow = 'none';
  clone.style.margin = '0';
  clone.style.backgroundColor = '#ffffff';

  // Ensure SVG filters / backdrop-filter inside the printable sheet cannot crash or blank the capture
  clone.querySelectorAll<HTMLElement>('*').forEach((node) => {
    if (node.style.backdropFilter) node.style.backdropFilter = 'none';
  });

  stage.appendChild(clone);
  document.body.appendChild(stage);

  try {
    await waitForImagesAndFonts(clone);

    const canvas = await html2canvas(clone, {
      scale: Math.max(1, Math.min(3, scale)),
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: 794,
      imageTimeout: 8000,
      onclone: (clonedDoc) => {
        // Guarantee html/body in the cloned capture context have pure RGB backgrounds
        clonedDoc.documentElement.classList.remove('dark');
        clonedDoc.body.style.background = '#ffffff';
        clonedDoc.body.style.backgroundImage = 'none';
      },
    });
    return canvas;
  } finally {
    if (stage.parentNode) {
      stage.parentNode.removeChild(stage);
    }
  }
}

export async function exportQuotationPreview(
  element: HTMLElement,
  fileNameBase: string,
  options: ExportOptions
): Promise<{ pdfBase64?: string; dataUrl: string }> {
  const safeScale = options.highResScale || 2;
  const canvas = await capturePreviewCanvas(element, safeScale);
  const safeName = (fileNameBase || 'Wings_Quotation').replace(/[^a-zA-Z0-9_-]/g, '_');

  if (options.format === 'png' || options.format === 'jpg') {
    const mimeType = options.format === 'jpg' ? 'image/jpeg' : 'image/png';
    const ext = options.format === 'jpg' ? 'jpg' : 'png';
    const dataUrl = canvas.toDataURL(mimeType, options.format === 'jpg' ? 0.94 : 1.0);
    const blob = dataUrlToBlob(dataUrl);
    triggerBlobDownload(blob, `${safeName}.${ext}`);
    return { dataUrl };
  }

  const imgData = canvas.toDataURL('image/png', 1.0);
  const format = options.paperSize === 'letter' ? 'letter' : 'a4';
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format, compress: true });

  pdf.setProperties({
    title: options.metadata?.title || `Quotation ${safeName}`,
    author: options.metadata?.author || 'Wings Enterprises',
    subject: options.metadata?.subject || 'Official Industrial Quotation',
    keywords: options.metadata?.keywords || 'quotation, wings enterprises, industrial, manufacturing',
    creator: 'Wings Quote Studio',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const imgWidthMm = pageWidth;
  const imgHeightMm = (canvas.height * imgWidthMm) / canvas.width;

  let remainingHeight = imgHeightMm;
  let positionY = 0;

  pdf.addImage(imgData, 'PNG', 0, positionY, imgWidthMm, imgHeightMm, undefined, 'FAST');
  remainingHeight -= pageHeight;

  while (remainingHeight > 2) {
    positionY -= pageHeight;
    pdf.addPage();
    pdf.addImage(imgData, 'PNG', 0, positionY, imgWidthMm, imgHeightMm, undefined, 'FAST');
    remainingHeight -= pageHeight;
  }

  if (options.showPageNumbers) {
    const totalPages = pdf.getNumberOfPages();
    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      pdf.setPage(pageNum);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(`Page ${pageNum} of ${totalPages}`, pageWidth - 14, pageHeight - 5, {
        align: 'right',
      });
    }
  }

  const pdfBlob = pdf.output('blob');
  triggerBlobDownload(pdfBlob, `${safeName}.pdf`);
  return { dataUrl: imgData };
}

export async function generatePdfBase64Only(
  element: HTMLElement,
  paperSize: 'a4' | 'letter' = 'a4'
): Promise<string> {
  const canvas = await capturePreviewCanvas(element, 2);
  const imgData = canvas.toDataURL('image/png', 1.0);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: paperSize, compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const imgHeightMm = (canvas.height * pageWidth) / canvas.width;

  let remainingHeight = imgHeightMm;
  let positionY = 0;
  pdf.addImage(imgData, 'PNG', 0, positionY, pageWidth, imgHeightMm, undefined, 'FAST');
  remainingHeight -= pageHeight;
  while (remainingHeight > 2) {
    positionY -= pageHeight;
    pdf.addPage();
    pdf.addImage(imgData, 'PNG', 0, positionY, pageWidth, imgHeightMm, undefined, 'FAST');
    remainingHeight -= pageHeight;
  }
  const pdfDataUri = pdf.output('datauristring');
  return pdfDataUri.includes(',') ? pdfDataUri.split(',')[1] : pdfDataUri;
}

export async function exportBulkQuotationsPdf(
  pageElements: HTMLElement[],
  fileName: string = 'Wings_Bulk_Quotations'
): Promise<void> {
  if (pageElements.length === 0) return;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({
    title: fileName,
    author: 'Wings Enterprises',
    subject: 'Bulk Industrial Quotations Export',
    creator: 'Wings Quote Studio',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  for (let i = 0; i < pageElements.length; i += 1) {
    if (i > 0) pdf.addPage();
    const canvas = await capturePreviewCanvas(pageElements[i], 2);
    const imgData = canvas.toDataURL('image/png', 1.0);
    const imgHeightMm = Math.min(pageHeight, (canvas.height * pageWidth) / canvas.width);
    pdf.addImage(imgData, 'PNG', 0, 0, pageWidth, imgHeightMm, undefined, 'FAST');
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`Page ${i + 1} of ${pageElements.length}`, pageWidth - 14, pageHeight - 5, {
      align: 'right',
    });
  }

  const blob = pdf.output('blob');
  triggerBlobDownload(blob, `${fileName.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}
