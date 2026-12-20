import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Mail,
  Plus,
  Trash2,
  X,
  Save,
  Check,
  Sparkles,
  FileText,
} from 'lucide-react';
import type { EmailTemplate } from '../types';
import { createSafeId } from '../utils/calculations';
import { renderEmailTemplate } from '../utils/conflictResolver';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_PANEL_VARIANTS,
} from '../utils/liquidModalMotion';
import { LiquidToggleSwitch } from './LiquidToggleSwitch';

interface EmailTemplatesModalProps {
  open: boolean;
  onClose: () => void;
  templates: EmailTemplate[];
  ownerId: string;
  previewContext: {
    quoteNumber: string;
    customerName: string;
    contactPerson: string;
    grandTotal: string;
    validUntil: string;
    publicQuoteUrl: string;
    companyName: string;
    senderName: string;
    senderPosition: string;
  };
  onSaveTemplate: (template: EmailTemplate) => Promise<void>;
  onDeleteTemplate: (templateId: string) => Promise<void>;
  onApplyTemplate: (rendered: { subject: string; body: string; templateName: string }) => void;
}

const TOKEN_CHIPS = [
  { token: '{{quoteNumber}}', label: 'Quote #' },
  { token: '{{customerName}}', label: 'Client Name' },
  { token: '{{contactPerson}}', label: 'Contact' },
  { token: '{{grandTotal}}', label: 'Grand Total' },
  { token: '{{validUntil}}', label: 'Valid Until' },
  { token: '{{publicQuoteUrl}}', label: 'Live QR URL' },
  { token: '{{companyName}}', label: 'Company' },
];

