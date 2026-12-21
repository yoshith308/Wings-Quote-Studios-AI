import net from 'node:net';

export interface GeoHeaderSnapshot {
  city: string;
  region: string;
  country: string;
}

export interface GeoLookupResult {
  city: string;
  region: string;
  country: string;
  isp: string;
}

export interface GeoRequestLike {
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
}

const IP_GEO_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const IP_GEO_CACHE_MAX_ENTRIES = 500;
const IP_GEO_TIMEOUT_MS = 1800; // strict 1.8s timeout

interface CachedGeoEntry {
  result: GeoLookupResult;
  expiresAt: number;
}

const ipGeoCache = new Map<string, CachedGeoEntry>();

export function clearIpGeolocationCacheForTests(): void {
  ipGeoCache.clear();
}

export function decodeGeoHeaderValue(raw: string | undefined | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    return decodeURIComponent(s).replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  } catch {
    return s.replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

function readHeaderFirst(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string {
  if (!headers) return '';
  const val = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] || '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

export function normalizeIpAddress(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim().replace(/^::ffff:/i, '');
  // Strip optional port on IPv4 like 203.0.113.5:54321
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(trimmed)) {
    return trimmed.split(':')[0];
  }
  return trimmed;
}

/**
 * Extracts the real client IP from proxy headers or Express `req.ip`.
 */
export function extractClientIpAddress(req: GeoRequestLike | undefined): string {
  if (!req) return '';
  const cfIp = normalizeIpAddress(readHeaderFirst(req.headers, 'cf-connecting-ip'));
  if (cfIp && net.isIP(cfIp)) return cfIp;

  const xff = readHeaderFirst(req.headers, 'x-forwarded-for');
  if (xff) {
    const candidates = xff.split(',').map((part) => normalizeIpAddress(part));
    const firstPublic = candidates.find((ip) => isPublicRoutableIp(ip));
    if (firstPublic) return firstPublic;
    const firstValid = candidates.find((ip) => net.isIP(ip) !== 0);
    if (firstValid) return firstValid;
  }

  const realIp = normalizeIpAddress(readHeaderFirst(req.headers, 'x-real-ip'));
  if (realIp && net.isIP(realIp)) return realIp;

  const directIp = normalizeIpAddress(req.ip);
  return net.isIP(directIp) ? directIp : directIp;
}

/**
 * Returns true ONLY for valid, publicly routable IPv4 or IPv6 addresses.
 * Rejects loopback, RFC1918 private networks, link-local, CGNAT, ULA, and malformed inputs.
 */
export function isPublicRoutableIp(rawIp: string | undefined | null): boolean {
  const ip = normalizeIpAddress(rawIp);
  if (!ip) return false;
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false;
    }
    const [a, b] = parts;
    if (a === 0) return false; // 0.0.0.0/8
    if (a === 10) return false; // 10.0.0.0/8
    if (a === 127) return false; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return false; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false; // 172.16.0.0/12
    if (a === 192 && b === 168) return false; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 CGNAT
    if (a >= 224) return false; // multicast / reserved
    return true;
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return false;
    if (lower.startsWith('fe80:') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return false; // link-local fe80::/10
    }
    if (lower.startsWith('fc') || lower.startsWith('fd')) {
      return false; // unique local fc00::/7
    }
    if (lower.startsWith('ff')) {
      return false; // multicast
    }
    return true;
  }
  return false;
}

/**
 * Reads edge/proxy geolocation headers (Vercel, Cloudflare, App Engine) with clean URI decoding.
 */
export function extractProxyGeoHeaders(
  headers: Record<string, string | string[] | undefined> | undefined
): GeoHeaderSnapshot {
  const city = decodeGeoHeaderValue(
    readHeaderFirst(headers, 'x-vercel-ip-city') ||
      readHeaderFirst(headers, 'cf-ipcity') ||
      readHeaderFirst(headers, 'x-appengine-city')
  );
  const region = decodeGeoHeaderValue(
    readHeaderFirst(headers, 'x-vercel-ip-country-region') ||
      readHeaderFirst(headers, 'x-appengine-region')
  );
  const country = decodeGeoHeaderValue(
    readHeaderFirst(headers, 'x-vercel-ip-country') ||
      readHeaderFirst(headers, 'cf-ipcountry') ||
      readHeaderFirst(headers, 'x-appengine-country')
  );

  const clean = (v: string) =>
    v && v.toUpperCase() !== 'ZZ' && v.toLowerCase() !== 'unknown' ? v : '';

  return {
    city: clean(city),
    region: clean(region),
    country: clean(country),
  };
}

