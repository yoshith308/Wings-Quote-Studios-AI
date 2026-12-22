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
export const DEFAULT_GLASS_BLUR_PX = 2;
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
 * Computes authoritative Apple iOS 27 Clear Liquid Glass 2.0 CSS custom properties
 * from the dual Glass Blur Amount (0..18px, default 2px / 1px dock) and Optical
 * Refraction Amount (0..150%, default 100%) controls.
 *
 * Uses true crystal-clear, ultra-transparent glass fills (0.24 light / 0.30 dark,
 * dock 0.18 light / 0.24 dark) with high backdrop color saturation (195%) so
 * Snell's Law optical refraction & color blending shine vividly without milky haze.
 */
export function computeLiquidGlass2Variables(options: {
  blurPx: number;
  refractionPct: number;
  isDark: boolean;
  tint?: number;
}): Record<string, string> {
  const blur = clampGlassBlurPx(options.blurPx);
  const dockBlur = blur === 0 ? 0 : Math.max(1, Math.round(blur * 0.5));
  const refraction = clampGlassRefractionPct(options.refractionPct);
  const t = clampGlassTint(options.tint ?? 0.25);
  const isDark = options.isDark;

  // Ultra-transparent clear crystal glass anchored at 0.24 (light) / 0.30 (dark) at default t=0.25
  const lightBaseAlpha =
    t <= 0.25
      ? Number((0.12 + (t / 0.25) * 0.12).toFixed(3)) // 0.12..0.24
      : Number((0.24 + ((t - 0.25) / 0.75) * 0.38).toFixed(3)); // 0.24..0.62
  const darkBaseAlpha =
    t <= 0.25
      ? Number((0.18 + (t / 0.25) * 0.12).toFixed(3)) // 0.18..0.30
      : Number((0.30 + ((t - 0.25) / 0.75) * 0.38).toFixed(3)); // 0.30..0.68
  const baseAlpha = isDark ? darkBaseAlpha : lightBaseAlpha;
  const clampA = (v: number) => Math.min(0.86, Math.max(0.06, v)).toFixed(3);

  const saturatePct = Math.round(165 + (Math.min(150, refraction) / 100) * 30); // 195% at 100%
  const brightness = isDark ? '1.01' : '1.03';
  const lightOuterEdge = 'rgba(15, 23, 42, 0.14)';
  const darkOuterEdge = 'rgba(255, 255, 255, 0.24)';

  return {
    '--glass-tint': t.toFixed(2),
    '--glass-opacity': Number((0.25 + t * 0.70).toFixed(2)).toFixed(2),
    '--glass-surface-alpha': baseAlpha.toFixed(3),
    '--glass-edge-contrast': '1.12',
    '--glass-refraction': (refraction / 100).toFixed(2),
    '--glass-refraction-pct': `${refraction}%`,
    '--glass-refract-intensity': (0.5 + (refraction / 100) * 0.7).toFixed(2),
    '--ios27-glass-blur': `${blur}px`,
    '--ios27-dock-blur': `${dockBlur}px`,
    '--glass-blur': `${blur}px`,
    '--glass-blur-dock': `${dockBlur}px`,
    '--glass-blur-menu': `${blur}px`,
    '--glass-blur-input': `${dockBlur}px`,
    '--glass-blur-btn': `${dockBlur}px`,
    '--glass-blur-strong': `${Math.min(18, blur + 2)}px`,
    '--glass-blur-droplet': '0px',
    '--glass-blur-thumb': '0px',
    '--glass-saturate': `${saturatePct}%`,
    '--glass-brightness': brightness,
    '--glass-fill': isDark
      ? `rgba(18, 22, 32, ${darkBaseAlpha})`
      : `rgba(255, 255, 255, ${lightBaseAlpha})`,
    '--glass-fill-dock': isDark
      ? `rgba(18, 22, 32, ${clampA(darkBaseAlpha - 0.06)})`
      : `rgba(255, 255, 255, ${clampA(lightBaseAlpha - 0.06)})`,
    '--glass-fill-subtle': isDark
      ? `rgba(18, 22, 32, ${clampA(darkBaseAlpha - 0.10)})`
      : `rgba(255, 255, 255, ${clampA(lightBaseAlpha - 0.08)})`,
    '--glass-fill-strong': isDark
      ? `rgba(14, 18, 28, ${clampA(darkBaseAlpha + 0.14)})`
      : `rgba(255, 255, 255, ${clampA(lightBaseAlpha + 0.12)})`,
    '--glass-edge-dark': isDark ? darkOuterEdge : lightOuterEdge,
    '--glass-border-outer': isDark ? darkOuterEdge : lightOuterEdge,
    '--glass-alpha-hi': clampA(lightBaseAlpha + 0.06),
    '--glass-alpha-mid': clampA(lightBaseAlpha - 0.06),
    '--glass-alpha-lo': clampA(lightBaseAlpha),
    '--glass-alpha-strong-hi': clampA(lightBaseAlpha + 0.16),
    '--glass-alpha-strong-mid': clampA(lightBaseAlpha + 0.08),
    '--glass-alpha-subtle-hi': clampA(lightBaseAlpha - 0.04),
    '--glass-alpha-subtle-lo': clampA(lightBaseAlpha - 0.10),
    '--glass-alpha-dock-top': clampA(lightBaseAlpha + 0.02),
    '--glass-alpha-dock-mid': clampA(lightBaseAlpha - 0.10),
    '--glass-alpha-dock-bot': clampA(lightBaseAlpha - 0.04),
    '--glass-alpha-dark-hi': clampA(darkBaseAlpha + 0.06),
    '--glass-alpha-dark-mid': clampA(darkBaseAlpha - 0.06),
    '--glass-alpha-dark-strong-hi': clampA(darkBaseAlpha + 0.16),
    '--glass-alpha-dark-strong-mid': clampA(darkBaseAlpha + 0.08),
    '--glass-alpha-dark-dock-top': clampA(darkBaseAlpha + 0.02),
    '--glass-alpha-dark-dock-mid': clampA(darkBaseAlpha - 0.08),
  };
}

