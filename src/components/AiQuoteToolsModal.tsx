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
  ImagePlus,
  Globe,
  Square,
  CheckSquare,
  Trash2,
} from 'lucide-react';
import type { CatalogItem, Customer, Quotation, QuotationLineItem } from '../types';
import { createSafeId } from '../utils/calculations';
import { compressImageFileForAiScan } from '../utils/imageCompression';
import {
  toLightweightAiCatalogItems,
  validateVoiceAudioBlobSize,
} from '../utils/aiPayloadSanitizers';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_MODAL_VARIANTS,
} from '../utils/liquidModalMotion';

export type AiQuoteToolTab = 'image-scan' | 'voice' | 'compose' | 'rfq' | 'audit';
export type VoiceLanguageMode = 'en-US' | 'si-LK' | 'singlish';

interface ExtractedImageItem {
  id: string;
  include: boolean;
  description: string;
  quantity: number;
  unitPrice: number;
  sku: string;
}

interface AiQuoteToolsModalProps {
  open: boolean;
  initialTab?: AiQuoteToolTab;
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

interface MarginAuditResult {
  estimatedMarginPercent: number;
  riskScore: number;
  riskLevel: string;
  summary: string;
  pricingTips: string[];
  protectiveClauses: string[];
}

const VOICE_LANG_OPTIONS: Array<{
  id: VoiceLanguageMode;
  label: string;
  speechLang: string;
  placeholder: string;
}> = [
  {
    id: 'en-US',
    label: 'English (en-US)',
    speechLang: 'en-US',
    placeholder:
      'Speak or type: "Quote Lanka Port Authority for 2,000 pairs heavy cotton knitted gloves at 210 LKR and 800 pairs nitrile gloves with 4% bulk discount."',
  },
  {
    id: 'si-LK',
    label: 'සිංහල (si-LK)',
    speechLang: 'si-LK',
    placeholder:
      'සිංහලෙන් කතා කරන්න හෝ ටයිප් කරන්න: "Lanka Port Authority සඳහා nitrile gloves යුගල 500ක් රුපියල් 450 ගානේ 5% වට්ටමක් එක්ක quotation එකක් හදන්න."',
  },
  {
    id: 'singlish',
    label: 'Singlish',
    speechLang: 'en-LK',
    placeholder:
      'Speak or type in Singlish: "Ceylon Logistics ekata nitrile gloves 500 pairs 420 LKR gane danna, 5% discount ekakuth ekka 7 days delivery denna."',
  },
];

export const AiQuoteToolsModal: React.FC<AiQuoteToolsModalProps> = ({
  open,
  initialTab = 'image-scan',
  onClose,
  quotation,
  catalogItems,
  customers,
  onApplyComposedQuote,
}) => {
  const [tab, setTab] = useState<AiQuoteToolTab>(initialTab);
  const [brief, setBrief] = useState('');

  // Image / Bill / Sketch Scanner State
  const [scanImage, setScanImage] = useState<{
    dataUrl: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [scanHint, setScanHint] = useState('');
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [extractedCustomerName, setExtractedCustomerName] = useState('');
  const [extractedNotes, setExtractedNotes] = useState('');
  const [extractedItems, setExtractedItems] = useState<ExtractedImageItem[]>([]);

  // Voice-to-Quote (Sinhala / Singlish / English) State
  const [voiceLang, setVoiceLang] = useState<VoiceLanguageMode>('en-US');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const [audioRecording, setAudioRecording] = useState(false);
  const [recordedAudio, setRecordedAudio] = useState<{
    base64: string;
    mimeType: string;
    durationSec: number;
  } | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const audioStartRef = useRef<number>(0);

  // RFQ & Margin Audit State
  const [rfqText, setRfqText] = useState('');
  const [rfqImage, setRfqImage] = useState<{ base64: string; mimeType: string; name: string } | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audit, setAudit] = useState<MarginAuditResult | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError(null);
    }
  }, [open, initialTab]);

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

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const loadScanImageFile = async (file: File) => {
    setError(null);
    try {
      const processed = await compressImageFileForAiScan(file);
      setScanImage({
        dataUrl: processed.dataUrl,
        mimeType: processed.mimeType,
        name: file.name,
      });
      setExtractedItems([]);
      setExtractedCustomerName('');
      setExtractedNotes('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not prepare this image for AI scanning.'
      );
    }
  };

  const handleScanFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void loadScanImageFile(file);
    e.target.value = '';
  };

  const handleScanDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingImage(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadScanImageFile(file);
  };

  const runImageExtract = async () => {
    if (!scanImage) {
      setError('Drop or upload a photo, bill, WhatsApp screenshot, or sketch first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const resp = await authFetch('/api/ai/extract-quote-from-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: scanImage.dataUrl,
          mimeType: scanImage.mimeType,
          hintText: scanHint,
        }),
      });
      const data = await readJsonResponse<{
        customerName?: string;
        notes?: string;
        items?: Array<{
          description: string;
          quantity: number;
          unitPrice: number;
          sku?: string;
        }>;
        error?: string;
      }>(resp, 'Image extraction failed.');
      if (data.error) throw new Error(data.error);

      const mapped: ExtractedImageItem[] = (data.items || []).map((it, idx) => ({
        id: createSafeId(`scan_${idx}`),
        include: true,
        description: it.description || `Scanned Item ${idx + 1}`,
        quantity: Math.max(1, Number(it.quantity) || 1),
        unitPrice: Math.max(0, Number(it.unitPrice) || 0),
        sku: it.sku || `SCAN-${String(idx + 1).padStart(2, '0')}`,
      }));

      if (mapped.length === 0) {
        setError('No readable line items were detected in this image. Try a clearer crop or add a short hint.');
        return;
      }

      setExtractedCustomerName(data.customerName || '');
      setExtractedNotes(data.notes || '');
      setExtractedItems(mapped);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan image.');
    } finally {
      setBusy(false);
    }
  };

  const applyExtractedImageItems = () => {
    const selected = extractedItems.filter((it) => it.include && it.description.trim().length > 0);
    if (selected.length === 0) {
      setError('Select at least one extracted item to apply.');
      return;
    }

    const matchedClient = extractedCustomerName.trim()
      ? customers.find((c) =>
          c.businessName.toLowerCase().includes(extractedCustomerName.trim().toLowerCase())
        )
      : undefined;

    const lineItems: QuotationLineItem[] = selected.map((it) => ({
      id: createSafeId('li'),
      name: it.description.trim(),
      sku: it.sku.trim() || 'SCAN-ITEM',
      description: '',
      quantity: Math.max(1, Number(it.quantity) || 1),
      unit: 'Unit',
      unitMultiplier: 1,
      unitPriceLkr: Math.max(0, Number(it.unitPrice) || 0),
      discountPercent: 0,
    }));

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
        : extractedCustomerName.trim()
          ? { customerName: extractedCustomerName.trim() }
          : undefined,
      lineItems,
      notes: extractedNotes.trim() || undefined,
      auditLabel: `AI Image Scanner imported ${lineItems.length} item(s) from ${scanImage?.name || 'image'}`,
    });
    onClose();
  };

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
      setError(
        'Live speech-to-text is unavailable in this browser — use "Record Audio Clip" or type Sinhala/Singlish/English below.'
      );
      return;
    }
    setError(null);
    const activeLang = VOICE_LANG_OPTIONS.find((o) => o.id === voiceLang) || VOICE_LANG_OPTIONS[0];
    const rec = new SpeechRec();
    rec.lang = activeLang.speechLang;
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

  const toggleAudioFallbackRecording = async () => {
    if (audioRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setAudioRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Audio recording is not supported in this browser — type your Sinhala/Singlish/English dictation below.');
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioStartRef.current = Date.now();
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mimeType = (recorder.mimeType || 'audio/webm').split(';')[0];
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const durationSec = Math.max(1, Math.round((Date.now() - audioStartRef.current) / 1000));
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        const sizeCheck = validateVoiceAudioBlobSize(blob.size);
        if (!sizeCheck.valid) {
          setRecordedAudio(null);
          setError(
            sizeCheck.error ||
              'Voice recording exceeds the 2.8 MB upload limit. Please record a shorter clip or use live speech dictation / text input instead.'
          );
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || '');
          const comma = dataUrl.indexOf(',');
          setRecordedAudio({
            base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
            mimeType,
            durationSec,
          });
        };
        reader.readAsDataURL(blob);
      };
      recorder.start();
      setAudioRecording(true);
    } catch {
      setError('Microphone permission was denied. You can still type Sinhala, Singlish, or English directly.');
    }
  };

  const runVoiceToQuote = async () => {
    if (!voiceTranscript.trim() && !recordedAudio) {
      setError('Speak, record an audio clip, or type your Sinhala / Singlish / English dictation first.');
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
          audioBase64: recordedAudio?.base64 || '',
          mimeType: recordedAudio?.mimeType || 'audio/webm',
          language: voiceLang,
          items: toLightweightAiCatalogItems(catalogItems),
          customers,
        }),
      });
      const data = await readJsonResponse<{
        transcriptSummary?: string;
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
        : data.customerName
          ? customers.find((c) =>
              c.businessName.toLowerCase().includes(data.customerName!.trim().toLowerCase())
            )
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
          quantity: Math.max(1, Number(li.quantity) || 1),
          unit: li.unit || cat?.unit || 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: Math.max(0, Number(li.unitPriceLkr ?? cat?.unitPrice ?? 0)),
          discountPercent: Math.max(0, Math.min(100, Number(li.discountPercent) || 0)),
          imageDataUrl: cat?.imageDataUrl || '',
        };
      });

      const langTag =
        voiceLang === 'si-LK' ? 'Sinhala' : voiceLang === 'singlish' ? 'Singlish' : 'English';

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
        auditLabel: `${langTag} Voice-to-Quote imported ${mappedItems.length} English line item(s)`,
      });
      setRecordedAudio(null);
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
          items: toLightweightAiCatalogItems(catalogItems),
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

  const activeVoiceLangSpec =
    VOICE_LANG_OPTIONS.find((o) => o.id === voiceLang) || VOICE_LANG_OPTIONS[0];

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
                  Scan photos/bills/sketches, dictate in Sinhala/Singlish/English, or audit deal margin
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

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {(
                [
                  ['image-scan', 'Image / Sketch', ImagePlus],
                  ['voice', 'Voice Quote', Mic],
                  ['compose', 'Smart Brief', Sparkles],
                  ['rfq', 'RFQ Text', ScanText],
                  ['audit', 'Deal Audit', ShieldAlert],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`ai-tab-${id}`}
                  onClick={() => {
                    setTab(id);
                    setError(null);
                  }}
                  className={`py-2 px-2.5 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    tab === id ? 'liquid-btn-primary' : 'liquid-btn-ghost'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* TAB 1: AI PHOTO / SCREENSHOT / SKETCH -> INSTANT QUOTATION SCANNER */}
            {tab === 'image-scan' && (
              <div className="space-y-4" data-testid="ai-image-scanner-panel">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingImage(true);
                  }}
                  onDragLeave={() => setIsDraggingImage(false)}
                  onDrop={handleScanDrop}
                  data-testid="ai-image-dropzone"
                  className={`rounded-[24px] border-2 border-dashed p-5 text-center transition-all ${
                    isDraggingImage
                      ? 'border-sky-500 bg-sky-500/10'
                      : 'border-slate-900/15 dark:border-sky-200/20 bg-white/45 dark:bg-slate-900/40'
                  }`}
                >
                  {scanImage ? (
                    <div className="flex flex-col sm:flex-row items-center gap-4 text-left">
                      <img
                        src={scanImage.dataUrl}
                        alt={scanImage.name}
                        className="w-28 h-28 rounded-2xl object-cover border border-white/80 dark:border-white/15 shadow-sm shrink-0 bg-white"
                      />
                      <div className="flex-1 min-w-0 space-y-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {scanImage.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Ready for Gemini Vision extraction (handwritten lists, WhatsApp price screenshots, supplier bills, or sketches).
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="liquid-btn-ghost px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1.5">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Replace Image</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={handleScanFileChange}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setScanImage(null);
                              setExtractedItems([]);
                            }}
                            className="text-[11px] text-slate-500 hover:text-rose-600 cursor-pointer inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Clear</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5 py-2">
                      <div className="w-11 h-11 rounded-2xl bg-sky-500/12 border border-sky-500/25 flex items-center justify-center mx-auto">
                        <ImagePlus className="w-5 h-5 text-sky-700 dark:text-sky-300" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          Import from Image / Bill / Sketch
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Drag &amp; drop a PNG, JPG, or WebP photo of a handwritten list, WhatsApp price screenshot, supplier bill, or sketch.
                        </p>
                      </div>
                      <label className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Choose Image File</span>
                        <input
                          type="file"
                          data-testid="ai-image-file-input"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleScanFileChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={scanHint}
                    onChange={(e) => setScanHint(e.target.value)}
                    placeholder="Optional hint (e.g., prices are in LKR per dozen, ignore crossed-out lines)…"
                    className="liquid-input flex-1 min-w-[200px] px-3.5 py-2 rounded-full text-xs"
                  />
                  <button
                    type="button"
                    data-testid="ai-image-scan-btn"
                    disabled={busy || !scanImage}
                    onClick={() => void runImageExtract()}
                    className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{busy ? 'Scanning Image…' : 'Scan with Gemini Vision'}</span>
                  </button>
                </div>

                {/* Review & Edit Extracted Items */}
                {extractedItems.length > 0 && (
                  <div
                    data-testid="ai-image-review-card"
                    className="rounded-[24px] p-4 bg-white/70 dark:bg-slate-900/60 border border-emerald-500/30 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          Review {extractedItems.filter((i) => i.include).length} Extracted Item(s)
                        </span>
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Edit or uncheck any row before applying
                      </span>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={extractedCustomerName}
                        onChange={(e) => setExtractedCustomerName(e.target.value)}
                        placeholder="Detected Customer Name (optional)"
                        className="liquid-input px-3 py-1.5 rounded-full text-xs"
                      />
                      <input
                        type="text"
                        value={extractedNotes}
                        onChange={(e) => setExtractedNotes(e.target.value)}
                        placeholder="Detected Notes / Instructions (optional)"
                        className="liquid-input px-3 py-1.5 rounded-full text-xs"
                      />
                    </div>

                    <div className="space-y-2 max-h-[230px] overflow-y-auto pr-1">
                      {extractedItems.map((it) => (
                        <div
                          key={it.id}
                          className="p-2.5 rounded-2xl bg-white/80 dark:bg-slate-950/50 border border-slate-900/8 dark:border-white/10 grid grid-cols-12 gap-2 items-center"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExtractedItems((prev) =>
                                prev.map((row) =>
                                  row.id === it.id ? { ...row, include: !row.include } : row
                                )
                              )
                            }
                            aria-label={`Toggle ${it.description}`}
                            className="col-span-1 flex items-center justify-center text-sky-600 dark:text-sky-400 cursor-pointer"
                          >
                            {it.include ? (
                              <CheckSquare className="w-4 h-4" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400" />
                            )}
                          </button>
                          <input
                            type="text"
                            value={it.description}
                            onChange={(e) =>
                              setExtractedItems((prev) =>
                                prev.map((row) =>
                                  row.id === it.id ? { ...row, description: e.target.value } : row
                                )
                              )
                            }
                            aria-label="Extracted item description"
                            className="liquid-input col-span-5 px-2.5 py-1 rounded-full text-xs font-medium"
                          />
                          <input
                            type="text"
                            value={it.sku}
                            onChange={(e) =>
                              setExtractedItems((prev) =>
                                prev.map((row) =>
                                  row.id === it.id ? { ...row, sku: e.target.value } : row
                                )
                              )
                            }
                            aria-label="Extracted SKU"
                            placeholder="SKU"
                            className="liquid-input col-span-2 px-2 py-1 rounded-full text-[11px] font-mono-num"
                          />
                          <input
                            type="number"
                            min={1}
                            value={it.quantity}
                            onChange={(e) =>
                              setExtractedItems((prev) =>
                                prev.map((row) =>
                                  row.id === it.id
                                    ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                    : row
                                )
                              )
                            }
                            aria-label="Extracted quantity"
                            className="liquid-input col-span-2 px-2 py-1 rounded-full text-xs font-mono-num text-center"
                          />
                          <input
                            type="number"
                            min={0}
                            value={it.unitPrice}
                            onChange={(e) =>
                              setExtractedItems((prev) =>
                                prev.map((row) =>
                                  row.id === it.id
                                    ? { ...row, unitPrice: Math.max(0, Number(e.target.value) || 0) }
                                    : row
                                )
                              )
                            }
                            aria-label="Extracted unit price in LKR"
                            className="liquid-input col-span-2 px-2 py-1 rounded-full text-xs font-mono-num text-right"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        data-testid="ai-image-apply-btn"
                        onClick={applyExtractedImageItems}
                        className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Apply Extracted Items to Quote</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: SINHALA, SINGLISH & ENGLISH VOICE -> INSTANT STRUCTURED QUOTATION */}
            {tab === 'voice' && (
              <div className="space-y-3" data-testid="ai-voice-quote-panel">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Spoken Language:
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {VOICE_LANG_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`voice-lang-${opt.id}`}
                        onClick={() => setVoiceLang(opt.id)}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                          voiceLang === opt.id ? 'liquid-btn-primary' : 'liquid-btn-ghost'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Speak in Sinhala, Singlish, or English — Gemini outputs clean English quote rows &amp; auto-matches CRM clients.
                  </label>
                  <div className="flex items-center gap-2">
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
                      <span>{listening ? 'Stop Speech' : 'Live Speech'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleAudioFallbackRecording()}
                      className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                        audioRecording
                          ? 'bg-rose-600 text-white shadow-lg animate-pulse'
                          : 'liquid-btn-ghost text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>{audioRecording ? 'Stop Audio' : 'Record Audio Clip'}</span>
                    </button>
                  </div>
                </div>

                {recordedAudio && (
                  <div className="px-3.5 py-2 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-200">
                    <span>
                      Recorded {recordedAudio.durationSec}s audio clip ready for Gemini multimodal parsing.
                    </span>
                    <button
                      type="button"
                      onClick={() => setRecordedAudio(null)}
                      className="text-[11px] underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                )}

                <textarea
                  rows={4}
                  data-testid="ai-voice-transcript-input"
                  value={voiceTranscript}
                  onChange={(e) => setVoiceTranscript(e.target.value)}
                  placeholder={activeVoiceLangSpec.placeholder}
                  className="liquid-input w-full p-3.5 rounded-2xl text-xs leading-relaxed"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    data-testid="ai-voice-convert-btn"
                    disabled={busy}
                    onClick={() => void runVoiceToQuote()}
                    className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
                    <span>{busy ? 'Converting to English Quote…' : 'Convert Voice to Quotation'}</span>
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
