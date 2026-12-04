import React from 'react';

interface LiquidSkeletonProps {
  variant: 'crm' | 'quotations';
  count?: number;
}

/**
 * Animated Liquid Glass frosted shimmer skeleton loader for Saved Quotations and CRM list views
 * while Firestore collections are hydrating.
 */
export const LiquidSkeleton: React.FC<LiquidSkeletonProps> = ({ variant, count = 3 }) => {
  if (variant === 'crm') {
    return (
      <div
        data-testid="crm-liquid-skeleton"
        aria-label="Loading CRM clients"
        className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
      >
        {Array.from({ length: count }).map((_, idx) => (
          <div key={idx} className="liquid-glass rounded-3xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2 flex-1">
                <div className="liquid-skeleton h-5 w-3/4 rounded-[22px]" />
                <div className="liquid-skeleton h-3.5 w-1/2 rounded-[22px]" />
              </div>
              <div className="liquid-skeleton h-7 w-20 rounded-[22px]" />
            </div>
            <div className="space-y-2 pt-1">
              <div className="liquid-skeleton h-3.5 w-5/6 rounded-[22px]" />
              <div className="liquid-skeleton h-3.5 w-2/3 rounded-[22px]" />
              <div className="liquid-skeleton h-3.5 w-3/4 rounded-[22px]" />
            </div>
            <div className="pt-3 border-t border-white/40 dark:border-white/10 flex items-center justify-between">
              <div className="liquid-skeleton h-8 w-32 rounded-[22px]" />
              <div className="flex gap-1.5">
                <div className="liquid-skeleton h-8 w-8 rounded-[22px]" />
                <div className="liquid-skeleton h-8 w-8 rounded-[22px]" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      data-testid="quotations-liquid-skeleton"
      aria-label="Loading saved quotations"
      className="space-y-3"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="liquid-glass rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3.5 flex-1">
            <div className="liquid-skeleton h-5 w-5 rounded-[22px] shrink-0" />
            <div className="space-y-2 flex-1">
              <div className="flex items-center gap-2.5">
                <div className="liquid-skeleton h-4 w-32 rounded-[22px]" />
                <div className="liquid-skeleton h-5 w-16 rounded-full" />
              </div>
              <div className="liquid-skeleton h-3.5 w-64 max-w-full rounded-[22px]" />
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="space-y-1.5 text-right">
              <div className="liquid-skeleton h-5 w-28 rounded-[22px] ml-auto" />
              <div className="liquid-skeleton h-3 w-20 rounded-[22px] ml-auto" />
            </div>
            <div className="liquid-skeleton h-9 w-24 rounded-[22px]" />
          </div>
        </div>
      ))}
    </div>
  );
};
