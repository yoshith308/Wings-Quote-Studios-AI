import React from 'react';
import { Check, Sparkles } from 'lucide-react';
import type { QrLogoBrandingStyle } from '../types';
import { QR_LOGO_BRANDING_STYLES } from '../utils/qrCodeGenerator';

interface QrLogoStylePickerProps {
  value: QrLogoBrandingStyle;
  onChange: (style: QrLogoBrandingStyle) => void;
  logoUrl?: string;
  accentColor?: string;
  compact?: boolean;
  testIdPrefix?: string;
}

const MiniQrPreview: React.FC<{
  styleId: QrLogoBrandingStyle;
  logoUrl?: string;
  accentColor: string;
  compact?: boolean;
}> = ({ styleId, logoUrl, accentColor, compact }) => {
  const boxClass = compact ? 'w-11 h-11' : 'w-14 h-14';
  const badgeSize = compact ? 'w-4 h-4' : 'w-5 h-5';

  return (
    <div
      className={`relative ${boxClass} rounded-xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-center shrink-0 overflow-hidden`}
      aria-hidden="true"
    >
      {/* Crisp miniature QR matrix */}
      <svg
        viewBox="0 0 36 36"
        className={styleId === 'professional' ? 'w-[78%] h-[78%]' : 'w-[84%] h-[84%]'}
        fill="none"
      >
        {/* Top-left finder */}
        <rect x="2" y="2" width="10" height="10" rx="1.6" stroke={accentColor} strokeWidth="2.2" />
        <rect x="5" y="5" width="4" height="4" rx="0.6" fill={accentColor} />
        {/* Top-right finder */}
        <rect x="24" y="2" width="10" height="10" rx="1.6" stroke={accentColor} strokeWidth="2.2" />
        <rect x="27" y="5" width="4" height="4" rx="0.6" fill={accentColor} />
        {/* Bottom-left finder */}
        <rect x="2" y="24" width="10" height="10" rx="1.6" stroke={accentColor} strokeWidth="2.2" />
        <rect x="5" y="27" width="4" height="4" rx="0.6" fill={accentColor} />
        {/* Matrix data modules */}
        <rect x="15" y="3" width="3" height="3" rx="0.5" fill={accentColor} />
        <rect x="19" y="6" width="3" height="3" rx="0.5" fill={accentColor} />
        <rect x="15" y="10" width="3" height="3" rx="0.5" fill={accentColor} />
        <rect x="3" y="15" width="3" height="3" rx="0.5" fill={accentColor} />
        <rect x="8" y="17" width="3" height="3" rx="0.5" fill={accentColor} />
        <rect x="25" y="15" width="3" height="3" rx="0.5" fill={accentColor} />
        <rect x="30" y="18" width="3" height="3" rx="0.5" fill={accentColor} />
        <rect x="15" y="25" width="3" height="3" rx="0.5" fill={accentColor} />
        <rect x="20" y="28" width="3" height="3" rx="0.5" fill={accentColor} />
        <rect x="26" y="24" width="4" height="4" rx="0.8" fill={accentColor} />
        <rect x="30" y="30" width="3" height="3" rx="0.5" fill={accentColor} />
        {styleId === 'minimal' && (
          <>
            <rect x="15" y="15" width="3" height="3" rx="0.5" fill={accentColor} />
            <rect x="19" y="18" width="3" height="3" rx="0.5" fill={accentColor} />
            <rect x="14" y="19" width="3" height="3" rx="0.5" fill={accentColor} />
          </>
        )}
      </svg>

      {/* Professional outer corner brackets */}
      {styleId === 'professional' && (
        <svg viewBox="0 0 44 44" className="absolute inset-0 w-full h-full pointer-events-none">
          <path
            d="M4 11V4H11M33 4H40V11M4 33V40H11M33 40H40V33"
            stroke={accentColor}
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      )}

      {/* Classic rounded square logo medallion */}
      {styleId === 'classic' && (
        <div
          className={`absolute ${badgeSize} rounded-md bg-white border flex items-center justify-center shadow-xs p-0.5`}
          style={{ borderColor: `${accentColor}70` }}
        >
          {logoUrl ? (
            <img src={logoUrl} alt="" className="w-full h-full object-contain" />
          ) : (
            <span className="text-[8px] font-bold" style={{ color: accentColor }}>
              W
            </span>
          )}
        </div>
      )}

      {/* Professional executive circular double-ring crest */}
      {styleId === 'professional' && (
        <div
          className={`absolute ${badgeSize} rounded-full bg-white flex items-center justify-center shadow-xs p-0.5`}
          style={{
            border: `2px solid ${accentColor}`,
            boxShadow: `0 0 0 1.5px #ffffff`,
          }}
        >
          {logoUrl ? (
            <img src={logoUrl} alt="" className="w-full h-full object-contain rounded-full" />
          ) : (
            <span className="text-[8px] font-bold" style={{ color: accentColor }}>
              W
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export const QrLogoStylePicker: React.FC<QrLogoStylePickerProps> = ({
  value,
  onChange,
  logoUrl,
  accentColor = '#0284c7',
  compact = false,
  testIdPrefix = 'qr-logo-style',
}) => {
  return (
    <div
      data-testid={`${testIdPrefix}-section`}
      className={`rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/70 dark:border-sky-200/15 ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
          <div>
            <h4 className="text-xs font-display font-bold text-slate-900 dark:text-white">
              QR Code Logo Branding Style
            </h4>
            {!compact && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Applied across Quotation, Invoice, and Notice QR stamps &amp; high-res exports.
              </p>
            )}
          </div>
        </div>
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-400/25 capitalize">
          {value}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label="QR Code Logo Branding Style"
        className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
      >
        {QR_LOGO_BRANDING_STYLES.map((option) => {
          const selected = value === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-selected={selected ? 'true' : 'false'}
              data-testid={`${testIdPrefix}-option-${option.id}`}
              onClick={() => onChange(option.id)}
              className={`relative rounded-2xl cursor-pointer border ${
                compact
                  ? 'px-2 py-2.5 text-center flex flex-col items-center justify-start gap-1.5'
                  : 'p-3 text-left'
              } ${
                selected
                  ? 'bg-sky-500/14 dark:bg-sky-500/20 border-sky-500 ring-1 ring-sky-500/45 shadow-[0_6px_18px_-8px_rgba(2,132,199,0.45)]'
                  : 'bg-white/75 dark:bg-slate-900/55 border-slate-200/85 dark:border-sky-200/12 hover:border-sky-400/50 hover:bg-white/90 dark:hover:bg-slate-900/75'
              }`}
            >
              {selected && (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-2 w-4 h-4 rounded-full bg-sky-600 text-white flex items-center justify-center shadow-xs"
                >
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
              )}

              {compact ? (
                <>
                  <MiniQrPreview
                    styleId={option.id}
                    logoUrl={logoUrl}
                    accentColor={accentColor}
                    compact
                  />
                  <div className="w-full min-w-0">
                    <span className="block text-[11.5px] font-display font-bold text-slate-900 dark:text-white leading-tight">
                      {option.label}
                    </span>
                    <span className="block text-[10px] font-semibold text-sky-700 dark:text-sky-300 mt-0.5 leading-tight">
                      {option.tagline}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex items-start gap-2.5">
                  <MiniQrPreview
                    styleId={option.id}
                    logoUrl={logoUrl}
                    accentColor={accentColor}
                  />
                  <div className="min-w-0 flex-1 pr-5">
                    <span className="block text-xs font-display font-bold text-slate-900 dark:text-white leading-tight">
                      {option.label}
                    </span>
                    <p className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 mt-0.5">
                      {option.tagline}
                    </p>
                    <p className="text-[10.5px] leading-snug text-slate-600 dark:text-slate-300 mt-1">
                      {option.description}
                    </p>
                  </div>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
