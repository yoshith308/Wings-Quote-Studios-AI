export type DensityMode = 'compact' | 'comfortable' | 'spacious';

export interface DensityTokenSet {
  id: DensityMode;
  label: string;
  tagline: string;
  cssVars: {
    '--ws-container-pad': string;
    '--ws-toolbar-pad': string;
    '--ws-card-pad': string;
    '--ws-section-gap': string;
    '--ws-grid-gap': string;
    '--ws-toolbar-mb': string;
    '--ws-control-py': string;
    '--ws-control-px': string;
  };
}

export const DENSITY_MODES: Record<DensityMode, DensityTokenSet> = {
  compact: {
    id: 'compact',
    label: 'Compact',
    tagline: 'Dense enterprise controls & maximum A4 viewport',
    cssVars: {
      '--ws-container-pad': '12px',
      '--ws-toolbar-pad': '10px',
      '--ws-card-pad': '10px',
      '--ws-section-gap': '10px',
      '--ws-grid-gap': '14px',
      '--ws-toolbar-mb': '12px',
      '--ws-control-py': '6px',
      '--ws-control-px': '10px',
    },
  },
  comfortable: {
    id: 'comfortable',
    label: 'Comfortable',
    tagline: 'Balanced Liquid Glass spacing (default)',
    cssVars: {
      '--ws-container-pad': '20px',
      '--ws-toolbar-pad': '14px',
      '--ws-card-pad': '14px',
      '--ws-section-gap': '16px',
      '--ws-grid-gap': '24px',
      '--ws-toolbar-mb': '20px',
      '--ws-control-py': '8px',
      '--ws-control-px': '12px',
    },
  },
  spacious: {
    id: 'spacious',
    label: 'Spacious',
    tagline: 'Generous executive breathing room & padding',
    cssVars: {
      '--ws-container-pad': '28px',
      '--ws-toolbar-pad': '20px',
      '--ws-card-pad': '18px',
      '--ws-section-gap': '24px',
      '--ws-grid-gap': '32px',
      '--ws-toolbar-mb': '28px',
      '--ws-control-py': '11px',
      '--ws-control-px': '16px',
    },
  },
};

export const DENSITY_TRANSITION_SPRING = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 30,
  mass: 0.75,
};

export const DENSITY_MORPH_DURATION_MS = 420;

export function normalizeDensityMode(value: unknown): DensityMode {
  if (value === 'compact' || value === 'comfortable' || value === 'spacious') {
    return value;
  }
  return 'comfortable';
}

export function getDensityCssVariables(mode: DensityMode): DensityTokenSet['cssVars'] & {
  '--ws-density-duration': string;
  '--ws-density-ease': string;
} {
  return {
    ...DENSITY_MODES[normalizeDensityMode(mode)].cssVars,
    '--ws-density-duration': `${DENSITY_MORPH_DURATION_MS}ms`,
    '--ws-density-ease': 'cubic-bezier(0.22, 1, 0.36, 1)',
  };
}