export const EmailTemplatesModal: React.FC<EmailTemplatesModalProps> = ({
  open,
  onClose,
  templates,
  ownerId,
  previewContext,
  onSaveTemplate,
  onDeleteTemplate,
  onApplyTemplate,
}) => {
  const [selectedId, setSelectedId] = useState<string>(templates[0]?.id || '');
  const [editing, setEditing] = useState<EmailTemplate | null>(null);
  const [saving, setSaving] = useState(false);

  const activeTemplate = useMemo(() => {
    if (editing) return editing;
    return templates.find((t) => t.id === selectedId) || templates[0] || null;
  }, [editing, selectedId, templates]);

  const renderedPreview = useMemo(() => {
    if (!activeTemplate) return { subject: '', body: '' };
    return renderEmailTemplate(activeTemplate, previewContext);
  }, [activeTemplate, previewContext]);

  const startNewTemplate = () => {
    const now = new Date().toISOString();
    setEditing({
      id: createSafeId('etpl'),
      ownerId,
      name: 'New Quotation Email',
      subject: 'Quotation {{quoteNumber}} — {{companyName}}',
      body: `Dear {{contactPerson}},\n\nPlease find our official quotation {{quoteNumber}} totaling {{grandTotal}}, valid until {{validUntil}}.\n\nInspect and verify live online: {{publicQuoteUrl}}\n\nBest regards,\n{{companyName}}`,
      includeQuoteNumber: true,
      createdAt: now,
      updatedAt: now,
    });
  };

  const insertToken = (token: string, field: 'subject' | 'body') => {
    const base = editing || activeTemplate;
    if (!base) return;
    setEditing({
      ...base,
      [field]: `${base[field]}${base[field].endsWith(' ') || base[field].endsWith('\n') ? '' : ' '}${token}`,
    });
  };

  const handleSave = async () => {
    if (!editing || !editing.name.trim()) return;
    setSaving(true);
    try {
      const normalized: EmailTemplate = {
        ...editing,
        name: editing.name.trim(),
        updatedAt: new Date().toISOString(),
      };
      await onSaveTemplate(normalized);
      setSelectedId(normalized.id);
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="email-templates-backdrop"
          variants={LIQUID_BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Reusable Email Templates"
        >
          <motion.div
            variants={LIQUID_PANEL_VARIANTS}
            className="liquid-glass-strong max-w-4xl w-full rounded-[32px] p-6 max-h-[90vh] overflow-y-auto space-y-5"
          >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
              <Mail className="w-5 h-5 text-sky-600 dark:text-sky-300" />
            </div>
            <div>
              <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                Reusable Email &amp; WhatsApp Templates
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Save branded dispatch messages with automatic quotation &amp; live QR link merge tokens
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close email templates modal"
            className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid md:grid-cols-12 gap-5 items-start">
          {/* Left list */}
          <div className="md:col-span-4 space-y-2.5">
            <button
              type="button"
              onClick={startNewTemplate}
              className="liquid-btn-primary w-full py-2.5 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Email Template</span>
            </button>

            <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
              {templates.map((tpl) => {
                const isSelected = (editing?.id || activeTemplate?.id) === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    className={`rounded-2xl p-3 border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-sky-500/15 border-sky-500/40'
                        : 'bg-white/45 dark:bg-slate-900/40 border-slate-900/10 dark:border-sky-200/15 hover:bg-white/70 dark:hover:bg-slate-900/65'
                    }`}
                    onClick={() => {
                      setSelectedId(tpl.id);
                      setEditing(null);
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {tpl.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {tpl.subject}
                        </p>
                      </div>
                      {templates.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDeleteTemplate(tpl.id);
                            if (editing?.id === tpl.id) setEditing(null);
                          }}
                          aria-label={`Delete ${tpl.name}`}
                          className="p-1 rounded-full text-slate-400 hover:text-red-500 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right editor + live preview */}
          <div className="md:col-span-8 space-y-4">
            {activeTemplate ? (
              <>
                <div className="space-y-3 p-4 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      <span>{editing ? 'Editing Template' : 'Template Details'}</span>
                    </span>
                    {!editing ? (
                      <button
                        type="button"
                        onClick={() => setEditing({ ...activeTemplate })}
                        className="text-xs font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                      >
                        Edit Template
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditing(null)}
                          className="text-xs text-slate-500 hover:underline cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSave()}
                          className="liquid-btn-primary px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>{saving ? 'Saving…' : 'Save Template'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {editing ? (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={editing.name}
                        onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                        placeholder="Template Name"
                        className="liquid-input w-full px-3 py-2 rounded-full text-xs font-semibold"
                      />
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Subject Line
                        </label>
                        <input
                          type="text"
                          value={editing.subject}
                          onChange={(e) => setEditing({ ...editing, subject: e.target.value })}
                          className="liquid-input w-full px-3 py-2 rounded-full text-xs"
                        />
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {TOKEN_CHIPS.map((c) => (
                          <button
                            key={c.token}
                            type="button"
                            onClick={() => insertToken(c.token, 'body')}
                            className="px-2 py-1 rounded-full text-[10px] font-mono-num bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/25 hover:bg-sky-500/20 cursor-pointer"
                          >
                            + {c.label}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Message Body
                        </label>
                        <textarea
                          rows={6}
                          value={editing.body}
                          onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                          className="liquid-input w-full px-3 py-2 rounded-[24px] text-xs leading-relaxed"
                        />
                      </div>

                      <div className="px-3 py-2.5 rounded-[22px] bg-white/60 dark:bg-slate-800/60 border border-white/75 dark:border-slate-700/60">
                        <LiquidToggleSwitch
                          checked={editing.includeQuoteNumber}
                          onChange={(checked) =>
                            setEditing({ ...editing, includeQuoteNumber: checked })
                          }
                          label="Always ensure Quote # appears in subject"
                          size="sm"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 text-xs">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {activeTemplate.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                        Raw Subject: {activeTemplate.subject}
                      </p>
                    </div>
                  )}
                </div>

                {/* Rendered Live Preview */}
                <div className="p-4 rounded-2xl bg-sky-500/8 border border-sky-500/25 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Live Rendered Preview for {previewContext.quoteNumber}</span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Subject: {renderedPreview.subject}
                  </p>
                  <pre className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap font-sans leading-relaxed max-h-44 overflow-y-auto">
                    {renderedPreview.body}
                  </pre>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-medium cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyTemplate({
                        subject: renderedPreview.subject,
                        body: renderedPreview.body,
                        templateName: activeTemplate.name,
                      });
                      onClose();
                    }}
                    className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>Apply to Message</span>
                  </button>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500 py-8 text-center">
                Click &ldquo;New Email Template&rdquo; to create your first reusable quotation email.
              </p>
            )}
          </div>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
