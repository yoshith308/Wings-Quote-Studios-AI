import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, Eraser, Upload, Download, Check, BookmarkPlus } from 'lucide-react';
import type { BrandAsset, SignatureConfig } from '../types';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_PANEL_VARIANTS,
} from '../utils/liquidModalMotion';

interface SignaturePadModalProps {
  open: boolean;
  signature: SignatureConfig;
  savedSignatures: BrandAsset[];
  onClose: () => void;
  onApply: (updated: SignatureConfig) => void;
  onSaveSignatureAsset: (name: string, dataUrl: string) => void;
}

export const SignaturePadModal: React.FC<SignaturePadModalProps> = ({
  open,
  signature,
  savedSignatures,
  onClose,
  onApply,
  onSaveSignatureAsset,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [inkColor, setInkColor] = useState('#0f2942');
  const [strokeWidth, setStrokeWidth] = useState(2.4);
  const [draft, setDraft] = useState<SignatureConfig>(signature);
  const [assetName, setAssetName] = useState('Director Signature');
  const [hasStroke, setHasStroke] = useState(Boolean(signature.drawnDataUrl));

  useEffect(() => {
    if (!open) return;
    setDraft(signature);
    setHasStroke(Boolean(signature.drawnDataUrl));
    const frameId = window.requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          if (signature.drawnDataUrl) {
            const img = new Image();
            img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            img.src = signature.drawnDataUrl;
          }
        }
      }
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [open, signature]);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(e);
    drawingRef.current = true;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasStroke(true);
  };

  const handlePointerUp = () => {
    if (!drawingRef.current || !canvasRef.current) return;
    drawingRef.current = false;
    const png = canvasRef.current.toDataURL('image/png');
    setDraft((prev) => ({
      ...prev,
      drawnDataUrl: png,
      mode: prev.mode === 'none' ? 'drawn' : prev.mode,
    }));
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
    setDraft((prev) => ({ ...prev, drawnDataUrl: '' }));
  };

  const handleUploadPng = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      setDraft((prev) => ({
        ...prev,
        uploadedDataUrl: url,
        mode: prev.mode === 'drawn' && prev.drawnDataUrl ? 'both' : 'uploaded',
      }));
    };
    reader.readAsDataURL(file);
  };

  const downloadDrawnPng = () => {
    const url = draft.drawnDataUrl || canvasRef.current?.toDataURL('image/png');
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${assetName.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
    a.click();
  };

  const saveToLibrary = () => {
    const url = draft.drawnDataUrl || draft.uploadedDataUrl;
    if (!url) return;
    onSaveSignatureAsset(assetName.trim() || 'Saved Signature', url);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="signature-pad-backdrop"
          variants={LIQUID_BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Digital and PNG Signature Studio"
        >
          <motion.div
            variants={LIQUID_PANEL_VARIANTS}
            className="liquid-glass-strong max-w-2xl w-full rounded-[30px] p-6 max-h-[90vh] overflow-y-auto"
          >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-900/10 dark:border-sky-200/15">
          <div>
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
              Signature Studio (Draw or Upload PNG)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Draw directly on canvas, save as transparent PNG, or select a saved signature image.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature dialog"
            className="liquid-btn-ghost w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {/* Placement Mode */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['drawn', 'Canvas Signature'],
                ['uploaded', 'Uploaded PNG'],
                ['both', 'Both Side-by-Side'],
                ['none', 'Hide Signature'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, mode }))}
                className={`px-3.5 py-2 rounded-full text-xs font-medium cursor-pointer transition-all ${
                  draft.mode === mode ? 'liquid-btn-primary' : 'liquid-btn-ghost'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Drawing Canvas */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Draw Signature Pad
              </span>
              <div className="flex items-center gap-2">
                {['#0f2942', '#0284c7', '#111827'].map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Select ink color ${color}`}
                    onClick={() => setInkColor(color)}
                    style={{ backgroundColor: color }}
                    className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                      inkColor === color ? 'border-sky-400 scale-110' : 'border-white/70'
                    }`}
                  />
                ))}
                <input
                  type="range"
                  min={1.2}
                  max={5}
                  step={0.2}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  aria-label="Pen thickness"
                  className="w-20 accent-sky-600"
                />
                <button
                  type="button"
                  onClick={clearCanvas}
                  className="liquid-btn-ghost px-2.5 py-1.5 rounded-full text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-inner">
              <canvas
                ref={canvasRef}
                width={620}
                height={180}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="w-full h-44 touch-none cursor-crosshair block"
              />
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                placeholder="Signature name"
                className="liquid-input px-3 py-1.5 rounded-full text-xs flex-1 min-w-[160px]"
              />
              <button
                type="button"
                disabled={!hasStroke && !draft.uploadedDataUrl}
                onClick={saveToLibrary}
                className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>Save to Asset Library</span>
              </button>
              <button
                type="button"
                disabled={!hasStroke}
                onClick={downloadDrawnPng}
                className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PNG</span>
              </button>
            </div>
          </div>

          {/* Upload Custom PNG or Pick Saved */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-900/10 dark:border-sky-200/15 p-4 bg-white/40 dark:bg-slate-900/40">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Upload Signature PNG
              </p>
              <label className="mt-2.5 flex items-center justify-center gap-2 px-4 py-3 rounded-full border border-dashed border-sky-500/45 text-xs font-medium text-sky-700 dark:text-sky-300 cursor-pointer hover:bg-sky-500/10 transition-colors">
                <Upload className="w-4 h-4" />
                <span>Choose Transparent PNG</span>
                <input
                  type="file"
                  accept="image/png,image/webp,image/jpeg"
                  onChange={handleUploadPng}
                  className="hidden"
                />
              </label>
              {draft.uploadedDataUrl && (
                <div className="mt-3 p-2 bg-white rounded-[22px] border border-slate-200 flex items-center justify-between gap-2">
                  <img
                    src={draft.uploadedDataUrl}
                    alt="Uploaded signature preview"
                    className="h-10 max-w-[180px] object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, uploadedDataUrl: '' }))}
                    className="text-xs text-red-600 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-900/10 dark:border-sky-200/15 p-4 bg-white/40 dark:bg-slate-900/40">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Saved PNG Signatures ({savedSignatures.length})
              </p>
              {savedSignatures.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  Save a drawn signature or upload signatures in the Asset Library to reuse them
                  with one click.
                </p>
              ) : (
                <div className="mt-2.5 grid grid-cols-2 gap-2 max-h-28 overflow-y-auto">
                  {savedSignatures.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          uploadedDataUrl: asset.dataUrl,
                          mode: prev.mode === 'none' ? 'uploaded' : prev.mode,
                        }))
                      }
                      className="p-2 rounded-full bg-white border border-slate-200 hover:border-sky-500 transition-colors text-left cursor-pointer"
                    >
                      <img
                        src={asset.dataUrl}
                        alt={asset.name}
                        className="h-8 w-full object-contain"
                      />
                      <span className="block mt-1 text-[11px] text-slate-700 truncate">
                        {asset.name}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Signer Attribution */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Authorized Signer Name
              </label>
              <input
                type="text"
                value={draft.signerName}
                onChange={(e) => setDraft((prev) => ({ ...prev, signerName: e.target.value }))}
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                placeholder="Authorized Signatory"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Designation / Title
              </label>
              <input
                type="text"
                value={draft.signerTitle}
                onChange={(e) => setDraft((prev) => ({ ...prev, signerTitle: e.target.value }))}
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                placeholder="Sales Director · Wings Enterprises"
              />
            </div>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-900/10 dark:border-sky-200/15 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="liquid-btn-ghost px-4 py-2 rounded-full text-sm font-medium cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
            className="liquid-btn-primary px-5 py-2 rounded-full text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Apply to Quotation</span>
          </button>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
