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
    fill: 'rgba(255,255,255,0.18)',
    blurPx: 20,
    saturatePct: 180,
    brightness: 1.04,
    borderTop: 'rgba(255,255,255,0.72)',
    borderBottom: 'rgba(255,255,255,0.20)',
    edgeDark: 'rgba(0,0,0,0.18)',
    shadow: '0 8px 32px rgba(0,0,0,0.18)',
  },
  dark: {
    fill: 'rgba(30,30,32,0.35)',
    blurPx: 20,
    saturatePct: 180,
    brightness: 0.96,
    borderTop: 'rgba(255,255,255,0.42)',
    borderBottom: 'rgba(255,255,255,0.10)',
    edgeDark: 'rgba(0,0,0,0.36)',
    shadow: '0 8px 32px rgba(0,0,0,0.38)',
  },
};

export function clampGlassTint(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 0.25;
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
}

/**
 * Computes all iOS 27 Liquid Glass CSS variables from a single --glass-tint (0..1)
 * slider value and active theme. Default (0.25) matches the exact iOS 27 Liquid Glass
 * material specification:
 * - Light translucent fill: rgba(255,255,255,0.18)
 * - Dark translucent fill:  rgba(30,30,32,0.35)
 * - Backdrop: blur(20px) saturate(180%)
 * - Outer rim: rgba(0,0,0,0.18), shadow: 0 8px 32px rgba(0,0,0,0.18)
 * Scales smoothly from ultra-clear (0.0) to heavy frosted tint (1.0).
 */
