import type { DocumentMode } from '../types';

export interface LiquidGlassThemeTokens {
  fill: string;
  blurPx: number;
  saturatePct: number;
  brightness: number;
  borderTop: string;
  borderBottom: string;
  edgeDark: string;
  shadow: string;
}

export const IOS27_RADII = {
  control: '14px',
  card: '28px',
  sheet: '36px',
  capsule: '9999px',
} as const;

export const IOS27_MOTION = {
  spring:
    'linear(0, 0.18 4%, 0.62 11%, 0.95 19%, 1.08 27%, 1.06 34%, 1.0 46%, 0.99 60%, 1)',
  morphDurationMs: 520,
  pressDurationMs: 220,
} as const;

export const IOS27_BASE_TOKENS: Record<'light' | 'dark', LiquidGlassThemeTokens> = {
  light: {
    fill: 'rgba(255,255,255,0.14)',
    blurPx: 18,
    saturatePct: 170,
    brightness: 1.06,
    borderTop: 'rgba(255,255,255,0.75)',
    borderBottom: 'rgba(255,255,255,0.18)',
    edgeDark: 'rgba(0,0,0,0.10)',
    shadow: '0 10px 40px rgba(20,30,60,0.18)',
  },
  dark: {
    fill: 'rgba(30,32,40,0.28)',
    blurPx: 22,
    saturatePct: 160,
    brightness: 0.95,
    borderTop: 'rgba(255,255,255,0.40)',
    borderBottom: 'rgba(255,255,255,0.08)',
    edgeDark: 'rgba(0,0,0,0.35)',
    shadow: '0 12px 44px rgba(0,0,0,0.45)',
  },
};

export function clampGlassTint(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 0.35;
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
}

/**
 * Computes all iOS 27 Liquid Glass CSS variables from a single --glass-tint (0..1)
 * slider value and active theme. Keeps blur strictly within 12–24px (light) /
 * 14–26px (dark) — never heavy frosted bathroom glass (>30px).
 */
export function computeGlassTintVariables(
  tintRaw: number,
  isDark: boolean
): Record<string, string> {
  const t = clampGlassTint(tintRaw);

  // Light mode interpolates from ultra-clear (0.10 fill, 14px blur) to tinted (0.68 fill, 24px blur)
  const lightFillAlpha = Number((0.10 + t * 0.58).toFixed(3));
  const darkFillAlpha = Number((0.20 + t * 0.56).toFixed(3));
  const blurPx = isDark
    ? Math.round(16 + t * 10) // 16px..26px
    : Math.round(14 + t * 10); // 14px..24px
  const saturatePct = isDark
    ? Math.round(175 - t * 25) // 175%..150%
    : Math.round(180 - t * 25); // 180%..155%
  const brightness = isDark
    ? Number((0.98 - t * 0.06).toFixed(2))
    : Number((1.07 - t * 0.04).toFixed(2));
  const lightEdgeDarkAlpha = Number((0.08 + t * 0.14).toFixed(3));
  const darkEdgeDarkAlpha = Number((0.30 + t * 0.22).toFixed(3));

  const clampA = (v: number) => Math.min(0.95, Math.max(0.06, v)).toFixed(3);

  return {
    '--glass-tint': t.toFixed(2),
    '--glass-opacity': Number((0.25 + t * 0.70).toFixed(2)).toFixed(2),
    '--glass-blur': `${blurPx}px`,
    '--glass-blur-dock': `${Math.min(26, blurPx + 2)}px`,
    '--glass-blur-strong': `${Math.min(28, blurPx + 4)}px`,
    '--glass-blur-menu': `${Math.min(28, blurPx + 4)}px`,
    '--glass-saturate': `${saturatePct}%`,
    '--glass-brightness': `${brightness}`,
    '--glass-fill': isDark
      ? `rgba(30, 32, 40, ${darkFillAlpha})`
      : `rgba(255, 255, 255, ${lightFillAlpha})`,
    '--glass-edge-dark': isDark
      ? `rgba(0, 0, 0, ${darkEdgeDarkAlpha})`
      : `rgba(0, 0, 0, ${lightEdgeDarkAlpha})`,
    // Precomputed gradient alphas kept in sync for legacy utility classes
    '--glass-alpha-hi': clampA(0.18 + t * 0.64),
    '--glass-alpha-mid': clampA(0.09 + t * 0.52),
    '--glass-alpha-lo': clampA(0.14 + t * 0.58),
    '--glass-alpha-strong-hi': clampA(0.46 + t * 0.44),
    '--glass-alpha-strong-mid': clampA(0.36 + t * 0.44),
    '--glass-alpha-subtle-hi': clampA(0.14 + t * 0.48),
    '--glass-alpha-subtle-lo': clampA(0.08 + t * 0.38),
    '--glass-alpha-dock-top': clampA(0.18 + t * 0.56),
    '--glass-alpha-dock-mid': clampA(0.10 + t * 0.44),
    '--glass-alpha-dock-bot': clampA(0.16 + t * 0.52),
    '--glass-alpha-dark-hi': clampA(0.24 + t * 0.54),
    '--glass-alpha-dark-mid': clampA(0.18 + t * 0.46),
    '--glass-alpha-dark-strong-hi': clampA(0.52 + t * 0.36),
    '--glass-alpha-dark-strong-mid': clampA(0.42 + t * 0.36),
    '--glass-alpha-dark-dock-top': clampA(0.26 + t * 0.50),
    '--glass-alpha-dark-dock-mid': clampA(0.20 + t * 0.42),
  };
}

