import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Eraser, Loader2, PenTool, ShieldCheck, X } from 'lucide-react';
import type { ClientApprovalRecord, PackageTierName } from '../types';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_PANEL_VARIANTS,
} from '../utils/liquidModalMotion';
import { readJsonResponse } from '../utils/safeFetchJson';

interface ClientSignQuoteModalProps {
  open: boolean;
  shareId: string;
  quoteNumber: string;
  companyName: string;
  formattedTotal: string;
  selectedPackageTier?: PackageTierName;
  selectedOptionalItemIds?: string[];
  lockedGrandTotal?: number;
  lockedGrandTotalLkr?: number;
  onClose: () => void;
  onApproved: (approval: ClientApprovalRecord) => void;
}

export const ClientSignQuoteModal: React.FC<ClientSignQuoteModalProps> = ({
  open,
  shareId,
  quoteNumber,
  companyName,
  formattedTotal,
  selectedPackageTier,
  selectedOptionalItemIds,
  lockedGrandTotal,
  lockedGrandTotalLkr,
  onClose,
  onApproved,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(false);

  const [signerName, setSignerName] = useState('');
  const [signerTitle, setSignerTitle] = useState('');
  const [hasSignature, setHasSignature] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    hasStrokeRef.current = false;
    setHasSignature(false);
    const frameId = window.requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = 520;
      const height = 170;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.4;
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, submitting]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = 520 / rect.width;
    const scaleY = 170 / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    drawingRef.current = true;
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.1, pt.y + 0.1);
    ctx.stroke();
    hasStrokeRef.current = true;
    setHasSignature(true);
    setError(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 520, 170);
    hasStrokeRef.current = false;
    setHasSignature(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = signerName.trim();
    if (cleanName.length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!hasStrokeRef.current || !canvasRef.current) {
      setError('Please draw your signature on the pad before confirming.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const signatureDataUrl = canvasRef.current.toDataURL('image/png');
      const res = await fetch(`/api/public-quotes/${encodeURIComponent(shareId)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signerName: cleanName,
          signerTitle: signerTitle.trim(),
          signatureDataUrl,
          ...(selectedPackageTier ? { selectedPackageTier } : {}),
          ...(Array.isArray(selectedOptionalItemIds) ? { selectedOptionalItemIds } : {}),
          ...(typeof lockedGrandTotal === 'number' ? { lockedGrandTotal } : {}),
          ...(typeof lockedGrandTotalLkr === 'number' ? { lockedGrandTotalLkr } : {}),
        }),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        clientApproval?: ClientApprovalRecord;
      }>(res, 'Could not record quotation approval');

      if (!data.clientApproval) {
        throw new Error('Server did not return a confirmation record.');
      }
      onApproved(data.clientApproval);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit approval. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="client-sign-quote-backdrop"
          variants={LIQUID_BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          role="dialog"
          aria-modal="true"
          aria-labelledby="client-sign-quote-title"
          data-testid="client-sign-quote-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) onClose();
          }}
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-md"
        >
          <motion.div
            variants={LIQUID_PANEL_VARIANTS}
            className="liquid-glass-strong w-full max-w-lg rounded-[32px] p-6 border border-white/80 dark:border-sky-200/20 shadow-2xl space-y-5"
          >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center shrink-0">
              <PenTool className="w-5 h-5 text-sky-700 dark:text-sky-300" />
            </div>
            <div>
              <h2
                id="client-sign-quote-title"
                className="font-display font-bold text-lg text-slate-900 dark:text-white leading-tight"
              >
                Accept &amp; Sign Quote
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {companyName} · <span className="font-mono-num font-semibold">{quoteNumber}</span> ·{' '}
                <span className="font-mono-num font-semibold text-sky-700 dark:text-sky-300">
                  {formattedTotal}
                </span>
              </p>
              {(selectedPackageTier || (selectedOptionalItemIds && selectedOptionalItemIds.length > 0)) && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium mt-1">
                  Locking configuration:
                  {selectedPackageTier ? ` ${selectedPackageTier} Tier` : ''}
                  {selectedPackageTier && selectedOptionalItemIds && selectedOptionalItemIds.length > 0
                    ? ' · '
                    : ' '}
                  {selectedOptionalItemIds && selectedOptionalItemIds.length > 0
                    ? `${selectedOptionalItemIds.length} optional add-on(s) included`
                    : ''}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close sign quote dialog"
            className="liquid-btn-ghost p-2 rounded-full cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="client-signer-name"
                className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                Full Name *
              </label>
              <input
                id="client-signer-name"
                type="text"
                required
                maxLength={120}
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                placeholder="e.g., Nimal Perera"
                className="liquid-input w-full px-3.5 py-2.5 rounded-2xl text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="client-signer-title"
                className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                Role / Title
              </label>
              <input
                id="client-signer-title"
                type="text"
                maxLength={120}
                value={signerTitle}
                onChange={(e) => setSignerTitle(e.target.value)}
                placeholder="e.g., Procurement Manager"
                className="liquid-input w-full px-3.5 py-2.5 rounded-2xl text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Authorized Signature *
              </span>
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                Clear Pad
              </button>
            </div>
            <div className="rounded-2xl bg-white border border-slate-300/80 shadow-inner overflow-hidden relative">
              <canvas
                ref={canvasRef}
                data-testid="client-signature-canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full h-[155px] block touch-none cursor-crosshair"
              />
              {!hasSignature && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                  Draw your signature here using mouse or touch
                </div>
              )}
            </div>
          </div>

          {error && (
            <div className="rounded-2xl px-3.5 py-2.5 bg-red-500/10 border border-red-500/25 text-xs font-medium text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="rounded-2xl px-3.5 py-2.5 bg-sky-500/[0.07] border border-sky-500/20 flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <span>
              Submitting locks a tamper-evident digital approval timestamp onto this quotation.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="liquid-btn-ghost px-4 py-2.5 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="client-sign-quote-submit"
              className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{submitting ? 'Recording Signature…' : 'Confirm & Sign Quote'}</span>
            </button>
          </div>
        </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