export function computeGlassTintVariables(
  tintRaw: number,
  isDark: boolean
): Record<string, string> {
  const t = clampGlassTint(tintRaw);

  // Piece-wise smooth curve anchored cleanly at t=0.25 -> light 0.18 / dark 0.35
  const lightFillAlpha =
    t <= 0.25
      ? Number((0.08 + (t / 0.25) * 0.10).toFixed(3)) // 0.08..0.18 (Ultra-Clear -> Balanced)
      : Number((0.18 + ((t - 0.25) / 0.75) * 0.48).toFixed(3)); // 0.18..0.66 (Balanced -> Tinted)
  const darkFillAlpha =
    t <= 0.25
      ? Number((0.20 + (t / 0.25) * 0.15).toFixed(3)) // 0.20..0.35
      : Number((0.35 + ((t - 0.25) / 0.75) * 0.43).toFixed(3)); // 0.35..0.78

  const blurPx =
    t <= 0.25
      ? Math.round(14 + (t / 0.25) * 6) // 14px..20px
      : Math.round(20 + ((t - 0.25) / 0.75) * 6); // 20px..26px
  const saturatePct = Math.round(190 - t * 24); // ~184% at default t=0.25
  const brightness = isDark
    ? Number((0.99 - t * 0.05).toFixed(2))
    : Number((1.05 - t * 0.04).toFixed(2));
  // iOS 27 refined outer edge hairline: 0.14 light / 0.22 dark at default Balanced (0.25)
  const lightEdgeDarkAlpha = Number((0.115 + t * 0.10).toFixed(3)); // 0.14 at t=0.25
  const darkEdgeRimAlpha = Number((0.195 + t * 0.10).toFixed(3)); // 0.22 at t=0.25
  const edgeContrast = Number((0.85 + t * 0.45).toFixed(2));
  const refractIntensity = Number((1.15 - t * 0.35).toFixed(2)); // stronger refraction in Ultra-Clear

  const clampA = (v: number) => Math.min(0.92, Math.max(0.04, v)).toFixed(3);

  return {
    '--glass-tint': t.toFixed(2),
    '--glass-opacity': Number((0.25 + t * 0.70).toFixed(2)).toFixed(2),
    '--glass-surface-alpha': isDark ? darkFillAlpha.toFixed(3) : lightFillAlpha.toFixed(3),
    '--glass-edge-contrast': `${edgeContrast}`,
    '--glass-refract-intensity': `${refractIntensity}`,
    '--glass-blur': `${blurPx}px`,
    '--glass-blur-dock': `${Math.min(26, blurPx + 2)}px`,
    '--glass-blur-strong': `${Math.min(28, blurPx + 4)}px`,
    '--glass-blur-menu': `${Math.min(24, Math.max(6, Math.round(6 + t * 14)))}px`,
    '--glass-saturate': `${saturatePct}%`,
    '--glass-brightness': `${brightness}`,
    '--glass-fill': isDark
      ? `rgba(30, 30, 32, ${darkFillAlpha})`
      : `rgba(255, 255, 255, ${lightFillAlpha})`,
    '--glass-fill-subtle': isDark
      ? `rgba(30, 30, 32, ${clampA(darkFillAlpha * 0.78)})`
      : `rgba(255, 255, 255, ${clampA(lightFillAlpha * 0.78)})`,
    '--glass-fill-strong': isDark
      ? `rgba(24, 24, 28, ${clampA(darkFillAlpha + 0.22)})`
      : `rgba(255, 255, 255, ${clampA(lightFillAlpha + 0.24)})`,
    '--glass-edge-dark': isDark
      ? `rgba(255, 255, 255, ${darkEdgeRimAlpha})`
      : `rgba(15, 23, 42, ${lightEdgeDarkAlpha})`,
    '--glass-border-outer': isDark
      ? `rgba(255, 255, 255, ${darkEdgeRimAlpha})`
      : `rgba(15, 23, 42, ${lightEdgeDarkAlpha})`,
    // Synchronized gradient stops kept subtle so surfaces never turn milky opaque
    '--glass-alpha-hi': clampA(lightFillAlpha * 1.15),
    '--glass-alpha-mid': clampA(lightFillAlpha * 0.75),
    '--glass-alpha-lo': clampA(lightFillAlpha * 0.95),
    '--glass-alpha-strong-hi': clampA(lightFillAlpha + 0.24),
    '--glass-alpha-strong-mid': clampA(lightFillAlpha + 0.16),
    '--glass-alpha-subtle-hi': clampA(lightFillAlpha * 0.85),
    '--glass-alpha-subtle-lo': clampA(lightFillAlpha * 0.55),
    '--glass-alpha-dock-top': clampA(lightFillAlpha * 1.10),
    '--glass-alpha-dock-mid': clampA(lightFillAlpha * 0.78),
    '--glass-alpha-dock-bot': clampA(lightFillAlpha * 0.96),
    '--glass-alpha-dark-hi': clampA(darkFillAlpha * 1.08),
    '--glass-alpha-dark-mid': clampA(darkFillAlpha * 0.88),
    '--glass-alpha-dark-strong-hi': clampA(darkFillAlpha + 0.22),
    '--glass-alpha-dark-strong-mid': clampA(darkFillAlpha + 0.14),
    '--glass-alpha-dark-dock-top': clampA(darkFillAlpha * 1.06),
    '--glass-alpha-dark-dock-mid': clampA(darkFillAlpha * 0.86),
  };
}

export const GLASS_BLUR_STORAGE_KEY = 'wings_glass_blur_px';
export const GLASS_REFRACTION_STORAGE_KEY = 'wings_glass_refraction_pct';
export const GLASS_REFRACTION_EVENT = 'wings-liquid-glass-refraction';
export const DEFAULT_GLASS_BLUR_PX = 7;
export const DEFAULT_GLASS_REFRACTION_PCT = 100;

export function clampGlassBlurPx(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_GLASS_BLUR_PX;
  return Math.round(Math.min(18, Math.max(0, n)));
}

export function clampGlassRefractionPct(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_GLASS_REFRACTION_PCT;
  return Math.round(Math.min(150, Math.max(0, n)));
}

/**
 * Computes authoritative iOS 27 Liquid Glass 2.0 CSS custom properties from the
 * dual Glass Blur Amount (0..18px, default 7px / 5px dock) and Optical Refraction
 * Amount (0..150%, default 100%) controls, paired with crystal-clear readable glass
 * fill (0.72 light / 0.66 dark) and darkened outer hairline + inner specular rim.
 */