/**
 * Formats a crisp, City-first location string:
 *   "Beliatta, Southern Province, Sri Lanka · Dialog Axiata"
 * Falls back gracefully to "City, Region, Country", then timezone, then "Unknown location".
 */
export function formatGeolocationString(input: {
  city?: string;
  region?: string;
  country?: string;
  isp?: string;
  timezone?: string;
}): string {
  const cleanPart = (v?: string): string => {
    const t = String(v || '')
      .replace(/[\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!t || t.toUpperCase() === 'ZZ' || t.toLowerCase() === 'unknown') return '';
    return t;
  };

  const city = cleanPart(input.city);
  const region = cleanPart(input.region);
  const country = cleanPart(input.country);
  const isp = cleanPart(input.isp);
  const tz = cleanPart(input.timezone);

  const placeParts: string[] = [];
  for (const part of [city, region, country]) {
    if (!part) continue;
    if (!placeParts.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      placeParts.push(part);
    }
  }

  if (placeParts.length > 0) {
    const base = placeParts.join(', ');
    return (isp ? `${base} · ${isp}` : base).slice(0, 180);
  }

  if (tz && tz !== 'UTC') {
    return `Timezone: ${tz}`.slice(0, 180);
  }

  return 'Unknown location';
}

function setCachedGeo(ip: string, result: GeoLookupResult, nowMs: number): void {
  if (ipGeoCache.has(ip)) {
    ipGeoCache.delete(ip);
  } else if (ipGeoCache.size >= IP_GEO_CACHE_MAX_ENTRIES) {
    const oldestKey = ipGeoCache.keys().next().value;
    if (oldestKey) ipGeoCache.delete(oldestKey);
  }
  ipGeoCache.set(ip, {
    result,
    expiresAt: nowMs + IP_GEO_CACHE_TTL_MS,
  });
}

function getCachedGeo(ip: string, nowMs: number): GeoLookupResult | null {
  const entry = ipGeoCache.get(ip);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    ipGeoCache.delete(ip);
    return null;
  }
  return entry.result;
}

/**
 * Resolves a human-friendly City + Region + Country + ISP location string with:
 * 1. Proxy/edge header extraction first (zero latency).
 * 2. Cached zero-key `https://ipwho.is/<ip>` lookup (1-hour TTL, max 500 entries, 1.8s timeout)
 *    when city is missing and the IP is a valid public IP.
 * 3. Safe fallback to timezone / "Unknown location" — never throws or blocks requests.
 */