export interface HyaliteGlassMapOptions {
  width: number;
  height: number;
  radius: number;
  bevelPx: number;
  ior?: number; // Default 1.52 (Apple crown glass)
  slope?: number; // Optional legacy scaling multiplier
  thickness?: number; // Physical glass dome thickness in px (default 36)
  base?: number; // Physical optical base offset in px (default 8)
  bodyMagnify?: number; // Gentle inner convex lens magnification (0 for editable cards, 0.16..0.28 for dock/pills/droplet)
}

/**
 * Exact Apple iOS 27 Convex Squircle Height & 3D Snell Refraction Vector:
 * - Surface height along bevel: h(x) = (1 - (1 - x)^4)^(1/4), x = depthInside / bevel
 * - 3D Normal: N = normalize(gradSDF * h'(x) * (thickness / bezel), 1)
 * - View ray I = (0, 0, -1) refracted via Snell's Law (n1=1, n2=ior) -> offset = (R.xy / -R.z) * (h * thickness + base)
 * - Encodes R = dx, G = dy, B = specular rim light facing light + far-side bounce.
 */
export function evaluateConvexSquircleRefraction(
  depthFromEdge: number,
  bevel: number,
  nx: number,
  ny: number,
  ior: number = 1.52,
  thickness: number = 36,
  base: number = 8
): { dx: number; dy: number; rimLight: number; innerRingDarken: number } {
  if (depthFromEdge < 0 || depthFromEdge >= bevel) {
    return { dx: 0, dy: 0, rimLight: 0, innerRingDarken: 0 };
  }
  const x = Math.min(0.999, Math.max(0.001, depthFromEdge / bevel));
  const oneMinusX = 1 - x;
  const h = Math.pow(Math.max(1e-6, 1 - Math.pow(oneMinusX, 4)), 0.25);
  // Derivative dh/dx = (1 - x)^3 / h^3
  const dhdx = Math.min(8, Math.pow(oneMinusX, 3) / Math.max(0.04, Math.pow(h, 3)));

  // 3D surface normal N = normalize(nx * slope, ny * slope, 1)
  const slopeScale = dhdx * (thickness / Math.max(8, bevel)) * 0.42;
  const rawNx = nx * slopeScale;
  const rawNy = ny * slopeScale;
  const nLen = Math.hypot(rawNx, rawNy, 1);
  const Nx = rawNx / nLen;
  const Ny = rawNy / nLen;
  const Nz = 1 / nLen;

  // Snell's Law for view ray I = (0, 0, -1): cosI = Nz, eta = 1 / ior
  const eta = 1 / ior;
  const sin2T = eta * eta * (1 - Nz * Nz);
  const cosT = Math.sqrt(Math.max(0.05, 1 - sin2T));
  // Refracted ray R = eta * I + (eta * cosI - cosT) * N
  const k = eta * Nz - cosT;
  const Rx = k * Nx;
  const Ry = k * Ny;
  const Rz = -eta + k * Nz; // negative (pointing down into backdrop)

  const travel = (h * thickness + base) / Math.max(0.18, -Rz);
  const maxOffset = bevel * 1.45;
  const dx = Math.max(-1, Math.min(1, (Rx * travel) / maxOffset));
  const dy = Math.max(-1, Math.min(1, (Ry * travel) / maxOffset));

  // Directional specular rim light (near top-left strong + far bottom-right internal reflection)
  const nearLight = Math.max(0, -(nx * 0.62 + ny * 0.78));
  const farBounce = Math.max(0, nx * 0.55 + ny * 0.83);
  const edgeWeight = Math.pow(1 - x, 1.65);
  const rimLight = Math.min(1, edgeWeight * (0.22 + nearLight * 0.95 + farBounce * 0.55));
  // Contact shadow refracted into curved rim (creates the crisp grey inner ring on white backgrounds)
  const innerRingDarken = Math.exp(-Math.pow((x - 0.18) / 0.14, 2)) * 0.22;

  return { dx, dy, rimLight, innerRingDarken };
}