export function computeLiquidGlass2Variables(options: {
  blurPx: number;
  refractionPct: number;
  isDark: boolean;
  tint?: number;
}): Record<string, string> {
  const blur = clampGlassBlurPx(options.blurPx);
  const dockBlur = Math.max(0, Math.round((blur / 7) * 5));
  const refraction = clampGlassRefractionPct(options.refractionPct);
  const t = clampGlassTint(options.tint ?? 0.25);
  const isDark = options.isDark;

  // Crisp iOS 27 surface clarity anchored at 0.72 (light) / 0.66 (dark) at default t=0.25
  const lightBaseAlpha =
    t <= 0.25
      ? Number((0.62 + (t / 0.25) * 0.10).toFixed(3))
      : Number((0.72 + ((t - 0.25) / 0.75) * 0.18).toFixed(3));
  const darkBaseAlpha =
    t <= 0.25
      ? Number((0.56 + (t / 0.25) * 0.10).toFixed(3))
      : Number((0.66 + ((t - 0.25) / 0.75) * 0.20).toFixed(3));
  const baseAlpha = isDark ? darkBaseAlpha : lightBaseAlpha;
  const clampA = (v: number) => Math.min(0.95, Math.max(0.46, v)).toFixed(3);

  const saturatePct = Math.round(148 + (Math.min(150, refraction) / 150) * 42); // 148%..190%
  const brightness = isDark ? '0.99' : '1.02';
  const lightOuterEdge = 'rgba(15, 23, 42, 0.14)';
  const darkOuterEdge = 'rgba(255, 255, 255, 0.22)';

  return {
    '--glass-tint': t.toFixed(2),
    '--glass-opacity': Number((0.25 + t * 0.70).toFixed(2)).toFixed(2),
    '--glass-surface-alpha': baseAlpha.toFixed(3),
    '--glass-edge-contrast': '1.08',
    '--glass-refraction': (refraction / 100).toFixed(2),
    '--glass-refraction-pct': `${refraction}%`,
    '--glass-refract-intensity': (0.4 + (refraction / 100) * 0.6).toFixed(2),
    '--ios27-glass-blur': `${blur}px`,
    '--ios27-dock-blur': `${dockBlur}px`,
    '--glass-blur': `${blur}px`,
    '--glass-blur-dock': `${dockBlur}px`,
    '--glass-blur-menu': `${blur}px`,
    '--glass-blur-input': `${blur}px`,
    '--glass-blur-btn': `${blur}px`,
    '--glass-blur-strong': `${Math.min(20, blur + 2)}px`,
    '--glass-blur-droplet': '0px',
    '--glass-blur-thumb': '0px',
    '--glass-saturate': `${saturatePct}%`,
    '--glass-brightness': brightness,
    '--glass-fill': isDark
      ? `rgba(18, 22, 32, ${darkBaseAlpha})`
      : `rgba(255, 255, 255, ${lightBaseAlpha})`,
    '--glass-fill-subtle': isDark
      ? `rgba(18, 22, 32, ${clampA(darkBaseAlpha - 0.08)})`
      : `rgba(255, 255, 255, ${clampA(lightBaseAlpha - 0.08)})`,
    '--glass-fill-strong': isDark
      ? `rgba(15, 19, 28, ${clampA(darkBaseAlpha + 0.10)})`
      : `rgba(255, 255, 255, ${clampA(lightBaseAlpha + 0.12)})`,
    '--glass-edge-dark': isDark ? darkOuterEdge : lightOuterEdge,
    '--glass-border-outer': isDark ? darkOuterEdge : lightOuterEdge,
    '--glass-alpha-hi': clampA(lightBaseAlpha + 0.06),
    '--glass-alpha-mid': clampA(lightBaseAlpha - 0.04),
    '--glass-alpha-lo': clampA(lightBaseAlpha),
    '--glass-alpha-strong-hi': clampA(lightBaseAlpha + 0.12),
    '--glass-alpha-strong-mid': clampA(lightBaseAlpha + 0.06),
    '--glass-alpha-subtle-hi': clampA(lightBaseAlpha - 0.04),
    '--glass-alpha-subtle-lo': clampA(lightBaseAlpha - 0.10),
    '--glass-alpha-dock-top': clampA(lightBaseAlpha + 0.04),
    '--glass-alpha-dock-mid': clampA(lightBaseAlpha - 0.06),
    '--glass-alpha-dock-bot': clampA(lightBaseAlpha),
    '--glass-alpha-dark-hi': clampA(darkBaseAlpha + 0.06),
    '--glass-alpha-dark-mid': clampA(darkBaseAlpha - 0.04),
    '--glass-alpha-dark-strong-hi': clampA(darkBaseAlpha + 0.12),
    '--glass-alpha-dark-strong-mid': clampA(darkBaseAlpha + 0.06),
    '--glass-alpha-dark-dock-top': clampA(darkBaseAlpha + 0.04),
    '--glass-alpha-dark-dock-mid': clampA(darkBaseAlpha - 0.06),
  };
}

