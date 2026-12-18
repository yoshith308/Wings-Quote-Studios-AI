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
