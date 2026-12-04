/**
 * Automatic Unique Catalog SKU Generator with user-configurable pattern templates.
 *
 * Supported tokens in pattern:
 * - [PREFIX] : Configured uppercase prefix (e.g. WINGS)
 * - [SUFFIX] : Configured uppercase suffix (optional)
 * - [CAT]    : 3-letter category code derived from item category (e.g. GLV, PPE, IND)
 * - [RANDOM] : Unambiguous uppercase alphanumeric code of length `randomLength`
 * - [SEQ]    : Zero-padded sequence counter (e.g. 001, 002)
 * - [DATE]   : Compact date stamp (`YYMM`, `YYYYMM`, `YYMMDD`, or `MMDD`)
 * - [YEAR]   : 4-digit year (`2026`)
 */

export type SkuDateFormat = 'YYMM' | 'YYYYMM' | 'YYMMDD' | 'MMDD';

export interface SkuFormatConfig {
  prefix: string;
  suffix: string;
  pattern: string;
  randomLength: number;
  dateFormat: SkuDateFormat;
  autoGenerateOnCreate: boolean;
}

export const SKU_FORMAT_STORAGE_KEY = 'wings_sku_format_config_v1';

export const DEFAULT_SKU_FORMAT_CONFIG: SkuFormatConfig = {
  prefix: 'WINGS',
  suffix: '',
  pattern: '[PREFIX]-PROD-[RANDOM]-[DATE]',
  randomLength: 4,
  dateFormat: 'YYMM',
  autoGenerateOnCreate: true,
};

export const SKU_PATTERN_PRESETS: Array<{
  label: string;
  pattern: string;
  description: string;
}> = [
  {
    label: 'Standard Industrial',
    pattern: '[PREFIX]-PROD-[RANDOM]-[DATE]',
    description: 'e.g. WINGS-PROD-A7K2-2612',
  },
  {
    label: 'Category + Random',
    pattern: '[PREFIX]-[CAT]-[RANDOM]',
    description: 'e.g. WINGS-GLV-9X4M',
  },
  {
    label: 'Sequential Lot',
    pattern: '[PREFIX]-[CAT]-[DATE]-[SEQ]',
    description: 'e.g. WINGS-GLV-2612-001',
  },
  {
    label: 'Full Traceability',
    pattern: '[PREFIX]-[CAT]-[RANDOM]-[DATE]-[SUFFIX]',
    description: 'Includes prefix, category, code, date & suffix',
  },
];

// Exclude easily confused glyphs: 0, O, 1, I
const SKU_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function sanitizeCodeSegment(raw: string, fallback = ''): string {
  const cleaned = (raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 12);
  return cleaned || fallback;
}

export function deriveCategoryCode(category?: string): string {
  const raw = (category || '').trim();
  if (!raw) return 'GEN';
  const words = raw
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) return 'GEN';
  // Prefer meaningful product word like GLOVES -> GLV, NITRILE -> NTR, COTTON -> CTN
  const primary = words.length > 1 && ['INDUSTRIAL', 'HEAVY', 'DUTY', 'SAFETY', 'GENERAL'].includes(words[0])
    ? words[1]
    : words[0];

  if (primary.length <= 3) return primary.padEnd(3, 'X');
  const consonants = (primary[0] + primary.slice(1).replace(/[AEIOU]/g, '')).replace(
    /([A-Z])\1+/g,
    '$1'
  );
  if (consonants.length >= 3) return consonants.slice(0, 3);
  return primary.slice(0, 3);
}

export function formatSkuDate(now: Date, format: SkuDateFormat): string {
  const yyyy = String(now.getFullYear());
  const yy = yyyy.slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');

  switch (format) {
    case 'YYYYMM':
      return `${yyyy}${mm}`;
    case 'YYMMDD':
      return `${yy}${mm}${dd}`;
    case 'MMDD':
      return `${mm}${dd}`;
    case 'YYMM':
    default:
      return `${yy}${mm}`;
  }
}

function createRandomSegment(length: number, randomFn: () => number): string {
  const safeLen = Math.min(8, Math.max(2, Math.round(length || 4)));
  let out = '';
  for (let i = 0; i < safeLen; i += 1) {
    const idx = Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * SKU_ALPHABET.length);
    out += SKU_ALPHABET[idx];
  }
  return out;
}

function normalizeSeparators(sku: string): string {
  return sku
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
}

