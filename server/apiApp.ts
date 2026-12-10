import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { sanitizeSvgMarkup } from '../src/utils/svgSanitizer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Multi-API Key Rotation & Failover Pool
export function getApiKeyPool(): string[] {
  const sources = [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_SECONDARY,
    process.env.GEMINI_API_KEY_BACKUP,
  ];
  const pool: string[] = [];
  for (const src of sources) {
    if (!src) continue;
    for (const part of src.split(',')) {
      const trimmed = part.trim();
      if (trimmed && !pool.includes(trimmed)) {
        pool.push(trimmed);
      }
    }
  }
  return pool;
}

let activeKeyIndex = 0;

export function getAiClient(overrideKey?: string): GoogleGenAI {
  const pool = getApiKeyPool();
  const apiKey = overrideKey || pool[activeKeyIndex % Math.max(1, pool.length)];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseModelJson<T>(rawText: string | undefined, fallback: T): T {
  if (!rawText) return fallback;
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

export async function runWithKeyRotation<T>(
  task: (ai: GoogleGenAI) => Promise<T>
): Promise<T> {
  const pool = getApiKeyPool();
  if (pool.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  let lastError: unknown = null;
  const maxAttempts = Math.max(pool.length, 2);

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const keyIdx = (activeKeyIndex + attempt) % pool.length;
    const ai = getAiClient(pool[keyIdx]);
    try {
      const result = await task(ai);
      activeKeyIndex = keyIdx;
      return result;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRotatable =
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('quota') ||
        msg.includes('high demand');
      if (!isRotatable) throw err;
      activeKeyIndex = (keyIdx + 1) % pool.length;
      if (attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
      }
    }
  }
  throw lastError || new Error('All configured Gemini API keys are temporarily busy.');
}

// Baseline currency rates relative to 1 LKR (Sri Lankan Rupee)
const FALLBACK_RATES_FROM_LKR: Record<string, number> = {
  LKR: 1,
  USD: 0.00338,
  EUR: 0.00312,
  GBP: 0.00266,
  AED: 0.01241,
  INR: 0.285,
  SGD: 0.00452,
  AUD: 0.00518,
  JPY: 0.51,
};

let cachedRates: { rates: Record<string, number>; updatedAt: string; source: string } = {
  rates: FALLBACK_RATES_FROM_LKR,
  updatedAt: new Date().toISOString(),
  source: 'baseline',
};

// Lightweight per-IP rate limiting middleware
function createRateLimiter(options: { windowMs: number; max: number; label: string }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const xff = req.headers['x-forwarded-for'];
    const rawIp =
      (Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : '') ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';
    const key = rawIp.trim();

    if (buckets.size > 2000) {
      for (const [ip, entry] of buckets.entries()) {
        if (entry.resetAt <= now) buckets.delete(ip);
      }
    }

    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Limit', String(options.max));
      res.setHeader('X-RateLimit-Remaining', String(options.max - 1));
      return next();
    }

    current.count += 1;
    const remaining = Math.max(0, options.max - current.count);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (current.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Too many ${options.label} requests. Please retry in ${retryAfterSec}s.`,
      });
    }

    return next();
  };
}

// Resolve Firebase Web API key dynamically (env or firebase-applet-config.json) for ID token verification
let cachedFirebaseApiKey: string | null | undefined;
function getFirebaseWebApiKey(): string | null {
  if (cachedFirebaseApiKey !== undefined) return cachedFirebaseApiKey;
  const fromEnv = (process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '').trim();
  if (fromEnv) {
    cachedFirebaseApiKey = fromEnv;
    return fromEnv;
  }
  const candidatePaths = [
    path.resolve(__dirname, '..', 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const cfgPath of candidatePaths) {
    try {
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
        if (typeof parsed.apiKey === 'string' && parsed.apiKey.trim()) {
          cachedFirebaseApiKey = parsed.apiKey.trim();
          return cachedFirebaseApiKey;
        }
      }
    } catch {
      // Ignore unreadable file
    }
  }
  cachedFirebaseApiKey = null;
  return null;
}

const verifiedTokenCache = new Map<string, { uid: string; expiresAt: number }>();

async function verifyFirebaseIdToken(req: express.Request): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 8192) return null;

  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const now = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    return cached.uid;
  }

  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { users?: Array<{ localId?: string }> };
    const uid = data.users?.[0]?.localId?.trim() || '';
    if (!uid) return null;

    if (verifiedTokenCache.size > 500) {
      for (const [k, v] of verifiedTokenCache.entries()) {
        if (v.expiresAt <= now) verifiedTokenCache.delete(k);
      }
    }
    verifiedTokenCache.set(tokenHash, { uid, expiresAt: now + 5 * 60 * 1000 });
    return uid;
  } catch {
    return null;
  }
}

function safeEqualStrings(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getHeaderOwnerToken(req: express.Request): string {
  const raw = req.headers['x-quote-owner-token'];
  const val = Array.isArray(raw) ? raw[0] : raw;
  return typeof val === 'string' ? val.trim().slice(0, 128) : '';
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function sanitizePresetDataForStorage(
  rawPreset: unknown
): Record<string, unknown> | undefined {
  if (!isPlainObject(rawPreset)) return undefined;
  const cloned: Record<string, unknown> = { ...rawPreset };
  if (isPlainObject(cloned.config)) {
    const cfg = { ...cloned.config };
    if (typeof cfg.bottomBorderSvg === 'string') {
      cfg.bottomBorderSvg = sanitizeSvgMarkup(cfg.bottomBorderSvg);
    }
    cloned.config = cfg;
  }
  return cloned;
}

function stripInternalSnapshotFields(
  snapshot: Record<string, unknown>
): Record<string, unknown> {
  const { _ownerToken: _omit, ...publicSafe } = snapshot;
  return publicSafe;
}

function canMutateSnapshot(
  existing: Record<string, unknown>,
  verifiedUid: string | null,
  suppliedOwnerToken: string
): boolean {
  const existingOwnerId =
    typeof existing.ownerId === 'string' ? existing.ownerId.trim() : '';
  const existingToken =
    typeof existing._ownerToken === 'string' ? existing._ownerToken.trim() : '';

  if (verifiedUid && existingOwnerId && existingOwnerId === verifiedUid) {
    return true;
  }
  if (existingToken && suppliedOwnerToken && safeEqualStrings(existingToken, suppliedOwnerToken)) {
    return true;
  }
  return false;
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '20mb' }));

  const aiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 60,
    label: 'AI',
  });
  const originStatusRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 60,
    label: 'origin status',
  });
  const publicQuotesRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 120,
    label: 'public quotation',
  });

  app.use('/api/ai', aiRateLimiter);
  app.use('/api/public-origin-status', originStatusRateLimiter);
  app.use('/api/public-quotes', publicQuotesRateLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Resilient server-side mirror for Live Public QR Quotation Snapshots
  const PUBLIC_QUOTES_FILE = path.join(os.tmpdir(), 'wings-public-quotes.json');
  const SHARE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
  const publicQuotesMap = new Map<string, Record<string, unknown>>();

  try {
    if (fs.existsSync(PUBLIC_QUOTES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PUBLIC_QUOTES_FILE, 'utf8')) as Record<
        string,
        Record<string, unknown>
      >;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (SHARE_ID_RE.test(k) && v && typeof v === 'object') {
            publicQuotesMap.set(k, v);
          }
        }
      }
    }
  } catch {
    // Start with empty cache if disk mirror is unreadable
  }

  const persistPublicQuotesMirror = () => {
    try {
      while (publicQuotesMap.size > 200) {
        const oldestKey = publicQuotesMap.keys().next().value;
        if (!oldestKey) break;
        publicQuotesMap.delete(oldestKey);
      }
      const obj = Object.fromEntries(publicQuotesMap.entries());
      fs.writeFileSync(PUBLIC_QUOTES_FILE, JSON.stringify(obj), 'utf8');
    } catch {
      // Non-fatal; in-memory mirror remains live
    }
  };

  app.post('/api/public-quotes', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!isPlainObject(body)) {
        return res.status(400).json({ error: 'Invalid JSON request body.' });
      }
      const shareId = typeof body.shareId === 'string' ? body.shareId.trim() : '';
      if (!SHARE_ID_RE.test(shareId)) {
        return res.status(400).json({ error: 'Invalid shareId format.' });
      }
      if (!isPlainObject(body.quoteData)) {
        return res.status(400).json({ error: 'Quotation snapshot payload is required.' });
      }

      const verifiedUid = await verifyFirebaseIdToken(req);
      const suppliedOwnerToken = getHeaderOwnerToken(req);
      const existing = publicQuotesMap.get(shareId);

      if (existing && !canMutateSnapshot(existing, verifiedUid, suppliedOwnerToken)) {
        return res.status(403).json({
          error: 'You are not authorized to modify this existing public quotation link.',
        });
      }

      // Allowlist fields strictly — never spread raw req.body
      const quoteNumber =
        typeof body.quoteNumber === 'string'
          ? body.quoteNumber.trim().slice(0, 120)
          : typeof body.quoteData.quoteNumber === 'string'
            ? body.quoteData.quoteNumber.trim().slice(0, 120)
            : 'WE-Q-OFFICIAL';

      const sanitizedPreset = sanitizePresetDataForStorage(body.presetData);
      const safeVerificationConfig = isPlainObject(body.verificationConfig)
        ? { ...body.verificationConfig }
        : undefined;

      // Bind ownerId securely: verified Firebase UID if authenticated, else preserve existing ownerId or ''
      const resolvedOwnerId = verifiedUid
        ? verifiedUid
        : existing && typeof existing.ownerId === 'string'
          ? existing.ownerId
          : '';

      const ownerToken =
        existing && typeof existing._ownerToken === 'string' && existing._ownerToken
          ? existing._ownerToken
          : crypto.randomBytes(24).toString('hex');

      const nowIso = new Date().toISOString();
      const stored: Record<string, unknown> = {
        shareId,
        ownerId: resolvedOwnerId,
        quoteNumber,
        quoteData: body.quoteData,
        ...(sanitizedPreset ? { presetData: sanitizedPreset } : {}),
        ...(safeVerificationConfig ? { verificationConfig: safeVerificationConfig } : {}),
        createdAt:
          existing && typeof existing.createdAt === 'string'
            ? existing.createdAt
            : typeof body.createdAt === 'string'
              ? body.createdAt
              : nowIso,
        updatedAt: nowIso,
        _ownerToken: ownerToken,
      };

      const serialized = JSON.stringify(stored);
      if (serialized.length > 1_200_000) {
        return res.status(413).json({ error: 'Snapshot payload exceeds 1.2MB limit.' });
      }

      publicQuotesMap.delete(shareId);
      publicQuotesMap.set(shareId, stored);
      persistPublicQuotesMirror();
      return res.json({ ok: true, shareId, ownerToken });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to store public quote';
      return res.status(500).json({ error: msg });
    }
  });

  app.post('/api/public-quotes/sync-verification-config', async (req, res) => {
    try {
      const body = req.body as
        | {
            ownerId?: string;
            shareIds?: string[];
            ownerTokens?: Record<string, string>;
            verificationConfig?: Record<string, unknown>;
          }
        | undefined;
      if (!isPlainObject(body) || !isPlainObject(body.verificationConfig)) {
        return res.status(400).json({ error: 'verificationConfig object is required.' });
      }

      const verifiedUid = await verifyFirebaseIdToken(req);
      const headerToken = getHeaderOwnerToken(req);
      const tokenMap: Record<string, string> = {};
      if (isPlainObject(body.ownerTokens)) {
        for (const [sid, tok] of Object.entries(body.ownerTokens)) {
          if (SHARE_ID_RE.test(sid) && typeof tok === 'string' && tok.trim()) {
            tokenMap[sid] = tok.trim().slice(0, 128);
          }
        }
      }

      if (!verifiedUid && !headerToken && Object.keys(tokenMap).length === 0) {
        return res.status(401).json({
          error: 'Authentication or valid owner token is required to sync verification config.',
        });
      }

      const explicitIds = new Set<string>(
        Array.isArray(body.shareIds)
          ? body.shareIds
              .map((id) => (typeof id === 'string' ? id.trim() : ''))
              .filter((id) => SHARE_ID_RE.test(id))
          : []
      );

      const nowIso = new Date().toISOString();
      const updatedShareIds: string[] = [];

      for (const [shareId, existing] of publicQuotesMap.entries()) {
        if (!isPlainObject(existing)) continue;

        const existingOwner =
          typeof existing.ownerId === 'string' ? existing.ownerId.trim() : '';
        const tokenForShare = tokenMap[shareId] || headerToken;
        const authorized = canMutateSnapshot(existing, verifiedUid, tokenForShare);
        if (!authorized) continue;

        const matchesOwner = Boolean(verifiedUid && existingOwner && existingOwner === verifiedUid);
        const matchesExplicitOrToken = explicitIds.has(shareId) || Boolean(tokenMap[shareId]);
        if (!matchesOwner && !matchesExplicitOrToken) continue;

        publicQuotesMap.set(shareId, {
          ...existing,
          shareId,
          createdAt: existing.createdAt,
          verificationConfig: { ...body.verificationConfig },
          updatedAt: nowIso,
        });
        updatedShareIds.push(shareId);
      }

      if (updatedShareIds.length > 0) {
        persistPublicQuotesMirror();
      }

      return res.json({
        ok: true,
        updatedCount: updatedShareIds.length,
        updatedShareIds,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to sync verification config';
      return res.status(500).json({ error: msg });
    }
  });

  app.get('/api/public-quotes/:shareId', (req, res) => {
    const shareId = String(req.params.shareId || '').trim();
    if (!SHARE_ID_RE.test(shareId)) {
      return res.status(400).json({ error: 'Invalid shareId format.' });
    }
    const found = publicQuotesMap.get(shareId);
    if (!found) {
      return res.status(404).json({ error: 'Quotation snapshot not found.' });
    }
    return res.json(stripInternalSnapshotFields(found));
  });

  app.delete('/api/public-quotes/:shareId', async (req, res) => {
    const shareId = String(req.params.shareId || '').trim();
    if (!SHARE_ID_RE.test(shareId)) {
      return res.status(400).json({ error: 'Invalid shareId format.' });
    }
    const existing = publicQuotesMap.get(shareId);
    if (!existing) {
      return res.json({ ok: true, shareId, removed: false });
    }

    const verifiedUid = await verifyFirebaseIdToken(req);
    const suppliedOwnerToken = getHeaderOwnerToken(req);
    if (!canMutateSnapshot(existing, verifiedUid, suppliedOwnerToken)) {
      return res.status(403).json({
        error: 'You are not authorized to delete this public quotation snapshot.',
      });
    }

    const existed = publicQuotesMap.delete(shareId);
    if (existed) {
      persistPublicQuotesMirror();
    }
    return res.json({ ok: true, shareId, removed: existed });
  });

  // Cached reachability check for AI Studio shared preview URLs (`ais-pre-*.run.app`)
  const publicOriginProbeCache = new Map<
    string,
    {
      checkedAt: number;
      sharedReachable: boolean;
      sharedHttpStatus: number | null;
    }
  >();

  app.get('/api/public-origin-status', async (req, res) => {
    try {
      const rawOrigin = String(req.query.origin || '').trim();
      const envAppUrl = (process.env.APP_URL || '').trim();
      const envSharedUrl = (process.env.SHARED_APP_URL || '').trim();
      const fallbackPort = Number(process.env.PORT) || 3000;

      let currentOrigin = '';
      try {
        const parsed = new URL(rawOrigin || envAppUrl || `http://localhost:${fallbackPort}`);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          currentOrigin = `${parsed.protocol}//${parsed.host}`;
        }
      } catch {
        currentOrigin = '';
      }

      if (!currentOrigin) {
        return res.status(400).json({ error: 'Valid origin parameter is required.' });
      }

      const parsedCurrent = new URL(currentOrigin);
      const isAisDev = /^ais-dev-[a-z0-9.-]+\.run\.app$/i.test(parsedCurrent.hostname);

      // Only probe a strictly validated `ais-pre-*.run.app` or explicit `SHARED_APP_URL`
      let sharedCandidate: string | null = null;
      if (envSharedUrl) {
        try {
          const parsedShared = new URL(envSharedUrl);
          if (parsedShared.protocol === 'https:' || parsedShared.protocol === 'http:') {
            sharedCandidate = `${parsedShared.protocol}//${parsedShared.host}`;
          }
        } catch {
          sharedCandidate = null;
        }
      } else if (isAisDev) {
        const candidateHost = parsedCurrent.hostname.replace(/^ais-dev-/i, 'ais-pre-');
        if (/^ais-pre-[a-z0-9.-]+\.run\.app$/i.test(candidateHost)) {
          sharedCandidate = `${parsedCurrent.protocol}//${candidateHost}`;
        }
      }

      if (!sharedCandidate || sharedCandidate === currentOrigin) {
        return res.json({
          currentOrigin,
          sharedCandidate: null,
          sharedReachable: false,
          sharedHttpStatus: null,
          recommendedOrigin: currentOrigin,
          reason: 'direct_origin',
        });
      }

      const now = Date.now();
      const cached = publicOriginProbeCache.get(sharedCandidate);
      if (cached && now - cached.checkedAt < 60_000) {
        return res.json({
          currentOrigin,
          sharedCandidate,
          sharedReachable: cached.sharedReachable,
          sharedHttpStatus: cached.sharedHttpStatus,
          recommendedOrigin: cached.sharedReachable ? sharedCandidate : currentOrigin,
          reason: cached.sharedReachable ? 'shared_live' : 'shared_not_published_404',
        });
      }

      let sharedReachable = false;
      let sharedHttpStatus: number | null = null;
      try {
        const probeRes = await fetch(`${sharedCandidate}/`, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(3000),
        });
        sharedHttpStatus = probeRes.status;
        sharedReachable = probeRes.status >= 200 && probeRes.status < 400;
      } catch {
        sharedReachable = false;
        sharedHttpStatus = null;
      }

      publicOriginProbeCache.set(sharedCandidate, {
        checkedAt: now,
        sharedReachable,
        sharedHttpStatus,
      });

      return res.json({
        currentOrigin,
        sharedCandidate,
        sharedReachable,
        sharedHttpStatus,
        recommendedOrigin: sharedReachable ? sharedCandidate : currentOrigin,
        reason: sharedReachable ? 'shared_live' : 'shared_not_published_404',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Origin status check failed';
      return res.status(500).json({ error: msg });
    }
  });

  // Live currency conversion anchored to LKR (Sri Lankan Rupees)
  app.get('/api/rates', async (_req, res) => {
    try {
      const ageMs = Date.now() - new Date(cachedRates.updatedAt).getTime();
      if (cachedRates.source === 'live' && ageMs < 1000 * 60 * 30) {
        return res.json(cachedRates);
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const upstream = await fetch('https://open.er-api.com/v6/latest/LKR', {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (upstream.ok) {
        const json = (await upstream.json()) as { rates?: Record<string, number> };
        if (json.rates && json.rates.USD) {
          const picked: Record<string, number> = { LKR: 1 };
          for (const code of Object.keys(FALLBACK_RATES_FROM_LKR)) {
            if (typeof json.rates[code] === 'number') {
              picked[code] = json.rates[code];
            } else {
              picked[code] = FALLBACK_RATES_FROM_LKR[code];
            }
          }
          cachedRates = {
            rates: picked,
            updatedAt: new Date().toISOString(),
            source: 'live',
          };
          return res.json(cachedRates);
        }
      }
    } catch {
      // Fall back to baseline LKR rates cleanly
    }
    res.json(cachedRates);
  });

  // Autonomous AI Assistant + Virtual Cursor Planner (routed through key rotation)
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const {
        messages = [],
        customers = [],
        items = [],
        presets = [],
        activeTab = 'builder',
        highThinking = false,
      } = req.body as {
        messages: { role: string; text: string }[];
        customers: { id: string; businessName: string; contactPerson: string; email?: string }[];
        items: { id: string; name: string; sku: string; unitPrice: number; unit: string }[];
        presets: { id: string; name: string }[];
        activeTab: string;
        highThinking?: boolean;
      };

      const systemInstruction = `You are the Wings Enterprises Autonomous Quotation & Operations AI Agent.
You control a real visual virtual cursor on the user's screen and can navigate tabs, select CRM clients, add catalog items to the active quotation, switch themes, and trigger exports.
Always respond in structured JSON matching the responseSchema.

Current workspace context:
- Active Tab: ${activeTab}
- Available CRM Clients (${customers.length}): ${JSON.stringify(customers.slice(0, 40))}
- Available Catalog Items (${items.length}): ${JSON.stringify(items.slice(0, 40))}
- Available A4 Presets (${presets.length}): ${JSON.stringify(presets.slice(0, 20))}

Rules:
1. If the user asks to create or build a quotation and did NOT specify a client yet (and there is at least 1 CRM client), set promptType to "select_crm" and ask them clearly to pick the CRM client from the interactive selector box below.
2. If the user asks to add items or build a quote and did NOT specify which catalog items (and items exist), set promptType to "select_items" and invite them to pick items from the selector box.
3. If the user names a client and/or items (or gives explicit instructions to create a quotation for a client/items), generate concrete cursorActions steps: e.g., navigate to "builder", select_crm (with targetId), add_item (with targetId & quantity), set_preset (if asked), or save_quote.
4. Keep "reply" concise, professional, and ready to be read aloud by TTS (1-3 clear sentences).`;

      const transcript = messages
        .slice(-12)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
        .join('\n');

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: transcript || 'Hello, help me prepare a quotation.',
          config: {
            systemInstruction,
            thinkingConfig: {
              thinkingLevel: highThinking ? ThinkingLevel.HIGH : ThinkingLevel.LOW,
            },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                reply: { type: Type.STRING, description: 'Natural concise response to display and optionally speak.' },
                promptType: {
                  type: Type.STRING,
                  description: 'Either "none", "select_crm", or "select_items" to display an always-open interactive selection box.',
                },
                cursorActions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      type: {
                        type: Type.STRING,
                        description:
                          'One of: navigate, select_crm, add_item, set_preset, toggle_theme, save_quote, open_export, open_qr',
                      },
                      targetId: { type: Type.STRING, description: 'Tab id, customer id, item id, or preset id' },
                      label: { type: Type.STRING, description: 'Short label displayed beside the virtual cursor' },
                      quantity: { type: Type.NUMBER, description: 'Optional quantity when adding an item' },
                    },
                    required: ['type', 'label'],
                  },
                },
              },
              required: ['reply', 'promptType', 'cursorActions'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI chat failed';
      res.status(500).json({ error: msg });
    }
  });

  // AI Generate A4 Template Preset (routed through key rotation + SVG sanitized)
  app.post('/api/ai/generate-preset', async (req, res) => {
    try {
      const { prompt, styleHint = 'Industrial Executive', companyName = 'Wings Enterprises' } = req.body as {
        prompt: string;
        styleHint?: string;
        companyName?: string;
      };

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Design a distinctive, enterprise-grade A4 quotation & letterhead template layout for "${companyName}".
Style direction: ${styleHint}.
User brief: ${prompt || 'Modern industrial manufacturing & PPE distribution letterhead with crisp cyan/navy accents and clean table structure'}.
Return valid JSON with palette hex codes, layout style, tags, typography, terms, and a sleek, self-contained decorative bottom border SVG (viewBox="0 0 800 44", clean geometric bands/waves using the accent colors, no <script> tags, no external links).`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                category: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                accentColor: { type: Type.STRING },
                secondaryColor: { type: Type.STRING },
                layoutStyle: { type: Type.STRING, description: 'One of: official, liquid-glass, executive, minimal, bold-industrial' },
                headerBannerStyle: { type: Type.STRING, description: 'One of: split, top-band, frosted-card, minimal-line' },
                paymentTerms: { type: Type.STRING },
                footerDisclaimer: { type: Type.STRING },
                watermarkText: { type: Type.STRING },
                bottomBorderSvg: { type: Type.STRING, description: 'Clean standalone SVG markup for the A4 bottom border (viewBox 0 0 800 44).' },
                designRationale: { type: Type.STRING },
              },
              required: [
                'name',
                'category',
                'tags',
                'accentColor',
                'secondaryColor',
                'layoutStyle',
                'headerBannerStyle',
                'paymentTerms',
                'footerDisclaimer',
                'watermarkText',
                'bottomBorderSvg',
                'designRationale',
              ],
            },
          },
        })
      );

      const design = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      if (typeof design.bottomBorderSvg === 'string') {
        design.bottomBorderSvg = sanitizeSvgMarkup(design.bottomBorderSvg);
      }
      res.json(design);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to generate AI preset';
      res.status(500).json({ error: msg });
    }
  });

  // Analyze Uploaded Empty Letterhead Image -> Auto-Convert to Editable A4 Quotation Preset (routed through key rotation)
  const handleAnalyzeLetterhead = async (req: express.Request, res: express.Response) => {
    try {
      const { imageBase64, mimeType = 'image/png', fileName = 'Uploaded Letterhead' } = req.body as {
        imageBase64: string;
        mimeType?: string;
        fileName?: string;
      };

      if (!imageBase64) {
        return res.status(400).json({ error: 'No image data provided.' });
      }

      const rawBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: rawBase64,
                },
              },
              {
                text: `Analyze this uploaded company letterhead or quotation template image ("${fileName}").
Extract:
1. Suggested preset name & category
2. Primary brand accent hex color and secondary hex color detected from the letterhead artwork
3. Safe content padding in millimeters so dynamic quotation content sits cleanly inside the empty area without colliding with the letterhead's printed top header or bottom footer (topPaddingMm between 28 and 78, bottomPaddingMm between 20 and 55)
4. Any detected company name, phone, email, or address (if blank, leave empty string — do NOT copy sample quotation line item text!)
5. Suggested tags and a 1-sentence summary of the layout zones.`,
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                presetName: { type: Type.STRING },
                category: { type: Type.STRING },
                accentColor: { type: Type.STRING },
                secondaryColor: { type: Type.STRING },
                topPaddingMm: { type: Type.NUMBER },
                bottomPaddingMm: { type: Type.NUMBER },
                detectedCompanyName: { type: Type.STRING },
                detectedPhone: { type: Type.STRING },
                detectedEmail: { type: Type.STRING },
                detectedAddress: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                layoutSummary: { type: Type.STRING },
              },
              required: [
                'presetName',
                'category',
                'accentColor',
                'secondaryColor',
                'topPaddingMm',
                'bottomPaddingMm',
                'tags',
                'layoutSummary',
              ],
            },
          },
        })
      );

      const analysis = JSON.parse((response.text ?? '{}').trim());
      res.json(analysis);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Letterhead image analysis failed';
      res.status(500).json({ error: msg });
    }
  };
  app.post('/api/ai/analyze-letterhead', handleAnalyzeLetterhead);
  app.post('/api/ai/analyze-template', handleAnalyzeLetterhead);

  // AI Inventory Forecasting Engine (routed through key rotation + model failover)
  const handleInventoryForecast = async (req: express.Request, res: express.Response) => {
    try {
      const { items = [], quotations = [], baselineWarnings = [] } = req.body as {
        items: unknown[];
        quotations: unknown[];
        baselineWarnings?: unknown[];
      };

      const forecastPrompt = `You are an industrial supply-chain and raw-material forecasting engine for Wings Enterprises (industrial glove manufacturing & PPE distribution: knitted gloves, nylon gloves, cotton gloves, nitrile coated gloves).
Analyze the historical quotation demand, current catalog stock levels, and baseline stock-out alerts below to produce:
1. "summary": crisp executive 2-3 sentence demand & inventory outlook.
2. "stockOutWarnings": prioritized stock-out warnings with itemName, sku, currentStock, quotedDemand, severity ("Critical", "High", "Medium", or "Low"), daysUntilStockout, recommendedOrderQty, and warningReason.
3. "rawMaterialRequirements": concrete upcoming raw material purchase requirements (such as 7G/10G cotton yarn, 13G/15G nylon filament yarn, nitrile/PU dipping compound, PVC grip dot resin, elastic spandex cuff yarn, export corrugated cartons) with materialName, category, estimatedQuantity, unit, targetOrderBy (e.g. "Within 7 days"), linkedProducts, and rationale.
4. "procurementRecommendations": 3-4 actionable supplier ordering and safety-stock steps.

Catalog Items: ${JSON.stringify(items.slice(0, 50))}
Historical Quotations: ${JSON.stringify(quotations.slice(0, 40))}
Baseline Stock-Out Risk Signals: ${JSON.stringify(baselineWarnings.slice(0, 20))}

If catalog or quotation history is still small, provide tailored baseline procurement forecasts for knitted, nylon, cotton, and nitrile glove production lines while clearly noting that estimates will refine as more quotations are saved.`;

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          stockOutWarnings: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                itemName: { type: Type.STRING },
                sku: { type: Type.STRING },
                currentStock: { type: Type.NUMBER },
                quotedDemand: { type: Type.NUMBER },
                severity: { type: Type.STRING, description: 'Critical, High, Medium, or Low' },
                daysUntilStockout: { type: Type.NUMBER },
                recommendedOrderQty: { type: Type.NUMBER },
                warningReason: { type: Type.STRING },
              },
              required: [
                'itemName',
                'severity',
                'daysUntilStockout',
                'recommendedOrderQty',
                'warningReason',
              ],
            },
          },
          rawMaterialRequirements: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                materialName: { type: Type.STRING },
                category: { type: Type.STRING },
                estimatedQuantity: { type: Type.NUMBER },
                unit: { type: Type.STRING },
                targetOrderBy: { type: Type.STRING },
                linkedProducts: { type: Type.ARRAY, items: { type: Type.STRING } },
                rationale: { type: Type.STRING },
              },
              required: [
                'materialName',
                'category',
                'estimatedQuantity',
                'unit',
                'targetOrderBy',
                'linkedProducts',
                'rationale',
              ],
            },
          },
          procurementRecommendations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'summary',
          'stockOutWarnings',
          'rawMaterialRequirements',
          'procurementRecommendations',
        ],
      };

      const candidateModels: { model: string; useThinking: boolean }[] = [
        { model: 'gemini-4-hydrogen', useThinking: true },
        { model: 'gemini-3.1-flash-lite', useThinking: false },
      ];

      let responseText: string | undefined;
      let lastError: unknown = null;

      for (const candidate of candidateModels) {
        try {
          const response = await runWithKeyRotation((ai) =>
            ai.models.generateContent({
              model: candidate.model,
              contents: forecastPrompt,
              config: {
                ...(candidate.useThinking
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } }
                  : {}),
                responseMimeType: 'application/json',
                responseSchema,
              },
            })
          );
          responseText = response.text;
          if (responseText) break;
        } catch (err) {
          lastError = err;
          const raw = err instanceof Error ? err.message : String(err);
          const isTransient =
            raw.includes('503') ||
            raw.includes('429') ||
            raw.includes('UNAVAILABLE') ||
            raw.includes('RESOURCE_EXHAUSTED') ||
            raw.includes('high demand');
          if (!isTransient) throw err;
        }
      }

      if (!responseText) {
        throw lastError || new Error('AI forecasting service is temporarily busy. Please retry.');
      }

      res.json(JSON.parse(responseText.trim()));
    } catch (error) {
      let msg = error instanceof Error ? error.message : 'Inventory forecast failed';
      try {
        const parsed = JSON.parse(msg) as { error?: { message?: string } };
        if (parsed?.error?.message) msg = parsed.error.message;
      } catch {
        // Keep plain message
      }
      res.status(503).json({ error: msg });
    }
  };
  app.post('/api/ai/forecast', handleInventoryForecast);
  app.post('/api/ai/inventory-forecast', handleInventoryForecast);

  // Real Client-Facing AI Agent for the Public QR Verification Website (routed through key rotation)
  app.post('/api/ai/public-quote-agent', async (req, res) => {
    try {
      const { question, quoteData, presetData, history = [] } = req.body as {
        question: string;
        quoteData: unknown;
        presetData: unknown;
        history?: { role: string; text: string }[];
      };

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `${history.map((h) => `${h.role}: ${h.text}`).join('\n')}\nClient question: ${question}`,
          config: {
            systemInstruction: `You are the official verified client support agent on the live QR Quotation Verification Portal.
Answer the client's question accurately, politely, and concisely using ONLY the verified quotation data below. Never invent prices, discounts, or terms not present in the quotation.
Quotation Data: ${JSON.stringify(quoteData)}
Preset / Terms Data: ${JSON.stringify(presetData)}`,
          },
        })
      );

      res.json({ reply: response.text ?? 'Please refer to the verified quotation document above.' });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Public quote agent failed';
      res.status(500).json({ error: msg });
    }
  });

  // Public Quote Q&A Concierge (with Volume Multiplier & Currency Simulator context)
  app.post('/api/ai/public-quote-qa', async (req, res) => {
    try {
      const {
        question,
        quoteData,
        presetData,
        volumeMultiplier = 1,
        displayCurrency,
        history = [],
      } = req.body as {
        question: string;
        quoteData: unknown;
        presetData: unknown;
        volumeMultiplier?: number;
        displayCurrency?: string;
        history?: { role: string; text: string }[];
      };

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `${history.map((h) => `${h.role}: ${h.text}`).join('\n')}\nClient question: ${question}`,
          config: {
            systemInstruction: `You are the official verified client concierge on the Wings Quote Studio live QR portal.
Answer accurately, politely, and concisely using ONLY the verified quotation data below.
Active client simulator context: Volume Multiplier = ${volumeMultiplier}x, Preview Currency = ${displayCurrency || 'Quotation Default'}.
If the client asks about scaled order volumes, compute exact multiplied quantities and subtotals accurately.
Quotation Data: ${JSON.stringify(quoteData)}
Preset / Terms Data: ${JSON.stringify(presetData)}`,
          },
        })
      );

      res.json({ reply: response.text ?? 'Please refer to the verified quotation document above.' });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Public quote concierge failed';
      res.status(500).json({ error: msg });
    }
  });

  // AI Catalog Spec Auto-Fill (/api/ai/catalog-enrich)
  app.post('/api/ai/catalog-enrich', async (req, res) => {
    try {
      const { name, category = 'Industrial Gloves', sku = '' } = req.body as {
        name: string;
        category?: string;
        sku?: string;
      };
      if (!name?.trim()) {
        return res.status(400).json({ error: 'Product name is required to enrich specs.' });
      }

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Generate realistic industrial manufacturing specifications for this product:
Product Name: ${name}
Category: ${category}
SKU: ${sku || 'N/A'}
Return JSON with realistic weight (e.g. "65g/pair · 13G"), materialComposition (e.g. "13-Gauge Seamless Nylon Liner with Micro-Foam NBR Nitrile Palm Dip"), metadataSummary (EN388 cut/abrasion compliance, carton packing qty, industrial application), and suggestedUnit (Pair, Box, Carton, Doz, or Kg).`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                weight: { type: Type.STRING },
                materialComposition: { type: Type.STRING },
                metadataSummary: { type: Type.STRING },
                suggestedUnit: { type: Type.STRING },
              },
              required: ['weight', 'materialComposition', 'metadataSummary', 'suggestedUnit'],
            },
          },
        })
      );

      res.json(
        parseModelJson(response.text, {
          weight: '60g/pair',
          materialComposition: 'Industrial Grade Protective Liner',
          metadataSummary: 'EN388 industrial compliance; export carton packed.',
          suggestedUnit: 'Pair',
        })
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI spec enrichment failed';
      res.status(500).json({ error: msg });
    }
  });

  // AI CRM Follow-Up Email Drafter (/api/ai/crm-followup-email)
  app.post('/api/ai/crm-followup-email', async (req, res) => {
    try {
      const {
        customerName,
        contactPerson,
        quoteNumber,
        grandTotalDisplay,
        status,
        ageDays,
        companyName = 'Wings Enterprises',
      } = req.body as {
        customerName: string;
        contactPerson?: string;
        quoteNumber: string;
        grandTotalDisplay: string;
        status: string;
        ageDays: number;
        companyName?: string;
      };

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Draft a crisp, persuasive B2B industrial follow-up email from ${companyName} to ${contactPerson || 'Procurement Team'} at ${customerName}.
Quotation #: ${quoteNumber}
Current Value: ${grandTotalDisplay}
Current Status: ${status} (${ageDays} days since last update)
Return JSON with "subject" and "body" (professional plain text, 100-140 words, offering sample dispatch or volume tier confirmation).`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                subject: { type: Type.STRING },
                body: { type: Type.STRING },
              },
              required: ['subject', 'body'],
            },
          },
        })
      );

      res.json(
        parseModelJson(response.text, {
          subject: `Follow-Up: Quotation ${quoteNumber} — ${companyName}`,
          body: `Dear ${contactPerson || 'Procurement Team'},\n\nFollowing up on our quotation ${quoteNumber} (${grandTotalDisplay}) for ${customerName}. Please let us know if you need product samples or revised delivery scheduling.\n\nBest regards,\n${companyName}`,
        })
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Follow-up email drafting failed';
      res.status(500).json({ error: msg });
    }
  });

  // AI Smart Quote Composer (/api/ai/quote-compose)
  app.post('/api/ai/quote-compose', async (req, res) => {
    try {
      const { brief, items = [], customers = [] } = req.body as {
        brief: string;
        items: { id: string; name: string; sku: string; unitPrice: number; unit: string }[];
        customers: { id: string; businessName: string }[];
      };

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Convert this industrial sales brief into structured quotation items and terms.
Brief: ${brief}
Available Catalog Items: ${JSON.stringify(items.slice(0, 50))}
Available CRM Customers: ${JSON.stringify(customers.slice(0, 30))}
Match existing catalogItemId/customerId whenever possible; if an item is not in catalog, provide realistic industrial name, sku, unit, quantity, unitPriceLkr, and discountPercent.`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                matchedCustomerId: { type: Type.STRING },
                customerName: { type: Type.STRING },
                paymentTerms: { type: Type.STRING },
                notes: { type: Type.STRING },
                lineItems: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      catalogItemId: { type: Type.STRING },
                      name: { type: Type.STRING },
                      sku: { type: Type.STRING },
                      quantity: { type: Type.NUMBER },
                      unit: { type: Type.STRING },
                      unitPriceLkr: { type: Type.NUMBER },
                      discountPercent: { type: Type.NUMBER },
                    },
                    required: ['name', 'sku', 'quantity', 'unit', 'unitPriceLkr', 'discountPercent'],
                  },
                },
              },
              required: ['lineItems'],
            },
          },
        })
      );

      res.json(parseModelJson(response.text, { lineItems: [] }));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI quote composition failed';
      res.status(500).json({ error: msg });
    }
  });

  // Multimodal RFQ Scanner (/api/ai/rfq-extract)
  app.post('/api/ai/rfq-extract', async (req, res) => {
    try {
      const { text = '', imageBase64 = '', mimeType = 'image/png' } = req.body as {
        text?: string;
        imageBase64?: string;
        mimeType?: string;
      };
      if (!text.trim() && !imageBase64) {
        return res.status(400).json({ error: 'Provide RFQ text or upload an RFQ/PO image.' });
      }

      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      if (imageBase64) {
        const raw = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
        parts.push({ inlineData: { mimeType, data: raw } });
      }
      parts.push({
        text: `Extract customer details and requested industrial line items from this buyer RFQ/WhatsApp inquiry/PO.
${text ? `Buyer message:\n${text}` : ''}
Return structured JSON with customerName, contactPerson, customerEmail, customerPhone, notes, and lineItems (name, sku, quantity, unit, unitPriceLkr).`,
      });

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                customerName: { type: Type.STRING },
                contactPerson: { type: Type.STRING },
                customerEmail: { type: Type.STRING },
                customerPhone: { type: Type.STRING },
                notes: { type: Type.STRING },
                lineItems: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      sku: { type: Type.STRING },
                      quantity: { type: Type.NUMBER },
                      unit: { type: Type.STRING },
                      unitPriceLkr: { type: Type.NUMBER },
                    },
                    required: ['name', 'quantity', 'unit'],
                  },
                },
              },
              required: ['lineItems'],
            },
          },
        })
      );

      res.json(parseModelJson(response.text, { lineItems: [] }));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'RFQ extraction failed';
      res.status(500).json({ error: msg });
    }
  });

  // Live AI Margin & Commercial Risk Audit (/api/ai/quote-margin-risk & /api/ai/deal-audit)
  // Never fabricates fake metrics on failure — returns HTTP 503 with clear error message.
  const handleDealAudit = async (req: express.Request, res: express.Response) => {
    try {
      const { quotation } = req.body as { quotation: unknown };
      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Audit this industrial manufacturing quotation for gross margin health, commercial risk, pricing optimization, and protective contract clauses:
${JSON.stringify(quotation)}
Return structured JSON with estimatedMarginPercent (0-100), riskScore (0-100 where 0 is safest), riskLevel ("Low", "Medium", or "High"), summary, pricingTips (array of 3 concise tips), and protectiveClauses (array of 2 short legal clauses).`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                estimatedMarginPercent: { type: Type.NUMBER },
                riskScore: { type: Type.NUMBER },
                riskLevel: { type: Type.STRING },
                summary: { type: Type.STRING },
                pricingTips: { type: Type.ARRAY, items: { type: Type.STRING } },
                protectiveClauses: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'estimatedMarginPercent',
                'riskScore',
                'riskLevel',
                'summary',
                'pricingTips',
                'protectiveClauses',
              ],
            },
          },
        })
      );

      const parsed = parseModelJson<Record<string, unknown> | null>(response.text, null);
      if (
        !parsed ||
        typeof parsed.estimatedMarginPercent !== 'number' ||
        typeof parsed.riskScore !== 'number'
      ) {
        return res.status(503).json({
          error: 'AI deal audit returned an incomplete response. Please try again.',
        });
      }

      return res.json(parsed);
    } catch (error) {
      const msg =
        error instanceof Error && error.message
          ? error.message
          : 'AI deal audit is temporarily unavailable. Please try again.';
      return res.status(503).json({ error: msg });
    }
  };

  app.post('/api/ai/quote-margin-risk', handleDealAudit);
  app.post('/api/ai/deal-audit', handleDealAudit);

  // Voice-to-Quote Natural Dictation Converter (/api/ai/voice-to-quote)
  app.post('/api/ai/voice-to-quote', async (req, res) => {
    try {
      const { transcript = '', items = [], customers = [] } = req.body as {
        transcript: string;
        items: { id: string; name: string; sku: string; unitPrice: number; unit: string }[];
        customers: { id: string; businessName: string }[];
      };

      if (!transcript.trim()) {
        return res.status(400).json({ error: 'Spoken transcript is required.' });
      }

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Convert this spoken industrial sales dictation into structured quotation line items, customer selection, payment terms, and delivery notes.
Spoken Transcript: "${transcript}"
Available Catalog Items: ${JSON.stringify(items.slice(0, 50))}
Available CRM Customers: ${JSON.stringify(customers.slice(0, 30))}
Match existing catalogItemId/customerId whenever possible; infer realistic industrial glove SKU/unit/price if not listed.`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                matchedCustomerId: { type: Type.STRING },
                customerName: { type: Type.STRING },
                paymentTerms: { type: Type.STRING },
                notes: { type: Type.STRING },
                lineItems: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      catalogItemId: { type: Type.STRING },
                      name: { type: Type.STRING },
                      sku: { type: Type.STRING },
                      quantity: { type: Type.NUMBER },
                      unit: { type: Type.STRING },
                      unitPriceLkr: { type: Type.NUMBER },
                      discountPercent: { type: Type.NUMBER },
                    },
                    required: ['name', 'sku', 'quantity', 'unit', 'unitPriceLkr', 'discountPercent'],
                  },
                },
              },
              required: ['lineItems'],
            },
          },
        })
      );

      res.json(parseModelJson(response.text, { lineItems: [] }));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Voice-to-Quote conversion failed';
      res.status(500).json({ error: msg });
    }
  });

  // Voice Memo AI Audio Transcription for Line Items & Customer Requests (/api/ai/transcribe-voice-memo)
  app.post('/api/ai/transcribe-voice-memo', async (req, res) => {
    try {
      const {
        audioBase64 = '',
        mimeType = 'audio/webm',
        targetType = 'customer_request',
        targetLabel = 'Customer Request',
        targetSku = '',
        durationSec = 0,
        documentNumber = '',
        customerName = '',
      } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        targetType?: 'line_item' | 'customer_request';
        targetLabel?: string;
        targetSku?: string;
        durationSec?: number;
        documentNumber?: string;
        customerName?: string;
      };

      const strippedBase64 = String(audioBase64)
        .replace(/^data:audio\/[a-z0-9.+-]+(?:;[^,]*)?;base64,/i, '')
        .trim();

      if (!strippedBase64) {
        return res.status(400).json({ error: 'Audio recording data is required.' });
      }

      const decodedBytes = Buffer.from(strippedBase64, 'base64').length;
      if (decodedBytes <= 0) {
        return res.status(400).json({ error: 'Uploaded audio clip is empty.' });
      }
      if (decodedBytes > 10 * 1024 * 1024) {
        return res.status(400).json({ error: 'Audio clip exceeds the 10 MB limit.' });
      }

      const rawBaseMime = String(mimeType || 'audio/webm')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const normalizedMimeType =
        rawBaseMime === 'audio/wave' || rawBaseMime === 'audio/x-wav'
          ? 'audio/wav'
          : rawBaseMime === 'audio/mpeg'
            ? 'audio/mp3'
            : rawBaseMime === 'audio/x-m4a' || rawBaseMime === 'audio/m4a'
              ? 'audio/mp4'
              : rawBaseMime || 'audio/webm';

      const allowedMimes = new Set([
        'audio/webm',
        'audio/wav',
        'audio/mp3',
        'audio/ogg',
        'audio/mp4',
        'audio/aac',
        'audio/flac',
      ]);
      if (!allowedMimes.has(normalizedMimeType)) {
        return res.status(400).json({
          error: `Unsupported audio format (${rawBaseMime}). Use WEBM, WAV, MP3, M4A, or OGG.`,
        });
      }

      const audioPart = {
        inlineData: {
          mimeType: normalizedMimeType,
          data: strippedBase64,
        },
      };

      const contextHint =
        targetType === 'line_item'
          ? `Line item "${targetLabel}"${targetSku ? ` (SKU: ${targetSku})` : ''}`
          : `Customer request for "${customerName || targetLabel}"`;

      const transcribeRes = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              audioPart,
              {
                text: `Transcribe this spoken business voice memo accurately. Context: ${contextHint}${documentNumber ? ` on document ${documentNumber}` : ''}. Preserve product specifications, quantities, prices, dates, SKUs, and special customer instructions verbatim. Return only the clean transcript text.`,
              },
            ],
          },
        })
      );

      const transcript = (transcribeRes.text || '').trim();
      if (!transcript) {
        return res.status(422).json({
          error:
            'No speech could be detected in the audio clip. Please speak clearly and try recording again.',
        });
      }

      let summary = '';
      let actionItems: string[] = [];

      try {
        const structureRes = await runWithKeyRotation((ai) =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Summarize this transcribed industrial quotation voice memo for the internal document audit log.
Target: ${contextHint}
Transcript: "${transcript}"
Return JSON with:
- summary: one crisp executive sentence (max 140 chars) capturing the key instruction or requirement.
- actionItems: up to 4 short tags (each 2-5 words) highlighting specs, pricing, delivery deadlines, or follow-ups.`,
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  actionItems: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['summary', 'actionItems'],
              },
            },
          })
        );
        const parsed = parseModelJson<{ summary?: string; actionItems?: string[] }>(
          structureRes.text,
          {}
        );
        summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
        actionItems = Array.isArray(parsed.actionItems)
          ? parsed.actionItems
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .map((x) => x.trim())
              .slice(0, 4)
          : [];
      } catch {
        // Non-fatal: still return the real verbatim AI transcript cleanly.
      }

      res.json({
        transcript,
        summary,
        actionItems,
        durationSec: Math.max(0, Math.round(Number(durationSec) || 0)),
        modelUsed: 'gemini-3.5-transcribe',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI audio transcription failed.';
      res.status(500).json({ error: msg });
    }
  });

  // Text-to-Speech via gemini-3.8-flash-tts (routed through key rotation)
  app.post('/api/ai/tts', async (req, res) => {
    try {
      const { text, voiceName = 'Kore' } = req.body as { text: string; voiceName?: string };
      if (!text?.trim()) {
        return res.status(400).json({ error: 'Text is required for TTS.' });
      }

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-3.8-flash-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: text.slice(0, 600),
                  speechMetadata: {
                    style: 'Clear, calm, executive enterprise assistant',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        })
      );

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return res.status(500).json({ error: 'No audio generated.' });
      }
      res.json({ audioDataUrl: `data:audio/wav;base64,${base64Audio}` });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'TTS generation failed';
      res.status(500).json({ error: msg });
    }
  });

  // Audio Transcription via gemini-3.5-transcribe (routed through key rotation)
  app.post('/api/ai/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm' } = req.body as {
        audioBase64: string;
        mimeType?: string;
      };
      if (!audioBase64) {
        return res.status(400).json({ error: 'Audio data is required.' });
      }
      const raw = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              { inlineData: { mimeType, data: raw } },
              { text: 'Transcribe this voice command accurately for an enterprise quotation assistant.' },
            ],
          },
        })
      );
      res.json({ text: (response.text ?? '').trim() });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Audio transcription failed';
      res.status(500).json({ error: msg });
    }
  });

  return app;
}