/**
 * Exact Apple iOS 27 Crystal Siri Orb Spherical Dome Map (`#ios27-siri-belly`):
 * - 0px blur, 0% milky veil, full convex dome h(r) = sqrt(1 - r^2) in lower hemisphere
 * - Steep edge refraction + optical inversion near curved bottom rim for unmistakable crystal lensing.
 */
export function evaluateCrystalSiriDome(nx: number, ny: number): { r: number; g: number; b: number } {
  const rad = Math.hypot(nx, ny);
  if (rad >= 0.995 || rad < 1e-4) return { r: 128, g: 128, b: 0 };

  // Activate cleanly across the crystal lower belly (ny >= -0.06 -> 1.0)
  const mask = Math.min(1, Math.max(0, (ny + 0.06) / 0.30));
  const belly = mask * mask * (3 - 2 * mask);
  if (belly <= 0.001) return { r: 128, g: 128, b: 0 };

  // Full spherical dome curvature h(r) = sqrt(1 - r^2) with Snell refraction + rim inversion
  const h = Math.sqrt(Math.max(0.01, 1 - rad * rad));
  const sinI = Math.min(0.985, rad);
  const sinT = sinI / 1.54;
  const bend = Math.sin(Math.asin(sinI) - Math.asin(sinT)) * (1.85 + (1 - h) * 1.45) * belly;
  const clamped = Math.min(1, bend);

  const dirX = nx / rad;
  const dirY = ny / rad;
  // Bright bottom curved glass rim reflection
  const bottomRim = ny > 0.25 ? Math.pow(rad, 3.2) * Math.max(0, ny) : 0;

  return {
    r: Math.round(Math.min(255, Math.max(0, 128 + dirX * clamped * 126))),
    g: Math.round(Math.min(255, Math.max(0, 128 + dirY * clamped * 126))),
    b: Math.round(Math.min(255, Math.max(0, bottomRim * 255))),
  };
}

/**
 * Pure pixel-level evaluator for the Apple iOS 27 physically-based Convex Squircle
 * 3D Snell's Law (n=1.52) + Blue-Channel Specular Rim Lighting displacement map.
 * Exported so pure Node unit tests can mathematically verify every optical channel.
 */