export async function resolveIpGeolocation(
  req: GeoRequestLike | undefined,
  explicitIpAddress?: string,
  clientTimezone?: string,
  options?: {
    fetchFn?: typeof fetch;
    nowMs?: number;
  }
): Promise<string> {
  const proxyGeo = extractProxyGeoHeaders(req?.headers);
  const rawIp = normalizeIpAddress(explicitIpAddress || extractClientIpAddress(req));
  const nowMs = options?.nowMs ?? Date.now();

  if (proxyGeo.city) {
    // Edge header already provided exact City; check if we already have cached ISP for this IP
    const cached = rawIp && isPublicRoutableIp(rawIp) ? getCachedGeo(rawIp, nowMs) : null;
    return formatGeolocationString({
      city: proxyGeo.city,
      region: proxyGeo.region || cached?.region,
      country: proxyGeo.country || cached?.country,
      isp: cached?.isp,
      timezone: clientTimezone,
    });
  }

  if (rawIp && isPublicRoutableIp(rawIp)) {
    const cached = getCachedGeo(rawIp, nowMs);
    if (cached) {
      return formatGeolocationString({
        city: cached.city || proxyGeo.city,
        region: cached.region || proxyGeo.region,
        country: cached.country || proxyGeo.country,
        isp: cached.isp,
        timezone: clientTimezone,
      });
    }

    const fetchFn = options?.fetchFn ?? fetch;
    try {
      const url = `https://ipwho.is/${encodeURIComponent(rawIp)}`;
      const resp = await fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(IP_GEO_TIMEOUT_MS),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          success?: boolean;
          city?: unknown;
          region?: unknown;
          country?: unknown;
          connection?: { isp?: unknown; org?: unknown };
        };
        if (data && data.success !== false) {
          const resolved: GeoLookupResult = {
            city: typeof data.city === 'string' ? data.city.trim() : '',
            region: typeof data.region === 'string' ? data.region.trim() : '',
            country: typeof data.country === 'string' ? data.country.trim() : '',
            isp:
              typeof data.connection?.isp === 'string' && data.connection.isp.trim()
                ? data.connection.isp.trim()
                : typeof data.connection?.org === 'string'
                  ? data.connection.org.trim()
                  : '',
          };
          if (resolved.city || resolved.region || resolved.country) {
            setCachedGeo(rawIp, resolved, nowMs);
            return formatGeolocationString({
              city: resolved.city || proxyGeo.city,
              region: resolved.region || proxyGeo.region,
              country: resolved.country || proxyGeo.country,
              isp: resolved.isp,
              timezone: clientTimezone,
            });
          }
        }
      }
    } catch {
      // Never block or fail auth / page views on geolocation timeout or network issues
    }
  }

  return formatGeolocationString({
    city: proxyGeo.city,
    region: proxyGeo.region,
    country: proxyGeo.country,
    timezone: clientTimezone,
  });
}

// =========================================================================
// Exact Visitor Device Model Detection (Client Hints + UA + Screen + GPU)
// =========================================================================

export interface ClientDeviceHints {
  model?: string;
  platform?: string;
  platformVersion?: string;
  architecture?: string;
  bitness?: string;
  mobile?: boolean;
  fullVersionList?: string;
  screenWidth?: number;
  screenHeight?: number;
  devicePixelRatio?: number;
  gpuRenderer?: string;
}

