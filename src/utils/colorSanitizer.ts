/**
 * Pure CSS Color 4 -> sRGB sanitizer for html2canvas v1.4.1 compatibility.
 *
 * Tailwind CSS v4 emits modern color functions such as `oklab(...)`, `oklch(...)`,
 * `lab(...)`, `lch(...)`, and `color-mix(in oklab, ...)` in generated stylesheets.
 * html2canvas v1.4.1 throws `Attempting to parse an unsupported color function "oklab"`
 * whenever it encounters these functions anywhere in the cloned document's CSSOM or
 * inline styles. This module accurately converts OKLab/OKLCH/Lab/LCH and `color-mix()`
 * expressions into standard `rgb()` / `rgba()` sRGB values.
 */

export interface RgbaColor {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
  a: number; // 0..1
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

function linearToSrgbChannel(c: number): number {
  const clamped = clamp01(c);
  const srgb =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(clamp01(srgb) * 255);
}

/**
 * Converts OKLab (L in 0..1, a, b) to sRGB RgbaColor using Björn Ottosson's exact matrix.
 */
export function oklabToSrgb(L: number, a: number, b: number, alpha = 1): RgbaColor {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return {
    r: linearToSrgbChannel(rLin),
    g: linearToSrgbChannel(gLin),
    b: linearToSrgbChannel(bLin),
    a: clamp01(alpha),
  };
}

/**
 * Converts OKLCH (L in 0..1, C >= 0, H in degrees) to sRGB RgbaColor.
 */
export function oklchToSrgb(L: number, C: number, hDeg: number, alpha = 1): RgbaColor {
  const hRad = (hDeg * Math.PI) / 180;
  return oklabToSrgb(L, C * Math.cos(hRad), C * Math.sin(hRad), alpha);
}

/**
 * Converts CIE Lab (D50, L in 0..100) to sRGB RgbaColor.
 */
export function labToSrgb(L: number, a: number, b: number, alpha = 1): RgbaColor {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const k = 24389 / 27;
  const e = 216 / 24389;
  const xr = fx * fx * fx > e ? fx * fx * fx : (116 * fx - 16) / k;
  const yr = L > k * e ? Math.pow((L + 16) / 116, 3) : L / k;
  const zr = fz * fz * fz > e ? fz * fz * fz : (116 * fz - 16) / k;

  // D50 white point -> XYZ
  const X50 = xr * 0.96422;
  const Y50 = yr * 1.0;
  const Z50 = zr * 0.82521;

  // Bradford chromatic adaptation D50 -> D65
  const X65 = 0.9555766 * X50 - 0.0230393 * Y50 + 0.0631636 * Z50;
  const Y65 = -0.0282895 * X50 + 1.0099416 * Y50 + 0.0210077 * Z50;
  const Z65 = 0.0122982 * X50 - 0.020483 * Y50 + 1.3299098 * Z50;

  // XYZ D65 -> linear sRGB
  const rLin = 3.2404542 * X65 - 1.5371385 * Y65 - 0.4985314 * Z65;
  const gLin = -0.969266 * X65 + 1.8760108 * Y65 + 0.041556 * Z65;
  const bLin = 0.0556434 * X65 - 0.2040259 * Y65 + 1.0572252 * Z65;

  return {
    r: linearToSrgbChannel(rLin),
    g: linearToSrgbChannel(gLin),
    b: linearToSrgbChannel(bLin),
    a: clamp01(alpha),
  };
}

export function lchToSrgb(L: number, C: number, hDeg: number, alpha = 1): RgbaColor {
  const hRad = (hDeg * Math.PI) / 180;
  return labToSrgb(L, C * Math.cos(hRad), C * Math.sin(hRad), alpha);
}

export function formatRgba(c: RgbaColor): string {
  const a = Math.round(clamp01(c.a) * 1000) / 1000;
  if (a >= 0.999) {
    return `rgb(${c.r}, ${c.g}, ${c.b})`;
  }
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
}

function parseNumericToken(token: string, pctBase = 1): number {
  const t = token.trim().toLowerCase();
  if (!t || t === 'none') return 0;
  if (t.endsWith('%')) {
    return (parseFloat(t.slice(0, -1)) / 100) * pctBase;
  }
  if (t.endsWith('deg')) return parseFloat(t.slice(0, -3));
  if (t.endsWith('rad')) return (parseFloat(t.slice(0, -3)) * 180) / Math.PI;
  if (t.endsWith('turn')) return parseFloat(t.slice(0, -4)) * 360;
  if (t.endsWith('grad')) return parseFloat(t.slice(0, -4)) * 0.9;
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : 0;
}

function parseAlphaToken(raw: string | undefined): number {
  if (!raw) return 1;
  const t = raw.trim().toLowerCase();
  if (!t || t === 'none') return 1;
  if (t.endsWith('%')) return clamp01(parseFloat(t.slice(0, -1)) / 100);
  const v = parseFloat(t);
  return Number.isFinite(v) ? clamp01(v) : 1;
}

function splitSlashAlpha(args: string): [string, string | undefined] {
  const slashIdx = args.indexOf('/');
  if (slashIdx === -1) return [args.trim(), undefined];
  return [args.slice(0, slashIdx).trim(), args.slice(slashIdx + 1).trim()];
}

function parseBasicSrgbColor(raw: string): RgbaColor | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (s === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  if (s === 'currentcolor') return { r: 15, g: 23, b: 42, a: 1 };

  // Hex #rgb, #rgba, #rrggbb, #rrggbbaa
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
    }
    return null;
  }

  // rgb(...) / rgba(...)
  const rgbMatch = s.match(/^rgba?\(([^)]+)\)$/);
  if (rgbMatch) {
    const [body, slashA] = splitSlashAlpha(rgbMatch[1]);
    const parts = body.split(/[\s,]+/).filter(Boolean);
    if (parts.length >= 3) {
      const r = Math.round(parseNumericToken(parts[0], 255));
      const g = Math.round(parseNumericToken(parts[1], 255));
      const b = Math.round(parseNumericToken(parts[2], 255));
      const a = slashA !== undefined ? parseAlphaToken(slashA) : parts[3] ? parseAlphaToken(parts[3]) : 1;
      return {
        r: Math.min(255, Math.max(0, r)),
        g: Math.min(255, Math.max(0, g)),
        b: Math.min(255, Math.max(0, b)),
        a,
      };
    }
  }

  return null;
}

