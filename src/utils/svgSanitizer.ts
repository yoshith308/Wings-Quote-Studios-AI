/**
 * Strict static SVG sanitizer for custom decorative bottom borders (`bottomBorderSvg`).
 * Allows only safe geometric / gradient SVG elements and presentation attributes,
 * stripping active content, event handlers, javascript: URIs, and external references.
 */

const ALLOWED_TAGS: Record<string, string> = {
  svg: 'svg',
  g: 'g',
  path: 'path',
  rect: 'rect',
  circle: 'circle',
  ellipse: 'ellipse',
  line: 'line',
  polyline: 'polyline',
  polygon: 'polygon',
  defs: 'defs',
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  stop: 'stop',
  clippath: 'clipPath',
  mask: 'mask',
  pattern: 'pattern',
  title: 'title',
  desc: 'desc',
};

const DANGEROUS_BLOCK_TAGS = [
  'script',
  'iframe',
  'object',
  'embed',
  'foreignobject',
  'style',
  'animate',
  'animatetransform',
  'animatemotion',
  'set',
  'handler',
  'listener',
  'feimage',
  'use',
  'image',
  'audio',
  'video',
  'canvas',
  'form',
  'input',
  'textarea',
  'button',
  'meta',
  'link',
  'base',
  'applet',
  'noscript',
  'template',
  'a',
];

const ALLOWED_ATTRS: Record<string, string> = {
  viewbox: 'viewBox',
  xmlns: 'xmlns',
  width: 'width',
  height: 'height',
  preserveaspectratio: 'preserveAspectRatio',
  fill: 'fill',
  'fill-opacity': 'fill-opacity',
  'fill-rule': 'fill-rule',
  stroke: 'stroke',
  'stroke-width': 'stroke-width',
  'stroke-opacity': 'stroke-opacity',
  'stroke-linecap': 'stroke-linecap',
  'stroke-linejoin': 'stroke-linejoin',
  'stroke-dasharray': 'stroke-dasharray',
  'stroke-dashoffset': 'stroke-dashoffset',
  'stroke-miterlimit': 'stroke-miterlimit',
  opacity: 'opacity',
  d: 'd',
  x: 'x',
  y: 'y',
  x1: 'x1',
  y1: 'y1',
  x2: 'x2',
  y2: 'y2',
  cx: 'cx',
  cy: 'cy',
  r: 'r',
  rx: 'rx',
  ry: 'ry',
  points: 'points',
  transform: 'transform',
  offset: 'offset',
  'stop-color': 'stop-color',
  'stop-opacity': 'stop-opacity',
  id: 'id',
  class: 'class',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
  spreadmethod: 'spreadMethod',
  'clip-path': 'clip-path',
  mask: 'mask',
  'clip-rule': 'clip-rule',
  patternunits: 'patternUnits',
  patterntransform: 'patternTransform',
  patterncontentunits: 'patternContentUnits',
  fx: 'fx',
  fy: 'fy',
  fr: 'fr',
  'aria-hidden': 'aria-hidden',
  role: 'role',
};

function decodeNumericAndNamedEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);?/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&amp;/gi, '&');
}