const ANDROID_MODEL_PREFIX_MAP: Array<[string, string]> = [
  // Samsung Galaxy S series
  ['SM-S938', 'Samsung Galaxy S25 Ultra'],
  ['SM-S936', 'Samsung Galaxy S25+'],
  ['SM-S931', 'Samsung Galaxy S25'],
  ['SM-S928', 'Samsung Galaxy S24 Ultra'],
  ['SM-S926', 'Samsung Galaxy S24+'],
  ['SM-S921', 'Samsung Galaxy S24'],
  ['SM-S721', 'Samsung Galaxy S24 FE'],
  ['SM-S918', 'Samsung Galaxy S23 Ultra'],
  ['SM-S916', 'Samsung Galaxy S23+'],
  ['SM-S911', 'Samsung Galaxy S23'],
  ['SM-S711', 'Samsung Galaxy S23 FE'],
  ['SM-S908', 'Samsung Galaxy S22 Ultra'],
  ['SM-S906', 'Samsung Galaxy S22+'],
  ['SM-S901', 'Samsung Galaxy S22'],
  ['SM-G998', 'Samsung Galaxy S21 Ultra'],
  ['SM-G996', 'Samsung Galaxy S21+'],
  ['SM-G991', 'Samsung Galaxy S21'],
  ['SM-G990', 'Samsung Galaxy S21 FE'],
  // Samsung Galaxy Z Fold / Flip
  ['SM-F956', 'Samsung Galaxy Z Fold6'],
  ['SM-F946', 'Samsung Galaxy Z Fold5'],
  ['SM-F936', 'Samsung Galaxy Z Fold4'],
  ['SM-F741', 'Samsung Galaxy Z Flip6'],
  ['SM-F731', 'Samsung Galaxy Z Flip5'],
  ['SM-F721', 'Samsung Galaxy Z Flip4'],
  // Samsung Galaxy A & M series (very popular in Sri Lanka & South Asia)
  ['SM-A566', 'Samsung Galaxy A56 5G'],
  ['SM-A556', 'Samsung Galaxy A55 5G'],
  ['SM-A546', 'Samsung Galaxy A54 5G'],
  ['SM-A536', 'Samsung Galaxy A53 5G'],
  ['SM-A366', 'Samsung Galaxy A36 5G'],
  ['SM-A356', 'Samsung Galaxy A35 5G'],
  ['SM-A346', 'Samsung Galaxy A34 5G'],
  ['SM-A256', 'Samsung Galaxy A25 5G'],
  ['SM-A245', 'Samsung Galaxy A24'],
  ['SM-A166', 'Samsung Galaxy A16 5G'],
  ['SM-A156', 'Samsung Galaxy A15 5G'],
  ['SM-A155', 'Samsung Galaxy A15'],
  ['SM-A146', 'Samsung Galaxy A14 5G'],
  ['SM-A145', 'Samsung Galaxy A14'],
  ['SM-A057', 'Samsung Galaxy A05s'],
  ['SM-A055', 'Samsung Galaxy A05'],
  ['SM-M556', 'Samsung Galaxy M55 5G'],
  ['SM-M346', 'Samsung Galaxy M34 5G'],
  ['SM-M146', 'Samsung Galaxy M14 5G'],
  // Samsung Galaxy Tab
  ['SM-X920', 'Samsung Galaxy Tab S10 Ultra'],
  ['SM-X910', 'Samsung Galaxy Tab S9 Ultra'],
  ['SM-X916', 'Samsung Galaxy Tab S9 Ultra 5G'],
  ['SM-X810', 'Samsung Galaxy Tab S9+'],
  ['SM-X710', 'Samsung Galaxy Tab S9'],
  ['SM-X210', 'Samsung Galaxy Tab A9+'],
  // Xiaomi / Redmi / POCO
  ['24129PN74', 'Xiaomi 15'],
  ['24030PN60', 'Xiaomi 14 Ultra'],
  ['23127PN0C', 'Xiaomi 14'],
  ['2311DRK48', 'POCO X6 Pro 5G'],
  ['23122PCD1', 'POCO X6 5G'],
  ['24069PC21', 'POCO F6'],
  ['2312DRA50', 'Redmi Note 13 Pro 5G'],
  ['23129RAA4', 'Redmi Note 13'],
  ['24090RA29', 'Redmi Note 14 Pro 5G'],
  ['22101316', 'Redmi Note 12 Pro'],
  ['23021RAA2', 'Redmi Note 12'],
  ['23106RN0D', 'Redmi 13C'],
  ['23053RN02', 'Redmi 12'],
  ['M2101K6', 'Redmi Note 10 Pro'],
  // OnePlus
  ['CPH2653', 'OnePlus 13'],
  ['CPH2649', 'OnePlus 13'],
  ['CPH2581', 'OnePlus 12'],
  ['CPH2573', 'OnePlus 12'],
  ['CPH2611', 'OnePlus 12R'],
  ['CPH2449', 'OnePlus 11'],
  ['CPH2663', 'OnePlus Nord 4'],
  ['CPH2493', 'OnePlus Nord 3'],
  // Oppo
  ['CPH2659', 'OPPO Find X8 Pro'],
  ['CPH2629', 'OPPO Reno12 Pro'],
  ['CPH2591', 'OPPO Reno11 5G'],
  ['CPH2577', 'OPPO A79 5G'],
  // Vivo
  ['V2308', 'vivo X100 Pro'],
  ['V2318', 'vivo V30 5G'],
  ['V2327', 'vivo V30e'],
  ['V2250', 'vivo V29 5G'],
  // Realme
  ['RMX3851', 'realme GT 6'],
  ['RMX3840', 'realme 12 Pro+ 5G'],
  ['RMX3871', 'realme 12 5G'],
  ['RMX3741', 'realme 11 Pro+'],
  // Nothing
  ['A063', 'Nothing Phone (1)'],
  ['A065', 'Nothing Phone (2)'],
  ['A142', 'Nothing Phone (2a)'],
  ['A059', 'Nothing Phone (3a)'],
  // Huawei
  ['ALN-L', 'HUAWEI Pura 70 Pro'],
  ['MNA-L', 'HUAWEI P60 Pro'],
  ['NOH-N', 'HUAWEI Mate 40 Pro'],
];

