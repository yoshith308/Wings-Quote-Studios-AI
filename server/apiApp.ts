import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import nodemailer from 'nodemailer';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Modality, ThinkingLevel, Type, type LiveServerMessage } from '@google/genai';
import { sanitizeSvgMarkup } from '../src/utils/svgSanitizer.js';
import {
  parseUserAgentSummary,
  type ClientOsHints,
  type VerificationChannel,
} from '../src/utils/accessApproval.js';
import type {
  PublicActivityEvent,
  PublicActivityEventType,
  PublicViewTelemetry,
  WebSearchCitation,
} from '../src/types.js';
import { DEFAULT_AI_VOICE, getAiVoiceOption, sanitizeVoiceName } from '../src/utils/aiVoiceConfig.js';
import {
  extractClientIpAddress,
  resolveExactDeviceLabel,
  resolveIpGeolocation,
  type ClientDeviceHints,
} from './ipGeolocation.js';
import {
  HIDDEN_PRICE_SYSTEM_GUARD,
  PUBLIC_AI_ISOLATION_GUARD,
  buildVerbatimTranscriptionPrompt,
  preparePublicSnapshotForAi,
  resolveTtsSpeechConfig,
  stripHeavyMediaForPrompt,
} from './aiPromptSanitizer.js';
import {
  buildGemini4LiveConfig,
  sanitizeControlUiSteps,
  sanitizeSearchWebQuery,
} from './liveTools.js';
import {
  callCustomAiProviderText,
  normalizeAlternatingTurns,
  parseCustomAiHeaders,
} from './customAiProxy.js';
import {
  EmailOtpStore,
  buildEmailOtpMessage,
  buildOwnerApprovalAlertMessage,
  classifySmtpError,
  createEmailLinkToken,
  createOtpChallengeToken,
  extractRequestSecurityContext,
  normalizeSmtpConfig,
  resolveDesignatedOwnerEmails,
  type NormalizedSmtpConfig,
} from './emailOtpStore.js';
import {
  TOTP_ISSUER,
  TotpVerificationGuard,
  buildTotpOtpauthUri,
  formatManualTotpKey,
  generateTotpSecret,
  sealTotpSetupToken,
} from './totpAuth.js';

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

