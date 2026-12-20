import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import QRCode from 'qrcode';
import {
  Plus,
  Search,
  Users,
  Edit3,
  Trash2,
  FilePlus2,
  X,
  Mail,
  Phone,
  MapPin,
  QrCode,
  Sparkles,
  Radar,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import type { CurrencyCode, Customer, Quotation } from '../types';
import { formatMoney } from '../utils/calculations';
import { computeCrmFollowUpRadar, type CrmFollowUpSignal } from '../utils/crmRadar';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_BUTTON_SPRING,
  LIQUID_CARD_ELEVATION_SPRING,
  LIQUID_CARD_ENTRANCE_VARIANTS,
  LIQUID_CARD_HOVER_ELEVATION,
  LIQUID_PANEL_VARIANTS,
} from '../utils/liquidModalMotion';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import { MagneticGlassCard } from './MagneticGlassCard';
import { LiquidSkeleton } from './LiquidSkeleton';

interface CrmViewProps {
  customers: Customer[];
  quotations: Quotation[];
  isLoading?: boolean;
  companyName?: string;
  defaultCurrency?: CurrencyCode;
  onSaveCustomer: (
    customer: Omit<Customer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteCustomer: (customerId: string) => Promise<void>;
  onAutoFillQuote: (customer: Customer) => void;
}

const EMPTY_CLIENT = {
  businessName: '',
  contactPerson: '',
  email: '',
  phone: '',
  address: '',
  taxNumber: '',
  notes: '',
};

function escapeVCardValue(val?: string): string {
  return (val || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .trim();
}

export const CrmView: React.FC<CrmViewProps> = ({
  customers,
  quotations,
  isLoading = false,
  companyName = 'Wings Enterprises',
  defaultCurrency = 'LKR',
  onSaveCustomer,
  onDeleteCustomer,
  onAutoFillQuote,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState(EMPTY_CLIENT);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [qrClient, setQrClient] = useState<Customer | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [followUpDraft, setFollowUpDraft] = useState<{
    signal: CrmFollowUpSignal;
    subject: string;
    body: string;
  } | null>(null);
  const [draftingId, setDraftingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.businessName.toLowerCase().includes(q) ||
        c.contactPerson.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
    );
  }, [customers, search]);

  const statsByCustomer = useMemo(() => {
    const map = new Map<string, { count: number; totalLkr: number }>();
    for (const q of quotations) {
      if (!q.customerId) continue;
      const prev = map.get(q.customerId) || { count: 0, totalLkr: 0 };
      prev.count += 1;
      prev.totalLkr += q.grandTotalLkr || 0;
      map.set(q.customerId, prev);
    }
    return map;
  }, [quotations]);

  const followUpSignals = useMemo(
    () => computeCrmFollowUpRadar(customers, quotations),
    [customers, quotations]
  );

  const openCreate = () => {
    setEditingId(undefined);
    setForm(EMPTY_CLIENT);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditingId(c.id);
    setForm({
      businessName: c.businessName,
      contactPerson: c.contactPerson,
      email: c.email,
      phone: c.phone,
      address: c.address,
      taxNumber: c.taxNumber,
      notes: c.notes || '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openQrVCard = async (c: Customer) => {
    setQrDataUrl('');
    setQrError(null);
    setQrClient(c);

    const vcardLines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${escapeVCardValue(c.contactPerson || c.businessName)}`,
      `ORG:${escapeVCardValue(c.businessName)}`,
    ];
    if (c.phone) vcardLines.push(`TEL;TYPE=WORK,VOICE:${escapeVCardValue(c.phone)}`);
    if (c.email) vcardLines.push(`EMAIL;TYPE=WORK:${escapeVCardValue(c.email)}`);
    if (c.address) vcardLines.push(`ADR;TYPE=WORK:;;${escapeVCardValue(c.address)};;;;`);
    if (c.taxNumber) vcardLines.push(`NOTE:Tax/VAT: ${escapeVCardValue(c.taxNumber)}`);
    vcardLines.push('END:VCARD');

    try {
      const img = await QRCode.toDataURL(vcardLines.join('\r\n'), {
        width: 280,
        margin: 1,
        color: { dark: '#0369a1', light: '#ffffff' },
      });
      setQrDataUrl(img);
    } catch {
      setQrError('Unable to generate contact QR code right now. Please try again.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await onDeleteCustomer(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleAiFollowUpDraft = async (signal: CrmFollowUpSignal) => {
    const resolvedCompany = companyName.trim() || 'Wings Enterprises';
    const formattedTotal = formatMoney(signal.grandTotalLkr, defaultCurrency);
    setDraftingId(signal.quotationId);
    try {
      const resp = await authFetch('/api/ai/crm-followup-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: signal.customerName,
          contactPerson: signal.contactPerson,
          quoteNumber: signal.quoteNumber,
          grandTotalDisplay: formattedTotal,
          status: signal.status,
          ageDays: signal.ageDays,
          companyName: resolvedCompany,
        }),
      });
      const data = await readJsonResponse<{ subject?: string; body?: string; error?: string }>(
        resp,
        'AI follow-up email generation failed'
      );
      setFollowUpDraft({
        signal,
        subject: data.subject || `Follow-Up: Quotation ${signal.quoteNumber} — ${resolvedCompany}`,
        body:
          data.body ||
          `Dear ${signal.contactPerson},\n\nFollowing up on quotation ${signal.quoteNumber} (${formattedTotal}). Please let us know how we can assist.\n\nBest regards,\n${resolvedCompany}`,
      });
    } catch {
      setFollowUpDraft({
        signal,
        subject: `Follow-Up: Quotation ${signal.quoteNumber} — ${resolvedCompany}`,
        body: `Dear ${signal.contactPerson},\n\nFollowing up on quotation ${signal.quoteNumber} (${formattedTotal}). Please let us know if you would like product samples or updated lead times.\n\nBest regards,\n${resolvedCompany}`,
      });
    } finally {
      setDraftingId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.businessName.trim()) {
      setFormError('Business or client name is required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveCustomer(
        {
          businessName: form.businessName.trim(),
          contactPerson: form.contactPerson.trim() || 'Primary Contact',
          email: form.email.trim(),
          phone: form.phone.trim(),
          address: form.address.trim(),
          taxNumber: form.taxNumber.trim(),
          notes: form.notes.trim(),
        },
        editingId
      );
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save client.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-28 space-y-5">
      <div className="liquid-glass rounded-[28px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            CRM &amp; Client Directory
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            {customers.length} client profiles saved · Auto-fill any quotation in one click without
            affecting line items
          </p>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={LIQUID_BUTTON_SPRING}
          onClick={openCreate}
          className="liquid-btn-primary px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Client / CRM</span>
        </motion.button>
      </div>

      {/* AI Smart Follow-Up Radar */}
      {followUpSignals.length > 0 && (
        <section className="liquid-glass rounded-[28px] p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center">
                <Radar className="w-4 h-4 text-sky-600 dark:text-sky-300" />
              </div>
              <div>
                <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  AI Smart Follow-Up Radar
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Prioritizes open Draft &amp; Sent quotations by age, value, and conversion odds
                </p>
              </div>
            </div>
            <span className="text-xs font-mono-num text-sky-700 dark:text-sky-300">
              {followUpSignals.length} open opportunity(ies)
            </span>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
            {followUpSignals.slice(0, 6).map((sig) => (
              <motion.div
                key={sig.quotationId}
                variants={LIQUID_CARD_ENTRANCE_VARIANTS}
                initial={prefersReducedMotion ? false : 'hidden'}
                animate="visible"
                whileHover={prefersReducedMotion ? undefined : LIQUID_CARD_HOVER_ELEVATION}
                transition={LIQUID_CARD_ELEVATION_SPRING}
                className="rounded-2xl p-3.5 bg-white/55 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num text-xs font-bold text-slate-900 dark:text-white">
                      {sig.quoteNumber}
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-[22px] ${
                        sig.urgency === 'high'
                          ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                          : sig.urgency === 'medium'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {sig.urgency} · {sig.conversionProbability}% win
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {sig.customerName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                    {formatMoney(sig.grandTotalLkr, defaultCurrency)} · {sig.status} · {sig.ageDays}d old
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    {sig.recommendedAction}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={draftingId === sig.quotationId}
                  onClick={() => void handleAiFollowUpDraft(sig)}
                  className="liquid-btn-ghost w-full py-1.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 text-sky-700 dark:text-sky-300 cursor-pointer disabled:opacity-60"
                >
                  {draftingId === sig.quotationId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>AI Draft Follow-Up</span>
                </button>
              </motion.div>
            ))}
          </div>
        </section>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search clients by company, contact, email, or phone…"
          className="liquid-input w-full pl-10 pr-4 py-2.5 rounded-2xl text-sm"
        />
      </div>

      {isLoading ? (
        <LiquidSkeleton variant="crm" count={3} />
      ) : filtered.length === 0 ? (
        customers.length > 0 ? (
          <div className="liquid-glass rounded-[28px] py-16 px-6 text-center">
            <Search className="w-10 h-10 text-sky-600/60 mx-auto mb-3" />
            <p className="text-base font-display font-semibold text-slate-900 dark:text-white">
              No matching clients found
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              No CRM profiles match &ldquo;{search.trim()}&rdquo;. Try a different name, email, or phone number.
            </p>
            <button
              type="button"
              onClick={() => setSearch('')}
              className="mt-5 liquid-btn-ghost px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
            >
              Clear Search
            </button>
          </div>
        ) : (
          <div className="liquid-glass rounded-[28px] py-16 px-6 text-center">
            <Users className="w-10 h-10 text-sky-600/60 mx-auto mb-3" />
            <p className="text-base font-display font-semibold text-slate-900 dark:text-white">
              No CRM clients added yet
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Add your manufacturing buyers, distributors, or corporate clients here to enable
              one-click quotation auto-fill, AI cursor targeting, QR vCards, and smart follow-ups.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-5 liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
            >
              Add First Client
            </button>
          </div>
        )
      ) : (
        <div data-ai-target="crm-list" className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((client) => {
            const stats = statsByCustomer.get(client.id) || { count: 0, totalLkr: 0 };
            return (
              <MagneticGlassCard
                key={client.id}
                testId="magnetic-crm-card"
                className="rounded-[26px] p-5"
              >
                <div
                  data-crm-id={client.id}
                  data-crm-label={client.businessName}
                  className="h-full flex flex-col justify-between gap-4"
                >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-display font-bold text-slate-900 dark:text-white truncate">
                        {client.businessName}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {client.contactPerson}
                        {client.taxNumber ? ` · VAT ${client.taxNumber}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3.5 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    {client.email && (
                      <p className="flex items-center gap-2 truncate">
                        <Mail className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span className="truncate">{client.email}</span>
                      </p>
                    )}
                    {client.phone && (
                      <p className="flex items-center gap-2 font-mono-num">
                        <Phone className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>{client.phone}</span>
                      </p>
                    )}
                    {client.address && (
                      <p className="flex items-start gap-2">
                        <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{client.address}</span>
                      </p>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-900/8 dark:border-sky-200/10 flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      {stats.count} quotation(s)
                    </span>
                    <span className="font-mono-num font-semibold text-sky-700 dark:text-sky-300">
                      {formatMoney(stats.totalLkr, defaultCurrency)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-900/8 dark:border-sky-200/10">
                  <button
                    type="button"
                    onClick={() => onAutoFillQuote(client)}
                    className="liquid-btn-primary flex-1 py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>Auto-Fill Quote</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void openQrVCard(client)}
                    aria-label={`QR vCard for ${client.businessName}`}
                    title="CRM QR vCard"
                    className="liquid-btn-ghost p-2 rounded-full cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(client)}
                    aria-label={`Edit ${client.businessName}`}
                    className="liquid-btn-ghost p-2 rounded-full cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(client)}
                    aria-label={`Delete ${client.businessName}`}
                    className="liquid-btn-ghost p-2 rounded-full text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                </div>
              </MagneticGlassCard>
            );
          })}
        </div>
      )}

      {/* Confirm Delete Client Modal */}
      <AnimatePresence>
        {deleteTarget && (
          <motion.div
            key="crm-delete-backdrop"
            variants={LIQUID_BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => {
              if (e.target === e.currentTarget && !deleting) setDeleteTarget(null);
            }}
            className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Delete CRM Client"
          >
            <motion.div
              variants={LIQUID_PANEL_VARIANTS}
              className="liquid-glass-strong max-w-md w-full rounded-[30px] p-6 space-y-4"
            >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  Delete Client Profile?
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  Are you sure you want to permanently remove{' '}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {deleteTarget.businessName}
                  </span>{' '}
                  from your CRM directory? Existing saved quotations will not be deleted.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                aria-label="Cancel delete client"
                className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={deleting}
                className="px-5 py-2 rounded-full text-xs font-semibold bg-red-600 hover:bg-red-700 text-white shadow-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Deleting…' : 'Delete Client'}
              </button>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Client QR vCard Modal */}
      <AnimatePresence>
        {qrClient && (
          <motion.div
            key="crm-qr-backdrop"
            variants={LIQUID_BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setQrClient(null);
                setQrDataUrl('');
                setQrError(null);
              }
            }}
            className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="CRM Client QR vCard"
          >
            <motion.div
              variants={LIQUID_PANEL_VARIANTS}
              className="liquid-glass-strong max-w-sm w-full rounded-[30px] p-6 text-center space-y-4"
            >
            <div className="flex items-center justify-between text-left">
              <div>
                <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  {qrClient.businessName}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Standard vCard 3.0 Contact QR
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQrClient(null);
                  setQrDataUrl('');
                  setQrError(null);
                }}
                aria-label="Close QR vCard"
                className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {qrError ? (
              <p className="text-xs text-red-600 dark:text-red-300 py-4">{qrError}</p>
            ) : qrDataUrl ? (
              <div className="bg-white p-4 rounded-2xl inline-block shadow-sm">
                <img src={qrDataUrl} alt="Client CRM QR Code" className="w-52 h-52 mx-auto" />
              </div>
            ) : (
              <div className="py-10 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-sky-600 dark:text-sky-400" />
              </div>
            )}
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {qrClient.contactPerson} · {qrClient.email || qrClient.phone}
            </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* AI Follow-Up Email Draft Modal */}
      <AnimatePresence>
        {followUpDraft && (
          <motion.div
            key="crm-followup-backdrop"
            variants={LIQUID_BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => {
              if (e.target === e.currentTarget) setFollowUpDraft(null);
            }}
            className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="AI Follow-Up Email Draft"
          >
            <motion.div
              variants={LIQUID_PANEL_VARIANTS}
              className="liquid-glass-strong max-w-xl w-full rounded-[30px] p-6 space-y-4"
            >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  AI Follow-Up Email — {followUpDraft.signal.quoteNumber}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recipient: {followUpDraft.signal.customerEmail || 'Add recipient in mail app'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFollowUpDraft(null)}
                aria-label="Close email draft"
                className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Subject
                </label>
                <input
                  type="text"
                  value={followUpDraft.subject}
                  onChange={(e) =>
                    setFollowUpDraft((p) => (p ? { ...p, subject: e.target.value } : null))
                  }
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Message Body
                </label>
                <textarea
                  rows={7}
                  value={followUpDraft.body}
                  onChange={(e) =>
                    setFollowUpDraft((p) => (p ? { ...p, body: e.target.value } : null))
                  }
                  className="liquid-input w-full px-3.5 py-2.5 rounded-[24px] text-xs leading-relaxed"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <a
                href={`mailto:${encodeURIComponent(followUpDraft.signal.customerEmail)}?subject=${encodeURIComponent(followUpDraft.subject)}&body=${encodeURIComponent(followUpDraft.body)}`}
                className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Open Mail App</span>
              </a>
              <a
                href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(followUpDraft.signal.customerEmail)}&su=${encodeURIComponent(followUpDraft.subject)}&body=${encodeURIComponent(followUpDraft.body)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Send via Gmail Web</span>
              </a>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Add / Edit CRM Client Modal */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            key="crm-editor-backdrop"
            variants={LIQUID_BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => {
              if (e.target === e.currentTarget && !saving) setModalOpen(false);
            }}
            className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? 'Edit CRM Client' : 'Add CRM Client'}
          >
            <motion.form
              variants={LIQUID_PANEL_VARIANTS}
              onSubmit={handleSubmit}
              className="liquid-glass-strong max-w-lg w-full rounded-[30px] p-6 space-y-4"
            >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                {editingId ? 'Edit Client Profile' : 'Add New Client / CRM'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close client form"
                className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Business / Client Name *
                </label>
                <input
                  required
                  type="text"
                  value={form.businessName}
                  onChange={(e) => setForm((p) => ({ ...p, businessName: e.target.value }))}
                  placeholder="e.g. Lanka Safety Distributors (Pvt) Ltd"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Contact Person
                </label>
                <input
                  type="text"
                  value={form.contactPerson}
                  onChange={(e) => setForm((p) => ({ ...p, contactPerson: e.target.value }))}
                  placeholder="Procurement Manager"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Primary Email
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="orders@client.lk"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Phone Number
                </label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+94 77 000 0000"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm font-mono-num"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Tax / VAT Registration #
                </label>
                <input
                  type="text"
                  value={form.taxNumber}
                  onChange={(e) => setForm((p) => ({ ...p, taxNumber: e.target.value }))}
                  placeholder="VAT-LK-..."
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm font-mono-num"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Physical Address
                </label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                  placeholder="Colombo 03, Western Province, Sri Lanka"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Preferred credit terms, delivery warehouse…"
                  className="liquid-input w-full px-3.5 py-2 rounded-[24px] text-xs"
                />
              </div>
            </div>

            {formError && <p className="text-xs text-red-600 dark:text-red-300">{formError}</p>}

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving…' : editingId ? 'Save Client Changes' : 'Add Client'}
              </button>
            </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