function cleanDeviceToken(raw: unknown, maxLen = 96): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function extractConciseGpuLabel(rawRenderer?: string): string {
  const raw = cleanDeviceToken(rawRenderer, 140);
  if (!raw) return '';

  // Unwrap Chromium ANGLE wrapper: "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)"
  let inner = raw;
  const angleMatch = raw.match(/ANGLE\s*\(([^)]+)\)/i);
  if (angleMatch && angleMatch[1]) {
    const parts = angleMatch[1].split(',').map((p) => p.trim()).filter(Boolean);
    inner = parts.length >= 2 ? parts[1] : parts[0];
  }

  // Strip Direct3D / OpenGL / Metal / shader-model boilerplate
  inner = inner
    .replace(/\b(?:Direct3D\d*|D3D\d+|OpenGL(?:\s+ES)?|Metal|Vulkan|vs_\d+_\d+|ps_\d+_\d+|0x[0-9a-f]+)\b/gi, '')
    .replace(/\(R\)|\(TM\)|™|®/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!inner || /^swiftshader|^llvmpipe|^basic render/i.test(inner)) {
    return '';
  }

  // Apple M-series / Apple GPU
  const appleM = inner.match(/Apple\s+M\d+(?:\s+(?:Pro|Max|Ultra))?/i);
  if (appleM) return appleM[0];
  if (/Apple\s+GPU/i.test(inner)) return 'Apple GPU';

  // NVIDIA GeForce / RTX / GTX / Quadro
  const nvidia = inner.match(/(?:GeForce\s+)?(?:RTX|GTX|MX)\s*\d{3,4}(?:\s*(?:Ti|Super|Laptop))?/i);
  if (nvidia) return `NVIDIA ${nvidia[0].replace(/^GeForce\s+/i, '').trim()}`;

  // AMD Radeon
  const amd = inner.match(/Radeon(?:\s+(?:RX|Pro|Vega|Graphics))?(?:\s+\d{3,4}[A-Z]*)?/i);
  if (amd) return `AMD ${amd[0].trim()}`;

  // Intel Iris / Arc / UHD
  const intel = inner.match(/Intel\s+(?:Iris\s+Xe|Arc\s+[A-Z]?\d+|UHD\s+Graphics(?:\s+\d+)?|HD\s+Graphics(?:\s+\d+)?)/i);
  if (intel) return intel[0].trim();

  // Adreno / Mali / Immortalis / PowerVR (mobile)
  const mobileGpu = inner.match(/(?:Adreno|Mali|Immortalis|Xclipse)\s*[A-Za-z0-9-]+/i);
  if (mobileGpu) return mobileGpu[0].trim();

  return inner.slice(0, 32);
}

function lookupAndroidMarketingName(rawModel: string): string {
  const model = cleanDeviceToken(rawModel, 64);
  if (!model || model.toUpperCase() === 'K') return '';

  // Already a clean Google Pixel / OnePlus / Moto / Redmi marketing name
  if (/^Pixel\s+\d/i.test(model)) {
    return model.startsWith('Google ') ? model : `Google ${model}`;
  }
  if (/^(?:Samsung|Galaxy|OnePlus|Xiaomi|Redmi|POCO|Nothing|OPPO|vivo|realme|HUAWEI|Nokia|Motorola|moto)\s+/i.test(model)) {
    return model;
  }

  const upper = model.toUpperCase();
  for (const [prefix, marketingName] of ANDROID_MODEL_PREFIX_MAP) {
    if (upper.startsWith(prefix.toUpperCase())) {
      return `${marketingName} (${model})`;
    }
  }

  // Generic Samsung SM-* fallback
  if (upper.startsWith('SM-')) {
    return `Samsung Galaxy (${model})`;
  }

  return model;
}