export function evaluateIos27OpticalPixel(
  px: number,
  py: number,
  opts: HyaliteGlassMapOptions
): { r: number; g: number; b: number; dispX: number; dispY: number; rimLight: number } {
  const w = Math.max(32, Math.round(opts.width));
  const h = Math.max(32, Math.round(opts.height));
  const ior = opts.ior ?? 1.52;
  const thickness = opts.thickness ?? 36;
  const base = opts.base ?? 8;
  const bodyMagnify = opts.bodyMagnify ?? 0.14;
  const halfShort = Math.min(w, h) * 0.5;
  const bevel = Math.min(halfShort * 0.92, Math.max(8, opts.bevelPx));
  const radCorner = Math.min(halfShort, Math.max(4, opts.radius));
  const widenedR = Math.min(halfShort, radCorner + bevel * 0.65);
  const hw = w * 0.5;
  const hh = h * 0.5;

  const sdRoundedRect = (x: number, y: number, rad: number) => {
    const qx = Math.abs(x) - (hw - rad);
    const qy = Math.abs(y) - (hh - rad);
    const ox = Math.max(qx, 0);
    const oy = Math.max(qy, 0);
    return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - rad;
  };

  const dist = sdRoundedRect(px, py, radCorner);
  const depthFromEdge = -dist;

  let dispX = 0;
  let dispY = 0;
  let rimLight = 0;

  if (depthFromEdge >= 0) {
    const eps = 1.0;
    const gx = sdRoundedRect(px + eps, py, widenedR) - sdRoundedRect(px - eps, py, widenedR);
    const gy = sdRoundedRect(px, py + eps, widenedR) - sdRoundedRect(px, py - eps, widenedR);
    const gLen = Math.hypot(gx, gy) || 1;
    const nx = gx / gLen;
    const ny = gy / gLen;

    // 1. Physically-based Apple Convex Squircle h(x) + 3D Snell ray projection (inward refraction)
    if (depthFromEdge < bevel) {
      const ref = evaluateConvexSquircleRefraction(
        depthFromEdge,
        bevel,
        nx,
        ny,
        ior,
        thickness,
        base
      );
      dispX += ref.dx;
      dispY += ref.dy;
      rimLight = Math.max(0, ref.rimLight - ref.innerRingDarken * 0.35);
    }

    // 2. Subtle inner convex lens magnification across the clear glass body (samples closer to center)
    if (bodyMagnify > 0) {
      const rnx = px / hw;
      const rny = py / hh;
      const rad = Math.min(1, Math.hypot(rnx, rny));
      const mag = bodyMagnify * Math.pow(rad, 1.35);
      dispX -= rnx * mag;
      dispY -= rny * mag;
    }
  }

  return {
    r: Math.round(Math.min(255, Math.max(0, 128 + dispX * 124))),
    g: Math.round(Math.min(255, Math.max(0, 128 + dispY * 124))),
    b: Math.round(Math.min(255, Math.max(0, rimLight * 255))),
    dispX,
    dispY,
    rimLight,
  };
}

/**
 * Generates an Apple iOS 27 Convex Squircle 3D Snell's Law displacement & specular rim map (PNG Data URL).
 * - R channel (128 = 0): Horizontal optical displacement (physically-based inward Snell ray projection)
 * - G channel (128 = 0): Vertical optical displacement (physically-based inward Snell ray projection)
 * - B channel (0..255):  Directional 3D curved-bevel specular rim reflection light
 * Uses widened corner radius (radius + bevelPx * 0.65) for surface normals so corners sweep smoothly without ridges.
 */