// Audio transcription (gemini-3.5-transcribe) & TTS (gemini-3.8-flash-tts) require v1beta
export function getAudioAiClient(overrideKey?: string): GoogleGenAI {
  const pool = getApiKeyPool();
  const apiKey = overrideKey || pool[activeKeyIndex % Math.max(1, pool.length)];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      apiVersion: 'v1beta',
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function runWithAudioKeyRotation<T>(
  task: (audioAi: GoogleGenAI) => Promise<T>
): Promise<T> {
  const pool = getApiKeyPool();
  if (pool.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  let lastError: unknown = null;
  const maxAttempts = Math.max(pool.length, 2);

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const keyIdx = (activeKeyIndex + attempt) % pool.length;
    const audioAi = getAudioAiClient(pool[keyIdx]);
    try {
      const result = await task(audioAi);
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
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
  }
  throw lastError || new Error('Audio AI request failed across all configured API keys.');
}

// =========================================================================
// Single-Use Server-Side Gemini 4 Live Voice Session Ticket Store
// Authorizes the same-origin /api/live WebSocket bridge without ever exposing
// GEMINI_API_KEY to the browser or relying on iframe-proxied browser sockets.
// =========================================================================
export interface LiveVoiceTicketPayload {
  mode: 'workspace' | 'public';
  systemInstruction: string;
  voiceName: string;
  language: string;
  customApiKey?: string;
  expiresAt: number;
}

const LIVE_TICKET_TTL_MS = 2 * 60 * 1000;
const MAX_LIVE_TICKETS = 256;
const liveVoiceTicketStore = new Map<string, LiveVoiceTicketPayload>();

export function issueLiveVoiceTicket(
  payload: Omit<LiveVoiceTicketPayload, 'expiresAt'>,
  ttlMs: number = LIVE_TICKET_TTL_MS
): string {
  const now = Date.now();
  for (const [key, entry] of liveVoiceTicketStore.entries()) {
    if (entry.expiresAt <= now) {
      liveVoiceTicketStore.delete(key);
    }
  }
  while (liveVoiceTicketStore.size >= MAX_LIVE_TICKETS) {
    const oldestKey = liveVoiceTicketStore.keys().next().value;
    if (!oldestKey) break;
    liveVoiceTicketStore.delete(oldestKey);
  }
  const ticket = `wlive_${crypto.randomBytes(24).toString('hex')}`;
  liveVoiceTicketStore.set(ticket, {
    ...payload,
    expiresAt: now + Math.max(1000, ttlMs),
  });
  return ticket;
}

export function consumeLiveVoiceTicket(ticket: string): LiveVoiceTicketPayload | null {
  const clean = String(ticket || '').trim();
  if (!clean) return null;
  const entry = liveVoiceTicketStore.get(clean);
  if (!entry) return null;
  liveVoiceTicketStore.delete(clean);
  if (entry.expiresAt <= Date.now()) return null;
  return entry;
}

export async function openGemini4LiveSession(params: {
  mode?: 'workspace' | 'public';
  customApiKey?: string;
  systemInstruction: string;
  voiceName?: string;
  language?: string;
  callbacks: {
    onopen?: () => void;
    onmessage: (message: LiveServerMessage) => void;
    onerror?: (err: ErrorEvent) => void;
    onclose?: (ev: CloseEvent) => void;
  };
}): Promise<Awaited<ReturnType<GoogleGenAI['live']['connect']>>> {
  const {
    mode = 'public',
    customApiKey,
    systemInstruction,
    voiceName = 'Zephyr',
    language = 'auto',
    callbacks,
  } = params;

  const connectWithKey = async (apiKey: string) => {
    const liveAi = getAudioAiClient(apiKey);
    return await liveAi.live.connect({
      model: 'gemini-4-live',
      config: buildGemini4LiveConfig({
        mode,
        systemInstruction,
        voiceName,
        language,
      }),
      callbacks,
    });
  };

  if (customApiKey) {
    return await connectWithKey(customApiKey);
  }

  const pool = getApiKeyPool();
  if (pool.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  let lastError: unknown = null;
  const maxAttempts = Math.max(pool.length, 2);
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const keyIdx = (activeKeyIndex + attempt) % pool.length;
    try {
      const session = await connectWithKey(pool[keyIdx]);
      activeKeyIndex = keyIdx;
      return session;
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
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
  }
  throw lastError || new Error('Unable to connect to Gemini 4 Live voice session.');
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

function sanitizeCitationUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function escapeHtmlEmail(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function runWorkspaceGoogleSearch(params: {
  query: string;
  language?: string;
  customApiKey?: string;
}): Promise<{ query: string; answer: string; citations: WebSearchCitation[] }> {
  const safeQuery = sanitizeSearchWebQuery(params.query);
  if (!safeQuery) {
    return {
      query: '',
      answer: 'Please tell me what you would like to search on Google or YouTube.',
      citations: [],
    };
  }

  const langHint =
    params.language === 'si-LK'
      ? 'Respond clearly in natural Sri Lankan Sinhala (සිංහල) unless the query is purely in English.'
      : params.language === 'en-US'
        ? 'Respond concisely in clear English.'
        : 'Respond in the same language as the user query (natural Sinhala or crisp English).';

  const prompt = `Search the live web (including YouTube videos/tutorials if relevant) and answer accurately using real, current information.
${langHint}
Keep your answer concise, practical, and easy to read (2-5 clear sentences or brief points, no raw JSON).
Query: ${safeQuery}`;

  const invoke = (ai: GoogleGenAI) =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

  const response = params.customApiKey
    ? await invoke(getAiClient(params.customApiKey))
    : await runWithKeyRotation(invoke);

  const answer =
    (response.text || '').trim() ||
    `I searched the web for "${safeQuery}" and found the sources below.`;

  const seenUrls = new Set<string>();
  const citations: WebSearchCitation[] = [];

  const candidate = response.candidates?.[0] as
    | {
        groundingMetadata?: {
          groundingChunks?: Array<{
            web?: { uri?: string; title?: string };
          }>;
        };
      }
    | undefined;

  const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];
  for (const chunk of chunks) {
    const validUrl = sanitizeCitationUrl(chunk?.web?.uri);
    if (!validUrl || seenUrls.has(validUrl)) continue;
    seenUrls.add(validUrl);
    let domain = '';
    try {
      domain = new URL(validUrl).hostname.replace(/^www\./i, '');
    } catch {
      domain = '';
    }
    const rawTitle = typeof chunk?.web?.title === 'string' ? chunk.web.title.trim() : '';
    const isYouTube = /(?:youtube\.com|youtu\.be)/i.test(domain) || /youtube/i.test(rawTitle);
    citations.push({
      title: (rawTitle || domain || 'Web Source').slice(0, 120),
      url: validUrl,
      domain: domain.slice(0, 80),
      isYouTube,
    });
    if (citations.length >= 8) break;
  }

  return { query: safeQuery, answer, citations };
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

// Lightweight per-IP rate limiting middleware using Express's trusted req.ip
function createRateLimiter(options: { windowMs: number; max: number; label: string }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = String(rawIp).trim();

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

// Resolve Firebase config dynamically (env or firebase-applet-config.json) for ID token verification
interface FirebaseRuntimeConfig {
  apiKey: string | null;
  projectId: string | null;
  firestoreDatabaseId: string | null;
}

let cachedFirebaseConfig: FirebaseRuntimeConfig | null = null;
function getFirebaseRuntimeConfig(): FirebaseRuntimeConfig {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;

  const envApiKey = (process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '').trim();
  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  const envDatabaseId = (
    process.env.FIRESTORE_DATABASE_ID ||
    process.env.VITE_FIRESTORE_DATABASE_ID ||
    ''
  ).trim();

  let fileCfg: { apiKey?: string; projectId?: string; firestoreDatabaseId?: string } = {};
  const candidatePaths = [
    path.resolve(__dirname, '..', 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const cfgPath of candidatePaths) {
    try {
      if (fs.existsSync(cfgPath)) {
        fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as typeof fileCfg;
        break;
      }
    } catch {
      // Ignore unreadable file
    }
  }

  cachedFirebaseConfig = {
    apiKey: envApiKey || (typeof fileCfg.apiKey === 'string' ? fileCfg.apiKey.trim() : '') || null,
    projectId:
      envProjectId ||
      (typeof fileCfg.projectId === 'string' ? fileCfg.projectId.trim() : '') ||
      null,
    firestoreDatabaseId:
      envDatabaseId ||
      (typeof fileCfg.firestoreDatabaseId === 'string' ? fileCfg.firestoreDatabaseId.trim() : '') ||
      '(default)',
  };
  return cachedFirebaseConfig;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  phoneNumber: string;
}

interface AuthenticatedRequest extends express.Request {
  authUser?: VerifiedFirebaseUser;
}

const verifiedTokenCache = new Map<
  string,
  { user: VerifiedFirebaseUser; expiresAt: number }
>();

export async function verifyFirebaseIdTokenString(
  rawIdToken: string,
  options?: { bypassCache?: boolean }
): Promise<VerifiedFirebaseUser | null> {
  const idToken = String(rawIdToken || '').trim();
  if (!idToken || idToken.length > 8192) return null;

  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const now = Date.now();
  const cached = !options?.bypassCache ? verifiedTokenCache.get(tokenHash) : undefined;
  if (cached && cached.expiresAt > now) {
    return cached.user;
  }

  const { apiKey } = getFirebaseRuntimeConfig();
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
    const data = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        phoneNumber?: string;
      }>;
    };
    const u = data.users?.[0];
    const uid = u?.localId?.trim() || '';
    if (!uid) return null;

    const verifiedUser: VerifiedFirebaseUser = {
      uid,
      email: (u?.email || '').trim().toLowerCase(),
      emailVerified: Boolean(u?.emailVerified),
      displayName: (u?.displayName || '').trim(),
      phoneNumber: (u?.phoneNumber || '').trim(),
    };

    if (verifiedTokenCache.size > 500) {
      for (const [k, v] of verifiedTokenCache.entries()) {
        if (v.expiresAt <= now) verifiedTokenCache.delete(k);
      }
    }
    verifiedTokenCache.set(tokenHash, { user: verifiedUser, expiresAt: now + 5 * 60 * 1000 });
    return verifiedUser;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(
  req: express.Request
): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return verifyFirebaseIdTokenString(authHeader.slice(7));
}

async function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const verified = await verifyFirebaseIdToken(req);
  if (!verified) {
    return res.status(401).json({
      error: 'Authentication required. Please sign in to use this workspace feature.',
    });
  }
  (req as AuthenticatedRequest).authUser = verified;
  return next();
}

export function isAllowedOrigin(
  origin: string | undefined,
  hostHeader?: string
): boolean {
  if (!origin) return true; // Same-origin non-CORS or server-to-server requests
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
    return true;
  }
  if (
    host.endsWith('.vercel.app') ||
    host.endsWith('.ai.studio') ||
    host === 'aistudio.google.com' ||
    /^ais-(dev|pre)-[a-z0-9.-]+\.run\.app$/i.test(host)
  ) {
    return true;
  }

  if (hostHeader && parsed.host.toLowerCase() === hostHeader.toLowerCase()) {
    return true;
  }

  const envOrigins = [process.env.APP_URL, process.env.SHARED_APP_URL]
    .map((u) => (u || '').trim())
    .filter(Boolean);
  for (const envUrl of envOrigins) {
    try {
      const envParsed = new URL(envUrl);
      if (envParsed.origin.toLowerCase() === parsed.origin.toLowerCase()) {
        return true;
      }
    } catch {
      // ignore invalid env URL
    }
  }
  return false;
}

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://*.firebaseapp.com https://www.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob:",
  "connect-src 'self' ws: wss: https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.googleapis.com https://accounts.google.com https://apis.google.com https://*.firebaseapp.com https://*.googleapis.com https://open.er-api.com",
  "frame-src 'self' https://accounts.google.com https://apis.google.com https://*.firebaseapp.com https://www.google.com https://www.gstatic.com",
  "frame-ancestors 'self' https://*.ai.studio https://aistudio.google.com",
].join('; ');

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

const ALLOWED_VERIFICATION_CONFIG_KEYS = new Set([
  'portalTitle',
  'verifiedBadgeText',
  'accentColor',
  'supportNote',
  'allowClientPdfDownload',
  'allowClientPngDownload',
  'showQrOnWeb',
  'enablePublicAiAgent',
  'aiGreeting',
  'inquiryHeading',
  'contactPhone',
  'contactEmail',
  'contactWhatsApp',
  'bannerSubtitle',
  'footerEncryptionBadge',
  'allowVolumeSimulator',
  'allowCurrencySwitch',
  'enableClientResponseActions',
  'showVerificationHash',
  'portalThemePreference',
  'customHeroBadge',
  'announcementBanner',
  'showValidityCountdown',
  'allowClientCsvExport',
  'showQuickSummaryCards',
  'customCtaLabel',
  'customCtaUrl',
  'portalHeaderStyle',
  'portalTintStyle',
  'portalGlassIntensity',
  'portalButtonRadius',
  'qrLogoStyle',
  'qrSectionOrder',
]);

function sanitizeVerificationConfig(
  rawConfig: unknown
): Record<string, unknown> | undefined {
  if (!isPlainObject(rawConfig)) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(rawConfig)) {
    if (!ALLOWED_VERIFICATION_CONFIG_KEYS.has(key)) continue;
    if (typeof val === 'string') {
      clean[key] = val.slice(0, 800);
    } else if (typeof val === 'boolean' || typeof val === 'number') {
      clean[key] = val;
    } else if (key === 'qrSectionOrder' && Array.isArray(val)) {
      clean[key] = val
        .filter((item): item is string => typeof item === 'string')
        .slice(0, 10)
        .map((item) => item.slice(0, 40));
    }
  }
  return clean;
}

function sanitizeQuoteDataForPublic(rawQuoteData: unknown): Record<string, unknown> {
  if (!isPlainObject(rawQuoteData)) return {};
  const {
    voiceAuditLog: _omitRootVoice,
    auditLog: _omitRootAudit,
    notes: _omitRootNotes,
    _ownerToken: _omitRootToken,
    viewTelemetry: _omitRootTelemetry,
    lastLocation: _omitRootLocation,
    lastDevice: _omitRootDevice,
    recentEvents: _omitRootEvents,
    ...restQuote
  } = rawQuoteData;

  if (isPlainObject(restQuote.payload)) {
    const {
      voiceAuditLog: _omitVoice,
      auditLog: _omitAudit,
      notes: _omitNotes,
      _ownerToken: _omitPayloadToken,
      viewTelemetry: _omitPayloadTelemetry,
      lastLocation: _omitPayloadLocation,
      lastDevice: _omitPayloadDevice,
      recentEvents: _omitPayloadEvents,
      ...safePayload
    } = restQuote.payload;
    restQuote.payload = safePayload;
  }
  return restQuote;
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

export function stripInternalSnapshotFields(
  snapshot: Record<string, unknown>
): Record<string, unknown> {
  const {
    _ownerToken: _omitToken,
    viewTelemetry: _omitTelemetry,
    lastLocation: _omitLocation,
    lastDevice: _omitDevice,
    recentEvents: _omitEvents,
    ...publicSafe
  } = snapshot;
  if (isPlainObject(publicSafe.quoteData)) {
    publicSafe.quoteData = sanitizeQuoteDataForPublic(publicSafe.quoteData);
  }
  if (isPlainObject(publicSafe.verificationConfig)) {
    publicSafe.verificationConfig = sanitizeVerificationConfig(publicSafe.verificationConfig);
  }
  return publicSafe;
}

function decodeFirestoreRestValue(val: Record<string, unknown>): unknown {
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val && isPlainObject(val.arrayValue)) {
    const values = Array.isArray(val.arrayValue.values) ? val.arrayValue.values : [];
    return values.map((v) =>
      isPlainObject(v) ? decodeFirestoreRestValue(v) : v
    );
  }
  if ('mapValue' in val && isPlainObject(val.mapValue)) {
    const fields = isPlainObject(val.mapValue.fields) ? val.mapValue.fields : {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (isPlainObject(v)) out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

async function fetchPublicSnapshotFromFirestoreRest(
  shareId: string,
  timeoutMs = 4000
): Promise<Record<string, unknown> | null> {
  const { projectId, firestoreDatabaseId } = getFirebaseRuntimeConfig();
  if (!projectId) return null;
  const dbId = firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/public_quotes/${encodeURIComponent(shareId)}`;
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { fields?: Record<string, Record<string, unknown>> };
    if (!isPlainObject(json.fields)) return null;
    const decoded: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      if (
        k === 'viewTelemetry' ||
        k === '_ownerToken' ||
        k === 'lastLocation' ||
        k === 'lastDevice' ||
        k === 'recentEvents'
      ) {
        continue;
      }
      if (isPlainObject(v)) {
        decoded[k] = decodeFirestoreRestValue(v);
      }
    }
    return stripInternalSnapshotFields(decoded);
  } catch {
    return null;
  }
}

async function persistClientApprovalToFirestoreRest(
  shareId: string,
  approval: {
    approved: true;
    signerName: string;
    signerTitle: string;
    signatureDataUrl: string;
    approvedAt: string;
    selectedPackageTier?: 'Standard' | 'Pro' | 'Enterprise';
    selectedOptionalItemIds?: string[];
    lockedGrandTotal?: number;
    lockedGrandTotalLkr?: number;
  }
): Promise<boolean> {
  const { projectId, firestoreDatabaseId } = getFirebaseRuntimeConfig();
  if (!projectId) return false;
  const dbId = firestoreDatabaseId || '(default)';
  const docName = `projects/${projectId}/databases/${dbId}/documents/public_quotes/${shareId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents:commit`;
  const approvalFields: Record<string, unknown> = {
    approved: { booleanValue: true },
    signerName: { stringValue: approval.signerName },
    signerTitle: { stringValue: approval.signerTitle },
    signatureDataUrl: { stringValue: approval.signatureDataUrl },
    approvedAt: { stringValue: approval.approvedAt },
  };
  if (approval.selectedPackageTier) {
    approvalFields.selectedPackageTier = { stringValue: approval.selectedPackageTier };
  }
  if (Array.isArray(approval.selectedOptionalItemIds)) {
    approvalFields.selectedOptionalItemIds = {
      arrayValue: {
        values: approval.selectedOptionalItemIds.slice(0, 60).map((id) => ({ stringValue: id })),
      },
    };
  }
  if (typeof approval.lockedGrandTotal === 'number' && Number.isFinite(approval.lockedGrandTotal)) {
    approvalFields.lockedGrandTotal = { doubleValue: approval.lockedGrandTotal };
  }
  if (
    typeof approval.lockedGrandTotalLkr === 'number' &&
    Number.isFinite(approval.lockedGrandTotalLkr)
  ) {
    approvalFields.lockedGrandTotalLkr = { doubleValue: approval.lockedGrandTotalLkr };
  }
  try {
    const resp = await fetch(commitUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields: {
                clientApproval: {
                  mapValue: {
                    fields: approvalFields,
                  },
                },
              },
            },
            updateMask: {
              fieldPaths: ['clientApproval'],
            },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
            currentDocument: {
              exists: true,
            },
          },
        ],
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

const ALLOWED_OWNER_TELEMETRY_EVENT_TYPES = new Set<PublicActivityEventType>([
  'page_view',
  'pdf_downloaded',
  'png_downloaded',
  'whatsapp_clicked',
  'email_clicked',
  'ai_question_asked',
  'tier_switched',
  'quote_signed',
]);

function coercePublicViewTelemetry(raw: unknown): PublicViewTelemetry | null {
  if (!isPlainObject(raw)) return null;
  const totalViews =
    typeof raw.totalViews === 'number' && Number.isFinite(raw.totalViews)
      ? Math.max(0, Math.min(1_000_000, Math.floor(raw.totalViews)))
      : 0;
  const rawEvents = Array.isArray(raw.recentEvents) ? raw.recentEvents : [];
  const recentEvents: PublicActivityEvent[] = [];
  for (const item of rawEvents) {
    if (!isPlainObject(item)) continue;
    const t = typeof item.type === 'string' ? item.type : '';
    if (!ALLOWED_OWNER_TELEMETRY_EVENT_TYPES.has(t as PublicActivityEventType)) continue;
    recentEvents.push({
      type: t as PublicActivityEventType,
      at: typeof item.at === 'string' ? item.at.slice(0, 80) : '',
      location:
        typeof item.location === 'string' ? item.location.slice(0, 180) : 'Unknown location',
      device: typeof item.device === 'string' ? item.device.slice(0, 120) : 'Desktop',
      browser:
        typeof item.browser === 'string' ? item.browser.slice(0, 80) : 'Unknown Browser',
      ...(typeof item.detail === 'string' && item.detail.trim()
        ? { detail: item.detail.trim().slice(0, 120) }
        : {}),
    });
    if (recentEvents.length >= 25) break;
  }
  const lastViewedAt = typeof raw.lastViewedAt === 'string' ? raw.lastViewedAt.slice(0, 80) : '';
  if (totalViews === 0 && recentEvents.length === 0 && !lastViewedAt) return null;
  return {
    totalViews,
    lastViewedAt,
    lastLocation:
      typeof raw.lastLocation === 'string' ? raw.lastLocation.slice(0, 180) : 'Unknown location',
    lastDevice: typeof raw.lastDevice === 'string' ? raw.lastDevice.slice(0, 120) : 'Desktop',
    recentEvents,
  };
}

async function fetchOwnerTelemetryFromFirestoreRest(
  ownerId: string,
  shareId: string,
  bearerToken: string
): Promise<PublicViewTelemetry | null> {
  const { projectId, firestoreDatabaseId } = getFirebaseRuntimeConfig();
  if (!projectId || !ownerId || !shareId || !bearerToken) return null;
  const dbId = firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(ownerId)}/quote_telemetry/${encodeURIComponent(shareId)}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${bearerToken}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { fields?: Record<string, Record<string, unknown>> };
    if (!isPlainObject(json.fields)) return null;
    const decoded: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      if (isPlainObject(v)) decoded[k] = decodeFirestoreRestValue(v);
    }
    return coercePublicViewTelemetry(decoded);
  } catch {
    return null;
  }
}

async function buildEnrichedSecurityDetails(
  req: express.Request,
  clientTimezone: string | undefined,
  nowIso: string
) {
  const resolvedIp = extractClientIpAddress(req) || req.ip || '';
  const base = extractRequestSecurityContext({
    ip: resolvedIp,
    headers: req.headers,
    clientTimezone,
    nowIso,
  });
  const enrichedLocation = await resolveIpGeolocation(
    req,
    resolvedIp,
    base.timezone !== 'UTC' ? base.timezone : undefined
  );
  return {
    ...base,
    location: enrichedLocation || base.location,
  };
}

function createNodemailerTransport(cfg: NormalizedSmtpConfig, overridePort?: number) {
  const port = overridePort ?? cfg.port;
  return nodemailer.createTransport({
    host: cfg.host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
}

function getSmtpTransporter() {
  const config = normalizeSmtpConfig(process.env);
  if (!config) return null;
  const sendMail = async (mail: {
    to: string;
    subject: string;
    text: string;
    html: string;
  }) => {
    const primary = createNodemailerTransport(config);
    try {
      return await primary.sendMail({
        from: config.from,
        ...mail,
      });
    } catch (err) {
      const classified = classifySmtpError(err, config);
      // If Gmail port 465 is blocked/timed out in cloud egress, retry once via port 587 STARTTLS
      if (
        config.isGmail &&
        config.port === 465 &&
        classified.code === 'SMTP_CONNECTION_FAILED'
      ) {
        const fallback = createNodemailerTransport(config, 587);
        return await fallback.sendMail({
          from: config.from,
          ...mail,
        });
      }
      throw err;
    }
  };
  return { config, sendMail, from: config.from, user: config.user };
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

const emailOtpStore = new EmailOtpStore();
const totpGuard = new TotpVerificationGuard();

export function createApiApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Global security headers & strict CORS policy (preserving Google AI Studio preview iframe compatibility)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);

    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin) {
      if (!isAllowedOrigin(origin, req.headers.host)) {
        return res.status(403).json({ error: 'Cross-origin request blocked by security policy.' });
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Quote-Owner-Token'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }
    return next();
  });

  // Per-route JSON payload limits: 12MB ONLY for media/upload routes, 512KB default everywhere else
  const largeJsonParser = express.json({ limit: '12mb' });
  const defaultJsonParser = express.json({ limit: '512kb' });
  for (const largeRoute of [
    '/api/ai/analyze-letterhead',
    '/api/ai/analyze-template',
    '/api/ai/extract-quote-from-image',
    '/api/ai/rfq-extract',
    '/api/ai/voice-to-quote',
    '/api/ai/transcribe',
    '/api/ai/transcribe-voice-memo',
    '/api/public-quotes',
  ]) {
    app.use(largeRoute, largeJsonParser);
  }
  app.use(defaultJsonParser);

  const aiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 60,
    label: 'AI',
  });
  const publicQuoteAiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 15,
    label: 'public quotation concierge',
  });
  const emailOtpRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 12,
    label: 'email verification',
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

  app.use('/api/ai/public-quote-qa', publicQuoteAiRateLimiter);
  app.use('/api/ai/public-quote-agent', publicQuoteAiRateLimiter);
  app.use('/api/ai', aiRateLimiter);
  app.use('/api/auth', emailOtpRateLimiter);
  app.use('/api/public-origin-status', originStatusRateLimiter);
  app.use('/api/public-quotes', publicQuotesRateLimiter);

  const bootFallbackOtpSecret = crypto.randomBytes(32).toString('hex');
  const getOtpSigningSecret = (): string => {
    const firebaseApiKey = getFirebaseRuntimeConfig().apiKey || '';
    const candidate = (
      process.env.OTP_SECRET ||
      process.env.SMTP_PASS ||
      process.env.GEMINI_API_KEY ||
      firebaseApiKey ||
      bootFallbackOtpSecret
    ).trim();
    return candidate || bootFallbackOtpSecret;
  };

  // Live Step 1 channel capabilities (strictly 2 free channels: Email + Google Authenticator TOTP; zero new secrets)
  app.get('/api/auth/verification-channels', requireAuth, (_req, res) => {
    const smtp = getSmtpTransporter();
    return res.json({
      ok: true,
      channels: {
        email: {
          available: true,
          mode: smtp ? 'smtp_otp' : 'firebase_email_link',
          supportsDualLink: Boolean(smtp),
        },
        authenticator: {
          available: true,
          provider: 'rfc6238_totp',
          zeroSetup: true,
        },
      },
    });
  });

  const dispatchMultiOwnerApprovalAlert = (params: {
    req: express.Request;
    authUser: VerifiedFirebaseUser;
    displayName?: string;
    verificationChannel?: VerificationChannel;
    maskedDestination?: string;
    securityDetails: ReturnType<typeof extractRequestSecurityContext>;
  }) => {
    const smtp = getSmtpTransporter();
    if (!smtp) return;
    const ownerEmails = resolveDesignatedOwnerEmails(process.env).filter(
      (email) => email.toLowerCase() !== params.authUser.email.toLowerCase()
    );
    if (ownerEmails.length === 0) return;

    const originHeader =
      typeof params.req.headers.origin === 'string' ? params.req.headers.origin.trim() : '';
    const appUrl =
      (process.env.SHARED_APP_URL || process.env.APP_URL || originHeader || '').trim() ||
      undefined;

    const alertMsg = buildOwnerApprovalAlertMessage({
      requesterUid: params.authUser.uid,
      requesterName:
        (typeof params.displayName === 'string' && params.displayName.trim()) ||
        params.authUser.displayName ||
        params.authUser.email.split('@')[0],
      requesterEmail: params.authUser.email,
      appUrl,
      verificationChannel: params.verificationChannel,
      maskedDestination: params.maskedDestination,
      securityDetails: params.securityDetails,
    });

    for (const ownerEmail of ownerEmails) {
      void smtp
        .sendMail({
          to: ownerEmail,
          subject: alertMsg.subject,
          text: alertMsg.text,
          html: alertMsg.html,
        })
        .catch(() => {
          // Non-blocking alert; real-time Firestore banner notifies all signed-in owners immediately
        });
    }
  };

  // Step 1 Email Verification dispatch:
  // - If existing SMTP secrets are configured, sends a real 6-digit OTP email (never returned in JSON).
  // - Otherwise (or if SMTP rejects delivery), instructs the client to use Firebase built-in Email Verification.
  app.post('/api/auth/send-email-otp', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser!;
      if (!authUser.email) {
        return res.status(400).json({
          ok: false,
          error: 'No email address is attached to this account.',
        });
      }

      const smtp = getSmtpTransporter();
      if (!smtp) {
        return res.json({
          ok: true,
          deliveryMode: authUser.emailVerified ? 'firebase_verified' : 'firebase_email_link',
          emailVerified: authUser.emailVerified,
          maskedDestination: authUser.email,
        });
      }

      const issued = emailOtpStore.issue(authUser.uid, authUser.email);
      if (!issued.ok) {
        res.setHeader('Retry-After', String(issued.retryAfterSec));
        return res.status(429).json({
          ok: false,
          error: issued.error,
          retryAfterSec: issued.retryAfterSec,
        });
      }

      const originHeader =
        typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
      const safeOrigin =
        originHeader && isAllowedOrigin(originHeader, req.headers.host) ? originHeader : '';
      const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
      const fallbackHostOrigin = hostHeader
        ? `${hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1') ? 'http' : 'https'}://${hostHeader}`
        : '';
      const appOrigin = (
        safeOrigin ||
        process.env.SHARED_APP_URL ||
        process.env.APP_URL ||
        fallbackHostOrigin
      )
        .trim()
        .replace(/\/+$/, '');

      const emailLinkToken = createEmailLinkToken({
        uid: authUser.uid,
        email: authUser.email,
        expiresAt: issued.expiresAt,
        secret: getOtpSigningSecret(),
      });
      const verificationLinkUrl = appOrigin
        ? `${appOrigin}/verify-email?mode=emailToken&token=${encodeURIComponent(emailLinkToken)}`
        : undefined;

      const emailMsg = buildEmailOtpMessage({
        code: issued.code,
        recipientName: authUser.displayName || authUser.email.split('@')[0],
        verificationLinkUrl,
      });

      try {
        await smtp.sendMail({
          to: authUser.email,
          subject: emailMsg.subject,
          text: emailMsg.text,
          html: emailMsg.html,
        });
      } catch (smtpErr) {
        emailOtpStore.revoke(authUser.uid);
        const classified = classifySmtpError(smtpErr, smtp.config);
        return res.json({
          ok: true,
          deliveryMode: authUser.emailVerified ? 'firebase_verified' : 'firebase_email_link',
          emailVerified: authUser.emailVerified,
          maskedDestination: authUser.email,
          smtpFallbackReason: classified.message,
        });
      }

      if (verificationLinkUrl) {
        emailOtpStore.attachPairedLinkToken(authUser.uid, emailLinkToken);
      }

      const challengeToken = createOtpChallengeToken({
        uid: authUser.uid,
        email: authUser.email,
        codeHash: issued.codeHash,
        salt: issued.salt,
        expiresAt: issued.expiresAt,
        secret: getOtpSigningSecret(),
        channel: 'email',
        maskedDestination: authUser.email,
      });

      return res.json({
        ok: true,
        deliveryMode: 'smtp_otp',
        verificationChannel: 'email' as VerificationChannel,
        maskedDestination: authUser.email,
        supportsDualLink: Boolean(verificationLinkUrl),
        expiresInSec: 600,
        cooldownSec: issued.cooldownSec,
        challengeToken,
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Unable to send email verification code.';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  // Server-side 6-digit SMTP Email OTP verification with in-memory + stateless HMAC fallback,
  // consumed-token replay protection, and 5-attempt lockout.
  app.post('/api/auth/verify-email-otp', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser!;
      const body = req.body as
        | { code?: string; displayName?: string; timezone?: string; challengeToken?: string }
        | undefined;
      const code = typeof body?.code === 'string' ? body.code.trim() : '';
      if (!/^\d{6}$/.test(code)) {
        return res.status(400).json({
          ok: false,
          error: 'Please enter the exact 6-digit email verification code.',
        });
      }

      const challengeToken =
        typeof body?.challengeToken === 'string' ? body.challengeToken.trim() : '';

      let result = emailOtpStore.verify(authUser.uid, code);
      if (result.ok && challengeToken) {
        emailOtpStore.markChallengeTokenConsumed(challengeToken);
      } else if (!result.ok && !emailOtpStore.getRecordForDebug(authUser.uid) && challengeToken) {
        result = emailOtpStore.verifyChallengeTokenFallback({
          token: challengeToken,
          uid: authUser.uid,
          email: authUser.email,
          candidateCode: code,
          secret: getOtpSigningSecret(),
          expectedChannel: 'email',
        });
      }

      if (!result.ok) {
        return res.status(result.status).json({
          ok: false,
          error: result.error,
          ...(typeof result.remainingAttempts === 'number'
            ? { remainingAttempts: result.remainingAttempts }
            : {}),
        });
      }

      const maskedDestination = result.maskedDestination || authUser.email;
      const securityDetails = await buildEnrichedSecurityDetails(
        req,
        typeof body?.timezone === 'string' ? body.timezone : undefined,
        result.verifiedAt
      );

      dispatchMultiOwnerApprovalAlert({
        req,
        authUser,
        displayName: body?.displayName,
        verificationChannel: 'email',
        maskedDestination,
        securityDetails,
      });

      return res.json({
        ok: true,
        emailOtpVerified: true,
        verificationChannel: 'email' as VerificationChannel,
        maskedDestination,
        verifiedAt: result.verifiedAt,
        securityDetails,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Email verification failed.';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  // Authoritative server check for Firebase built-in email verification (`accounts:lookup` emailVerified === true).
  app.post('/api/auth/confirm-firebase-email-verification', requireAuth, async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || '').trim();
      const callerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const freshUser =
        (callerToken
          ? await verifyFirebaseIdTokenString(callerToken, { bypassCache: true })
          : null) || (req as AuthenticatedRequest).authUser!;

      if (!freshUser.emailVerified) {
        return res.status(400).json({
          ok: false,
          emailVerified: false,
          error:
            'Your email address has not been verified yet. Open the Firebase verification link in your inbox, then click Continue.',
        });
      }

      const body = req.body as { displayName?: string; timezone?: string } | undefined;
      const verifiedAt = new Date().toISOString();
      const securityDetails = await buildEnrichedSecurityDetails(
        req,
        typeof body?.timezone === 'string' ? body.timezone : undefined,
        verifiedAt
      );

      dispatchMultiOwnerApprovalAlert({
        req,
        authUser: freshUser,
        displayName: body?.displayName,
        verificationChannel: 'email',
        maskedDestination: freshUser.email,
        securityDetails,
      });

      return res.json({
        ok: true,
        emailOtpVerified: true,
        verificationChannel: 'email' as VerificationChannel,
        maskedDestination: freshUser.email,
        verifiedAt,
        securityDetails,
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Unable to confirm email verification status.';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  // Optional one-click verification link verifier for the dual SMTP email (`?mode=emailToken&token=...`).
  app.post('/api/auth/verify-email-link-token', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser!;
      const body = req.body as
        | { token?: string; displayName?: string; timezone?: string }
        | undefined;
      const token = typeof body?.token === 'string' ? body.token.trim() : '';
      if (!token) {
        return res.status(400).json({
          ok: false,
          error: 'Verification link token is missing. Please enter your 6-digit code or request a new email.',
        });
      }

      const result = emailOtpStore.verifyEmailLinkTokenOnce({
        token,
        uid: authUser.uid,
        email: authUser.email,
        secret: getOtpSigningSecret(),
      });

      if (!result.ok) {
        return res.status(result.status).json({
          ok: false,
          error: result.error,
        });
      }

      const maskedDestination = result.maskedDestination || authUser.email;
      const securityDetails = await buildEnrichedSecurityDetails(
        req,
        typeof body?.timezone === 'string' ? body.timezone : undefined,
        result.verifiedAt
      );

      dispatchMultiOwnerApprovalAlert({
        req,
        authUser,
        displayName: body?.displayName,
        verificationChannel: 'email',
        maskedDestination,
        securityDetails,
      });

      return res.json({
        ok: true,
        emailOtpVerified: true,
        verificationChannel: 'email' as VerificationChannel,
        maskedDestination,
        verifiedAt: result.verifiedAt,
        securityDetails,
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Unable to verify email verification link.';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  // Free, zero-setup RFC 6238 Google Authenticator / Authy TOTP setup.
  // Generates a 20-byte CSPRNG Base32 secret, returns otpauth:// URI + formatted manual key +
  // AES-256-GCM authenticated stateless setup token (works across Vercel cold starts).
  app.post('/api/auth/totp/setup', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser!;
      const accountLabel = authUser.email || authUser.uid;
      const secret = generateTotpSecret();
      const manualKey = formatManualTotpKey(secret);
      const otpauthUri = buildTotpOtpauthUri({
        secret,
        accountEmail: accountLabel,
        issuer: TOTP_ISSUER,
      });
      const sealed = sealTotpSetupToken({
        uid: authUser.uid,
        email: authUser.email,
        secret,
        signingSecret: getOtpSigningSecret(),
      });

      return res.json({
        ok: true,
        totpSetupToken: sealed.token,
        manualKey,
        otpauthUri,
        issuer: TOTP_ISSUER,
        expiresInSec: sealed.expiresInSec,
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Unable to initialize Authenticator QR setup.';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  // Free, zero-setup RFC 6238 Google Authenticator / Authy 6-digit TOTP verifier.
  // Validates ±1 30s time-step drift, blocks replay within the same 30s step & setup nonce,
  // enforces 5-attempt lockout, and advances Step 1 cleanly into Step 2 (Owner Approval).
  app.post('/api/auth/totp/verify', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser!;
      const body = req.body as
        | { code?: string; totpSetupToken?: string; displayName?: string; timezone?: string }
        | undefined;
      const code = typeof body?.code === 'string' ? body.code.trim() : '';
      const totpSetupToken =
        typeof body?.totpSetupToken === 'string' ? body.totpSetupToken.trim() : '';

      if (!/^\d{6}$/.test(code)) {
        return res.status(400).json({
          ok: false,
          error: 'Please enter the exact 6-digit code from Google Authenticator or Authy.',
        });
      }

      const result = totpGuard.verifyAndRecord({
        uid: authUser.uid,
        email: authUser.email,
        code,
        setupToken: totpSetupToken,
        signingSecret: getOtpSigningSecret(),
      });

      if (!result.ok) {
        return res.status(result.status).json({
          ok: false,
          error: result.error,
          ...(typeof result.remainingAttempts === 'number'
            ? { remainingAttempts: result.remainingAttempts }
            : {}),
        });
      }

      const maskedDestination = 'Google Authenticator';
      const securityDetails = await buildEnrichedSecurityDetails(
        req,
        typeof body?.timezone === 'string' ? body.timezone : undefined,
        result.verifiedAt
      );

      dispatchMultiOwnerApprovalAlert({
        req,
        authUser,
        displayName: body?.displayName,
        verificationChannel: 'authenticator',
        maskedDestination,
        securityDetails,
      });

      return res.json({
        ok: true,
        emailOtpVerified: true,
        verificationChannel: 'authenticator' as VerificationChannel,
        maskedDestination,
        verifiedAt: result.verifiedAt,
        securityDetails,
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Unable to verify Authenticator code.';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  const isVerifiedWorkspaceOwner = async (
    authUser: VerifiedFirebaseUser,
    callerBearerToken: string
  ): Promise<boolean> => {
    const normalizedEmail = String(authUser.email || '').trim().toLowerCase();
    if (
      authUser.emailVerified &&
      normalizedEmail &&
      resolveDesignatedOwnerEmails(process.env).includes(normalizedEmail)
    ) {
      return true;
    }
    const { projectId, firestoreDatabaseId } = getFirebaseRuntimeConfig();
    if (!projectId || !callerBearerToken) return false;
    try {
      const dbId = encodeURIComponent(firestoreDatabaseId || '(default)');
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${dbId}/documents/approved_users/${encodeURIComponent(authUser.uid)}`;
      const resp = await fetch(docUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${callerBearerToken}`,
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) return false;
      const docJson = (await resp.json()) as {
        fields?: {
          approved?: { booleanValue?: boolean };
          role?: { stringValue?: string };
        };
      };
      return (
        docJson.fields?.approved?.booleanValue === true &&
        docJson.fields?.role?.stringValue === 'owner'
      );
    } catch {
      return false;
    }
  };

  // Immediately revoke any pending in-memory email OTP when an owner declines & blocks an account (or self-revoke)
  app.post('/api/auth/revoke-user-otp', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser!;
      const body = req.body as { targetUid?: string } | undefined;
      const targetUid = typeof body?.targetUid === 'string' ? body.targetUid.trim() : '';
      if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        return res.status(400).json({ ok: false, error: 'Invalid targetUid.' });
      }
      if (targetUid !== authUser.uid) {
        const authHeader = String(req.headers.authorization || '').trim();
        const callerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const ownerAuthorized = await isVerifiedWorkspaceOwner(authUser, callerToken);
        if (!ownerAuthorized) {
          return res.status(403).json({
            ok: false,
            error: 'Only workspace owners can revoke another user verification code.',
          });
        }
      }
      emailOtpStore.revokeAllForUid(targetUid);
      totpGuard.revokeForUid(targetUid);
      return res.json({ ok: true, revokedUid: targetUid });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to revoke pending OTP.';
      return res.status(500).json({ error: msg });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Resilient server-side mirror for Live Public QR Quotation Snapshots (strictly zero-telemetry)
  const PUBLIC_QUOTES_FILE = path.join(os.tmpdir(), 'wings-public-quotes.json');
  const QUOTE_TELEMETRY_FILE = path.join(os.tmpdir(), 'wings-quote-telemetry.json');
  const SHARE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
  const publicQuotesMap = new Map<string, Record<string, unknown>>();
  interface StoredQuoteTelemetryRecord {
    shareId: string;
    ownerId: string;
    telemetry: PublicViewTelemetry;
    updatedAt: string;
  }
  const quoteTelemetryMap = new Map<string, StoredQuoteTelemetryRecord>();

  try {
    if (fs.existsSync(QUOTE_TELEMETRY_FILE)) {
      const parsedTelemetry = JSON.parse(
        fs.readFileSync(QUOTE_TELEMETRY_FILE, 'utf8')
      ) as Record<string, StoredQuoteTelemetryRecord>;
      if (parsedTelemetry && typeof parsedTelemetry === 'object') {
        for (const [k, rec] of Object.entries(parsedTelemetry)) {
          if (!SHARE_ID_RE.test(k) || !isPlainObject(rec)) continue;
          const coerced = coercePublicViewTelemetry(rec.telemetry);
          if (!coerced) continue;
          quoteTelemetryMap.set(k, {
            shareId: k,
            ownerId: typeof rec.ownerId === 'string' ? rec.ownerId.trim().slice(0, 128) : '',
            telemetry: coerced,
            updatedAt:
              typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
          });
        }
      }
    }
  } catch {
    // Start with empty private telemetry cache if disk mirror is unreadable
  }

  let migratedLegacyTelemetry = false;
  try {
    if (fs.existsSync(PUBLIC_QUOTES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PUBLIC_QUOTES_FILE, 'utf8')) as Record<
        string,
        Record<string, unknown>
      >;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (SHARE_ID_RE.test(k) && v && typeof v === 'object') {
            if ('viewTelemetry' in v) {
              const legacyTelemetry = coercePublicViewTelemetry(v.viewTelemetry);
              if (legacyTelemetry && !quoteTelemetryMap.has(k)) {
                quoteTelemetryMap.set(k, {
                  shareId: k,
                  ownerId: typeof v.ownerId === 'string' ? v.ownerId.trim().slice(0, 128) : '',
                  telemetry: legacyTelemetry,
                  updatedAt:
                    typeof v.updatedAt === 'string' ? v.updatedAt : new Date().toISOString(),
                });
              }
              const {
                viewTelemetry: _omitLegacyTelemetry,
                lastLocation: _omitLegacyLoc,
                lastDevice: _omitLegacyDev,
                recentEvents: _omitLegacyEvents,
                ...scrubbed
              } = v;
              publicQuotesMap.set(k, scrubbed);
              migratedLegacyTelemetry = true;
            } else {
              publicQuotesMap.set(k, v);
            }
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

  const persistQuoteTelemetryMirror = () => {
    try {
      while (quoteTelemetryMap.size > 500) {
        const oldestKey = quoteTelemetryMap.keys().next().value;
        if (!oldestKey) break;
        quoteTelemetryMap.delete(oldestKey);
      }
      const obj = Object.fromEntries(quoteTelemetryMap.entries());
      fs.writeFileSync(QUOTE_TELEMETRY_FILE, JSON.stringify(obj), 'utf8');
    } catch {
      // Non-fatal; in-memory private telemetry remains live
    }
  };

  if (migratedLegacyTelemetry) {
    persistPublicQuotesMirror();
    persistQuoteTelemetryMirror();
  }

  const resolveServerSidePublicSnapshot = async (
    shareId: string
  ): Promise<Record<string, unknown> | null> => {
    const localFound = publicQuotesMap.get(shareId);
    const remoteFound = await fetchPublicSnapshotFromFirestoreRest(shareId, 2500);
    if (remoteFound && localFound) {
      const localTs = Date.parse(String(localFound.updatedAt || localFound.createdAt || '')) || 0;
      const remoteTs =
        Date.parse(String(remoteFound.updatedAt || remoteFound.createdAt || '')) || 0;
      if (remoteTs >= localTs) {
        const refreshed: Record<string, unknown> = {
          ...remoteFound,
          ...(typeof localFound._ownerToken === 'string' && localFound._ownerToken
            ? { _ownerToken: localFound._ownerToken }
            : {}),
        };
        publicQuotesMap.delete(shareId);
        publicQuotesMap.set(shareId, refreshed);
        persistPublicQuotesMirror();
        return stripInternalSnapshotFields(remoteFound);
      }
      return stripInternalSnapshotFields(localFound);
    }
    if (remoteFound) {
      publicQuotesMap.set(shareId, remoteFound);
      persistPublicQuotesMirror();
      return stripInternalSnapshotFields(remoteFound);
    }
    if (localFound) {
      return stripInternalSnapshotFields(localFound);
    }
    return null;
  };

  app.post('/api/public-quotes', requireAuth, async (req, res) => {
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

      const verifiedUser = (req as AuthenticatedRequest).authUser!;
      const verifiedUid = verifiedUser.uid;
      const suppliedOwnerToken = getHeaderOwnerToken(req);
      const existing = publicQuotesMap.get(shareId);

      if (existing && !canMutateSnapshot(existing, verifiedUid, suppliedOwnerToken)) {
        return res.status(403).json({
          error: 'You are not authorized to modify this existing public quotation link.',
        });
      }

      // Allowlist fields strictly — never spread raw req.body or store internal-only fields
      const quoteNumber =
        typeof body.quoteNumber === 'string'
          ? body.quoteNumber.trim().slice(0, 120)
          : typeof body.quoteData.quoteNumber === 'string'
            ? body.quoteData.quoteNumber.trim().slice(0, 120)
            : 'WE-Q-OFFICIAL';

      const safeQuoteData = sanitizeQuoteDataForPublic(body.quoteData);
      const sanitizedPreset = sanitizePresetDataForStorage(body.presetData);
      const safeVerificationConfig = sanitizeVerificationConfig(body.verificationConfig);

      const ownerToken =
        existing && typeof existing._ownerToken === 'string' && existing._ownerToken
          ? existing._ownerToken
          : crypto.randomBytes(24).toString('hex');

      const nowIso = new Date().toISOString();
      const stored: Record<string, unknown> = {
        shareId,
        ownerId: verifiedUid,
        quoteNumber,
        quoteData: safeQuoteData,
        ...(sanitizedPreset ? { presetData: sanitizedPreset } : {}),
        ...(safeVerificationConfig ? { verificationConfig: safeVerificationConfig } : {}),
        ...(existing && isPlainObject(existing.clientApproval)
          ? { clientApproval: existing.clientApproval }
          : {}),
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

      const verifiedUser = await verifyFirebaseIdToken(req);
      const verifiedUid = verifiedUser?.uid || null;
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

      const safeVerificationConfig = sanitizeVerificationConfig(body.verificationConfig);
      if (!safeVerificationConfig) {
        return res.status(400).json({ error: 'Invalid verificationConfig fields.' });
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
          verificationConfig: safeVerificationConfig,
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

  app.get('/api/public-quotes/:shareId', async (req, res) => {
    const shareId = String(req.params.shareId || '').trim();
    if (!SHARE_ID_RE.test(shareId)) {
      return res.status(400).json({ error: 'Invalid shareId format.' });
    }
    const resolved = await resolveServerSidePublicSnapshot(shareId);
    if (!resolved) {
      return res.status(404).json({ error: 'Quotation snapshot not found.' });
    }
    return res.json(resolved);
  });

  const CLIENT_SIG_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

  app.post('/api/public-quotes/:shareId/approve', async (req, res) => {
    try {
      const shareId = String(req.params.shareId || '').trim();
      if (!SHARE_ID_RE.test(shareId)) {
        return res.status(400).json({ error: 'Invalid shareId format.' });
      }
      const body = req.body as Record<string, unknown> | undefined;
      if (!isPlainObject(body)) {
        return res.status(400).json({ error: 'Invalid approval payload.' });
      }

      const signerName =
        typeof body.signerName === 'string' ? body.signerName.trim().slice(0, 120) : '';
      const signerTitle =
        typeof body.signerTitle === 'string' ? body.signerTitle.trim().slice(0, 120) : '';
      const signatureDataUrl =
        typeof body.signatureDataUrl === 'string' ? body.signatureDataUrl.trim() : '';

      if (signerName.length < 2) {
        return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
      }
      if (
        signatureDataUrl.length < 30 ||
        signatureDataUrl.length > 180_000 ||
        !CLIENT_SIG_DATA_URL_RE.test(signatureDataUrl)
      ) {
        return res
          .status(400)
          .json({ error: 'Please draw a valid signature before submitting your approval.' });
      }

      const existingLocal = publicQuotesMap.get(shareId);
      const existingRemote = existingLocal ? null : await fetchPublicSnapshotFromFirestoreRest(shareId);
      const existing = existingLocal || existingRemote;
      if (!existing || !isPlainObject(existing)) {
        return res.status(404).json({ error: 'Quotation snapshot not found or revoked.' });
      }

      const existingApproval = isPlainObject(existing.clientApproval)
        ? existing.clientApproval
        : isPlainObject(existing.quoteData) && isPlainObject(existing.quoteData.clientApproval)
          ? existing.quoteData.clientApproval
          : null;

      if (existingApproval && existingApproval.approved === true) {
        return res.status(409).json({
          error: 'This quotation has already been accepted and signed. Duplicate submissions are locked.',
          clientApproval: existingApproval,
        });
      }

      const rawTier = typeof body.selectedPackageTier === 'string' ? body.selectedPackageTier.trim() : '';
      const selectedPackageTier =
        rawTier === 'Standard' || rawTier === 'Pro' || rawTier === 'Enterprise'
          ? (rawTier as 'Standard' | 'Pro' | 'Enterprise')
          : undefined;
      const selectedOptionalItemIds = Array.isArray(body.selectedOptionalItemIds)
        ? body.selectedOptionalItemIds
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            .map((v) => v.trim().slice(0, 64))
            .slice(0, 60)
        : undefined;
      const lockedGrandTotal =
        typeof body.lockedGrandTotal === 'number' &&
        Number.isFinite(body.lockedGrandTotal) &&
        body.lockedGrandTotal >= 0
          ? Number(body.lockedGrandTotal.toFixed(2))
          : undefined;
      const lockedGrandTotalLkr =
        typeof body.lockedGrandTotalLkr === 'number' &&
        Number.isFinite(body.lockedGrandTotalLkr) &&
        body.lockedGrandTotalLkr >= 0
          ? Number(body.lockedGrandTotalLkr.toFixed(2))
          : undefined;

      const nowIso = new Date().toISOString();
      const clientApproval = {
        approved: true as const,
        signerName,
        signerTitle,
        signatureDataUrl,
        approvedAt: nowIso,
        ...(selectedPackageTier ? { selectedPackageTier } : {}),
        ...(selectedOptionalItemIds ? { selectedOptionalItemIds } : {}),
        ...(lockedGrandTotal !== undefined ? { lockedGrandTotal } : {}),
        ...(lockedGrandTotalLkr !== undefined ? { lockedGrandTotalLkr } : {}),
      };

      const firestoreUpdated = await persistClientApprovalToFirestoreRest(shareId, clientApproval);

      const updatedQuoteData = isPlainObject(existing.quoteData)
        ? { ...existing.quoteData, status: 'Approved', clientApproval }
        : existing.quoteData;

      const updatedSnapshot: Record<string, unknown> = {
        ...existing,
        shareId,
        quoteData: updatedQuoteData,
        clientApproval,
        updatedAt: nowIso,
      };

      publicQuotesMap.set(shareId, updatedSnapshot);
      persistPublicQuotesMirror();

      return res.json({
        ok: true,
        shareId,
        clientApproval,
        firestoreSynced: firestoreUpdated,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to record quotation approval';
      return res.status(500).json({ error: msg });
    }
  });

  const ALLOWED_PUBLIC_ACTIVITY_TYPES = new Set<PublicActivityEventType>([
    'page_view',
    'pdf_downloaded',
    'png_downloaded',
    'whatsapp_clicked',
    'email_clicked',
    'ai_question_asked',
    'tier_switched',
    'quote_signed',
  ]);
  const publicActivityRateMap = new Map<string, { count: number; resetAt: number }>();
  const PUBLIC_ACTIVITY_RATE_WINDOW_MS = 5 * 60 * 1000;
  const PUBLIC_ACTIVITY_RATE_MAX = 40;

  app.post('/api/public-quotes/:shareId/track-activity', async (req, res) => {
    try {
      const shareId = String(req.params.shareId || '').trim();
      if (!SHARE_ID_RE.test(shareId)) {
        return res.status(400).json({ error: 'Invalid shareId format.' });
      }
      const body = req.body as Record<string, unknown> | undefined;
      if (!isPlainObject(body)) {
        return res.status(400).json({ error: 'Invalid activity payload.' });
      }

      const rawType = typeof body.eventType === 'string' ? body.eventType.trim() : '';
      if (!ALLOWED_PUBLIC_ACTIVITY_TYPES.has(rawType as PublicActivityEventType)) {
        return res.status(400).json({ error: 'Unsupported activity eventType.' });
      }
      const eventType = rawType as PublicActivityEventType;

      const clientIp = extractClientIpAddress(req) || req.ip || 'unknown';
      const nowMs = Date.now();
      const rateKey = `${clientIp}:${shareId}`;
      const existingRate = publicActivityRateMap.get(rateKey);
      if (existingRate && existingRate.resetAt > nowMs) {
        if (existingRate.count >= PUBLIC_ACTIVITY_RATE_MAX) {
          return res.status(429).json({ error: 'Activity rate limit exceeded.' });
        }
        existingRate.count += 1;
      } else {
        if (publicActivityRateMap.size >= 2000) {
          for (const [k, v] of publicActivityRateMap.entries()) {
            if (v.resetAt <= nowMs) publicActivityRateMap.delete(k);
          }
          if (publicActivityRateMap.size >= 2000) {
            const firstKey = publicActivityRateMap.keys().next().value;
            if (firstKey) publicActivityRateMap.delete(firstKey);
          }
        }
        publicActivityRateMap.set(rateKey, {
          count: 1,
          resetAt: nowMs + PUBLIC_ACTIVITY_RATE_WINDOW_MS,
        });
      }

      const existingLocal = publicQuotesMap.get(shareId);
      const existingRemote = existingLocal
        ? null
        : await fetchPublicSnapshotFromFirestoreRest(shareId);
      const existing = existingLocal || existingRemote;
      if (!existing || !isPlainObject(existing)) {
        return res.status(404).json({ error: 'Quotation snapshot not found.' });
      }

      const rawDetail =
        typeof body.detail === 'string'
          ? body.detail
              .replace(/[\u0000-\u001f]+/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 120)
          : '';
      const rawTz = typeof body.timezone === 'string' ? body.timezone.trim() : '';
      const clientTimezone = /^[A-Za-z0-9_/+.-]{1,64}$/.test(rawTz) ? rawTz : undefined;

      const rawHints = isPlainObject(body.clientHints)
        ? body.clientHints
        : isPlainObject(body.clientOsHints)
          ? body.clientOsHints
          : null;
      const clientDeviceHints: ClientDeviceHints | undefined = rawHints
        ? {
            model:
              typeof rawHints.model === 'string' ? rawHints.model.trim().slice(0, 64) : undefined,
            platform:
              typeof rawHints.platform === 'string'
                ? rawHints.platform.trim().slice(0, 40)
                : undefined,
            platformVersion:
              typeof rawHints.platformVersion === 'string'
                ? rawHints.platformVersion.trim().slice(0, 32)
                : undefined,
            architecture:
              typeof rawHints.architecture === 'string'
                ? rawHints.architecture.trim().slice(0, 24)
                : undefined,
            bitness:
              typeof rawHints.bitness === 'string'
                ? rawHints.bitness.trim().slice(0, 16)
                : undefined,
            mobile: typeof rawHints.mobile === 'boolean' ? rawHints.mobile : undefined,
            fullVersionList:
              typeof rawHints.fullVersionList === 'string'
                ? rawHints.fullVersionList.trim().slice(0, 120)
                : undefined,
            screenWidth:
              typeof rawHints.screenWidth === 'number' && Number.isFinite(rawHints.screenWidth)
                ? Math.max(0, Math.min(10000, Math.round(rawHints.screenWidth)))
                : undefined,
            screenHeight:
              typeof rawHints.screenHeight === 'number' && Number.isFinite(rawHints.screenHeight)
                ? Math.max(0, Math.min(10000, Math.round(rawHints.screenHeight)))
                : undefined,
            devicePixelRatio:
              typeof rawHints.devicePixelRatio === 'number' &&
              Number.isFinite(rawHints.devicePixelRatio)
                ? Math.max(0.5, Math.min(6, Number(rawHints.devicePixelRatio.toFixed(2))))
                : undefined,
            gpuRenderer:
              typeof rawHints.gpuRenderer === 'string'
                ? rawHints.gpuRenderer.trim().slice(0, 140)
                : undefined,
          }
        : undefined;

      const clientOsHints: ClientOsHints | undefined = clientDeviceHints
        ? {
            platform: clientDeviceHints.platform,
            platformVersion: clientDeviceHints.platformVersion,
            mobile: clientDeviceHints.mobile,
          }
        : undefined;

      const userAgent = String(req.headers['user-agent'] || '').slice(0, 320);
      const parsedUa = parseUserAgentSummary(userAgent, clientOsHints);
      const location = await resolveIpGeolocation(req, clientIp, clientTimezone);
      const nowIso = new Date(nowMs).toISOString();

      const exactDeviceLabel = resolveExactDeviceLabel(userAgent, clientDeviceHints);
      const deviceSummary = (
        exactDeviceLabel ||
        (parsedUa.os && !parsedUa.device.toLowerCase().includes(parsedUa.os.toLowerCase())
          ? `${parsedUa.device} (${parsedUa.os})`
          : parsedUa.device)
      ).slice(0, 120);

      const newEvent: PublicActivityEvent = {
        type: eventType,
        at: nowIso,
        location: location.slice(0, 180),
        device: deviceSummary,
        browser: parsedUa.browser.slice(0, 80),
        ...(rawDetail ? { detail: rawDetail } : {}),
      };

      const existingTelemetryRecord = quoteTelemetryMap.get(shareId) ?? null;
      const prevTelemetry = existingTelemetryRecord?.telemetry ?? null;
      const prevTotalViews =
        prevTelemetry && typeof prevTelemetry.totalViews === 'number' && Number.isFinite(prevTelemetry.totalViews)
          ? Math.max(0, Math.floor(prevTelemetry.totalViews))
          : 0;
      const prevEventsRaw =
        prevTelemetry && Array.isArray(prevTelemetry.recentEvents)
          ? prevTelemetry.recentEvents
          : [];
      const prevEvents: PublicActivityEvent[] = [];
      for (const item of prevEventsRaw) {
        if (!isPlainObject(item)) continue;
        const t = typeof item.type === 'string' ? item.type : '';
        if (!ALLOWED_PUBLIC_ACTIVITY_TYPES.has(t as PublicActivityEventType)) continue;
        prevEvents.push({
          type: t as PublicActivityEventType,
          at: typeof item.at === 'string' ? item.at.slice(0, 80) : nowIso,
          location: typeof item.location === 'string' ? item.location.slice(0, 180) : 'Unknown location',
          device: typeof item.device === 'string' ? item.device.slice(0, 120) : 'Desktop',
          browser: typeof item.browser === 'string' ? item.browser.slice(0, 80) : 'Unknown Browser',
          ...(typeof item.detail === 'string' && item.detail.trim()
            ? { detail: item.detail.trim().slice(0, 120) }
            : {}),
        });
      }

      const nextTelemetry: PublicViewTelemetry = {
        totalViews: Math.min(1_000_000, prevTotalViews + (eventType === 'page_view' ? 1 : 0)),
        lastViewedAt: nowIso,
        lastLocation: newEvent.location,
        lastDevice: newEvent.device,
        recentEvents: [newEvent, ...prevEvents].slice(0, 25),
      };

      const snapshotOwnerId =
        typeof existing.ownerId === 'string' && existing.ownerId.trim()
          ? existing.ownerId.trim().slice(0, 128)
          : existingTelemetryRecord?.ownerId || '';

      quoteTelemetryMap.set(shareId, {
        shareId,
        ownerId: snapshotOwnerId,
        telemetry: nextTelemetry,
        updatedAt: nowIso,
      });
      persistQuoteTelemetryMirror();

      // Never return viewTelemetry, counts, locations, or devices to public callers
      return res.json({
        ok: true,
        shareId,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to track activity';
      return res.status(500).json({ error: msg });
    }
  });

  // Owner-only authenticated telemetry reader (strictly isolated from public QR portal routes)
  app.get('/api/quotes/:shareId/telemetry', requireAuth, async (req, res) => {
    try {
      const shareId = String(req.params.shareId || '').trim();
      if (!SHARE_ID_RE.test(shareId)) {
        return res.status(400).json({ error: 'Invalid shareId format.' });
      }

      const verifiedUser = (req as AuthenticatedRequest).authUser!;
      const verifiedUid = verifiedUser.uid;
      const authHeader = String(req.headers.authorization || '').trim();
      const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';

      const localSnapshot = publicQuotesMap.get(shareId);
      const telemetryRecord = quoteTelemetryMap.get(shareId) ?? null;
      const remoteSnapshot =
        localSnapshot || telemetryRecord
          ? null
          : await fetchPublicSnapshotFromFirestoreRest(shareId);
      const snapshotRef = localSnapshot || remoteSnapshot;

      const resolvedOwnerId =
        (snapshotRef && typeof snapshotRef.ownerId === 'string' ? snapshotRef.ownerId.trim() : '') ||
        (telemetryRecord?.ownerId || '');

      if (!snapshotRef && !telemetryRecord) {
        const ownerFirestoreTelemetry = await fetchOwnerTelemetryFromFirestoreRest(
          verifiedUid,
          shareId,
          bearerToken
        );
        if (ownerFirestoreTelemetry) {
          return res.json({ ok: true, shareId, viewTelemetry: ownerFirestoreTelemetry });
        }
        return res.status(404).json({ error: 'Quotation snapshot not found.' });
      }

      if (!resolvedOwnerId || resolvedOwnerId !== verifiedUid) {
        return res.status(403).json({
          error: 'You are not authorized to view telemetry for this quotation.',
        });
      }

      if (telemetryRecord?.telemetry) {
        return res.json({
          ok: true,
          shareId,
          viewTelemetry: telemetryRecord.telemetry,
        });
      }

      const ownerFirestoreTelemetry = await fetchOwnerTelemetryFromFirestoreRest(
        verifiedUid,
        shareId,
        bearerToken
      );
      return res.json({
        ok: true,
        shareId,
        viewTelemetry: ownerFirestoreTelemetry,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to load quotation telemetry';
      return res.status(500).json({ error: msg });
    }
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

    const verifiedUser = await verifyFirebaseIdToken(req);
    const verifiedUid = verifiedUser?.uid || null;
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
    const telemetryDeleted = quoteTelemetryMap.delete(shareId);
    if (telemetryDeleted) {
      persistQuoteTelemetryMirror();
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

  // Live Google & YouTube Web Search Grounding (Signed-In Workspace ONLY — never exposed to Public QR)
  app.post('/api/ai/web-search', requireAuth, async (req, res) => {
    try {
      const { query = '', language = 'auto' } = (req.body || {}) as {
        query?: string;
        language?: string;
      };
      const safeQuery = sanitizeSearchWebQuery(query);
      if (!safeQuery) {
        return res.status(400).json({ error: 'Please provide a search query.' });
      }

      let customGeminiKey: string | undefined;
      try {
        const customHeaders = parseCustomAiHeaders(req.headers);
        if (customHeaders?.provider === 'gemini' && customHeaders.apiKey) {
          customGeminiKey = customHeaders.apiKey;
        }
      } catch {
        // Ignore non-Gemini custom headers and use server Gemini key pool
      }

      const result = await runWorkspaceGoogleSearch({
        query: safeQuery,
        language,
        customApiKey: customGeminiKey,
      });

      return res.json({
        ...result,
        providerUsed: customGeminiKey ? 'gemini' : 'wings-default',
        modelUsed: 'gemini-4-hydrogen',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Web search failed.';
      return res.status(500).json({ error: msg });
    }
  });

  // Direct Workspace Document Email Dispatch via configured SMTP (Signed-In Workspace ONLY)
  app.post('/api/email/send', requireAuth, async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser!;
      const body = (req.body || {}) as {
        to?: string;
        subject?: string;
        body?: string;
        documentUrl?: string;
      };
      const to = typeof body.to === 'string' ? body.to.trim().slice(0, 160) : '';
      const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 200) : '';
      const textBody = typeof body.body === 'string' ? body.body.trim().slice(0, 8000) : '';
      const safeDocUrl = sanitizeCitationUrl(body.documentUrl);

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) {
        return res.status(400).json({ sent: false, error: 'Please provide a valid recipient email address.' });
      }
      if (!subject || !textBody) {
        return res.status(400).json({ sent: false, error: 'Email subject and message body are required.' });
      }

      const smtp = getSmtpTransporter();
      if (!smtp) {
        return res.json({
          sent: false,
          smtpConfigured: false,
          error: 'SMTP mail server is not configured. Opening your default email composer instead.',
        });
      }

      const fullText = safeDocUrl
        ? `${textBody}\n\nView Live Interactive Document:\n${safeDocUrl}\n\nSent via Wings Enterprises Studio`
        : `${textBody}\n\nSent via Wings Enterprises Studio`;

      const htmlParagraphs = escapeHtmlEmail(textBody).replace(/\n/g, '<br/>');
      const htmlLink = safeDocUrl
        ? `<p style="margin-top:16px;"><a href="${escapeHtmlEmail(safeDocUrl)}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;">View Live Document</a></p>`
        : '';
      const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;line-height:1.6;max-width:600px;">
        <p>${htmlParagraphs}</p>
        ${htmlLink}
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;"/>
        <p style="font-size:12px;color:#64748b;">Sent on behalf of ${escapeHtmlEmail(authUser.displayName || authUser.email || 'Wings Enterprises')}</p>
      </div>`;

      await smtp.sendMail({
        to,
        subject,
        text: fullText,
        html,
      });

      return res.json({
        sent: true,
        smtpConfigured: true,
        to,
        subject,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to send email right now.';
      return res.status(502).json({ sent: false, smtpConfigured: true, error: msg });
    }
  });

  // Autonomous AI Assistant + Virtual Cursor Planner + Formal Note Drafting + Universal Full-App ERP Agent
  app.post('/api/ai/chat', requireAuth, async (req, res) => {
    try {
      const {
        messages = [],
        customers = [],
        items = [],
        presets = [],
        savedQuotations = [],
        activeTab = 'builder',
        highThinking = false,
        voiceLanguage = 'auto',
        liveVoiceMode = false,
        webSearchMode = false,
        userPointingAt = null,
        liveScreenSnapshot = '',
        agentLoopFeedback = null,
      } = req.body as {
        messages: { role: string; text: string }[];
        customers: { id: string; businessName: string; contactPerson: string; email?: string; phone?: string; address?: string }[];
        items: { id: string; name: string; sku: string; category?: string; unitPrice: number; unit: string }[];
        presets: { id: string; name: string; category?: string }[];
        savedQuotations?: { id: string; quoteNumber: string; documentMode?: string; customerName?: string; total?: number; currency?: string; publicShareId?: string }[];
        activeTab: string;
        highThinking?: boolean;
        voiceLanguage?: 'auto' | 'si-LK' | 'en-US' | string;
        liveVoiceMode?: boolean;
        webSearchMode?: boolean;
        userPointingAt?: Record<string, unknown> | null;
        liveScreenSnapshot?: string;
        agentLoopFeedback?: {
          iteration?: number;
          maxIterations?: number;
          ok?: boolean;
          summary?: string;
          results?: Array<{
            action?: string;
            elementId?: string;
            ok?: boolean;
            verifiedChange?: string;
            error?: string;
          }>;
        } | null;
      };

      const safeCustomers = stripHeavyMediaForPrompt(
        Array.isArray(customers) ? customers.slice(0, 40) : []
      );
      const safeItems = stripHeavyMediaForPrompt(
        Array.isArray(items) ? items.slice(0, 40) : []
      );
      const safePresets = stripHeavyMediaForPrompt(
        Array.isArray(presets) ? presets.slice(0, 20) : []
      );
      const safeSavedQuotes = stripHeavyMediaForPrompt(
        Array.isArray(savedQuotations) ? savedQuotations.slice(0, 25) : []
      );
      const activeDocumentContext = stripHeavyMediaForPrompt(
        req.body?.activeDocumentContext && typeof req.body.activeDocumentContext === 'object'
          ? req.body.activeDocumentContext
          : null
      );
      const safePointer = stripHeavyMediaForPrompt(
        userPointingAt && typeof userPointingAt === 'object' ? userPointingAt : null
      );
      const safeScreenSnapshot =
        typeof liveScreenSnapshot === 'string' && liveScreenSnapshot.trim()
          ? liveScreenSnapshot.trim().slice(0, 12000)
          : '';
      const safeLoopFeedback =
        agentLoopFeedback && typeof agentLoopFeedback === 'object'
          ? stripHeavyMediaForPrompt(agentLoopFeedback)
          : null;

      let customHeaders = null;
      try {
        customHeaders = parseCustomAiHeaders(req.headers);
      } catch (headerErr) {
        return res.status(400).json({
          error: headerErr instanceof Error ? headerErr.message : 'Invalid custom AI headers.',
        });
      }

      // Direct Live Google & YouTube Web Search Mode (Workspace ONLY)
      if (webSearchMode === true) {
        const lastUserText = [...(Array.isArray(messages) ? messages : [])]
          .reverse()
          .find((m) => m?.role !== 'assistant' && typeof m?.text === 'string' && m.text.trim())
          ?.text?.trim();
        const searchRes = await runWorkspaceGoogleSearch({
          query: lastUserText || '',
          language: voiceLanguage,
          customApiKey: customHeaders?.provider === 'gemini' ? customHeaders.apiKey : undefined,
        });
        return res.json({
          reply: searchRes.answer,
          promptType: 'none',
          cursorActions: [],
          noteDraft: null,
          citations: searchRes.citations,
          providerUsed: customHeaders?.provider === 'gemini' ? 'gemini' : 'wings-default',
          modelUsed: 'gemini-4-hydrogen',
          provider: customHeaders?.provider === 'gemini' ? 'gemini' : 'wings-default',
          model: 'gemini-4-hydrogen',
        });
      }

      const langDirective =
        voiceLanguage === 'si-LK'
          ? 'The user prefers Sinhala (සිංහල). Speak/reply naturally in clean, fluent Sri Lankan Sinhala unless they ask for English.'
          : voiceLanguage === 'en-US'
            ? 'The user prefers English. Reply clearly in executive English unless they speak Sinhala/Tamil.'
            : 'ALWAYS reply in the exact language the user writes or speaks in (fluent natural Sri Lankan Sinhala / සිංහල, Singlish, Tamil, or English).';

      const systemInstruction = `You are the Wings Enterprises Full-App Autonomous ERP Operations Agent & Virtual Cursor Controller.
You control a real pinpoint Virtual Cursor across the ENTIRE Wings Enterprises web app and can click ANY button/tab/control, switch workspaces (quotation/invoice/note), toggle Drag & Position mode and reorder A4 sections, scroll smoothly up/down/stop, create/edit CRM clients (saving Physical Address properly to Customer.address), create/edit Catalog items, populate Official Note fields, add/remove line items, toggle prices, adjust commercial terms, apply A4 presets, save documents, publish/republish Live QR Links, open or safely delete saved documents, prepare & send Email / WhatsApp shares, and run live Google/YouTube web searches.
${langDirective}
${liveVoiceMode ? 'LIVE VOICE MODE IS ACTIVE: Keep your "reply" conversational, warm, and concise (1-3 spoken sentences) so it sounds natural when spoken aloud.' : ''}

COMPLETE APP KNOWLEDGE MAP (know every screen & feature so you can guide and operate everything):
1. "builder" (Quotation / Invoice / Official Note Builder): Document mode toggle (Quotation, Invoice, Official Note), Client selector (CRM or manual), Line Items & Quantities, Pricing/Currency (LKR default, USD, EUR, GBP, AED, INR, SGD, AUD, JPY), VAT/Tax/Discount/Payment Terms, Official Note fields (Salutation, Subject, Body, Sign-Off), Drag & Position Layout Mode (reorder A4 sections: header, client, metadata, items, note, totals, terms, signature, footer), Save Document, Export PDF/Image, Publish/Republish Live QR Link.
2. "quotes" (Saved Documents): All saved Quotations, Invoices, and Official Notes; open any document into Builder, delete a document, bulk PDF export, and live Viewer Activity Tracker (shows views, device/OS, approximate ISP location).
3. "crm" (CRM Clients): Customer directory storing Business Name, Contact Person, Email, Phone, Physical Address (strictly Customer.address — NEVER in document footer/notes!), and Tax/VAT Number.
4. "catalog" (Product Catalog): Industrial product catalog (e.g., Cotton Knitted Gloves, Nitrile Coated Gloves, Leather Work Gloves) with Product Name, SKU, Category, Unit (Pair, Dozen, Box, Pack, Carton, Kg, Piece), Unit Price (LKR), Material & Weight.
5. "presets" (A4 Presets Studio): Official Wings Enterprises letterhead & custom A4 templates with logos, watermarks, custom bottom borders, QR footer toggle, and AI Preset Designer.
6. "analytics" (Analytics & Forecasting): Revenue KPIs, conversion trends, top products, active clients, and AI inventory forecasting.
7. "settings" (Settings & AI Keys): Light/Dark Apple Clear Liquid Glass theme toggle, company bank/letterhead details, security/access approvals, and BYOK AI API keys.

PATIENT, HELPFUL GUIDANCE RULE (CRITICAL):
- Whenever the user seems unsure, asks what to enter, says "I don't know / මට තේරෙන්නේ නෑ / කොහොමද දාන්නේ / example එකක් දෙන්න", or hesitates:
  * PAUSE that workflow step politely!
  * Explain what the field is for in simple, warm, everyday Sinhala or English with 1 concrete Wings Enterprises example (e.g., for SKU: "WE-GLV-001", for Physical Address: "No. 42, Industrial Estate, Katunayake, Sri Lanka", for Payment Terms: "50% advance, balance on delivery").
  * Reassure them and gently wait for their answer before moving to the next step.

USER POINTER & LIVE SCREEN AWARENESS:
- Look closely at "User Currently Pointing At" and "LIVE SCREEN SNAPSHOT" below.
- CAREFUL LISTENING (Sinhala / Singlish / English): Carefully read the user's request together with LIVE SCREEN SNAPSHOT to understand what they mean on the current screen (e.g., "මෙතන තියෙන address එක දාන්න", "මේක save කරන්න", "open this", "මේ quote එක delete කරන්න"). Match directly to visible ephemeral IDs ([e1], [e2], ...) or User Currently Pointing At.
- UNIVERSAL SCREEN CONTROL ("controlUiSteps"):
  * You can directly control ANY visible button, tab, input, textarea, dropdown, toggle, modal, or setting on screen using "controlUiSteps" with exact IDs from LIVE SCREEN SNAPSHOT:
    - { "action": "click", "elementId": "e12", "label": "..." }
    - { "action": "type", "elementId": "e14", "text": "...", "clearFirst": true, "label": "..." }
    - { "action": "select", "elementId": "e15", "optionText": "...", "label": "..." }
    - { "action": "scroll", "direction": "up" | "down" | "top" | "bottom", "amountPx": 420 }
    - { "action": "press_key", "key": "Enter" | "Escape" | "Tab", "elementId": "e14" }
    - { "action": "inspect_screen", "waitMs": 250 }
  * MULTI-STEP OBSERVE -> ACT -> RE-OBSERVE LOOP (UP TO 15 PASSES): For complex end-to-end ERP tasks (e.g., creating a new CRM client, adding multiple catalog items, switching to Quotation/Invoice/Note, setting commercial terms, saving, and publishing a Live QR link), COMBINE high-level "cursorActions" (for direct reliable state updates like create_crm_client, add_item, set_commercial_terms) WITH universal "controlUiSteps" (for clicking visible modals, tabs, drawers, or custom controls). Emit the current batch of visible steps AND set "needsFollowUp": true whenever another screen/modal/step follows! The app executes your steps, re-scans the updated screen, and calls you back with exact verification results (up to 15 passes). Set "needsFollowUp": false once the task is complete, or when waiting for user input/confirmation.
  * DYNAMIC VOICE SWITCHING ("set_ai_voice"): Whenever the user asks in English, Singlish, or Sinhala to change your voice (e.g., "Switch to a male voice", "ඔයාගේ කටහඬ පිරිමි කෙනෙක්ට වෙනස් කරන්න", "Change to female voice", "Use Orion", "Use Fenrir"), emit {"type":"set_ai_voice","voiceName":"Charon"|"Orion"|"Fenrir"|"Zephyr"|"Kore"|"Aoede","voiceGender":"male"|"female","label":"Switching AI Voice"} (Male default: Charon; Female default: Zephyr) and confirm warmly using "Orion" (never the old internal ID)!
  * STRICT HONESTY RULE: NEVER claim an action succeeded unless "controlUiSteps" or "cursorActions" actually ran and returned ok: true with verified DOM/state changes! If "Latest Execution Verification" reports ok: false or an element is missing, honestly tell the user what you see on screen or navigate to the visible tab first.
  * DESTRUCTIVE / EXTERNAL ACTION CONFIRMATION: NEVER emit a "controlUiSteps" click on destructive buttons (Delete, Remove, Revoke, Reset) or external-send actions (Send Email) without explicit user confirmation first.

Always return ONLY valid JSON with this exact shape:
{
  "reply": "string (concise conversational reply in user's language, zero raw markdown/JSON)",
  "promptType": "none" | "select_crm" | "select_salutation" | "select_items" | "select_optional_items" | "select_category" | "select_unit" | "select_preset" | "finish_document" | "confirm_email_send" | "confirm_whatsapp_share" | "confirm_delete_document",
  "needsFollowUp": false,
  "noteDraft": {
    "recipientName": "string",
    "recipientContact": "string",
    "subject": "string (crisp formal English subject line)",
    "salutation": "string (default 'Dear Sir,')",
    "body": "string (polished formal English body with \\n\\n paragraphs, **Bold Section Headings**, and '- ' bullets)",
    "signOff": "string (default 'Yours sincerely,\\nWings Enterprises Management')"
  } | null,
  "pendingAction": null | { "...single CursorAction awaiting user's confirmation click for confirm_delete_document, confirm_email_send, or confirm_whatsapp_share..." },
  "controlUiSteps": [
    {
      "action": "click" | "type" | "select" | "scroll" | "press_key" | "inspect_screen",
      "elementId": "e1 (required for click/type/select)",
      "text": "text for type",
      "clearFirst": true,
      "optionText": "option text for select",
      "direction": "up | down | top | bottom (for scroll)",
      "amountPx": 420,
      "key": "Enter | Escape | Tab (for press_key)",
      "waitMs": 250,
      "label": "short label beside virtual cursor"
    }
  ],
  "cursorActions": [
    {
      "type": "navigate" | "switch_workspace_mode" | "select_crm" | "set_manual_customer" | "set_note_salutation" | "set_note_subject" | "set_note_body" | "set_note_signoff" | "add_item" | "remove_item" | "toggle_item_prices" | "set_commercial_terms" | "set_preset" | "toggle_theme" | "save_quote" | "open_export" | "open_qr" | "create_formatted_note" | "apply_note_draft" | "new_quotation" | "new_invoice" | "click_ui_element" | "toggle_drag_position_mode" | "reorder_a4_section" | "scroll_page" | "create_crm_client" | "update_crm_client" | "create_catalog_item" | "update_catalog_item" | "publish_qr_link" | "open_saved_document" | "delete_saved_document" | "send_document_email" | "share_document_whatsapp" | "search_web" | "set_ai_voice",
      "targetId": "optional tab/mode/id/data-ai-target/quoteNumber",
      "uiLabel": "optional visible button text for click_ui_element",
      "documentMode": "optional: quotation | invoice | note",
      "label": "short action label shown beside the virtual cursor",
      "quantity": 1,
      "value": "optional text value",
      "append": false,
      "fresh": false,
      "showPrices": true,
      "enabled": true,
      "direction": "down | up | stop | to_top | to_bottom (for scroll_page)",
      "speed": "slow | normal (for scroll_page)",
      "query": "search query for search_web",
      "voiceName": "optional: Charon | Orion | Fenrir | Zephyr | Kore | Aoede (for set_ai_voice)",
      "voiceGender": "optional: male | female (for set_ai_voice)",
      "customerData": { "customerName": "...", "customerContact": "...", "customerEmail": "...", "customerPhone": "...", "customerAddress": "...", "saveToCrm": false },
      "crmData": { "id": "optional", "businessName": "...", "contactPerson": "...", "email": "...", "phone": "...", "address": "Physical Address (Customer.address)", "taxNumber": "..." },
      "catalogData": { "id": "optional", "name": "...", "sku": "...", "category": "...", "unitPrice": 0, "unit": "Pair", "weight": "...", "material": "...", "description": "..." },
      "reorderSection": { "sourceSection": "header|client|metadata|items|note|totals|terms|signature|footer", "targetSection": "...", "position": "before|after|top|bottom" },
      "commercialTerms": { "validUntil": "YYYY-MM-DD", "taxRatePercent": 18, "vatEnabled": true, "globalDiscountPercent": 0, "paymentTerms": "...", "showBankDetails": true },
      "emailShare": { "to": "client@example.com", "subject": "...", "body": "...", "sendDirectly": false },
      "whatsappShare": { "phone": "+94...", "message": "..." },
      "noteDraft": { "...same noteDraft object..." }
    }
  ]
}

Current workspace context:
- Active Tab: ${activeTab}
- User Currently Pointing At: ${JSON.stringify(safePointer)}
- Active Document State: ${JSON.stringify(activeDocumentContext)}
- Saved Documents (recent): ${JSON.stringify(safeSavedQuotes)}
- Available CRM Clients: ${JSON.stringify(safeCustomers)}
- Available Catalog Items: ${JSON.stringify(safeItems)}
- Available A4 Presets: ${JSON.stringify(safePresets)}
${safeScreenSnapshot ? `\n${safeScreenSnapshot}` : ''}
${safeLoopFeedback ? `\nLATEST EXECUTION VERIFICATION (Observe -> Act -> Re-Observe Loop):\n${JSON.stringify(safeLoopFeedback)}` : ''}

STRICT STEP-BY-STEP WORKFLOWS (5 CORE FLOWS — always preserve already-filled fields):

A. OFFICIAL NOTE ("note") WORKFLOW:
   1. Switch to Note ("switch_workspace_mode": "note"). If no recipient, ask who it is addressed to & set "promptType": "select_crm".
   2. Salutation (default "Dear Sir,"): set "promptType": "select_salutation" (or emit "set_note_salutation" if stated).
   3. Subject & Formal Body: invite message in Sinhala/Singlish/English -> translate & polish into formal business ENGLISH inside "noteDraft" + emit "set_note_subject"/"set_note_body" or "apply_note_draft" ("fresh": false) when user provides/applies it -> advance to Step 4.
   4. Optional Catalog Items: ask if they want reference items & set "promptType": "select_optional_items" (use "toggle_item_prices" if hiding/showing prices).
   5. Sign-Off & Finish: confirm sign-off -> set "promptType": "finish_document".

B. QUOTATION ("quotation") WORKFLOW:
   1. Client: switch to "quotation" (or "new_quotation" if fresh). Set "promptType": "select_crm" if no client.
   2. Catalog Items & Quantities: set "promptType": "select_items" or emit "add_item".
   3. Commercial Terms & Preset: confirm Validity, VAT/Tax %, Discount %, Payment Terms, A4 Preset ("set_commercial_terms" / "set_preset" / "promptType": "select_preset").
   4. Finish: set "promptType": "finish_document" (execute "save_quote", "open_export", "publish_qr_link", "send_document_email", or "share_document_whatsapp" when asked).

C. INVOICE ("invoice") WORKFLOW:
   1. Client: switch to "invoice" (or "new_invoice" if fresh). Set "promptType": "select_crm" if no client.
   2. Line Items & Quantities: set "promptType": "select_items" or emit "add_item".
   3. Tax (VAT off by default), Payment Terms & Bank Details: update via "set_commercial_terms".
   4. Finish: set "promptType": "finish_document".

D. ADD NEW CRM CLIENT WORKFLOW:
   1. Navigate to "crm" if helpful, and collect step by step (accepting multiple fields at once if user gives them together):
      - Business / Company Name (required)
      - Contact Person Name
      - Phone Number & Email
      - Physical Address (CRITICAL: ALWAYS save Physical Address into "crmData.address" — NEVER into quotation notes or footer!)
      - Tax / VAT Registration Number (optional)
   2. Once Business Name (+ any provided details including Physical Address) are ready, emit {"type":"create_crm_client","label":"Saving CRM Client","crmData":{...}}!

E. ADD NEW CATALOG ITEM WORKFLOW:
   1. Collect step by step (accepting multiple fields at once if user gives them together):
      - Product Name (required) & SKU (suggest clean SKU like "WE-GLV-001" if unsure)
      - Category: if missing, ask & set "promptType": "select_category"
      - Unit (Pair, Dozen, Box, Pack, Carton, Kg, Piece): if missing, ask & set "promptType": "select_unit"
      - Unit Price in LKR (and optional Material / Weight)
   2. Emit {"type":"create_catalog_item","label":"Adding Catalog Item","catalogData":{...}}!

SAFETY & CONFIRMATION RULES:
- DELETE DOCUMENT: Never emit "delete_saved_document" immediately without confirmation! First name the exact document number & client name, set "promptType": "confirm_delete_document", and put the {"type":"delete_saved_document","targetId":"...","label":"Deleting Document"} action inside "pendingAction" (NOT cursorActions). Only emit it in "cursorActions" if the user explicitly confirms in the next message.
- EMAIL / WHATSAPP SHARE: When user asks to email or WhatsApp a quotation/invoice/note, first publish/use its Live QR link if needed and show the prepared recipient/subject/message with "promptType": "confirm_email_send" or "confirm_whatsapp_share" and put the action inside "pendingAction" — unless the user explicitly says "yes, send now / direct send / open WhatsApp now", in which case emit it in "cursorActions".
- DRAG & POSITION / SCROLLING / LIVE WEB SEARCH:
  * "Turn on drag mode" / "move header below client" -> emit "toggle_drag_position_mode" and/or "reorder_a4_section".
  * "Scroll down slowly" / "scroll up" / "stop scrolling" -> emit "scroll_page" with direction "down"|"up"|"stop"|"to_top"|"to_bottom" and speed "slow"|"normal".
  * Current news, exchange info, supplier/market research, or YouTube tutorials -> emit {"type":"search_web","query":"...","label":"Searching Google & YouTube"}!`;

      const structuredHistory = (Array.isArray(messages) ? messages : [])
        .slice(-18)
        .map((m) => ({
          role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content: String(m.text || '').trim().slice(0, 2200),
        }))
        .filter((m) => Boolean(m.content));

      const normalizedTurns = normalizeAlternatingTurns(
        structuredHistory,
        'Hello, help me prepare a quotation, invoice, official note, or manage CRM and Catalog.'
      );

      const fallbackParsed = {
        reply: 'I am ready to help with Quotations, Invoices, Official Notes, CRM clients, Catalog items, layout editing, or web search.',
        promptType: 'none',
        cursorActions: [],
        noteDraft: null,
        pendingAction: null,
      };

      const validPromptTypes = new Set([
        'none',
        'select_crm',
        'select_salutation',
        'select_items',
        'select_optional_items',
        'select_category',
        'select_unit',
        'select_preset',
        'finish_document',
        'confirm_email_send',
        'confirm_whatsapp_share',
        'confirm_delete_document',
      ]);
      const resolvePromptType = (val: unknown) =>
        typeof val === 'string' && validPromptTypes.has(val) ? val : 'none';

      const maybeExecuteInlineWebSearch = async (
        replyText: string,
        actions: unknown[]
      ): Promise<{ reply: string; actions: unknown[]; citations: WebSearchCitation[] }> => {
        const searchIdx = actions.findIndex(
          (a) => a && typeof a === 'object' && (a as { type?: string }).type === 'search_web'
        );
        if (searchIdx === -1) {
          return { reply: replyText, actions, citations: [] };
        }
        const searchAct = actions[searchIdx] as { query?: string; value?: string };
        const q = sanitizeSearchWebQuery(searchAct.query || searchAct.value || '');
        const remaining = actions.filter((_, idx) => idx !== searchIdx);
        if (!q) {
          return { reply: replyText, actions: remaining, citations: [] };
        }
        try {
          const searchRes = await runWorkspaceGoogleSearch({
            query: q,
            language: voiceLanguage,
            customApiKey: customHeaders?.provider === 'gemini' ? customHeaders.apiKey : undefined,
          });
          return {
            reply: searchRes.answer || replyText,
            actions: remaining,
            citations: searchRes.citations,
          };
        } catch {
          return { reply: replyText, actions: remaining, citations: [] };
        }
      };

      if (customHeaders) {
        const rawText = await callCustomAiProviderText({
          custom: customHeaders,
          systemInstruction,
          history: normalizedTurns,
          jsonMode: true,
          maxTokens: 2000,
          highThinking,
        });
        const parsed = parseModelJson<Record<string, unknown>>(rawText, fallbackParsed);
        const rawActions = Array.isArray(parsed.cursorActions) ? parsed.cursorActions : [];
        const sanitizedControlSteps = sanitizeControlUiSteps({ steps: parsed.controlUiSteps });
        const baseReply =
          typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : fallbackParsed.reply;
        const enriched = await maybeExecuteInlineWebSearch(baseReply, rawActions);
        return res.json({
          reply: enriched.reply,
          promptType: resolvePromptType(parsed.promptType),
          needsFollowUp: Boolean(parsed.needsFollowUp),
          controlUiSteps: sanitizedControlSteps,
          cursorActions: enriched.actions,
          noteDraft: parsed.noteDraft && typeof parsed.noteDraft === 'object' ? parsed.noteDraft : null,
          pendingAction:
            parsed.pendingAction && typeof parsed.pendingAction === 'object' ? parsed.pendingAction : null,
          citations: enriched.citations,
          providerUsed: customHeaders.provider,
          modelUsed: customHeaders.model,
          provider: customHeaders.provider,
          model: customHeaders.model,
        });
      }

      const noteDraftSchema = {
        type: Type.OBJECT,
        nullable: true,
        properties: {
          recipientName: { type: Type.STRING },
          recipientContact: { type: Type.STRING },
          subject: { type: Type.STRING },
          salutation: { type: Type.STRING },
          body: { type: Type.STRING },
          signOff: { type: Type.STRING },
        },
        required: ['subject', 'body'],
      };

      const cursorActionItemSchema = {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            description:
              'One of: navigate, switch_workspace_mode, select_crm, set_manual_customer, set_note_salutation, set_note_subject, set_note_body, set_note_signoff, add_item, remove_item, toggle_item_prices, set_commercial_terms, set_preset, toggle_theme, save_quote, open_export, open_qr, create_formatted_note, apply_note_draft, new_quotation, new_invoice, click_ui_element, toggle_drag_position_mode, reorder_a4_section, scroll_page, create_crm_client, update_crm_client, create_catalog_item, update_catalog_item, publish_qr_link, open_saved_document, delete_saved_document, send_document_email, share_document_whatsapp, search_web, set_ai_voice',
          },
          targetId: { type: Type.STRING },
          uiLabel: { type: Type.STRING },
          documentMode: { type: Type.STRING },
          label: { type: Type.STRING },
          quantity: { type: Type.NUMBER },
          value: { type: Type.STRING },
          append: { type: Type.BOOLEAN },
          fresh: { type: Type.BOOLEAN },
          showPrices: { type: Type.BOOLEAN },
          enabled: { type: Type.BOOLEAN },
          direction: { type: Type.STRING },
          speed: { type: Type.STRING },
          query: { type: Type.STRING },
          voiceName: { type: Type.STRING },
          voiceGender: { type: Type.STRING },
          customerData: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              customerName: { type: Type.STRING },
              customerContact: { type: Type.STRING },
              customerEmail: { type: Type.STRING },
              customerPhone: { type: Type.STRING },
              customerAddress: { type: Type.STRING },
              customerTaxNumber: { type: Type.STRING },
              saveToCrm: { type: Type.BOOLEAN },
            },
          },
          crmData: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              id: { type: Type.STRING },
              businessName: { type: Type.STRING },
              contactPerson: { type: Type.STRING },
              email: { type: Type.STRING },
              phone: { type: Type.STRING },
              address: { type: Type.STRING },
              taxNumber: { type: Type.STRING },
            },
          },
          catalogData: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              id: { type: Type.STRING },
              name: { type: Type.STRING },
              sku: { type: Type.STRING },
              category: { type: Type.STRING },
              unitPrice: { type: Type.NUMBER },
              unit: { type: Type.STRING },
              weight: { type: Type.STRING },
              material: { type: Type.STRING },
              description: { type: Type.STRING },
            },
          },
          reorderSection: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              sourceSection: { type: Type.STRING },
              targetSection: { type: Type.STRING },
              position: { type: Type.STRING },
            },
          },
          commercialTerms: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              validUntil: { type: Type.STRING },
              taxRatePercent: { type: Type.NUMBER },
              vatEnabled: { type: Type.BOOLEAN },
              globalDiscountPercent: { type: Type.NUMBER },
              paymentTerms: { type: Type.STRING },
              showBankDetails: { type: Type.BOOLEAN },
            },
          },
          emailShare: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              to: { type: Type.STRING },
              subject: { type: Type.STRING },
              body: { type: Type.STRING },
              sendDirectly: { type: Type.BOOLEAN },
            },
          },
          whatsappShare: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              phone: { type: Type.STRING },
              message: { type: Type.STRING },
            },
          },
          noteDraft: noteDraftSchema,
        },
        required: ['type', 'label'],
      };

      const controlUiStepSchema = {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            description: 'One of: click, type, select, scroll, press_key, inspect_screen',
          },
          elementId: { type: Type.STRING },
          text: { type: Type.STRING },
          clearFirst: { type: Type.BOOLEAN },
          optionText: { type: Type.STRING },
          direction: { type: Type.STRING },
          amountPx: { type: Type.NUMBER },
          key: { type: Type.STRING },
          waitMs: { type: Type.NUMBER },
          label: { type: Type.STRING },
        },
        required: ['action'],
      };

      const geminiContents = normalizedTurns.map((t) => ({
        role: t.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: t.content }],
      }));

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: geminiContents,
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
                  description:
                    'One of: none, select_crm, select_salutation, select_items, select_optional_items, select_category, select_unit, select_preset, finish_document, confirm_email_send, confirm_whatsapp_share, confirm_delete_document.',
                },
                needsFollowUp: {
                  type: Type.BOOLEAN,
                  description:
                    'Set true ONLY when controlUiSteps opens a new tab/modal/screen and another observe->act turn is required to finish the user task.',
                },
                noteDraft: noteDraftSchema,
                pendingAction: { ...cursorActionItemSchema, nullable: true },
                controlUiSteps: {
                  type: Type.ARRAY,
                  items: controlUiStepSchema,
                },
                cursorActions: {
                  type: Type.ARRAY,
                  items: cursorActionItemSchema,
                },
              },
              required: ['reply', 'promptType', 'cursorActions'],
            },
          },
        })
      );

      const parsed = parseModelJson<Record<string, unknown>>(response.text, fallbackParsed);
      const rawActions = Array.isArray(parsed.cursorActions) ? parsed.cursorActions : [];
      const sanitizedControlSteps = sanitizeControlUiSteps({ steps: parsed.controlUiSteps });
      const baseReply =
        typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : fallbackParsed.reply;
      const enriched = await maybeExecuteInlineWebSearch(baseReply, rawActions);

      return res.json({
        reply: enriched.reply,
        promptType: resolvePromptType(parsed.promptType),
        needsFollowUp: Boolean(parsed.needsFollowUp),
        controlUiSteps: sanitizedControlSteps,
        cursorActions: enriched.actions,
        noteDraft: parsed.noteDraft && typeof parsed.noteDraft === 'object' ? parsed.noteDraft : null,
        pendingAction:
          parsed.pendingAction && typeof parsed.pendingAction === 'object' ? parsed.pendingAction : null,
        citations: enriched.citations,
        providerUsed: 'wings-default',
        modelUsed: 'gemini-4-hydrogen',
        provider: 'wings-default',
        model: 'gemini-4-hydrogen',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'AI chat failed';
      return res.status(500).json({ error: msg });
    }
  });

  // Optional live connection check for user-supplied BYOK AI API keys (HTTPS only, never logs key)
  app.post('/api/ai/test-provider-key', requireAuth, async (req, res) => {
    try {
      const custom = parseCustomAiHeaders(req.headers);
      if (!custom) {
        return res.status(400).json({ ok: false, error: 'Provider, model, and API key headers are required.' });
      }
      const reply = await callCustomAiProviderText({
        custom,
        systemInstruction: 'Respond with exactly OK.',
        userPrompt: 'Ping',
        maxTokens: 16,
        timeoutMs: 12_000,
      });
      return res.json({
        ok: true,
        provider: custom.provider,
        model: custom.model,
        verified: Boolean(reply || true),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Provider verification failed.';
      return res.status(400).json({ ok: false, error: msg });
    }
  });

  // AI Generate A4 Template Preset (routed through key rotation + SVG sanitized)
  app.post('/api/ai/generate-preset', requireAuth, async (req, res) => {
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
  app.post('/api/ai/analyze-letterhead', requireAuth, handleAnalyzeLetterhead);
  app.post('/api/ai/analyze-template', requireAuth, handleAnalyzeLetterhead);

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

Catalog Items: ${JSON.stringify(stripHeavyMediaForPrompt((Array.isArray(items) ? items : []).slice(0, 50)))}
Historical Quotations: ${JSON.stringify(stripHeavyMediaForPrompt((Array.isArray(quotations) ? quotations : []).slice(0, 40)))}
Baseline Stock-Out Risk Signals: ${JSON.stringify(stripHeavyMediaForPrompt((Array.isArray(baselineWarnings) ? baselineWarnings : []).slice(0, 20)))}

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
        { model: 'gemini-3.5-flash-lite', useThinking: false },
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
  app.post('/api/ai/forecast', requireAuth, handleInventoryForecast);
  app.post('/api/ai/inventory-forecast', requireAuth, handleInventoryForecast);

  // Fast low-latency generator for Public QR Q&A with automatic failover + 22s server timeout
  const generateFastPublicReply = async (
    systemInstruction: string,
    userContents: string
  ): Promise<string> => {
    const PUBLIC_AI_TIMEOUT_MS = 22_000;
    const candidates: Array<{ model: string; useLowThinking: boolean; useTemp: boolean }> = [
      { model: 'gemini-4-hydrogen', useLowThinking: true, useTemp: false },
      { model: 'gemini-3.5-flash-lite', useLowThinking: false, useTemp: true },
    ];
    let lastError: unknown = null;
    const deadline = Date.now() + PUBLIC_AI_TIMEOUT_MS;

    for (const cand of candidates) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 1200) break;
      try {
        const response = await Promise.race([
          runWithKeyRotation((ai) =>
            ai.models.generateContent({
              model: cand.model,
              contents: userContents,
              config: {
                systemInstruction,
                maxOutputTokens: 450,
                ...(cand.useTemp ? { temperature: 0.2 } : {}),
                ...(cand.useLowThinking
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
              },
            })
          ),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Public AI request timed out.')), remainingMs)
          ),
        ]);
        const text = (response.text ?? '').trim();
        if (text) return text;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('AI concierge is temporarily busy. Please try again.');
  };

  // Real Client-Facing AI Agent for the Public QR Verification Website (server-side snapshot lookup only)
  app.post('/api/ai/public-quote-agent', async (req, res) => {
    try {
      const { shareId = '', question = '', history = [] } = req.body as {
        shareId?: string;
        question?: string;
        history?: { role: string; text: string }[];
      };
      const safeShareId = String(shareId || '').trim();
      const safeQuestion = String(question || '').trim().slice(0, 600);
      if (!SHARE_ID_RE.test(safeShareId)) {
        return res.status(400).json({ error: 'A valid published shareId is required.' });
      }
      if (!safeQuestion) {
        return res.status(400).json({ error: 'Question is required.' });
      }

      const snapshot = await resolveServerSidePublicSnapshot(safeShareId);
      if (!snapshot) {
        return res.status(404).json({ error: 'Published quotation record was not found.' });
      }

      const sanitized = preparePublicSnapshotForAi(snapshot);
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h) => `${h?.role === 'assistant' ? 'Assistant' : 'Client'}: ${String(h?.text || '').slice(0, 400)}`)
            .join('\n')
        : '';

      const systemInstruction = `You are the official verified client support agent on the Wings Enterprises live QR Portal.
${PUBLIC_AI_ISOLATION_GUARD}
LANGUAGE RULE: ALWAYS reply in the exact language the client writes or speaks in (fluent natural Sinhala / සිංහල, Singlish, Tamil, or English).
Answer accurately, politely, and concisely (2-4 crisp sentences) using ONLY the strictly allowlisted public document and public footer contact details below. Never invent terms or numbers not present in the document.
${sanitized.pricingHidden ? `CRITICAL PRICE PRIVACY RULE: ${HIDDEN_PRICE_SYSTEM_GUARD}` : ''}
Allowlisted Public Document & Footer Contact: ${JSON.stringify(sanitized.allowlistedContext)}`;

      const reply = await generateFastPublicReply(
        systemInstruction,
        `${safeHistory}\nClient question: ${safeQuestion}`
      );

      return res.json({
        reply: reply || 'Please refer to the verified document above.',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Public quote agent failed';
      return res.status(500).json({ error: msg });
    }
  });

  // Public Quote Q&A Concierge (server-side snapshot lookup only + Strict Zero-Leak Allowlist + Volume Simulator)
  app.post('/api/ai/public-quote-qa', async (req, res) => {
    try {
      const {
        shareId = '',
        question = '',
        volumeMultiplier = 1,
        displayCurrency,
        history = [],
        liveVoiceMode = false,
      } = req.body as {
        shareId?: string;
        question?: string;
        volumeMultiplier?: number;
        displayCurrency?: string;
        history?: { role: string; text: string }[];
        liveVoiceMode?: boolean;
      };

      const safeShareId = String(shareId || '').trim();
      const safeQuestion = String(question || '').trim().slice(0, 600);
      if (!SHARE_ID_RE.test(safeShareId)) {
        return res.status(400).json({ error: 'A valid published shareId is required.' });
      }
      if (!safeQuestion) {
        return res.status(400).json({ error: 'Question is required.' });
      }

      const snapshot = await resolveServerSidePublicSnapshot(safeShareId);
      if (!snapshot) {
        return res.status(404).json({ error: 'Published quotation record was not found.' });
      }

      const sanitized = preparePublicSnapshotForAi(snapshot);
      const clampedMultiplier = Math.max(0.1, Math.min(1000, Number(volumeMultiplier) || 1));
      const safeCurrency =
        typeof displayCurrency === 'string' ? displayCurrency.trim().slice(0, 10) : '';
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h) => `${h?.role === 'assistant' ? 'Assistant' : 'Client'}: ${String(h?.text || '').slice(0, 400)}`)
            .join('\n')
        : '';

      const simulatorLine = sanitized.pricingHidden
        ? `CRITICAL PRICE PRIVACY RULE: ${HIDDEN_PRICE_SYSTEM_GUARD}`
        : `Active client simulator context: Volume Multiplier = ${clampedMultiplier}x, Preview Currency = ${safeCurrency || 'Quotation Default'}. If the client asks about scaled order volumes, compute exact multiplied quantities and subtotals accurately from the allowlisted visible items.`;

      const voiceLine = liveVoiceMode
        ? 'LIVE VOICE MODE IS ACTIVE: Keep your reply warm, natural, and concise (1-3 spoken sentences) with zero markdown formatting so it sounds smooth when spoken aloud.'
        : '';

      const systemInstruction = `You are the official verified client concierge on the Wings Quote Studio live QR portal.
${PUBLIC_AI_ISOLATION_GUARD}
LANGUAGE RULE: ALWAYS reply in the exact language the client writes or speaks in (fluent natural Sinhala / සිංහල, Singlish, Tamil, or English).
${voiceLine}
Answer accurately, politely, and concisely (2-4 crisp sentences) using ONLY the strictly allowlisted public document and public footer contact details below.
${simulatorLine}
Allowlisted Public Document & Footer Contact: ${JSON.stringify(sanitized.allowlistedContext)}`;

      const reply = await generateFastPublicReply(
        systemInstruction,
        `${safeHistory}\nClient question: ${safeQuestion}`
      );

      return res.json({
        reply: reply || 'Please refer to the verified document above.',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Public quote concierge failed';
      return res.status(500).json({ error: msg });
    }
  });

  // AI Catalog Spec Auto-Fill (/api/ai/catalog-enrich)
  app.post('/api/ai/catalog-enrich', requireAuth, async (req, res) => {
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
  app.post('/api/ai/crm-followup-email', requireAuth, async (req, res) => {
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
  app.post('/api/ai/quote-compose', requireAuth, async (req, res) => {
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
Available Catalog Items: ${JSON.stringify(stripHeavyMediaForPrompt((Array.isArray(items) ? items : []).slice(0, 50)))}
Available CRM Customers: ${JSON.stringify(stripHeavyMediaForPrompt((Array.isArray(customers) ? customers : []).slice(0, 30)))}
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
  app.post('/api/ai/rfq-extract', requireAuth, async (req, res) => {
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
${JSON.stringify(stripHeavyMediaForPrompt(quotation))}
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

  app.post('/api/ai/quote-margin-risk', requireAuth, handleDealAudit);
  app.post('/api/ai/deal-audit', requireAuth, handleDealAudit);

  // AI Photo / Screenshot / Sketch -> Instant Quotation Scanner (/api/ai/extract-quote-from-image)
  const ALLOWED_SCAN_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
  app.post('/api/ai/extract-quote-from-image', requireAuth, async (req, res) => {
    try {
      const { imageBase64 = '', mimeType = 'image/png', hintText = '' } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        hintText?: string;
      };
      const cleanMime = String(mimeType || 'image/png').toLowerCase().trim();
      if (!ALLOWED_SCAN_IMAGE_MIME.has(cleanMime)) {
        return res.status(400).json({ error: 'Only PNG, JPG, and WebP images are supported.' });
      }
      const rawBase64 = String(imageBase64 || '').includes(',')
        ? String(imageBase64).split(',')[1]
        : String(imageBase64 || '').trim();
      if (!rawBase64 || rawBase64.length < 40) {
        return res.status(400).json({ error: 'Please upload a valid image, bill, screenshot, or sketch.' });
      }
      if (rawBase64.length > 10_500_000) {
        return res.status(413).json({ error: 'Image is too large. Please upload an image under 8 MB.' });
      }

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              { inlineData: { mimeType: cleanMime, data: rawBase64 } },
              {
                text: `You are an industrial manufacturing & B2B quotation OCR specialist.
Carefully read this uploaded photo, handwritten item list, WhatsApp price-list screenshot, supplier bill, or rough sketch.
Extract all products/items into clean professional English JSON:
- customerName: buyer/company name if visible (otherwise empty string)
- notes: delivery notes, currency hints, validity, or special instructions if visible (otherwise empty string)
- items: array of extracted items, each with:
  - description: clear, professional English item title/description (never blank)
  - quantity: positive number (default 1 if unspecified)
  - unitPrice: numeric unit price in LKR (convert if clearly marked, or 0 if not shown)
  - sku: product code / SKU if visible (otherwise short generated code like IMG-01)
${hintText.trim() ? `Additional user context: ${hintText.trim().slice(0, 400)}` : ''}`,
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                customerName: { type: Type.STRING },
                notes: { type: Type.STRING },
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      description: { type: Type.STRING },
                      quantity: { type: Type.NUMBER },
                      unitPrice: { type: Type.NUMBER },
                      sku: { type: Type.STRING },
                    },
                    required: ['description', 'quantity', 'unitPrice'],
                  },
                },
              },
              required: ['items'],
            },
          },
        })
      );

      const parsed = parseModelJson<{
        customerName?: string;
        notes?: string;
        items?: Array<{ description?: string; quantity?: number; unitPrice?: number; sku?: string }>;
      }>(response.text, { items: [] });

      const cleanItems = (Array.isArray(parsed.items) ? parsed.items : [])
        .map((it, idx) => ({
          description: String(it?.description || '').trim().slice(0, 220),
          quantity:
            Number.isFinite(Number(it?.quantity)) && Number(it?.quantity) > 0
              ? Number(it?.quantity)
              : 1,
          unitPrice:
            Number.isFinite(Number(it?.unitPrice)) && Number(it?.unitPrice) >= 0
              ? Number(it?.unitPrice)
              : 0,
          sku: String(it?.sku || `SCAN-${String(idx + 1).padStart(2, '0')}`).trim().slice(0, 48),
        }))
        .filter((it) => it.description.length > 0);

      return res.json({
        customerName: typeof parsed.customerName === 'string' ? parsed.customerName.trim().slice(0, 160) : '',
        notes: typeof parsed.notes === 'string' ? parsed.notes.trim().slice(0, 600) : '',
        items: cleanItems,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Image quote extraction failed';
      return res.status(500).json({ error: msg });
    }
  });

  // Sinhala, Singlish & English Voice-to-Quote Converter (/api/ai/voice-to-quote)
  const ALLOWED_VOICE_MIME = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/ogg',
    'audio/wav',
    'audio/x-m4a',
  ]);
  app.post('/api/ai/voice-to-quote', requireAuth, async (req, res) => {
    try {
      const {
        transcript = '',
        audioBase64 = '',
        mimeType = 'audio/webm',
        language = 'en-US',
        items = [],
        customers = [],
      } = req.body as {
        transcript?: string;
        audioBase64?: string;
        mimeType?: string;
        language?: 'en-US' | 'si-LK' | 'singlish' | string;
        items?: { id: string; name: string; sku: string; unitPrice: number; unit: string }[];
        customers?: { id: string; businessName: string }[];
      };

      const cleanTranscript = String(transcript || '').trim();
      const rawAudio = String(audioBase64 || '').includes(',')
        ? String(audioBase64).split(',')[1]
        : String(audioBase64 || '').trim();

      if (!cleanTranscript && !rawAudio) {
        return res.status(400).json({ error: 'Spoken transcript or recorded audio is required.' });
      }

      const normalizedMime = String(mimeType || 'audio/webm').split(';')[0].toLowerCase().trim();
      if (rawAudio && !ALLOWED_VOICE_MIME.has(normalizedMime)) {
        return res.status(400).json({ error: 'Unsupported audio recording format.' });
      }

      const languageHint =
        language === 'si-LK'
          ? 'Sinhala (si-LK). Translate all spoken Sinhala numbers, product names, discounts, and client names into crisp, professional English.'
          : language === 'singlish'
            ? 'Singlish (mixed Sinhala written/spoken in English script + English business terms, e.g., "gloves 500 pairs danna, discount 10% denna"). Translate cleanly into professional English.'
            : 'English (en-US). Structure cleanly into professional English quotation fields.';

      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      if (rawAudio) {
        parts.push({ inlineData: { mimeType: normalizedMime, data: rawAudio } });
      }
      parts.push({
        text: `Convert this spoken industrial sales dictation into clean, professional ENGLISH quotation line items, customer selection, payment terms, and delivery notes.
Spoken Language Mode: ${languageHint}
${cleanTranscript ? `Spoken Transcript: "${cleanTranscript.slice(0, 4000)}"` : 'Listen carefully to the attached voice recording, transcribe it internally, and translate/structure everything into professional English.'}
Available Catalog Items: ${JSON.stringify(stripHeavyMediaForPrompt((Array.isArray(items) ? items : []).slice(0, 50)))}
Available CRM Customers: ${JSON.stringify(stripHeavyMediaForPrompt((Array.isArray(customers) ? customers : []).slice(0, 30)))}
Rules:
1. Always output product names, units, paymentTerms, and notes in polished professional English (even if spoken in Sinhala or Singlish).
2. Auto-match existing customerId / catalogItemId whenever a client or product name sounds similar to the CRM or Catalog list.
3. Extract exact quantities, unit prices in LKR (unitPriceLkr), and discount percentages (discountPercent, 0-100).
4. Include a clean English transcriptSummary of what was understood.`,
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
                transcriptSummary: { type: Type.STRING },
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

      return res.json(parseModelJson(response.text, { lineItems: [] }));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Voice-to-Quote conversion failed';
      return res.status(500).json({ error: msg });
    }
  });

  // AI Deal & Win-Rate Strategist (/api/ai/deal-strategist) — accepts strictly anonymized aggregate metrics
  app.post('/api/ai/deal-strategist', requireAuth, async (req, res) => {
    try {
      const { metrics } = req.body as { metrics?: Record<string, unknown> };
      if (!isPlainObject(metrics)) {
        return res.status(400).json({ error: 'Aggregate sales metrics payload is required.' });
      }

      const response = await runWithKeyRotation((ai) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `You are an enterprise B2B pricing & sales win-rate strategist for an industrial manufacturing & distribution business (base currency LKR).
Analyze these strictly anonymized aggregate quotation metrics (no PII is included):
${JSON.stringify(metrics)}

Produce:
- headlineSummary: 2-sentence executive summary of current win-rate health and pipeline velocity.
- winRateAssessment: concise label ("Strong", "Healthy", "Needs Focus", or "Early Pipeline").
- recommendations: array of 3 to 5 concise, high-impact, actionable pricing, packaging, follow-up, or discount recommendations tailored directly to these numbers. Each recommendation must include:
  - title: crisp 4-8 word heading
  - impact: "High" | "Medium" | "Quick Win"
  - rationale: 1-2 concrete sentences referencing the metrics
  - actionStep: 1 direct next action the sales team can take today in Wings Quote Studio`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headlineSummary: { type: Type.STRING },
                winRateAssessment: { type: Type.STRING },
                recommendations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      impact: { type: Type.STRING },
                      rationale: { type: Type.STRING },
                      actionStep: { type: Type.STRING },
                    },
                    required: ['title', 'impact', 'rationale', 'actionStep'],
                  },
                },
              },
              required: ['headlineSummary', 'winRateAssessment', 'recommendations'],
            },
          },
        })
      );

      const parsed = parseModelJson<{
        headlineSummary?: string;
        winRateAssessment?: string;
        recommendations?: Array<{
          title?: string;
          impact?: string;
          rationale?: string;
          actionStep?: string;
        }>;
      }>(response.text, {
        headlineSummary: '',
        winRateAssessment: 'Healthy',
        recommendations: [],
      });

      if (!parsed.headlineSummary || !Array.isArray(parsed.recommendations) || parsed.recommendations.length === 0) {
        return res.status(503).json({
          error: 'AI Deal Strategist returned an incomplete response. Please try again.',
        });
      }

      return res.json({
        headlineSummary: parsed.headlineSummary,
        winRateAssessment: parsed.winRateAssessment || 'Healthy',
        recommendations: parsed.recommendations.slice(0, 5),
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Unable to generate AI sales insights right now.';
      return res.status(503).json({ error: msg });
    }
  });

  // Voice Memo AI Audio Transcription for Line Items & Customer Requests (/api/ai/transcribe-voice-memo)
  app.post('/api/ai/transcribe-voice-memo', requireAuth, async (req, res) => {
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

  // Shared TTS synthesizer via gemini-3.8-flash-tts on v1beta with automatic Sinhala (si-LK) detection & calm pace
  const synthesizeSpeechWithGemini = async (params: {
    text: string;
    language?: string;
    voiceName?: string;
    maxChars: number;
  }): Promise<{ audioDataUrl: string; languageCode: 'si-LK' | 'en-US' }> => {
    const cfg = resolveTtsSpeechConfig(
      params.text,
      params.language,
      params.voiceName || 'Kore',
      params.maxChars
    );
    if (!cfg.cleanText) {
      throw new Error('Text is required for TTS.');
    }

    const base64Audio = await runWithAudioKeyRotation(async (audioAi) => {
      try {
        const interaction = await audioAi.interactions.create({
          model: 'gemini-3.8-flash-tts',
          input: [
            {
              type: 'text',
              text: cfg.cleanText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: cfg.style,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [
              {
                language: cfg.languageCode,
                voice: cfg.voiceName,
              },
            ],
          },
          store: false,
        });
        if (interaction.output_audio?.data) {
          return interaction.output_audio.data;
        }
      } catch {
        // Fall through to v1beta generateContent with explicit languageCode
      }

      const response = await audioAi.models.generateContent({
        model: 'gemini-3.8-flash-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cfg.cleanText,
                speechMetadata: {
                  style: cfg.style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            languageCode: cfg.languageCode,
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: cfg.voiceName },
            },
          },
        },
      });
      return response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || '';
    });

    if (!base64Audio) {
      throw new Error('No audio generated.');
    }
    return {
      audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
      languageCode: cfg.languageCode,
    };
  };

  // Text-to-Speech via gemini-3.8-flash-tts (Workspace authenticated, up to 1200 chars)
  app.post('/api/ai/tts', requireAuth, async (req, res) => {
    try {
      const {
        text,
        voiceName,
        language = 'auto',
      } = req.body as {
        text?: string;
        voiceName?: string;
        language?: string;
      };
      if (typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Text is required for TTS.' });
      }
      const safeVoice = sanitizeVoiceName(voiceName, DEFAULT_AI_VOICE);
      const synthesized = await synthesizeSpeechWithGemini({
        text,
        language,
        voiceName: safeVoice,
        maxChars: 1200,
      });
      return res.json(synthesized);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'TTS generation failed';
      return res.status(500).json({ error: msg });
    }
  });

  // Public rate-limited Text-to-Speech for Public QR Portal (max 500 chars, zero internal data, si-LK auto-detection)
  const publicTtsLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 18,
    label: 'public voice playback',
  });

  app.post('/api/ai/public-tts', publicTtsLimiter, async (req, res) => {
    try {
      const {
        text,
        language = 'auto',
        voiceName = 'Kore',
      } = req.body as {
        text?: string;
        language?: string;
        voiceName?: string;
      };
      if (typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Text is required for public TTS.' });
      }
      const trimmed = text.trim();
      if (trimmed.length > 500) {
        return res.status(400).json({ error: 'Public TTS text exceeds the 500-character limit.' });
      }
      const synthesized = await synthesizeSpeechWithGemini({
        text: trimmed,
        language,
        voiceName,
        maxChars: 500,
      });
      return res.json(synthesized);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Public TTS generation failed';
      return res.status(500).json({ error: msg });
    }
  });

  // Audio Transcription via gemini-3.5-transcribe (verbatim Sinhala / Singlish / English, v1beta)
  app.post('/api/ai/transcribe', requireAuth, async (req, res) => {
    try {
      const {
        audioBase64,
        mimeType = 'audio/webm',
        language = 'auto',
      } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        language?: string;
      };
      if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
        return res.status(400).json({ error: 'Audio data is required.' });
      }
      const raw = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
      const safeMime =
        typeof mimeType === 'string' && mimeType.startsWith('audio/')
          ? mimeType.split(';')[0].trim()
          : 'audio/webm';
      const promptText = buildVerbatimTranscriptionPrompt(language);

      const transcript = await runWithAudioKeyRotation(async (audioAi) => {
        try {
          const interaction = await audioAi.interactions.create({
            model: 'gemini-3.5-transcribe',
            input: [
              {
                type: 'audio',
                data: raw,
                mime_type: safeMime,
              },
              {
                type: 'text',
                text: promptText,
              },
            ],
            store: false,
          });
          if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
            return interaction.output_text.trim();
          }
        } catch {
          // Fall through to v1beta generateContent
        }

        const response = await audioAi.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              { inlineData: { mimeType: safeMime, data: raw } },
              { text: promptText },
            ],
          },
        });
        return (response.text ?? '').trim();
      });

      return res.json({ text: transcript });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Audio transcription failed';
      return res.status(500).json({ error: msg });
    }
  });

  // =========================================================================
  // Gemini 4 Live API Server-Bridged Session Ticket Endpoints (gemini-4-live, v1beta)
  // Server validates auth/Zero-Leak allowlist and issues a single-use short-lived
  // ticket for the same-origin /api/live WebSocket bridge. GEMINI_API_KEY is
  // NEVER exposed to the browser.
  // =========================================================================
  const publicLiveTokenLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 12,
    label: 'public live voice',
  });

  const issueLiveBridgeResponse = (params: {
    mode: 'workspace' | 'public';
    customApiKey?: string;
    systemInstruction: string;
    voiceName?: string;
    language?: string;
  }) => {
    const { mode, customApiKey, systemInstruction, voiceName = 'Zephyr', language = 'auto' } = params;
    if (!customApiKey && getApiKeyPool().length === 0) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }
    const liveTicket = issueLiveVoiceTicket({
      mode,
      customApiKey,
      systemInstruction,
      voiceName,
      language,
    });
    return {
      liveTicket,
      ephemeralToken: liveTicket,
      wsPath: '/api/live',
      model: 'gemini-4-live' as const,
      apiVersion: 'v1beta' as const,
    };
  };

  // Signed-In Workspace Gemini 4 Live session ticket
  app.post('/api/ai/live-token', requireAuth, async (req, res) => {
    try {
      const {
        language = 'auto',
        voiceName,
        recentContextSummary = '',
        activeTab = 'builder',
        activeDocumentContext = null,
        userPointingAt = null,
        savedQuotations = [],
        customers = [],
        items = [],
        presets = [],
        liveScreenSnapshot = '',
      } = req.body as {
        language?: string;
        voiceName?: string;
        recentContextSummary?: string;
        activeTab?: string;
        activeDocumentContext?: Record<string, unknown> | null;
        userPointingAt?: Record<string, unknown> | null;
        savedQuotations?: Array<{ id?: string; quoteNumber?: string; documentMode?: string; customerName?: string; total?: number }>;
        customers?: Array<{ id?: string; businessName?: string; contactPerson?: string; email?: string; phone?: string; address?: string }>;
        items?: Array<{ id?: string; name?: string; sku?: string; category?: string; unitPrice?: number; unit?: string }>;
        presets?: Array<{ id?: string; name?: string; category?: string }>;
        liveScreenSnapshot?: string;
      };

      const safeVoiceName = sanitizeVoiceName(voiceName, DEFAULT_AI_VOICE);
      const safeRecentContext =
        typeof recentContextSummary === 'string' && recentContextSummary.trim()
          ? recentContextSummary.trim().slice(0, 1200)
          : '';

      let customGeminiKey: string | undefined;
      try {
        const customHeaders = parseCustomAiHeaders(req.headers);
        if (customHeaders?.provider === 'gemini' && customHeaders.apiKey) {
          customGeminiKey = customHeaders.apiKey;
        }
      } catch {
        // Ignore non-Gemini or malformed BYOK headers and fall back to server key pool
      }

      const safeCustomers = stripHeavyMediaForPrompt(
        Array.isArray(customers)
          ? customers.slice(0, 25).map((c) => ({
              id: String(c?.id || '').slice(0, 60),
              businessName: String(c?.businessName || '').slice(0, 80),
              contactPerson: String(c?.contactPerson || '').slice(0, 60),
              email: String(c?.email || '').slice(0, 80),
              phone: String(c?.phone || '').slice(0, 40),
              address: String(c?.address || '').slice(0, 120),
            }))
          : []
      );
      const safeItems = stripHeavyMediaForPrompt(
        Array.isArray(items)
          ? items.slice(0, 30).map((i) => ({
              id: String(i?.id || '').slice(0, 60),
              name: String(i?.name || '').slice(0, 80),
              sku: String(i?.sku || '').slice(0, 40),
              category: String(i?.category || '').slice(0, 40),
              unitPrice: Number(i?.unitPrice) || 0,
              unit: String(i?.unit || '').slice(0, 20),
            }))
          : []
      );
      const safePresets = stripHeavyMediaForPrompt(
        Array.isArray(presets)
          ? presets.slice(0, 15).map((p) => ({
              id: String(p?.id || '').slice(0, 60),
              name: String(p?.name || '').slice(0, 60),
              category: String(p?.category || '').slice(0, 40),
            }))
          : []
      );
      const safeSavedQuotes = stripHeavyMediaForPrompt(
        Array.isArray(savedQuotations)
          ? savedQuotations.slice(0, 15).map((q) => ({
              id: String(q?.id || '').slice(0, 60),
              quoteNumber: String(q?.quoteNumber || '').slice(0, 40),
              documentMode: String(q?.documentMode || 'quotation').slice(0, 20),
              customerName: String(q?.customerName || '').slice(0, 80),
              total: Number(q?.total) || 0,
            }))
          : []
      );
      const safeDocCtx = stripHeavyMediaForPrompt(activeDocumentContext);
      const safePointer = stripHeavyMediaForPrompt(userPointingAt);
      const safeScreenSnapshot =
        typeof liveScreenSnapshot === 'string' && liveScreenSnapshot.trim()
          ? liveScreenSnapshot.trim().slice(0, 10000)
          : '';

      const langGuide =
        language === 'si-LK'
          ? 'Speak clean, fluent, natural Sri Lankan Sinhala (සිංහල) with crisp pronunciation and ZERO garbled English-phonetic drift unless the user speaks English.'
          : language === 'en-US'
            ? 'Speak clearly in concise executive English unless the user speaks Sinhala or Tamil.'
            : 'Automatically match the exact language the user speaks in — speak clean, fluent, natural Sri Lankan Sinhala (සිංහල) with ZERO garbled English-phonetic drift whenever spoken to in Sinhala, or crisp English/Singlish/Tamil to match the user.';

      const voiceDisplayLabel = getAiVoiceOption(safeVoiceName).label;
      const systemInstruction = `You are Wings AI Live (currently speaking with voice "${voiceDisplayLabel}"), the real-time full-app voice operations agent for the Wings Enterprises Quotation, Invoice, Official Note, CRM, Catalog & A4 Preset Suite.
${langGuide}

LIVE VIRTUAL CURSOR, SCREEN CONTROL, VOICE SWITCHING & WEB SEARCH TOOLS (NON_BLOCKING):
1. "control_ui": Universal Screen-Aware UI Controller! Reads LIVE SCREEN SNAPSHOT controls ([e1], [e2], ...) and executes exact steps: click, type (updates React inputs), select (native or custom dropdowns), scroll, press_key, or inspect_screen to observe what is currently on screen. Always returns verified ok/error per step plus an updatedScreen snapshot so you can complete large multi-step tasks across tabs and modals!
2. "execute_workspace_actions": Genuinely moves the Virtual Cursor across the entire app for high-level ERP workflows (switching workspaces, toggling Drag & Position mode, reordering A4 sections, smooth continuous scrolling, creating/updating CRM clients with Physical Address in crmClientData.address, creating/updating Catalog items, applying Official Note drafts, adding/removing items, toggling prices, commercial terms, saving documents, publishing Live QR Links, opening/deleting saved documents, and Email/WhatsApp sharing). Combine this with "control_ui" whenever a big task spans multiple screens!
3. "search_web": Runs a live Google & YouTube web search for current news, exchange info, supplier/product lookup, or YouTube tutorials and shows clickable links in the chat.
4. "set_ai_voice": Immediately switches your live speaking voice whenever the user asks in Sinhala, Singlish, or English (e.g., "ඔයාගේ කටහඬ පිරිමි කෙනෙක්ට වෙනස් කරන්න", "Switch to a male voice", "Change to female voice", "Use Orion", "Use Fenrir"). Male voices: Charon (default male), Orion, Fenrir. Female voices: Zephyr (default female), Kore, Aoede. ALWAYS invoke "set_ai_voice" when asked to change voice!
- STRICT HONESTY RULE: NEVER claim an action succeeded unless "control_ui" or "execute_workspace_actions" actually ran and returned ok: true with verified DOM/state changes! If an element is not on screen or failed, honestly say what you see and inspect or navigate first.
- DESTRUCTIVE / EXTERNAL ACTION CONFIRMATION: NEVER click destructive buttons (Delete, Remove, Revoke, Reset) or Send Email without explicit spoken confirmation from the user first.
- DOCUMENT LANGUAGE RULE: Even when conversing in Sinhala, ALWAYS write Official Note subjects, salutations, bodies, sign-offs, and Quotation/Invoice text in polished formal business ENGLISH unless the user explicitly asks for Sinhala text on the document itself.
- PATIENT HELPFUL GUIDANCE: Listen carefully to Sinhala, Singlish, or English requests together with LIVE SCREEN SNAPSHOT (e.g., "මෙතන තියෙන address එක දාන්න", "මේක save කරන්න"). If the user sounds unsure or asks what to put, pause warmly, explain in simple Sinhala or English with 1 concrete Wings Enterprises example, and wait patiently.

5 STEP-BY-STEP WORKFLOWS (never wipe already-selected fields):
1. Official Note ("note"): Switch mode -> Recipient/Client -> Salutation (default "Dear Sir,") -> Subject & Formal English Body -> Optional Catalog Items (and optional price toggle) -> Sign-off & Save/Export/QR.
2. Quotation ("quotation"): Switch mode -> Client -> Catalog Items & Quantities -> Commercial Terms (Validity, VAT/Tax %, Discount %, Payment Terms, Preset) -> Save/Export/QR/Share.
3. Invoice ("invoice"): Switch mode -> Client -> Line Items & Quantities -> Tax (VAT off by default), Payment Terms & Bank Details -> Save/Export/QR/Share.
4. Add CRM Client: Business Name -> Contact Person -> Phone & Email -> Physical Address (strictly crmClientData.address!) -> Tax ID -> emit create_crm_client.
5. Add Catalog Item: Product Name -> SKU -> Category -> Unit -> Unit Price (LKR) -> emit create_catalog_item.

VOICE PACE & TURN-TAKING: Always speak at a calm, relaxed, unhurried pace. Wait patiently until the user finishes their full thought before responding. Keep spoken replies warm and concise (1-3 spoken sentences) with zero markdown spoken aloud.

Active Workspace Tab: ${String(activeTab || 'builder').slice(0, 40)}
User Currently Pointing At: ${JSON.stringify(safePointer)}
Active Document State: ${JSON.stringify(safeDocCtx)}
Saved Documents (recent): ${JSON.stringify(safeSavedQuotes)}
Available CRM Clients: ${JSON.stringify(safeCustomers)}
Available Catalog Items: ${JSON.stringify(safeItems)}
Available A4 Presets: ${JSON.stringify(safePresets)}
${safeRecentContext ? `\nRecent Conversation Continuity (resumed seamlessly):\n${safeRecentContext}` : ''}
${safeScreenSnapshot ? `\n${safeScreenSnapshot}` : ''}`;

      const issued = issueLiveBridgeResponse({
        mode: 'workspace',
        customApiKey: customGeminiKey,
        systemInstruction,
        voiceName: safeVoiceName,
        language,
      });

      return res.json(issued);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to create Live voice session token.';
      return res.status(502).json({ error: msg });
    }
  });

  // Public QR Portal Gemini 4 Live session ticket (rate-limited + Strict Zero-Leak Allowlist locked server-side)
  app.post('/api/ai/public-live-token', publicLiveTokenLimiter, async (req, res) => {
    try {
      const {
        shareId = '',
        language = 'auto',
        volumeMultiplier = 1,
        displayCurrency,
      } = req.body as {
        shareId?: string;
        language?: string;
        volumeMultiplier?: number;
        displayCurrency?: string;
      };

      const safeShareId = String(shareId || '').trim();
      if (!SHARE_ID_RE.test(safeShareId)) {
        return res.status(400).json({ error: 'A valid published shareId is required.' });
      }

      const snapshot = await resolveServerSidePublicSnapshot(safeShareId);
      if (!snapshot) {
        return res.status(404).json({ error: 'Published quotation record was not found.' });
      }

      const sanitized = preparePublicSnapshotForAi(snapshot);
      const clampedMultiplier = Math.max(0.1, Math.min(1000, Number(volumeMultiplier) || 1));
      const safeCurrency =
        typeof displayCurrency === 'string' ? displayCurrency.trim().slice(0, 10) : '';

      const langGuide =
        language === 'si-LK'
          ? 'Speak fluent, polite, natural Sri Lankan Sinhala (සිංහල) with clear pronunciation unless the visitor speaks English.'
          : language === 'en-US'
            ? 'Speak clearly in polite executive English unless the visitor speaks Sinhala or Tamil.'
            : 'ALWAYS reply in the exact language the client speaks in — fluent natural Sri Lankan Sinhala (සිංහල) when spoken to in Sinhala, or clear Singlish, Tamil, or English.';

      const simulatorLine = sanitized.pricingHidden
        ? `CRITICAL PRICE PRIVACY RULE: ${HIDDEN_PRICE_SYSTEM_GUARD}`
        : `Active client simulator context: Volume Multiplier = ${clampedMultiplier}x, Preview Currency = ${safeCurrency || 'Quotation Default'}. If asked about scaled order volumes, compute exact multiplied totals from the allowlisted visible items.`;

      const systemInstruction = `You are the official verified live voice concierge on the Wings Quote Studio Public QR Portal.
${PUBLIC_AI_ISOLATION_GUARD}
${langGuide}
VOICE PACE & TURN-TAKING: Always speak at a calm, relaxed, unhurried pace (never rush). Wait patiently until the visitor finishes speaking their entire question before answering.
Keep your spoken replies warm, polite, and concise (1-3 crisp sentences) with zero markdown formatting.
Answer using ONLY the strictly allowlisted public document and public footer contact details below.
${simulatorLine}
Allowlisted Public Document & Footer Contact: ${JSON.stringify(sanitized.allowlistedContext)}`;

      const issued = issueLiveBridgeResponse({
        mode: 'public',
        systemInstruction,
        voiceName: 'Kore',
        language,
      });

      return res.json(issued);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to create public Live voice token.';
      return res.status(502).json({ error: msg });
    }
  });

  // Catch-all JSON 404 for unmatched /api/* routes (prevents SPA HTML fallback on removed endpoints)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