function extractAndroidModelFromUa(ua: string): string {
  // Standard Android UA format: "Android 14; SM-S928B Build/UP1A..." or "Android 14; Pixel 8 Pro)"
  const match = ua.match(/Android\s+[\d.]+;\s*(?:[^;)]+;\s*)?([^;)]+?)(?:\s+Build\/|\))/i);
  if (!match || !match[1]) return '';
  const candidate = match[1].trim();
  if (
    !candidate ||
    candidate === 'K' ||
    /^(?:wv|Mobile|Tablet|en-[A-Z]{2}|si-LK)$/i.test(candidate)
  ) {
    return '';
  }
  return candidate.slice(0, 64);
}

function estimateIosDeviceModel(
  ua: string,
  hints?: ClientDeviceHints | null
): string {
  const isIpad = /iPad/i.test(ua);
  const rawW = Number(hints?.screenWidth) || 0;
  const rawH = Number(hints?.screenHeight) || 0;
  const dpr = Math.round(Number(hints?.devicePixelRatio) || 0);
  const shortSide = Math.min(rawW, rawH);
  const longSide = Math.max(rawW, rawH);
  const gpu = extractConciseGpuLabel(hints?.gpuRenderer);

  if (isIpad) {
    let label = 'iPad';
    if (shortSide === 1024 && longSide === 1366) label = 'iPad Pro 12.9"/13"';
    else if (shortSide === 834 && longSide === 1194) label = 'iPad Pro 11"';
    else if (shortSide === 820 && longSide === 1180) label = 'iPad Air / 10th gen';
    else if (shortSide === 744 && longSide === 1133) label = 'iPad mini';
    else if (shortSide === 810 && longSide === 1080) label = 'iPad (9th gen)';
    return gpu && /Apple M\d/i.test(gpu) ? `${label} · ${gpu}` : label;
  }

  let label = 'iPhone';
  if (shortSide === 440 && longSide === 956 && dpr >= 3) {
    label = 'iPhone 16 Pro Max';
  } else if (shortSide === 402 && longSide === 874 && dpr >= 3) {
    label = 'iPhone 16 Pro';
  } else if (shortSide === 430 && longSide === 932 && dpr >= 3) {
    label = 'iPhone 16 Plus / 15 Pro Max / 14 Pro Max';
  } else if (shortSide === 393 && longSide === 852 && dpr >= 3) {
    label = 'iPhone 16 / 15 / 15 Pro / 14 Pro';
  } else if (shortSide === 428 && longSide === 926 && dpr >= 3) {
    label = 'iPhone 14 Plus / 13 Pro Max / 12 Pro Max';
  } else if (shortSide === 390 && longSide === 844 && dpr >= 3) {
    label = 'iPhone 14 / 13 / 12';
  } else if (shortSide === 414 && longSide === 896 && dpr >= 3) {
    label = 'iPhone 11 Pro Max / XS Max';
  } else if (shortSide === 414 && longSide === 896 && dpr === 2) {
    label = 'iPhone 11 / XR';
  } else if (shortSide === 375 && longSide === 812 && dpr >= 3) {
    label = 'iPhone 13 mini / 12 mini / 11 Pro / X';
  } else if (shortSide === 375 && longSide === 667 && dpr === 2) {
    label = 'iPhone SE';
  } else if (shortSide === 414 && longSide === 736 && dpr >= 3) {
    label = 'iPhone 8 Plus';
  }

  return gpu ? `${label} · ${gpu}` : label;
}

/**
 * Resolves the most exact human-readable visitor device model from User-Agent,
 * Client Hints (`model`, `platform`, `platformVersion`, `architecture`, `bitness`),
 * screen geometry + DPR (for iPhone/iPad), and best-effort WebGL GPU renderer.
 */