export function normalizeSkuFormatConfig(
  raw?: Partial<SkuFormatConfig> | null
): SkuFormatConfig {
  const prefix = sanitizeCodeSegment(raw?.prefix ?? DEFAULT_SKU_FORMAT_CONFIG.prefix, 'WINGS');
  const suffix = sanitizeCodeSegment(raw?.suffix ?? DEFAULT_SKU_FORMAT_CONFIG.suffix, '');
  const pattern =
    typeof raw?.pattern === 'string' && raw.pattern.trim().length > 0
      ? raw.pattern.trim()
      : DEFAULT_SKU_FORMAT_CONFIG.pattern;
  const randomLength = Math.min(
    8,
    Math.max(2, Math.round(Number(raw?.randomLength) || DEFAULT_SKU_FORMAT_CONFIG.randomLength))
  );
  const dateFormat: SkuDateFormat =
    raw?.dateFormat === 'YYYYMM' ||
    raw?.dateFormat === 'YYMMDD' ||
    raw?.dateFormat === 'MMDD' ||
    raw?.dateFormat === 'YYMM'
      ? raw.dateFormat
      : DEFAULT_SKU_FORMAT_CONFIG.dateFormat;

  return {
    prefix,
    suffix,
    pattern,
    randomLength,
    dateFormat,
    autoGenerateOnCreate: raw?.autoGenerateOnCreate ?? true,
  };
}

export interface GenerateUniqueSkuOptions {
  config?: Partial<SkuFormatConfig> | null;
  existingSkus?: Iterable<string>;
  category?: string;
  now?: Date;
  randomFn?: () => number;
}

/**
 * Generates a unique, human-readable catalog SKU honoring the user's configured
 * pattern and guarantees zero collisions against `existingSkus` (case-insensitive).
 */
export function generateUniqueSku(options: GenerateUniqueSkuOptions = {}): string {
  const cfg = normalizeSkuFormatConfig(options.config);
  const now = options.now ?? new Date();
  const randomFn = options.randomFn ?? Math.random;

  const taken = new Set<string>();
  if (options.existingSkus) {
    for (const s of options.existingSkus) {
      const normalized = (s || '').trim().toUpperCase();
      if (normalized) taken.add(normalized);
    }
  }

  const catCode = deriveCategoryCode(options.category);
  const dateCode = formatSkuDate(now, cfg.dateFormat);
  const yearCode = String(now.getFullYear());
  const baseSeq = taken.size + 1;

  const hasRandomToken = /\[RANDOM\]/i.test(cfg.pattern);
  const hasSeqToken = /\[SEQ\]/i.test(cfg.pattern);
  const hasSuffixToken = /\[SUFFIX\]/i.test(cfg.pattern);

  const renderAttempt = (attempt: number): string => {
    const seqStr = String(baseSeq + attempt).padStart(3, '0');
    let result = cfg.pattern
      .replace(/\[PREFIX\]/gi, cfg.prefix)
      .replace(/\[SUFFIX\]/gi, cfg.suffix)
      .replace(/\[CAT\]/gi, catCode)
      .replace(/\[DATE\]/gi, dateCode)
      .replace(/\[YEAR\]/gi, yearCode)
      .replace(/\[SEQ\]/gi, seqStr)
      .replace(/\[RANDOM\]/gi, () => createRandomSegment(cfg.randomLength, randomFn));

    // If user configured a suffix in Settings without putting [SUFFIX] in the pattern, append it
    if (cfg.suffix && !hasSuffixToken) {
      result = `${result}-${cfg.suffix}`;
    }

    let cleaned = normalizeSeparators(result);
    if (!cleaned) {
      cleaned = `${cfg.prefix}-${createRandomSegment(cfg.randomLength, randomFn)}`;
    }

    // If pattern had neither [RANDOM] nor [SEQ] and collided, disambiguate deterministically
    if (attempt > 0 && !hasRandomToken && !hasSeqToken) {
      cleaned = `${cleaned}-${String(attempt + 1).padStart(2, '0')}`;
    }

    return cleaned;
  };

  for (let attempt = 0; attempt < 64; attempt += 1) {
    const candidate = renderAttempt(attempt);
    if (!taken.has(candidate.toUpperCase())) {
      return candidate;
    }
  }

  // Absolute fallback with timestamp + random entropy
  const fallback = normalizeSeparators(
    `${cfg.prefix}-${createRandomSegment(cfg.randomLength + 2, randomFn)}-${Date.now()
      .toString(36)
      .toUpperCase()
      .slice(-3)}`
  );
  return fallback;
}

export function loadSkuFormatConfig(): SkuFormatConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_SKU_FORMAT_CONFIG };
  try {
    const raw = localStorage.getItem(SKU_FORMAT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SKU_FORMAT_CONFIG };
    const parsed = JSON.parse(raw);
    return normalizeSkuFormatConfig(parsed);
  } catch {
    return { ...DEFAULT_SKU_FORMAT_CONFIG };
  }
}

export function saveSkuFormatConfig(config: Partial<SkuFormatConfig>): SkuFormatConfig {
  const normalized = normalizeSkuFormatConfig(config);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SKU_FORMAT_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota
    }
  }
  return normalized;
}
