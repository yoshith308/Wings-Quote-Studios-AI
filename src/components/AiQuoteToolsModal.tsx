import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Sparkles,
  ScanText,
  ShieldAlert,
  Mic,
  MicOff,
  X,
  Loader2,
  Upload,
  CheckCircle2,
  Plus,
} from 'lucide-react';
import type { CatalogItem, Customer, Quotation, QuotationLineItem } from '../types';
import { createSafeId } from '../utils/calculations';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_MODAL_VARIANTS,
} from '../utils/liquidModalMotion';

interface AiQuoteToolsModalProps {
  open: boolean;
  onClose: () => void;
  quotation: Quotation;
  catalogItems: CatalogItem[];
  customers: Customer[];
  onApplyComposedQuote: (patch: {
    customer?: Partial<Quotation['payload']>;
    customerId?: string;
    lineItems?: QuotationLineItem[];
    paymentTerms?: string;
    notes?: string;
    auditLabel: string;
  }) => void;
}

type ToolTab = 'compose' | 'voice' | 'rfq' | 'audit';

interface MarginAuditResult {
  estimatedMarginPercent: number;
  riskScore: number;
  riskLevel: string;
  summary: string;
  pricingTips: string[];
  protectiveClauses: string[];
}

export const AiQuoteToolsModal: React.FC<AiQuoteToolsModalProps> = ({
  open,
  onClose,
  quotation,
  catalogItems,
  customers,
  onApplyComposedQuote,
}) => {
  const [tab, setTab] = useState<ToolTab>('compose');
  const [brief, setBrief] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const [rfqText, setRfqText] = useState('');
  const [rfqImage, setRfqImage] = useState<{ base64: string; mimeType: string; name: string } | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audit, setAudit] = useState<MarginAuditResult | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  const toggleVoiceDictation = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Live microphone dictation is not supported in this browser — type or paste your spoken note below.');
      return;
    }
    setError(null);
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event: any) => {
      let full = '';
      for (let i = 0; i < event.results.length; i += 1) {
        full += event.results[i][0].transcript;
      }
      setVoiceTranscript(full.trim());
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const runVoiceToQuote = async () => {
    if (!voiceTranscript.trim()) {
      setError('Record or type your spoken quotation instructions first.');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
    }
    setBusy(true);
    setError(null);
    try {
      const resp = await authFetch('/api/ai/voice-to-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: voiceTranscript,
          items: catalogItems.filter((i) => !i.deleted),
          customers,
        }),
      });
      const data = await readJsonResponse<{
        matchedCustomerId?: string;
        customerName?: string;
        paymentTerms?: string;
        notes?: string;
        lineItems?: Array<{
          catalogItemId?: string;
          name: string;
          sku: string;
          quantity: number;
          unit: string;
          unitPriceLkr: number;
          discountPercent: number;
        }>;
        error?: string;
      }>(resp, 'Voice-to-Quote conversion failed.');
      if (data.error) throw new Error(data.error);

      const matchedClient = data.matchedCustomerId
        ? customers.find((c) => c.id === data.matchedCustomerId)
        : undefined;

      const mappedItems: QuotationLineItem[] = (data.lineItems || []).map((li) => {
        const cat = li.catalogItemId
          ? catalogItems.find((c) => c.id === li.catalogItemId)
          : undefined;
        return {
          id: createSafeId('li'),
          catalogItemId: cat?.id || li.catalogItemId,
          name: li.name,
          sku: li.sku || cat?.sku || 'VOICE-ITEM',
          description: cat?.description || '',
          material: cat?.material || '',
          weight: cat?.weight || '',
          quantity: Math.max(1, Number(li.quantity) || 1),
          unit: li.unit || cat?.unit || 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: Math.max(0, Number(li.unitPriceLkr ?? cat?.unitPrice ?? 0)),
          discountPercent: Math.max(0, Math.min(100, Number(li.discountPercent) || 0)),
          imageDataUrl: cat?.imageDataUrl || '',
        };
      });

      onApplyComposedQuote({
        customerId: matchedClient?.id,
        customer: matchedClient
          ? {
              customerName: matchedClient.businessName,
              customerContact: matchedClient.contactPerson,
              customerEmail: matchedClient.email,
              customerPhone: matchedClient.phone,
              customerAddress: matchedClient.address,
              customerTaxNumber: matchedClient.taxNumber,
            }
          : data.customerName
          ? { customerName: data.customerName }
          : undefined,
        lineItems: mappedItems,
        paymentTerms: data.paymentTerms,
        notes: data.notes,
        auditLabel: `Voice-to-Quote imported ${mappedItems.length} line item(s)`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to convert voice note to quotation.');
    } finally {
      setBusy(false);
    }
  };

  const handleRfqFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRfqImage({
        base64: String(reader.result || ''),
        mimeType: file.type || 'image/png',
        name: file.name,
      });
    };
    reader.readAsDataURL(file);
  };

  const runCompose = async () => {
    if (!brief.trim()) {
      setError('Enter a sales brief (e.g. "500 pairs nitrile gloves and 200 cotton gloves with 5% discount").');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const resp = await authFetch('/api/ai/quote-compose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brief,
          items: catalogItems.filter((i) => !i.deleted),
          customers,
        }),
      });
      const data = await readJsonResponse<{
        matchedCustomerId?: string;
        customerName?: string;
        paymentTerms?: string;
        notes?: string;
        lineItems?: Array<{
          catalogItemId?: string;
          name: string;
          sku: string;
          quantity: number;
          unit: string;
          unitPriceLkr: number;
          discountPercent: number;
        }>;
        error?: string;
      }>(resp, 'AI quote composition failed.');
      if (data.error) throw new Error(data.error);

      const matchedClient = data.matchedCustomerId
        ? customers.find((c) => c.id === data.matchedCustomerId)
        : undefined;

      const mappedItems: QuotationLineItem[] = (data.lineItems || []).map((li) => {
        const cat = li.catalogItemId
          ? catalogItems.find((c) => c.id === li.catalogItemId)
          : undefined;
        return {
          id: createSafeId('li'),
          catalogItemId: cat?.id || li.catalogItemId,
          name: li.name,
          sku: li.sku || cat?.sku || 'CUSTOM',
          description: cat?.description || '',
          material: cat?.material || '',
          weight: cat?.weight || '',
          quantity: Math.max(1, Number(li.quantity) || 1),
          unit: li.unit || cat?.unit || 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: Math.max(0, Number(li.unitPriceLkr ?? cat?.unitPrice ?? 0)),
          discountPercent: Math.max(0, Math.min(100, Number(li.discountPercent) || 0)),
          imageDataUrl: cat?.imageDataUrl || '',
        };
      });

      onApplyComposedQuote({
        customerId: matchedClient?.id,
        customer: matchedClient
          ? {
              customerName: matchedClient.businessName,
              customerContact: matchedClient.contactPerson,
              customerEmail: matchedClient.email,
              customerPhone: matchedClient.phone,
              customerAddress: matchedClient.address,
              customerTaxNumber: matchedClient.taxNumber,
            }
          : data.customerName
          ? { customerName: data.customerName }
          : undefined,
        lineItems: mappedItems,
        paymentTerms: data.paymentTerms,
        notes: data.notes,
        auditLabel: `AI Smart Composer added ${mappedItems.length} line item(s)`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compose quotation.');
    } finally {
      setBusy(false);
    }
  };

  const runRfqScan = async () => {
    if (!rfqText.trim() && !rfqImage) {
      setError('Paste buyer email/WhatsApp text or upload an RFQ/PO image first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const resp = await authFetch('/api/ai/rfq-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: rfqText,
          imageBase64: rfqImage?.base64 || '',
          mimeType: rfqImage?.mimeType || 'image/png',
        }),
      });
      const data = await readJsonResponse<{
        customerName?: string;
        contactPerson?: string;
        customerEmail?: string;
        customerPhone?: string;
        notes?: string;
        lineItems?: Array<{
          name: string;
          sku?: string;
          quantity: number;
          unit: string;
          unitPriceLkr?: number;
        }>;
        error?: string;
      }>(resp, 'RFQ extraction failed.');
      if (data.error) throw new Error(data.error);

      const mappedItems: QuotationLineItem[] = (data.lineItems || []).map((li) => ({
        id: createSafeId('li'),
        name: li.name,
        sku: li.sku || 'RFQ-ITEM',
        description: '',
        material: '',
        weight: '',
        quantity: Math.max(1, Number(li.quantity) || 1),
        unit: li.unit || 'Pair',
        unitMultiplier: 1,
        unitPriceLkr: Math.max(0, Number(li.unitPriceLkr) || 0),
        discountPercent: 0,
      }));

      onApplyComposedQuote({
        customer: {
          ...(data.customerName ? { customerName: data.customerName } : {}),
          ...(data.contactPerson ? { customerContact: data.contactPerson } : {}),
          ...(data.customerEmail ? { customerEmail: data.customerEmail } : {}),
          ...(data.customerPhone ? { customerPhone: data.customerPhone } : {}),
        },
        lineItems: mappedItems,
        notes: data.notes,
        auditLabel: `Multimodal RFQ Scanner imported ${mappedItems.length} item(s)`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan RFQ.');
    } finally {
      setBusy(false);
    }
  };

  const runAudit = async () => {
    setBusy(true);
    setError(null);
    try {
      const resp = await authFetch('/api/ai/deal-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quotation }),
      });
      const data = await readJsonResponse<MarginAuditResult & { error?: string }>(
        resp,
        'Deal audit failed.'
      );
      if (data.error) throw new Error(data.error);
      setAudit(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run deal audit.');
    } finally {
      setBusy(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="ai-quote-tools-backdrop"
          variants={LIQUID_BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) {
              onClose();
            }
          }}
          className="fixed inset-0 z-[9997] bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="AI Quote Studio Tools"
        >
          <motion.div
            key="ai-quote-tools-panel"
            variants={LIQUID_MODAL_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="liquid-glass-strong max-w-2xl w-full rounded-[30px] p-6 max-h-[90vh] overflow-y-auto space-y-5"
          >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
              AI Quotation Intelligence Studio
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compose from natural language, scan buyer RFQs, or audit deal margin &amp; risk
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Quote Tools"
            className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              ['compose', 'Smart Composer', Sparkles],
              ['voice', 'Voice-to-Quote', Mic],
              ['rfq', 'RFQ Scanner', ScanText],
              ['audit', 'Deep Deal Audit', ShieldAlert],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={`py-2.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                tab === id ? 'liquid-btn-primary' : 'liquid-btn-ghost'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {tab === 'voice' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Dictate client, glove quantities, and discount terms naturally
              </label>
              <button
                type="button"
                onClick={toggleVoiceDictation}
                className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  listening
                    ? 'bg-red-600 text-white shadow-lg shadow-red-500/30 animate-pulse'
                    : 'liquid-btn-ghost text-sky-700 dark:text-sky-300'
                }`}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{listening ? 'Stop Recording' : 'Start Live Dictation'}</span>
              </button>
            </div>
            <textarea
              rows={4}
              value={voiceTranscript}
              onChange={(e) => setVoiceTranscript(e.target.value)}
              placeholder='Speak or type: "Quote Lanka Port Authority for 2,000 pairs heavy cotton knitted gloves at 210 LKR and 800 pairs 13G nylon nitrile gloves with 4% bulk discount, 7-day lead time."'
              className="liquid-input w-full p-3.5 rounded-2xl text-xs leading-relaxed"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runVoiceToQuote()}
                className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
                <span>{busy ? 'Parsing Voice…' : 'Convert Voice to Quotation'}</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'compose' && (
          <div className="space-y-3">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Describe the client order in plain language
            </label>
            <textarea
              rows={4}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder="e.g. Prepare a quote for Ceylon Logistics for 1,200 pairs of 13G nitrile coated gloves and 500 pairs heavy cotton knitted gloves with 5% bulk discount and 14-day delivery."
              className="liquid-input w-full p-3.5 rounded-2xl text-xs leading-relaxed"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runCompose()}
                className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{busy ? 'Composing…' : 'Compose & Apply to Quote'}</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'rfq' && (
          <div className="space-y-3">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Paste buyer email / WhatsApp inquiry or upload a PO / RFQ image
            </label>
            <textarea
              rows={4}
              value={rfqText}
              onChange={(e) => setRfqText(e.target.value)}
              placeholder="Paste WhatsApp or email RFQ message here…"
              className="liquid-input w-full p-3.5 rounded-2xl text-xs leading-relaxed"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-medium flex items-center gap-2 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{rfqImage ? rfqImage.name : 'Upload RFQ / PO Image'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleRfqFile}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                disabled={busy}
                onClick={() => void runRfqScan()}
                className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanText className="w-4 h-4" />
                )}
                <span>{busy ? 'Extracting…' : 'Extract Into Quotation'}</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Evaluate manufacturing gross margin, commercial risk score, and protective contract
                clauses for Quote #{quotation.quoteNumber}.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAudit()}
                className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5" />
                )}
                <span>{busy ? 'Auditing…' : 'Run Deal Audit'}</span>
              </button>
            </div>

            {audit && (
              <div className="space-y-3 rounded-2xl p-4 bg-white/60 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-[22px] p-3 bg-sky-500/10">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Est. Margin</p>
                    <p className="text-lg font-mono-num font-bold text-sky-700 dark:text-sky-300">
                      {audit.estimatedMarginPercent}%
                    </p>
                  </div>
                  <div className="rounded-[22px] p-3 bg-amber-500/10">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Risk Score</p>
                    <p className="text-lg font-mono-num font-bold text-amber-700 dark:text-amber-300">
                      {audit.riskScore}/100
                    </p>
                  </div>
                  <div className="rounded-[22px] p-3 bg-emerald-500/10">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Risk Tier</p>
                    <p className="text-lg font-display font-bold text-emerald-700 dark:text-emerald-300">
                      {audit.riskLevel}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                  {audit.summary}
                </p>

                {audit.pricingTips.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                      Pricing &amp; Margin Tips
                    </p>
                    {audit.pricingTips.map((tip, idx) => (
                      <p
                        key={idx}
                        className="text-xs text-slate-700 dark:text-slate-200 flex items-start gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                        <span>{tip}</span>
                      </p>
                    ))}
                  </div>
                )}

                {audit.protectiveClauses.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-900/10 dark:border-sky-200/10">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                        Recommended Protective Clauses
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const appended = [
                            quotation.payload.notes?.trim(),
                            ...audit.protectiveClauses.map((c) => `• ${c}`),
                          ]
                            .filter(Boolean)
                            .join('\n');
                          onApplyComposedQuote({
                            notes: appended,
                            auditLabel: 'Appended AI Deal Audit protective clauses to quotation notes',
                          });
                          onClose();
                        }}
                        className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Append to Quote Notes</span>
                      </button>
                    </div>
                    {audit.protectiveClauses.map((clause, idx) => (
                      <p key={idx} className="text-xs text-slate-600 dark:text-slate-300">
                        • {clause}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