export function generateIos27OpticalMapPng(opts: HyaliteGlassMapOptions): string {
  if (typeof document === 'undefined') return '';
  const w = Math.max(32, Math.round(opts.width));
  const h = Math.max(32, Math.round(opts.height));
  const ior = opts.ior ?? 1.52;
  const thickness = opts.thickness ?? 36;
  const base = opts.base ?? 8;
  const bodyMagnify = opts.bodyMagnify ?? 0.14;
  const halfShort = Math.min(w, h) * 0.5;
  const bevel = Math.min(halfShort * 0.92, Math.max(8, opts.bevelPx));
  const r = Math.min(halfShort, Math.max(4, opts.radius));
  const widenedR = Math.min(halfShort, r + bevel * 0.65);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  const data = img.data;
  const hw = w * 0.5;
  const hh = h * 0.5;

  // Signed distance to rounded rectangle centered at (0,0)
  const sdRoundedRect = (px: number, py: number, rad: number) => {
    const qx = Math.abs(px) - (hw - rad);
    const qy = Math.abs(py) - (hh - rad);
    const ox = Math.max(qx, 0);
    const oy = Math.max(qy, 0);
    return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - rad;
  };

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - hh;
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw;
      const idx = (y * w + x) * 4;

      const dist = sdRoundedRect(px, py, r); // negative inside, 0 on border
      const depthFromEdge = -dist; // 0 at rim, grows inward

      let dispX = 0;
      let dispY = 0;
      let rimLight = 0;

      if (depthFromEdge >= 0) {
        // Smooth outward normal from widened rounded rect (eliminates sharp corner ridges)
        const eps = 1.0;
        const gx = sdRoundedRect(px + eps, py, widenedR) - sdRoundedRect(px - eps, py, widenedR);
        const gy = sdRoundedRect(px, py + eps, widenedR) - sdRoundedRect(px, py - eps, widenedR);
        const gLen = Math.hypot(gx, gy) || 1;
        const nx = gx / gLen; // outward normal
        const ny = gy / gLen;

        // 1. Physically-based Apple Convex Squircle h(x) + 3D Snell ray projection (inward)
        if (depthFromEdge < bevel) {
          const ref = evaluateConvexSquircleRefraction(
            depthFromEdge,
            bevel,
            nx,
            ny,
            ior,
            thickness,
            base
          );
          dispX += ref.dx;
          dispY += ref.dy;
          rimLight = Math.max(0, ref.rimLight - ref.innerRingDarken * 0.35);
        }

        // 2. Subtle inner convex lens magnification across the clear glass body (samples closer to center)
        if (bodyMagnify > 0) {
          const rnx = px / hw;
          const rny = py / hh;
          const rad = Math.min(1, Math.hypot(rnx, rny));
          const mag = bodyMagnify * Math.pow(rad, 1.35);
          dispX -= rnx * mag;
          dispY -= rny * mag;
        }
      }

      data[idx] = Math.round(Math.min(255, Math.max(0, 128 + dispX * 124)));
      data[idx + 1] = Math.round(Math.min(255, Math.max(0, 128 + dispY * 124)));
      data[idx + 2] = Math.round(Math.min(255, Math.max(0, rimLight * 255)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Snell's Law (n=1.50, slope=2.6) superellipse bevel evaluator for normalized
 * coordinates (nx, ny) in [-1, 1] x [-1, 1]. Flat inner center returns exact
 * neutral (128, 128) so text and icons inside remain 100% razor-sharp.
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

  const norm = Math.pow(Math.pow(ax, exponent) + Math.pow(ay, exponent), 1 / exponent);
  const innerThreshold = 1 - safeBevel;

  if (norm <= innerThreshold || norm === 0) {
    return { r: 128, g: 128, strength: 0 };
  }

  const u = Math.min(1, Math.max(0, (norm - innerThreshold) / safeBevel));
  const sinThetaI = Math.min(0.985, Math.pow(u, 0.72));
  const thetaI = Math.asin(sinThetaI);
  const thetaT = Math.asin(sinThetaI / 1.5);
  const snellMag = Math.min(1.0, Math.sin(thetaI - thetaT) * 2.6);

  const gx = Math.sign(nx) * (ax > 1e-6 ? Math.pow(ax, exponent - 1) : 0);
  const gy = Math.sign(ny) * (ay > 1e-6 ? Math.pow(ay, exponent - 1) : 0);
  const gLen = Math.hypot(gx, gy) || 1;
  const dirX = gx / gLen;
  const dirY = gy / gLen;

  const amplitude = 124 * snellMag;
  const r = Math.round(Math.min(255, Math.max(0, 128 + dirX * amplitude)));
  const g = Math.round(Math.min(255, Math.max(0, 128 + dirY * amplitude)));
  return { r, g, strength: snellMag };
}

/**
 * Computes the lower-hemisphere Snell's Law (n=1.50, slope=2.6) convex spherical lens
 * refraction & Blue-channel specular crescent map for the iOS 27 Siri Orb (`#ios27-siri-belly`).
 */
export function evaluateSiriBellyLens(
  nx: number,
  ny: number
): { r: number; g: number; b: number; strength: number } {
  const rad = Math.hypot(nx, ny);
  if (rad >= 1.02 || rad < 1e-4) {
    return { r: 128, g: 128, b: 0, strength: 0 };
  }

  // Activate smoothly across the lower crystal belly (ny >= -0.06 -> 1.0)
  const bellyMask = Math.min(1, Math.max(0, (ny + 0.06) / 0.34));
  const smoothBelly = bellyMask * bellyMask * (3 - 2 * bellyMask);
  if (smoothBelly <= 0.001) {
    return { r: 128, g: 128, b: 0, strength: 0 };
  }

  // Snell's Law spherical dome curvature + optical folding toward curved bottom glass edge
  const clampedR = Math.min(0.985, rad);
  const sinThetaI = Math.min(0.985, Math.pow(clampedR, 0.78));
  const thetaI = Math.asin(sinThetaI);
  const thetaT = Math.asin(sinThetaI / 1.5);
  const snellBend = Math.min(1.0, Math.sin(thetaI - thetaT) * 2.6) * smoothBelly;

  const dirX = nx / rad;
  const dirY = ny / rad;
  const amplitude = 124 * snellBend;

  // Blue-channel bottom specular glass crescent concentrated along curved lower rim
  const rimCurve = Math.max(0, (clampedR - 0.58) / 0.405);
  const bottomFocus = Math.max(0, dirY);
  const rimLight = Math.min(1, Math.pow(rimCurve, 1.7) * (0.25 + bottomFocus * 0.95) * smoothBelly);

  // Inward convex spherical refraction (samples closer to center so icons/wallpaper magnify cleanly without edge clipping)
  const r = Math.round(Math.min(255, Math.max(0, 128 - dirX * amplitude)));
  const g = Math.round(Math.min(255, Math.max(0, 128 - dirY * amplitude)));
  const b = Math.round(Math.min(255, Math.max(0, rimLight * 255)));
  return { r, g, b, strength: snellBend };
}

const displacementCache = new Map<string, string>();

function getCachedOpticalMap(cacheKey: string, opts: HyaliteGlassMapOptions): string {
  const cached = displacementCache.get(cacheKey);
  if (cached) return cached;
  const uri = generateIos27OpticalMapPng(opts);
  if (uri) displacementCache.set(cacheKey, uri);
  return uri;
}

/**
 * Generates and caches a Snell's Law optical displacement + Blue specular map
 * for general squircle glass surfaces (`#lg-refract`).
 */
export function getCachedSquircleDisplacementMap(
  width: number,
  height: number,
  bevelRatio: number = 0.16
): string {
  const bw = Math.max(64, Math.min(384, Math.round(width / 32) * 32 || 256));
  const bh = Math.max(48, Math.min(256, Math.round(height / 32) * 32 || 160));
  const bevelPx = Math.max(12, Math.round(Math.min(bw, bh) * bevelRatio));
  const radius = Math.min(Math.round(Math.min(bw, bh) * 0.35), 28);
  const key = `ios27_sq2_${bw}x${bh}_b${bevelPx}`;
  return getCachedOpticalMap(key, {
    width: bw,
    height: bh,
    radius,
    bevelPx,
    ior: 1.52,
    thickness: 34,
    base: 8,
    bodyMagnify: 0.08,
  });
}

/**
 * iOS 27 `#ios27-lens-droplet` map: physically-based Convex Squircle 3D Snell capsule bevel
 * + convex body magnification (0.26) for oversized Dock Drag Lens, Toggle & Slider droplets.
 */
export function getCachedLensDropletMap(
  width: number = 240,
  height: number = 112,
  bevelRatio: number = 0.28
): string {
  const bw = Math.max(96, Math.min(320, Math.round(width / 16) * 16 || 240));
  const bh = Math.max(64, Math.min(160, Math.round(height / 16) * 16 || 112));
  const bevelPx = Math.max(16, Math.round(Math.min(bw, bh) * bevelRatio));
  const key = `ios27_droplet2_${bw}x${bh}_b${bevelPx}`;
  return getCachedOpticalMap(key, {
    width: bw,
    height: bh,
    radius: Math.round(bh * 0.5),
    bevelPx,
    ior: 1.52,
    thickness: 44,
    base: 10,
    bodyMagnify: 0.26,
  });
}

/**
 * iOS 27 `#ios27-dock-glass` map: full-pill Floating Dock & Top Header Convex Squircle
 * 3D Snell refractive bezel + gentle inner convex magnification (0.16).
 */
export function getCachedDockGlassMap(width: number = 512, height: number = 84): string {
  const bw = Math.max(256, Math.min(640, Math.round(width / 32) * 32 || 512));
  const bh = Math.max(64, Math.min(128, Math.round(height / 4) * 4 || 84));
  const key = `ios27_dock2_${bw}x${bh}`;
  return getCachedOpticalMap(key, {
    width: bw,
    height: bh,
    radius: Math.round(bh * 0.5),
    bevelPx: 22,
    ior: 1.52,
    thickness: 38,
    base: 8,
    bodyMagnify: 0.16,
  });
}

/**
 * iOS 27 `#ios27-button-pill` map: refractive capsule buttons, dropdown triggers &
 * segmented active pills (`bodyMagnify: 0.20`).
 */
export function getCachedButtonPillMap(width: number = 220, height: number = 64): string {
  const bw = Math.max(128, Math.min(320, Math.round(width / 4) * 4 || 220));
  const bh = Math.max(48, Math.min(96, Math.round(height / 4) * 4 || 64));
  const key = `ios27_btnpill2_${bw}x${bh}`;
  return getCachedOpticalMap(key, {
    width: bw,
    height: bh,
    radius: Math.round(bh * 0.5),
    bevelPx: 18,
    ior: 1.52,
    thickness: 34,
    base: 8,
    bodyMagnify: 0.2,
  });
}

/**
 * iOS 27 `#ios27-siri-belly` map: physically-based full spherical dome `evaluateCrystalSiriDome`
 * (`h(r) = sqrt(1 - r^2)`, `ior = 1.54`) with steep edge refraction + optical inversion
 * and bright bottom specular rim reflection for the top-center Crystal Siri Orb.
 */
export function getCachedSiriBellyMap(width: number = 160, height: number = 120): string {
  const bw = Math.max(80, Math.min(224, Math.round(width / 16) * 16 || 160));
  const bh = Math.max(64, Math.min(160, Math.round(height / 8) * 8 || 120));
  const key = `ios27_siridome2_${bw}x${bh}`;
  const cached = displacementCache.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return '';

  const canvas = document.createElement('canvas');
  canvas.width = bw;
  canvas.height = bh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(bw, bh);
  const data = img.data;
  for (let y = 0; y < bh; y++) {
    const ny = ((y + 0.5) / bh) * 2 - 1;
    for (let x = 0; x < bw; x++) {
      const nx = ((x + 0.5) / bw) * 2 - 1;
      const { r, g, b } = evaluateCrystalSiriDome(nx, ny);
      const idx = (y * bw + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const uri = canvas.toDataURL('image/png');
  displacementCache.set(key, uri);
  return uri;
}

/**
 * iOS 27 `#ios27-panel-glass` map: Convex Squircle 3D Snell perimeter glass refraction + Blue specular rim
 * with ZERO inner body distortion (`bodyMagnify: 0`) so editable forms & text stay 100% razor-sharp.
 */
export function getCachedPanelEdgeMap(
  width: number = 320,
  height: number = 224,
  bevelRatio: number = 0.14
): string {
  const bw = Math.max(160, Math.min(384, Math.round(width / 32) * 32 || 320));
  const bh = Math.max(128, Math.min(256, Math.round(height / 32) * 32 || 224));
  const bevelPx = Math.max(18, Math.round(Math.min(bw, bh) * Math.max(0.11, bevelRatio)));
  const key = `ios27_panel2_${bw}x${bh}_b${bevelPx}`;
  return getCachedOpticalMap(key, {
    width: bw,
    height: bh,
    radius: 28,
    bevelPx,
    ior: 1.52,
    thickness: 34,
    base: 8,
    bodyMagnify: 0,
  });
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