/**
 * Finds the index of the closing parenthesis matching `openIdx`.
 */
function findMatchingParen(str: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Splits a string by top-level commas (ignoring commas inside nested parentheses).
 */
function splitTopLevelCommas(str: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      result.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  result.push(str.slice(start).trim());
  return result;
}

function convertColorFunctionCall(fnName: string, rawArgs: string): string {
  const lower = fnName.toLowerCase();
  const [body, alphaRaw] = splitSlashAlpha(rawArgs);

  // If arguments contain unresolved CSS variables or calc(), provide a safe neutral fallback
  if (/var\(|calc\(/i.test(rawArgs)) {
    if (lower === 'color-mix') {
      return 'rgba(15, 23, 42, 0.14)';
    }
    const a = parseAlphaToken(alphaRaw);
    return a < 0.999 ? `rgba(15, 23, 42, ${Math.round(a * 1000) / 1000})` : 'rgb(15, 23, 42)';
  }

  const parts = body.split(/\s+/).filter(Boolean);
  const alpha = parseAlphaToken(alphaRaw);

  if (lower === 'oklab' && parts.length >= 3) {
    const L = parseNumericToken(parts[0], 1);
    const a = parseNumericToken(parts[1], 0.4);
    const b = parseNumericToken(parts[2], 0.4);
    return formatRgba(oklabToSrgb(L, a, b, alpha));
  }

  if (lower === 'oklch' && parts.length >= 3) {
    const L = parseNumericToken(parts[0], 1);
    const C = parseNumericToken(parts[1], 0.4);
    const H = parseNumericToken(parts[2], 360);
    return formatRgba(oklchToSrgb(L, C, H, alpha));
  }

  if (lower === 'lab' && parts.length >= 3) {
    const L = parseNumericToken(parts[0], 100);
    const a = parseNumericToken(parts[1], 125);
    const b = parseNumericToken(parts[2], 125);
    return formatRgba(labToSrgb(L, a, b, alpha));
  }

  if (lower === 'lch' && parts.length >= 3) {
    const L = parseNumericToken(parts[0], 100);
    const C = parseNumericToken(parts[1], 150);
    const H = parseNumericToken(parts[2], 360);
    return formatRgba(lchToSrgb(L, C, H, alpha));
  }

  if (lower === 'color') {
    // e.g. color(srgb 0.1 0.2 0.3 / 0.5) or color(display-p3 ...)
    if (parts.length >= 4) {
      const r = Math.round(clamp01(parseNumericToken(parts[1], 1)) * 255);
      const g = Math.round(clamp01(parseNumericToken(parts[2], 1)) * 255);
      const b = Math.round(clamp01(parseNumericToken(parts[3], 1)) * 255);
      return formatRgba({ r, g, b, a: alpha });
    }
  }

  if (lower === 'color-mix') {
    // color-mix(in oklab, <color1> [<p1>%], <color2> [<p2>%])
    const sanitizedInner = sanitizeCssColors(rawArgs);
    const segments = splitTopLevelCommas(sanitizedInner);
    if (segments.length >= 3) {
      const parseMixArg = (seg: string): { color: RgbaColor | null; pct: number | null } => {
        const pctMatch = seg.match(/(\d+(?:\.\d+)?)%/);
        const pct = pctMatch ? parseFloat(pctMatch[1]) / 100 : null;
        const colorPart = seg.replace(/(\d+(?:\.\d+)?)%/g, '').trim();
        return { color: parseBasicSrgbColor(colorPart), pct };
      };

      const c1 = parseMixArg(segments[1]);
      const c2 = parseMixArg(segments[2]);

      if (c1.color && c2.color) {
        let p1 = c1.pct;
        let p2 = c2.pct;
        if (p1 === null && p2 === null) {
          p1 = 0.5;
          p2 = 0.5;
        } else if (p1 === null && p2 !== null) {
          p1 = Math.max(0, 1 - p2);
        } else if (p1 !== null && p2 === null) {
          p2 = Math.max(0, 1 - p1);
        }
        const sum = (p1 || 0) + (p2 || 0);
        const alphaMult = sum < 1 ? sum : 1;
        const w1 = sum > 0 ? (p1 || 0) / sum : 0.5;
        const w2 = sum > 0 ? (p2 || 0) / sum : 0.5;

        const outA = clamp01((c1.color.a * w1 + c2.color.a * w2) * alphaMult);
        if (outA <= 0.001) {
          return 'rgba(0, 0, 0, 0)';
        }
        // Premultiplied alpha interpolation
        const r = Math.round(
          (c1.color.r * c1.color.a * w1 + c2.color.r * c2.color.a * w2) /
            Math.max(0.001, c1.color.a * w1 + c2.color.a * w2)
        );
        const g = Math.round(
          (c1.color.g * c1.color.a * w1 + c2.color.g * c2.color.a * w2) /
            Math.max(0.001, c1.color.a * w1 + c2.color.a * w2)
        );
        const b = Math.round(
          (c1.color.b * c1.color.a * w1 + c2.color.b * c2.color.a * w2) /
            Math.max(0.001, c1.color.a * w1 + c2.color.a * w2)
        );
        return formatRgba({ r, g, b, a: outA });
      }
      if (c1.color) {
        const a = c1.pct !== null ? clamp01(c1.color.a * c1.pct) : c1.color.a;
        return formatRgba({ ...c1.color, a });
      }
      if (c2.color) {
        const a = c2.pct !== null ? clamp01(c2.color.a * c2.pct) : c2.color.a;
        return formatRgba({ ...c2.color, a });
      }
    }
    return 'rgba(15, 23, 42, 0.12)';
  }

  return 'rgb(15, 23, 42)';
}

const UNSUPPORTED_FN_REGEX = /\b(color-mix|oklab|oklch|lab|lch|color)\s*\(/gi;

/**
 * Replaces every unsupported CSS Color 4 function (`oklab`, `oklch`, `lab`, `lch`,
 * `color(...)`, `color-mix(...)`) in a CSS string or stylesheet with exact sRGB
 * `rgb()` / `rgba()` values so html2canvas v1.4.1 never throws parse errors.
 */
export function sanitizeCssColors(cssText: string): string {
  if (!cssText) return cssText;
  if (!/(?:oklab|oklch|color-mix|\blab\(|\blch\(|\bcolor\()/i.test(cssText)) {
    return cssText;
  }

  let current = cssText;
  // Up to 4 passes handle nested color-mix(in oklab, oklch(...), ...)
  for (let pass = 0; pass < 4; pass += 1) {
    UNSUPPORTED_FN_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    let out = '';
    let cursor = 0;
    let replaced = false;

    while ((match = UNSUPPORTED_FN_REGEX.exec(current)) !== null) {
      const fnName = match[1];
      const startIdx = match.index;
      // Avoid matching CSS custom property names like `--color-mix(...)` or `background-color(`
      if (startIdx > 0 && /[-a-zA-Z0-9_]/.test(current[startIdx - 1])) {
        continue;
      }
      const openParenIdx = current.indexOf('(', startIdx + fnName.length);
      if (openParenIdx === -1) continue;
      const closeParenIdx = findMatchingParen(current, openParenIdx);
      if (closeParenIdx === -1) continue;

      const rawArgs = current.slice(openParenIdx + 1, closeParenIdx);
      const converted = convertColorFunctionCall(fnName, rawArgs);
      out += current.slice(cursor, startIdx) + converted;
      cursor = closeParenIdx + 1;
      UNSUPPORTED_FN_REGEX.lastIndex = cursor;
      replaced = true;
    }

    if (!replaced) break;
    out += current.slice(cursor);
    current = out;
  }

  // Also strip `in oklab` / `in oklch` gradient color-interpolation hints that html2canvas rejects
  current = current.replace(/\s+in\s+(?:oklab|oklch|lab|lch|srgb-linear)(?=\s*,)/gi, '');

  return current;
}

const COLOR_STYLE_PROPS = [
  'color',
  'background-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'outline-color',
  'text-decoration-color',
  'fill',
  'stroke',
] as const;

let cachedSamplerCtx: CanvasRenderingContext2D | null = null;

/**
 * Browser-native fallback: draws any CSS color onto a 1x1 sRGB canvas to extract exact RGBA.
 */
function sampleCssColorViaCanvas(cssColor: string): string | null {
  if (typeof document === 'undefined') return null;
  try {
    if (!cachedSamplerCtx) {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      cachedSamplerCtx = c.getContext('2d', { willReadFrequently: true });
    }
    if (!cachedSamplerCtx) return null;
    cachedSamplerCtx.clearRect(0, 0, 1, 1);
    cachedSamplerCtx.fillStyle = 'rgba(0,0,0,0)';
    cachedSamplerCtx.fillStyle = cssColor;
    cachedSamplerCtx.fillRect(0, 0, 1, 1);
    const [r, g, b, aByte] = cachedSamplerCtx.getImageData(0, 0, 1, 1).data;
    const a = Math.round((aByte / 255) * 1000) / 1000;
    return a >= 0.999 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a})`;
  } catch {
    return null;
  }
}

/**
 * Sanitizes a cloned DOM document inside html2canvas's `onclone` callback so zero
 * `oklab`, `oklch`, `lab`, `lch`, or `color-mix` tokens reach html2canvas's CSS parser.
 */
export function sanitizeClonedDocumentForHtml2Canvas(
  clonedDoc: Document,
  clonedRoot: HTMLElement | null
): void {
  // 1. Inline & sanitize all readable stylesheets from the live document, replacing raw <link rel="stylesheet">
  try {
    const externalLinks = Array.from(
      clonedDoc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
    );
    if (externalLinks.length > 0 && typeof document !== 'undefined') {
      const inlinedChunks: string[] = [];
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          const rules = Array.from(sheet.cssRules || []);
          const text = rules.map((r) => r.cssText).join('\n');
          if (text) inlinedChunks.push(sanitizeCssColors(text));
        } catch {
          // Cross-origin stylesheet (e.g. Google Fonts) — safe to keep or skip
        }
      }
      if (inlinedChunks.length > 0) {
        const sanitizedStyle = clonedDoc.createElement('style');
        sanitizedStyle.setAttribute('data-html2canvas-sanitized', 'true');
        sanitizedStyle.textContent = inlinedChunks.join('\n');
        clonedDoc.head.appendChild(sanitizedStyle);
        // Remove same-origin <link rel="stylesheet"> tags so html2canvas won't re-fetch raw oklab CSS
        externalLinks.forEach((link) => {
          const href = link.getAttribute('href') || '';
          const isExternalFont = /^https?:\/\/fonts\.googleapis\.com/i.test(href);
          if (!isExternalFont) {
            link.remove();
          }
        });
      }
    }
  } catch {
    // Non-fatal
  }

  // 2. Sanitize every <style> tag in clonedDoc
  const styleNodes = Array.from(clonedDoc.querySelectorAll('style'));
  for (const styleEl of styleNodes) {
    if (styleEl.textContent) {
      styleEl.textContent = sanitizeCssColors(styleEl.textContent);
    }
  }

  // 3. Neutralize root/body backdrop filters and mesh backgrounds so export stays pure paper white
  if (clonedDoc.documentElement) {
    clonedDoc.documentElement.style.background = '#ffffff';
    clonedDoc.documentElement.style.backgroundImage = 'none';
  }
  if (clonedDoc.body) {
    clonedDoc.body.style.background = '#ffffff';
    clonedDoc.body.style.backgroundImage = 'none';
  }

  // 4. Walk every element inside clonedRoot (and SVG elements) to sanitize inline & computed modern colors
  const root = clonedRoot || clonedDoc.body;
  if (!root) return;

  const view = clonedDoc.defaultView;
  const elements: Element[] = [root, ...Array.from(root.querySelectorAll('*'))];

  for (const el of elements) {
    // Sanitize raw style attribute first
    const styleAttr = el.getAttribute('style');
    if (styleAttr && /(?:oklab|oklch|color-mix|\blab\(|\blch\(|\bcolor\()/i.test(styleAttr)) {
      el.setAttribute('style', sanitizeCssColors(styleAttr));
    }

    if (view && (el instanceof HTMLElement || el instanceof SVGElement)) {
      try {
        const computed = view.getComputedStyle(el);
        for (const prop of COLOR_STYLE_PROPS) {
          const val = computed.getPropertyValue(prop);
          if (val && /(?:oklab|oklch|color-mix|\blab\(|\blch\(|\bcolor\()/i.test(val)) {
            const safeVal = sampleCssColorViaCanvas(val) || sanitizeCssColors(val);
            (el as HTMLElement).style.setProperty(prop, safeVal, 'important');
          }
        }
        const bgImg = computed.getPropertyValue('background-image');
        if (bgImg && /(?:oklab|oklch|color-mix|\blab\(|\blch\(|\bcolor\()/i.test(bgImg)) {
          (el as HTMLElement).style.setProperty(
            'background-image',
            sanitizeCssColors(bgImg),
            'important'
          );
        }
        const boxShadow = computed.getPropertyValue('box-shadow');
        if (boxShadow && /(?:oklab|oklch|color-mix|\blab\(|\blch\(|\bcolor\()/i.test(boxShadow)) {
          (el as HTMLElement).style.setProperty(
            'box-shadow',
            sanitizeCssColors(boxShadow),
            'important'
          );
        }
      } catch {
        // Ignore exotic SVG nodes
      }
    }
  }
}
