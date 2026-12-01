import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Package,
  Users,
  FileText,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Check,
  Sun,
  Moon,
} from 'lucide-react';
import { OFFICIAL_WINGS_LOGO_PATH } from '../utils/defaultPresets';

interface OnboardingFlowProps {
  onComplete: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const STEPS = [
  {
    id: 'catalog',
    kicker: 'Module 01 · Catalog',
    title: 'Industrial Product Catalog & Pricing',
    description:
      'Store every glove specification, SKU, material grade, weight, stock threshold, and product image in your private account database. Add any item directly into live A4 quotations with automatic unit conversions.',
    highlights: [
      'Real-time LKR base pricing with instant multi-currency conversion',
      'Per-item unit multipliers (Pairs, Boxes, Cartons) and dynamic discounts',
      'Synced catalog edits automatically reflect across open quotations',
    ],
    icon: Package,
  },
  {
    id: 'crm',
    kicker: 'Module 02 · Client CRM',
    title: 'One-Click Client Auto-Fill Engine',
    description:
      'Maintain client contacts, delivery addresses, and VAT/tax numbers securely. Populate customer fields into any quotation in a single click without ever overwriting your carefully prepared line items.',
    highlights: [
      'Inline client creation directly inside the Quotation Builder',
      'Live client transaction totals synced from your saved quotations',
      'Direct Gmail delivery with attached PDF quotations',
    ],
    icon: Users,
  },
  {
    id: 'presets',
    kicker: 'Module 03 · A4 Presets & Letterheads',
    title: 'Wings Official & Custom A4 Layout Studio',
    description:
      'Start immediately with the Wings Enterprises Official preset, design new templates with AI, or upload an empty letterhead scan for automatic AI layout mapping with custom watermarks, borders, signatures, and QR verification.',
    highlights: [
      'Full transform controls for logos, watermarks, signatures, and bottom borders',
      'Toggleable VAT number, QR verification footer, and product thumbnails',
      'Smart PDF & HD PNG export directly from the exact live A4 preview',
    ],
    icon: FileText,
  },
  {
    id: 'ai',
    kicker: 'Module 04 · Autonomous AI & Virtual Cursor',
    title: 'Hands-Free AI Agent with Visual Cursor',
    description:
      'Speak or type commands and watch the glowing Liquid Glass virtual cursor glide across the workspace to pick clients, add catalog items, configure presets, and verify live quotations with real-time voice feedback.',
    highlights: [
      'Always-open responsive CRM and catalog picker cards inside the assistant',
      'Voice dictation, natural TTS readouts, and real-time Gemini Live voice mode',
      'Private account-isolated database with encrypted local backup export',
    ],
    icon: Sparkles,
  },
];

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  onComplete,
  isDark,
  onToggleTheme,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const current = STEPS[stepIndex];
  const Icon = current.icon;
  const isLast = stepIndex === STEPS.length - 1;

  return (
    <div className="min-h-screen liquid-canvas flex flex-col items-center justify-center px-4 py-8 relative overflow-hidden">
      <div className="absolute top-5 right-5 flex items-center gap-3 z-20">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to Light Liquid Glass theme' : 'Switch to Dark Liquid Glass theme'}
          className="liquid-btn-ghost h-10 w-10 rounded-2xl flex items-center justify-center"
        >
          {isDark ? <Sun className="w-4 h-4 text-sky-300" /> : <Moon className="w-4 h-4 text-sky-700" />}
        </button>
        <button
          type="button"
          onClick={onComplete}
          className="liquid-btn-ghost px-4 py-2 rounded-2xl text-xs font-medium whitespace-nowrap"
        >
          Skip Guide
        </button>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        className="liquid-glass-strong max-w-3xl w-full rounded-[32px] p-7 sm:p-10 relative overflow-hidden"
      >
        <div className="flex items-center justify-between gap-4 pb-6 border-b border-slate-900/10 dark:border-sky-200/15">
          <div className="flex items-center gap-3">
            <img
              src={OFFICIAL_WINGS_LOGO_PATH}
              alt="Wings Enterprises"
              referrerPolicy="no-referrer"
              className="h-10 w-auto object-contain"
            />
            <div>
              <p className="text-xs font-medium text-sky-700 dark:text-sky-300">
                Enterprise Quotation Suite
              </p>
              <p className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Quick Start Walkthrough
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2" aria-label="Onboarding progress">
            {STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                aria-label={`Step ${idx + 1}: ${s.title}`}
                className={`h-2.5 rounded-full transition-all duration-300 ${
                  idx === stepIndex
                    ? 'w-8 bg-sky-600 dark:bg-sky-400'
                    : idx < stepIndex
                      ? 'w-2.5 bg-sky-500/60'
                      : 'w-2.5 bg-slate-300 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={current.id}
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -18 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="py-8"
          >
            <div className="flex items-start gap-5">
              <div className="shrink-0 w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-500/20 to-blue-700/15 border border-sky-400/35 flex items-center justify-center shadow-inner">
                <Icon className="w-7 h-7 text-sky-700 dark:text-sky-300" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-sky-700 dark:text-sky-300">
                  {current.kicker}
                </p>
                <h1 className="mt-1 text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white tracking-tight">
                  {current.title}
                </h1>
                <p className="mt-3 text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300">
                  {current.description}
                </p>

                <ul className="mt-6 space-y-3">
                  {current.highlights.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-200"
                    >
                      <span className="mt-0.5 w-5 h-5 rounded-full bg-sky-600/15 dark:bg-sky-400/20 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>

        <div className="pt-6 border-t border-slate-900/10 dark:border-sky-200/15 flex items-center justify-between gap-4">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className="liquid-btn-ghost px-4 py-2.5 rounded-2xl text-sm font-medium flex items-center gap-2 disabled:opacity-40"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (isLast) {
                onComplete();
              } else {
                setStepIndex((i) => Math.min(STEPS.length - 1, i + 1));
              }
            }}
            className="liquid-btn-primary px-6 py-2.5 rounded-2xl text-sm font-semibold flex items-center gap-2"
          >
            <span>{isLast ? 'Continue to Sign In' : 'Next Step'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </motion.div>
    </div>
  );
};