function escapeAttrValue(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeTextNode(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isSafeAttributeValue(attrLower: string, rawValue: string): boolean {
  const value = rawValue.trim();
  if (!value) return true;

  // Inspect decoded version with control chars & whitespace collapsed to catch obfuscated protocols
  const decoded = decodeNumericAndNamedEntities(value);
  const compact = decoded.replace(/[\u0000-\u0020]+/g, '').toLowerCase();

  if (
    compact.includes('javascript:') ||
    compact.includes('vbscript:') ||
    compact.includes('data:') ||
    compact.includes('expression(') ||
    compact.includes('@import')
  ) {
    return false;
  }

  if (attrLower === 'xmlns') {
    return value === 'http://www.w3.org/2000/svg';
  }

  if (attrLower === 'id') {
    return /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/.test(value);
  }

  // Only allow local fragment references in url(...) e.g. url(#gradient-1)
  if (/url\s*\(/i.test(decoded)) {
    const urls = decoded.match(/url\s*\(([^)]*)\)/gi) || [];
    for (const match of urls) {
      const inner = match
        .replace(/^url\s*\(/i, '')
        .replace(/\)$/, '')
        .trim()
        .replace(/^['"]|['"]$/g, '')
        .trim();
      if (!/^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(inner)) {
        return false;
      }
    }
  }

  // Block external http(s):// or protocol-relative // references in any non-xmlns attribute
  if (/https?:\/\/|\/\//i.test(decoded)) {
    return false;
  }

  return true;
}

function sanitizeAttributes(attrString: string): string {
  const result: string[] = [];
  const attrRegex =
    /([A-Za-z_:][A-Za-z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrString)) !== null) {
    const rawName = match[1];
    const lowerName = rawName.toLowerCase();

    // Never allow event handlers, external link attributes, or inline style blocks
    if (
      lowerName.startsWith('on') ||
      lowerName === 'href' ||
      lowerName === 'xlink:href' ||
      lowerName.endsWith(':href') ||
      lowerName === 'style' ||
      lowerName === 'src'
    ) {
      continue;
    }

    const canonicalName = ALLOWED_ATTRS[lowerName];
    if (!canonicalName) continue;

    const rawValue = match[2] ?? match[3] ?? match[4] ?? '';
    if (!isSafeAttributeValue(lowerName, rawValue)) continue;

    result.push(`${canonicalName}="${escapeAttrValue(rawValue.trim())}"`);
  }

  return result.length > 0 ? ` ${result.join(' ')}` : '';
}

/**
 * Sanitizes raw SVG markup so only static geometric/gradient SVG content remains.
 * Returns an empty string if the input contains no valid `<svg>` root.
 */
export function sanitizeSvgMarkup(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  let input = raw.trim();
  if (!input) return '';

  // Remove XML declarations, DOCTYPE, CDATA, and comments
  input = input
    .replace(/<\?[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // Strip dangerous block tags along with their full inner contents (run iteratively to defeat nesting)
  const blockPattern = new RegExp(
    `<\\s*(${DANGEROUS_BLOCK_TAGS.join('|')})(?:\\s[^>]*)?>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`,
    'gi'
  );
  const selfClosingDangerPattern = new RegExp(
    `<\\s*(${DANGEROUS_BLOCK_TAGS.join('|')})(?:\\s[^>]*)?\\/?>`,
    'gi'
  );
  let prev = '';
  while (prev !== input) {
    prev = input;
    input = input.replace(blockPattern, '');
    input = input.replace(selfClosingDangerPattern, '');
  }

  // Extract from first <svg to last </svg> (or self-closing <svg .../>)
  const svgStart = input.search(/<\s*svg(?:\s|>|\/)/i);
  if (svgStart === -1) return '';
  input = input.slice(svgStart);

  // Tokenize tags and text nodes
  const tokenRegex = /(<\/?\s*[A-Za-z][A-Za-z0-9:_-]*(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?\s*\/?>)/g;
  const parts = input.split(tokenRegex);

  const openStack: string[] = [];
  const output: string[] = [];
  let sawSvgRoot = false;
  let rootClosed = false;

  for (const part of parts) {
    if (!part) continue;
    if (rootClosed) break;

    if (part.startsWith('<') && part.endsWith('>')) {
      const closingMatch = part.match(/^<\s*\/\s*([A-Za-z][A-Za-z0-9:_-]*)\s*>$/);
      if (closingMatch) {
        const lower = closingMatch[1].toLowerCase();
        const canonical = ALLOWED_TAGS[lower];
        if (!canonical) continue;

        const stackIdx = openStack.lastIndexOf(canonical);
        if (stackIdx === -1) continue;

        // Close any unclosed inner tags up to stackIdx
        while (openStack.length > stackIdx) {
          const popped = openStack.pop()!;
          output.push(`</${popped}>`);
          if (popped === 'svg' && openStack.length === 0) {
            rootClosed = true;
          }
        }
        continue;
      }

      const openMatch = part.match(
        /^<\s*([A-Za-z][A-Za-z0-9:_-]*)([\s\S]*?)(\/?)>$/
      );
      if (!openMatch) continue;

      const lower = openMatch[1].toLowerCase();
      const canonical = ALLOWED_TAGS[lower];
      if (!canonical) continue;

      if (!sawSvgRoot) {
        if (canonical !== 'svg') continue;
        sawSvgRoot = true;
      }

      const attrs = sanitizeAttributes(openMatch[2] || '');
      const selfClosing = openMatch[3] === '/';
      output.push(`<${canonical}${attrs}${selfClosing ? ' />' : '>'}`);

      if (selfClosing) {
        if (canonical === 'svg' && openStack.length === 0) {
          rootClosed = true;
        }
      } else {
        openStack.push(canonical);
      }
    } else {
      // Only allow escaped text inside <title> or <desc>
      const top = openStack[openStack.length - 1];
      if (top === 'title' || top === 'desc') {
        output.push(escapeTextNode(part));
      }
    }
  }

  // Close any remaining open tags cleanly
  while (openStack.length > 0) {
    const popped = openStack.pop()!;
    output.push(`</${popped}>`);
  }

  const finalSvg = output.join('').trim();
  if (!finalSvg.startsWith('<svg')) return '';
  return finalSvg;
}