export function resolveExactDeviceLabel(
  userAgent: string,
  clientHints?: ClientDeviceHints | null
): string {
  const ua = String(userAgent || '');
  const hints = clientHints || undefined;
  const hintPlatform = cleanDeviceToken(hints?.platform, 40).toLowerCase();
  const hintModel = cleanDeviceToken(hints?.model, 64);
  const hintArch = cleanDeviceToken(hints?.architecture, 24).toLowerCase();
  const hintBitness = cleanDeviceToken(hints?.bitness, 16);
  const gpu = extractConciseGpuLabel(hints?.gpuRenderer);

  // 1. iPhone / iPad
  if (/iPhone|iPad|iPod/i.test(ua) || hintPlatform === 'ios') {
    return estimateIosDeviceModel(ua, hints).slice(0, 120);
  }

  // 2. Android (exact model via Client Hints first, then UA fallback)
  if (/Android/i.test(ua) || hintPlatform === 'android') {
    const rawModel = (hintModel && hintModel !== 'K' ? hintModel : '') || extractAndroidModelFromUa(ua);
    const marketing = rawModel ? lookupAndroidMarketingName(rawModel) : '';
    const androidVerMatch = ua.match(/Android\s+(\d+(?:\.\d+)?)/i);
    const verSuffix = androidVerMatch ? ` · Android ${androidVerMatch[1]}` : '';
    if (marketing) {
      return `${marketing}${verSuffix}`.slice(0, 120);
    }
    return (/Mobile/i.test(ua) || hints?.mobile === true
      ? `Android Phone${verSuffix}`
      : `Android Tablet${verSuffix}`
    ).slice(0, 120);
  }

  // 3. Windows (distinguishes Windows 11 vs Windows 10 using Client Hints platformVersion >= 13)
  if (/Windows/i.test(ua) || hintPlatform === 'windows') {
    let winLabel = 'Windows';
    const pv = cleanDeviceToken(hints?.platformVersion, 32);
    const major = pv ? Number.parseInt(pv.split('.')[0] || '', 10) : Number.NaN;
    if (Number.isFinite(major)) {
      if (major >= 13) winLabel = 'Windows 11';
      else if (major >= 1) winLabel = 'Windows 10';
    } else if (/Windows NT 10\.0/i.test(ua)) {
      winLabel = 'Windows 10/11';
    } else if (/Windows NT 6\.3/i.test(ua)) {
      winLabel = 'Windows 8.1';
    } else if (/Windows NT 6\.1/i.test(ua)) {
      winLabel = 'Windows 7';
    }

    const archTag =
      hintArch === 'arm' || hintArch === 'arm64' || /ARM64/i.test(ua)
        ? 'ARM64'
        : hintBitness === '64' || /Win64|x64|WOW64/i.test(ua)
          ? 'x64'
          : hintBitness === '32'
            ? 'x86'
            : '';

    const base = archTag ? `${winLabel} (${archTag})` : winLabel;
    return (gpu ? `${base} · ${gpu}` : base).slice(0, 120);
  }

  // 4. macOS (distinguishes Apple Silicon vs Intel)
  if (/Macintosh|Mac OS X/i.test(ua) || hintPlatform === 'macos') {
    const isAppleSilicon =
      hintArch === 'arm' ||
      hintArch === 'arm64' ||
      /Apple\s+M\d|Apple\s+GPU/i.test(gpu || hints?.gpuRenderer || '');
    const isIntel =
      !isAppleSilicon &&
      (hintArch === 'x86' || /Intel/i.test(gpu || hints?.gpuRenderer || ''));
    const base = isAppleSilicon
      ? 'macOS (Apple Silicon)'
      : isIntel
        ? 'macOS (Intel)'
        : 'macOS';
    return (gpu ? `${base} · ${gpu}` : base).slice(0, 120);
  }

  // 5. ChromeOS
  if (/CrOS/i.test(ua) || hintPlatform === 'chromeos' || hintPlatform === 'chrome os') {
    return (gpu ? `Chromebook · ${gpu}` : 'Chromebook (ChromeOS)').slice(0, 120);
  }

  // 6. Linux
  if (/Linux/i.test(ua) || hintPlatform === 'linux') {
    const archTag =
      hintArch === 'arm' || hintArch === 'arm64' || /aarch64/i.test(ua)
        ? 'ARM64'
        : hintBitness === '64' || /x86_64/i.test(ua)
          ? 'x64'
          : '';
    const base = archTag ? `Linux (${archTag})` : 'Linux Desktop';
    return (gpu ? `${base} · ${gpu}` : base).slice(0, 120);
  }

  return (gpu ? `Desktop · ${gpu}` : 'Desktop').slice(0, 120);
}