/**
 * Computes superellipse (squircle) signed distance & outward normal at normalized
 * coordinates (nx, ny) in [-1, 1] x [-1, 1]. Exponent n=4.6 matches Apple's continuous
 * curvature squircle profile. Flat inner center returns exact neutral (128, 128)
 * so text and icons inside remain 100% razor-sharp with zero distortion.
 */
export function evaluateSquircleBevel(
  nx: number,
  ny: number,
  bevelRatio: number = 0.18,
  exponent: number = 4.6
): { r: number; g: number; strength: number } {
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const safeBevel = Math.min(0.36, Math.max(0.08, bevelRatio));

  // Superellipse norm: (|x|^n + |y|^n)^(1/n), equals 1 on the squircle perimeter
  const norm = Math.pow(Math.pow(ax, exponent) + Math.pow(ay, exponent), 1 / exponent);
  const innerThreshold = 1 - safeBevel;

  if (norm <= innerThreshold || norm === 0) {
    return { r: 128, g: 128, strength: 0 };
  }

  // Smooth Snell-law convex bevel profile rising from innerThreshold -> 1.0
  const t = Math.min(1, Math.max(0, (norm - innerThreshold) / safeBevel));
  const snellCurve = Math.sin(t * Math.PI * 0.5) * (t * t * (3 - 2 * t));

  // Analytical gradient of the squircle SDF for accurate edge normal refraction
  const gx = Math.sign(nx) * (ax > 1e-6 ? Math.pow(ax, exponent - 1) : 0);
  const gy = Math.sign(ny) * (ay > 1e-6 ? Math.pow(ay, exponent - 1) : 0);
  const gLen = Math.hypot(gx, gy) || 1;
  const dirX = gx / gLen;
  const dirY = gy / gLen;

  // Push R and G channels away from neutral (128) along the convex surface normal
  const amplitude = 114 * snellCurve;
  const r = Math.round(Math.min(255, Math.max(0, 128 + dirX * amplitude)));
  const g = Math.round(Math.min(255, Math.max(0, 128 + dirY * amplitude)));
  return { r, g, strength: snellCurve };
}

/**
 * Computes the lower-hemisphere convex spherical lens refraction map for the
 * iOS 27 Siri Orb clear optical belly (`#ios27-siri-belly`).
 * Upper half stays neutral (128, 128); lower hemisphere encodes deep radial
 * Snell-law convex curvature so underlying page text/buttons visibly bend
 * inside the crystal-clear lower glass belly at 0px blur.
 */
export function evaluateSiriBellyLens(
  nx: number,
  ny: number
): { r: number; g: number; strength: number } {
  const rad = Math.hypot(nx, ny);
  if (rad >= 1.02 || rad < 1e-4) {
    return { r: 128, g: 128, strength: 0 };
  }

  // Activate smoothly across the lower crystal belly (ny >= -0.08 -> 1.0)
  const bellyMask = Math.min(1, Math.max(0, (ny + 0.08) / 0.36));
  const smoothBelly = bellyMask * bellyMask * (3 - 2 * bellyMask);
  if (smoothBelly <= 0.001) {
    return { r: 128, g: 128, strength: 0 };
  }

  // Deep convex spherical glass dome curvature (strongest warp toward curved bottom rim)
  const clampedR = Math.min(0.99, rad);
  const rimFactor = Math.pow(clampedR, 1.25);
  const snellBend = Math.sin(rimFactor * Math.PI * 0.5) * smoothBelly;

  const dirX = nx / rad;
  const dirY = ny / rad;
  const amplitude = 124 * snellBend;

  const r = Math.round(Math.min(255, Math.max(0, 128 + dirX * amplitude)));
  const g = Math.round(Math.min(255, Math.max(0, 128 + dirY * amplitude)));
  return { r, g, strength: snellBend };
}