/**
 * Computes superellipse (squircle) signed distance & outward normal at normalized
 * coordinates (nx, ny) in [-1, 1] x [-1, 1]. Exponent n=4.6 matches Apple's continuous
 * curvature squircle profile.
 */
export function evaluateSquircleBevel(
  nx: number,
  ny: number,
  bevelRatio: number = 0.18,
  exponent: number = 4.6
): { r: number; g: number; strength: number } {
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const safeBevel = Math.min(0.35, Math.max(0.08, bevelRatio));

  // Superellipse norm: (|x|^n + |y|^n)^(1/n), equals 1 on the squircle perimeter
  const norm = Math.pow(Math.pow(ax, exponent) + Math.pow(ay, exponent), 1 / exponent);
  const innerThreshold = 1 - safeBevel;

  if (norm <= innerThreshold || norm === 0) {
    return { r: 128, g: 128, strength: 0 };
  }

  // Smooth cubic bevel rise from innerThreshold -> 1.0
  const t = Math.min(1, Math.max(0, (norm - innerThreshold) / safeBevel));
  const smoothStrength = t * t * (3 - 2 * t);

  // Analytical gradient of the squircle SDF for accurate edge normal refraction
  const gx =
    Math.sign(nx) * (ax > 1e-6 ? Math.pow(ax, exponent - 1) : 0);
  const gy =
    Math.sign(ny) * (ay > 1e-6 ? Math.pow(ay, exponent - 1) : 0);
  const gLen = Math.hypot(gx, gy) || 1;
  const dirX = gx / gLen;
  const dirY = gy / gLen;

  // Push R and G channels away from neutral grey (128) along the edge normal
  const amplitude = 118 * smoothStrength;
  const r = Math.round(Math.min(255, Math.max(0, 128 + dirX * amplitude)));
  const g = Math.round(Math.min(255, Math.max(0, 128 + dirY * amplitude)));
  return { r, g, strength: smoothStrength };
}

const displacementCache = new Map<string, string>();

/**
 * Generates and caches a canvas-backed PNG data URI squircle bevel displacement
 * map for SVG <feDisplacementMap id="lg-refract">.
 */
export function getCachedSquircleDisplacementMap(
  width: number,
  height: number,
  bevelRatio: number = 0.16
): string {
  // Bucket dimensions to nearest 32px to avoid regenerating every pixel resize
  const bw = Math.max(64, Math.min(384, Math.round(width / 32) * 32 || 192));
  const bh = Math.max(48, Math.min(256, Math.round(height / 32) * 32 || 96));
  const key = `${bw}x${bh}_${Math.round(bevelRatio * 100)}`;

  const cached = displacementCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    return '';
  }

  const canvas = document.createElement('canvas');
  canvas.width = bw;
  canvas.height = bh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const imgData = ctx.createImageData(bw, bh);
  const data = imgData.data;

  for (let y = 0; y < bh; y++) {
    const ny = ((y + 0.5) / bh) * 2 - 1;
    for (let x = 0; x < bw; x++) {
      const nx = ((x + 0.5) / bw) * 2 - 1;
      const { r, g } = evaluateSquircleBevel(nx, ny, bevelRatio);
      const idx = (y * bw + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const uri = canvas.toDataURL('image/png');
  displacementCache.set(key, uri);
  return uri;
}

/**
 * Long-term workspace preference snapshot persisted per isolated workspace mode
 * (Quotation / Invoice / Notice) so presets and custom text edits survive reloads.
 */
export interface WorkspaceLongTermConfig {
  presetId?: string;
  title?: string;
  documentTitle?: string;
  paymentTerms?: string;
  footerDisclaimer?: string;
  notes?: string;
  presetOverrides?: Record<string, unknown>;
  updatedAt?: string;
}

export type LongTermWorkspaceConfigMap = Partial<
  Record<DocumentMode, WorkspaceLongTermConfig>
>;

export const LONG_TERM_WORKSPACE_CONFIG_KEY = 'wings_long_term_workspace_config_v1';

export function loadLongTermWorkspaceConfig(): LongTermWorkspaceConfigMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LONG_TERM_WORKSPACE_CONFIG_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as LongTermWorkspaceConfigMap) : {};
  } catch {
    return {};
  }
}

export function saveLongTermWorkspaceConfig(
  mode: DocumentMode,
  patch: WorkspaceLongTermConfig
): LongTermWorkspaceConfigMap {
  const existing = loadLongTermWorkspaceConfig();
  const next: LongTermWorkspaceConfigMap = {
    ...existing,
    [mode]: {
      ...(existing[mode] || {}),
      ...patch,
      updatedAt: new Date().toISOString(),
    },
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LONG_TERM_WORKSPACE_CONFIG_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
  }
  return next;
}