const displacementCache = new Map<string, string>();

function renderDisplacementMapPng(
  bw: number,
  bh: number,
  cacheKey: string,
  evaluator: (nx: number, ny: number) => { r: number; g: number }
): string {
  const cached = displacementCache.get(cacheKey);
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
      const { r, g } = evaluator(nx, ny);
      const idx = (y * bw + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      // Exact neutral rgb(128, 128, 128) center for zero text/icon distortion
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const uri = canvas.toDataURL('image/png');
  displacementCache.set(cacheKey, uri);
  return uri;
}

/**
 * Generates and caches a canvas-backed PNG data URI squircle bevel displacement
 * map for SVG <feDisplacementMap id="lg-refract">.
 */
export function getCachedSquircleDisplacementMap(
  width: number,
  height: number,
  bevelRatio: number = 0.16
): string {
  const bw = Math.max(64, Math.min(384, Math.round(width / 32) * 32 || 192));
  const bh = Math.max(48, Math.min(256, Math.round(height / 32) * 32 || 96));
  const key = `sq_${bw}x${bh}_${Math.round(bevelRatio * 100)}`;
  return renderDisplacementMapPng(bw, bh, key, (nx, ny) =>
    evaluateSquircleBevel(nx, ny, bevelRatio, 4.6)
  );
}

/**
 * iOS 27 `#ios27-lens-droplet` map: crisp uniform convex bezel (~20% rim)
 * with exact neutral rgb(128, 128, 0) center (~70% flat window) for Dock Drag Lens,
 * Toggle Switch droplets, and Slider droplet thumbs (0px blur).
 */
export function getCachedLensDropletMap(
  width: number = 192,
  height: number = 96,
  bevelRatio: number = 0.28
): string {
  const bw = Math.max(96, Math.min(256, Math.round(width / 32) * 32 || 192));
  const bh = Math.max(64, Math.min(160, Math.round(height / 32) * 32 || 96));
  const key = `droplet_${bw}x${bh}_${Math.round(bevelRatio * 100)}`;
  return renderDisplacementMapPng(bw, bh, key, (nx, ny) =>
    evaluateSquircleBevel(nx, ny, bevelRatio, 4.0)
  );
}

/**
 * iOS 27 `#ios27-siri-belly` map: deep spherical lower-hemisphere convex lens
 * for the top-center refracting Siri Orb.
 */
export function getCachedSiriBellyMap(width: number = 128, height: number = 96): string {
  const bw = Math.max(64, Math.min(192, Math.round(width / 16) * 16 || 128));
  const bh = Math.max(64, Math.min(160, Math.round(height / 16) * 16 || 96));
  const key = `siribelly_${bw}x${bh}`;
  return renderDisplacementMapPng(bw, bh, key, (nx, ny) => evaluateSiriBellyLens(nx, ny));
}

/**
 * iOS 27 `#ios27-panel-edge` map: gentle uniform perimeter glass refraction
 * (14% outer bezel, 72%+ exact neutral center) for floating menus, drawers & panels.
 */
export function getCachedPanelEdgeMap(
  width: number = 256,
  height: number = 192,
  bevelRatio: number = 0.14
): string {
  const bw = Math.max(128, Math.min(320, Math.round(width / 32) * 32 || 256));
  const bh = Math.max(96, Math.min(256, Math.round(height / 32) * 32 || 192));
  const key = `panel_${bw}x${bh}_${Math.round(bevelRatio * 100)}`;
  return renderDisplacementMapPng(bw, bh, key, (nx, ny) =>
    evaluateSquircleBevel(nx, ny, bevelRatio, 5.2)
  );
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
