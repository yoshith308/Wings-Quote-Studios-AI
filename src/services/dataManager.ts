import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
  Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  subscribeAuth,
  extractFriendlyErrorMessage,
} from './firebase';
import { isFirestoreOfflineError } from '../utils/firestoreErrors';
import type {
  AuditLogRetentionPolicy,
  BrandAsset,
  CatalogItem,
  ClientApprovalRecord,
  ConflictStrategy,
  Customer,
  EmailTemplate,
  OfflineMutation,
  PublicQuoteSnapshot,
  PublicViewTelemetry,
  QrVerificationConfig,
  Quotation,
  QuotationRevision,
  TemplatePreset,
  UserProfile,
  WorkspaceAuditActionType,
  WorkspaceAuditLogEntry,
} from '../types';
import {
  buildDefaultAuditLogRetentionPolicy,
  clampRetentionDays,
  formatRetentionWindowLabel,
  normalizeAuditLogRetentionPolicy,
} from '../utils/auditLogRetention';
import {
  buildDefaultEmailTemplates,
  buildDefaultPresets,
  DEFAULT_PDF_BRANDING,
  DEFAULT_QR_VERIFICATION,
  OFFICIAL_WINGS_BOTTOM_BORDER_PATH,
} from '../utils/defaultPresets';
import {
  normalizePublicQuoteSnapshot,
  normalizeQrVerificationConfig,
  normalizeViewTelemetry,
} from '../utils/publicQuoteNormalizer';
import { sanitizeClientApprovalRecord } from '../utils/quoteWorkflows';
import {
  applyVerificationConfigToSnapshotMap,
  collectPropagatableShareIds,
} from '../utils/qrPortalSync';
import { normalizeGlobalDocumentDefaults } from '../utils/documentSettings';
import {
  isValidVerificationChannel,
  resolveApprovalGateStep,
  type AccessRequestRecord,
  type ApprovalRole,
  type ApprovedUserRecord,
  type BlockedUserRecord,
  type RequestSecurityDetails,
  type VerificationChannel,
} from '../utils/accessApproval';
import { authFetch } from '../utils/safeFetchJson';

const LOCAL_PREFIX = 'wings_erp_cache_v1_';
const PUBLIC_LOCAL_KEY = 'wings_public_quotes_v1';
const OFFLINE_QUEUE_PREFIX = 'wings_offline_queue_v1_';
const PUBLIC_OWNER_TOKENS_KEY = 'wings_public_quote_owner_tokens_v1';

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

/**
 * Recursively removes `undefined` properties so Firestore SDK and rules
 * never encounter invalid undefined values inside nested maps or arrays.
 */
export function stripUndefined<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((entry) => entry !== undefined)
      .map((entry) => stripUndefined(entry)) as unknown as T;
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Ensures public quotation snapshots stay well below Firestore's 1 MiB document limit (~820 KB cap)
 * while keeping line item data, branding paths, and signature intact.
 */
function trimPublicSnapshotForFirestore(snapshot: PublicQuoteSnapshot): PublicQuoteSnapshot {
  const clean = stripUndefined(JSON.parse(JSON.stringify(snapshot)) as PublicQuoteSnapshot);
  const measureBytes = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj)).length;

  if (measureBytes(clean) <= 820_000) return clean;

  // Step 1: Trim large inline product thumbnail data URLs first
  if (Array.isArray(clean.quoteData?.payload?.lineItems)) {
    clean.quoteData.payload.lineItems = clean.quoteData.payload.lineItems.map((li) => ({
      ...li,
      imageDataUrl: li.imageDataUrl && li.imageDataUrl.length > 40_000 ? '' : li.imageDataUrl,
    }));
  }
  if (measureBytes(clean) <= 820_000) return clean;

  // Step 2: Trim huge inline letterhead / watermark data URLs if still over 820 KB
  if (clean.presetData?.config) {
    if (clean.presetData.config.letterheadImageUrl?.length > 150_000) {
      clean.presetData.config.letterheadImageUrl = '';
    }
    if (clean.presetData.config.watermarkImageUrl?.length > 150_000) {
      clean.presetData.config.watermarkImageUrl = '';
    }
  }
  return clean;
}

export function loadOfflineMutations(scopeId: string): OfflineMutation[] {
  try {
    const raw = localStorage.getItem(`${OFFLINE_QUEUE_PREFIX}${scopeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineMutation[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineMutation(scopeId: string, mutation: Omit<OfflineMutation, 'id' | 'queuedAt'>): OfflineMutation[] {
  const existing = loadOfflineMutations(scopeId);
  const filtered = existing.filter(
    (m) => !(m.collection === mutation.collection && m.recordId === mutation.recordId)
  );
  const next: OfflineMutation[] = [
    ...filtered,
    {
      ...mutation,
      id: `mut_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      queuedAt: new Date().toISOString(),
    },
  ];
  try {
    localStorage.setItem(`${OFFLINE_QUEUE_PREFIX}${scopeId}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearOfflineMutations(scopeId: string): void {
  try {
    localStorage.removeItem(`${OFFLINE_QUEUE_PREFIX}${scopeId}`);
  } catch {
    // Ignore
  }
}

export function clearPrivateLocalCaches(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (
        k &&
        (k.startsWith(LOCAL_PREFIX) ||
          k.startsWith(OFFLINE_QUEUE_PREFIX) ||
          k === PUBLIC_OWNER_TOKENS_KEY ||
          k === PUBLIC_LOCAL_KEY)
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}

export function buildDefaultUserProfile(
  uid: string,
  email: string,
  displayName: string,
  photoUrl: string
): UserProfile {
  const now = new Date().toISOString();
  return {
    uid,
    displayName: displayName || 'Wings Account',
    email: email || '',
    photoUrl: photoUrl || '',
    companyName: DEFAULT_PDF_BRANDING.companyName,
    companyAddress: DEFAULT_PDF_BRANDING.companyAddress,
    companyPhone: DEFAULT_PDF_BRANDING.companyPhone,
    companyEmail: email || DEFAULT_PDF_BRANDING.companyEmail,
    taxNumber: DEFAULT_PDF_BRANDING.taxNumber,
    defaultCurrency: 'LKR',
    pdfBranding: { ...DEFAULT_PDF_BRANDING, companyEmail: email || DEFAULT_PDF_BRANDING.companyEmail },
    qrVerificationConfig: { ...DEFAULT_QR_VERIFICATION },
    documentDefaults: normalizeGlobalDocumentDefaults(),
    conflictStrategy: 'smart-merge',
    onboardingCompleted: true,
    createdAt: now,
    updatedAt: now,
  };
}

// Local-workspace persistence helpers (used strictly in offline/demo guest mode)
export function loadLocalWorkspace(scopeId: string) {
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFIX}${scopeId}`);
    if (!raw) return null;
    return JSON.parse(raw) as {
      profile: UserProfile;
      items: CatalogItem[];
      customers: Customer[];
      presets: TemplatePreset[];
      assets: BrandAsset[];
      quotations: Quotation[];
      emailTemplates?: EmailTemplate[];
    };
  } catch {
    return null;
  }
}

export function saveLocalWorkspace(
  scopeId: string,
  state: {
    profile: UserProfile;
    items: CatalogItem[];
    customers: Customer[];
    presets: TemplatePreset[];
    assets: BrandAsset[];
    quotations: Quotation[];
    emailTemplates?: EmailTemplate[];
  }
) {
  try {
    localStorage.setItem(`${LOCAL_PREFIX}${scopeId}`, JSON.stringify(state));
  } catch {
    // Ignore local storage quota errors
  }
}

// Ensure user profile & default editable template presets exist on first sign-in (with ZERO items, CRM, or quotes!)
export async function ensureUserWorkspaceInFirestore(
  uid: string,
  email: string,
  displayName: string,
  photoUrl: string
): Promise<UserProfile> {
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const profile = buildDefaultUserProfile(uid, email, displayName, photoUrl);
      await setDoc(userRef, {
        uid,
        displayName: profile.displayName.slice(0, 120),
        email: profile.email.slice(0, 200),
        photoUrl: profile.photoUrl.slice(0, 200000),
        companyName: profile.companyName.slice(0, 160),
        companyAddress: profile.companyAddress.slice(0, 400),
        companyPhone: profile.companyPhone.slice(0, 60),
        companyEmail: profile.companyEmail.slice(0, 200),
        taxNumber: profile.taxNumber.slice(0, 80),
        defaultCurrency: profile.defaultCurrency,
        pdfBranding: stripUndefined(profile.pdfBranding),
        qrVerificationConfig: stripUndefined(profile.qrVerificationConfig),
        documentDefaults: stripUndefined(normalizeGlobalDocumentDefaults(profile.documentDefaults)),
        conflictStrategy: profile.conflictStrategy || 'smart-merge',
        onboardingCompleted: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Seed ONLY editable template presets & email templates (keep items, CRM, and quotations completely empty for clean start!)
      const defaultPresets = buildDefaultPresets(uid);
      await Promise.all(
        defaultPresets.map(async (preset) => {
          const presetRef = doc(db, 'users', uid, 'presets', preset.id);
          const existingPreset = await getDoc(presetRef);
          if (!existingPreset.exists()) {
            await setDoc(presetRef, {
              id: preset.id,
              ownerId: uid,
              name: preset.name.slice(0, 120),
              category: preset.category.slice(0, 60),
              tags: preset.tags.slice(0, 12),
              isOfficial: Boolean(preset.isOfficial),
              accentColor: preset.accentColor.slice(0, 32),
              secondaryColor: preset.secondaryColor.slice(0, 32),
              layoutStyle: preset.layoutStyle,
              config: stripUndefined(preset.config),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        })
      );
      const defaultEmailTpls = buildDefaultEmailTemplates(uid);
      await Promise.all(
        defaultEmailTpls.map(async (tpl) => {
          const tplRef = doc(db, 'users', uid, 'emailTemplates', tpl.id);
          const existingTpl = await getDoc(tplRef);
          if (!existingTpl.exists()) {
            await setDoc(tplRef, {
              id: tpl.id,
              ownerId: uid,
              name: tpl.name.slice(0, 120),
              subject: tpl.subject.slice(0, 240),
              body: tpl.body.slice(0, 4000),
              includeQuoteNumber: Boolean(tpl.includeQuoteNumber),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        })
      );
      return profile;
    }

    const d = snap.data();
    // Make sure user has presets if collection was empty
    const presetsQuery = query(
      collection(db, 'users', uid, 'presets'),
      where('ownerId', '==', uid)
    );
    const presetsSnap = await getDocs(presetsQuery);
    if (presetsSnap.empty) {
      const defaultPresets = buildDefaultPresets(uid);
      await Promise.all(
        defaultPresets.map(async (preset) => {
          const presetRef = doc(db, 'users', uid, 'presets', preset.id);
          const existingPreset = await getDoc(presetRef);
          if (!existingPreset.exists()) {
            await setDoc(presetRef, {
              id: preset.id,
              ownerId: uid,
              name: preset.name.slice(0, 120),
              category: preset.category.slice(0, 60),
              tags: preset.tags.slice(0, 12),
              isOfficial: Boolean(preset.isOfficial),
              accentColor: preset.accentColor.slice(0, 32),
              secondaryColor: preset.secondaryColor.slice(0, 32),
              layoutStyle: preset.layoutStyle,
              config: stripUndefined(preset.config),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        })
      );
    }

    // Seed default email templates if collection is empty
    const emailTplQuery = query(
      collection(db, 'users', uid, 'emailTemplates'),
      where('ownerId', '==', uid)
    );
    const emailTplSnap = await getDocs(emailTplQuery);
    if (emailTplSnap.empty) {
      const defaultEmailTpls = buildDefaultEmailTemplates(uid);
      await Promise.all(
        defaultEmailTpls.map(async (tpl) => {
          const tplRef = doc(db, 'users', uid, 'emailTemplates', tpl.id);
          const existingTpl = await getDoc(tplRef);
          if (!existingTpl.exists()) {
            await setDoc(tplRef, {
              id: tpl.id,
              ownerId: uid,
              name: tpl.name.slice(0, 120),
              subject: tpl.subject.slice(0, 240),
              body: tpl.body.slice(0, 4000),
              includeQuoteNumber: Boolean(tpl.includeQuoteNumber),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        })
      );
    }

    return {
      uid,
      displayName: String(d.displayName || displayName || 'Wings Account'),
      email: String(d.email || email || ''),
      photoUrl: String(d.photoUrl || photoUrl || ''),
      companyName: String(d.companyName || DEFAULT_PDF_BRANDING.companyName),
      companyAddress: String(d.companyAddress || DEFAULT_PDF_BRANDING.companyAddress),
      companyPhone: String(d.companyPhone || DEFAULT_PDF_BRANDING.companyPhone),
      companyEmail: String(d.companyEmail || email || DEFAULT_PDF_BRANDING.companyEmail),
      taxNumber: String(d.taxNumber || DEFAULT_PDF_BRANDING.taxNumber),
      defaultCurrency: (d.defaultCurrency || 'LKR') as UserProfile['defaultCurrency'],
      pdfBranding: { ...DEFAULT_PDF_BRANDING, ...(d.pdfBranding || {}) },
      qrVerificationConfig: { ...DEFAULT_QR_VERIFICATION, ...(d.qrVerificationConfig || {}) },
      documentDefaults: normalizeGlobalDocumentDefaults(d.documentDefaults),
      conflictStrategy: (d.conflictStrategy || 'smart-merge') as ConflictStrategy,
      onboardingCompleted: Boolean(d.onboardingCompleted ?? true),
      createdAt: timestampToIso(d.createdAt),
      updatedAt: timestampToIso(d.updatedAt),
    };
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      const localSaved = loadLocalWorkspace(uid);
      if (localSaved?.profile) {
        return localSaved.profile;
      }
      return buildDefaultUserProfile(uid, email, displayName, photoUrl);
    }
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

function parseSecurityDetails(raw: unknown): RequestSecurityDetails | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const ipAddress = typeof obj.ipAddress === 'string' ? obj.ipAddress.slice(0, 64) : '';
  const browser = typeof obj.browser === 'string' ? obj.browser.slice(0, 80) : '';
  const os = typeof obj.os === 'string' ? obj.os.slice(0, 80) : '';
  const device = typeof obj.device === 'string' ? obj.device.slice(0, 100) : '';
  const location = typeof obj.location === 'string' ? obj.location.slice(0, 180) : '';
  const timezone = typeof obj.timezone === 'string' ? obj.timezone.slice(0, 64) : '';
  const userAgent = typeof obj.userAgent === 'string' ? obj.userAgent.slice(0, 320) : '';
  const verifiedAt = typeof obj.verifiedAt === 'string' ? obj.verifiedAt.slice(0, 64) : '';
  if (!ipAddress && !browser && !device && !location && !verifiedAt) return undefined;
  return {
    ipAddress: ipAddress || 'Unavailable',
    browser: browser || 'Unknown Browser',
    os: os || 'Unknown OS',
    device: device || 'Unknown Device',
    location: location || 'Unknown location',
    timezone: timezone || 'UTC',
    userAgent,
    verifiedAt: verifiedAt || new Date().toISOString(),
  };
}

function sanitizeSecurityDetailsForFirestore(
  sec?: RequestSecurityDetails | null
): RequestSecurityDetails | undefined {
  if (!sec) return undefined;
  return {
    ipAddress: String(sec.ipAddress || 'Unavailable').slice(0, 64),
    browser: String(sec.browser || 'Unknown Browser').slice(0, 80),
    os: String(sec.os || 'Unknown OS').slice(0, 80),
    device: String(sec.device || 'Unknown Device').slice(0, 100),
    location: String(sec.location || 'Unknown location').slice(0, 180),
    timezone: String(sec.timezone || 'UTC').slice(0, 64),
    userAgent: String(sec.userAgent || '').slice(0, 320),
    verifiedAt: String(sec.verifiedAt || new Date().toISOString()).slice(0, 64),
  };
}

function parseApprovedUserDoc(uid: string, d: Record<string, unknown>): ApprovedUserRecord {
  return {
    uid: String(d.uid || uid),
    email: String(d.email || ''),
    displayName: String(d.displayName || 'Workspace Member'),
    role: d.role === 'owner' ? 'owner' : 'member',
    approved: Boolean(d.approved),
    emailOtpVerified: Boolean(d.emailOtpVerified),
    approvedBy: String(d.approvedBy || ''),
    approvedAt: timestampToIso(d.approvedAt),
    createdAt: timestampToIso(d.createdAt),
    updatedAt: timestampToIso(d.updatedAt),
  };
}

function parseAccessRequestDoc(uid: string, d: Record<string, unknown>): AccessRequestRecord {
  const rawStatus = String(d.status || 'pending');
  const status: AccessRequestRecord['status'] =
    rawStatus === 'approved' || rawStatus === 'declined' || rawStatus === 'removed'
      ? rawStatus
      : 'pending';
  return {
    uid: String(d.uid || uid),
    email: String(d.email || ''),
    displayName: String(d.displayName || 'New User'),
    status,
    emailOtpVerified: Boolean(d.emailOtpVerified),
    requestedAt: timestampToIso(d.requestedAt),
    reviewedBy: typeof d.reviewedBy === 'string' ? d.reviewedBy : undefined,
    reviewedAt: d.reviewedAt ? timestampToIso(d.reviewedAt) : undefined,
    blocked: typeof d.blocked === 'boolean' ? d.blocked : undefined,
    declineReason: typeof d.declineReason === 'string' ? d.declineReason : undefined,
    verificationChannel: isValidVerificationChannel(d.verificationChannel)
      ? d.verificationChannel
      : undefined,
    maskedDestination:
      typeof d.maskedDestination === 'string' && d.maskedDestination.trim()
        ? d.maskedDestination.trim().slice(0, 120)
        : undefined,
    securityDetails: parseSecurityDetails(d.securityDetails),
  };
}

function parseBlockedUserDoc(uid: string, d: Record<string, unknown>): BlockedUserRecord {
  return {
    uid: String(d.uid || uid),
    email: String(d.email || ''),
    displayName: String(d.displayName || 'Blocked Account'),
    blockedBy: String(d.blockedBy || 'Workspace Owner'),
    blockedAt: timestampToIso(d.blockedAt),
    reason: String(d.reason || 'Access request declined by workspace owner'),
    securityDetails: parseSecurityDetails(d.securityDetails),
  };
}

export async function getBlockedUserRecord(uid: string): Promise<BlockedUserRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'blocked_users', uid));
    if (!snap.exists()) return null;
    return parseBlockedUserDoc(uid, snap.data() as Record<string, unknown>);
  } catch (err) {
    if (isFirestoreOfflineError(err)) return null;
    return null;
  }
}

export async function getApprovedUserRecord(uid: string): Promise<ApprovedUserRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'approved_users', uid));
    if (!snap.exists()) return null;
    return parseApprovedUserDoc(uid, snap.data() as Record<string, unknown>);
  } catch (err) {
    if (isFirestoreOfflineError(err)) return null;
    throw err;
  }
}

export async function bootstrapOwnerApproval(user: User): Promise<ApprovedUserRecord> {
  const ref = doc(db, 'approved_users', user.uid);
  const email = (user.email || '').trim().toLowerCase().slice(0, 200);
  const displayName = (user.displayName || email.split('@')[0] || 'Workspace Owner')
    .trim()
    .slice(0, 120);
  const nowIso = new Date().toISOString();
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        role: 'owner',
        approved: true,
        emailOtpVerified: true,
        approvedBy: email || 'system-bootstrap',
        approvedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal: existing owners still proceed smoothly if offline or racing
  }
  return {
    uid: user.uid,
    email,
    displayName,
    role: 'owner',
    approved: true,
    emailOtpVerified: true,
    approvedBy: email || 'system-bootstrap',
    approvedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function getAccessRequest(uid: string): Promise<AccessRequestRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'access_requests', uid));
    if (!snap.exists()) return null;
    return parseAccessRequestDoc(uid, snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function submitAccessRequest(
  user: User,
  securityDetails?: RequestSecurityDetails | null,
  channelMeta?: {
    verificationChannel?: VerificationChannel;
    maskedDestination?: string;
  } | null
): Promise<void> {
  const path = `access_requests/${user.uid}`;
  const ref = doc(db, 'access_requests', user.uid);
  const email = (user.email || '').trim().toLowerCase().slice(0, 200);
  const displayName = (user.displayName || email.split('@')[0] || 'New User')
    .trim()
    .slice(0, 120);
  const cleanSec = sanitizeSecurityDetailsForFirestore(securityDetails);
  const cleanChannel = isValidVerificationChannel(channelMeta?.verificationChannel)
    ? channelMeta?.verificationChannel
    : 'email';
  const cleanMasked =
    typeof channelMeta?.maskedDestination === 'string' && channelMeta.maskedDestination.trim()
      ? channelMeta.maskedDestination.trim().slice(0, 120)
      : undefined;
  try {
    const payload: Record<string, unknown> = {
      uid: user.uid,
      email,
      displayName,
      status: 'pending',
      emailOtpVerified: true,
      requestedAt: serverTimestamp(),
      verificationChannel: cleanChannel,
      ...(cleanMasked ? { maskedDestination: cleanMasked } : {}),
      ...(cleanSec ? { securityDetails: cleanSec } : {}),
    };
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserApprovalGate(
  uid: string,
  handlers: {
    onApproved: (record: ApprovedUserRecord) => void;
    onRequestUpdated: (request: AccessRequestRecord | null) => void;
    onBlocked?: (record: BlockedUserRecord) => void;
  }
): () => void {
  const unsubBlocked = onSnapshot(
    doc(db, 'blocked_users', uid),
    (snap) => {
      if (!snap.exists()) return;
      handlers.onBlocked?.(parseBlockedUserDoc(uid, snap.data() as Record<string, unknown>));
    },
    () => {
      // Non-fatal
    }
  );

  const unsubApproved = onSnapshot(
    doc(db, 'approved_users', uid),
    (snap) => {
      if (!snap.exists()) return;
      const rec = parseApprovedUserDoc(uid, snap.data() as Record<string, unknown>);
      if (rec.approved) {
        handlers.onApproved(rec);
      }
    },
    () => {
      // Non-fatal while waiting for approval
    }
  );

  const unsubReq = onSnapshot(
    doc(db, 'access_requests', uid),
    (snap) => {
      if (!snap.exists()) {
        handlers.onRequestUpdated(null);
        return;
      }
      handlers.onRequestUpdated(parseAccessRequestDoc(uid, snap.data() as Record<string, unknown>));
    },
    () => {
      // Non-fatal
    }
  );

  return () => {
    unsubBlocked();
    unsubApproved();
    unsubReq();
  };
}

export function subscribeActiveUserBlockedStatus(
  uid: string,
  onBlocked: (record: BlockedUserRecord) => void
): () => void {
  return onSnapshot(
    doc(db, 'blocked_users', uid),
    (snap) => {
      if (!snap.exists()) return;
      onBlocked(parseBlockedUserDoc(uid, snap.data() as Record<string, unknown>));
    },
    () => {
      // Ignore permission/offline noise
    }
  );
}

/**
 * Listens for removal of an active signed-in user's `/approved_users/{uid}` document.
 * Fires only after an approved document was seen (or confirmed absent on live update) and
 * skips firing when the user was simultaneously moved to `blocked_users` (handled by `onBlocked`).
 */
export function subscribeActiveUserApprovalStatus(
  uid: string,
  onRemovedWithoutBlocking: () => void
): () => void {
  let sawApprovedDoc = false;
  return onSnapshot(
    doc(db, 'approved_users', uid),
    (snap) => {
      if (snap.exists() && snap.data()?.approved === true) {
        sawApprovedDoc = true;
        return;
      }
      if (!sawApprovedDoc) return;
      void getBlockedUserRecord(uid).then((blockedRec) => {
        if (!blockedRec) {
          onRemovedWithoutBlocking();
        }
      });
    },
    () => {
      // Ignore permission/offline noise
    }
  );
}

export function subscribePendingAccessRequests(
  onUpdate: (requests: AccessRequestRecord[]) => void
): () => void {
  const q = query(collection(db, 'access_requests'), where('status', '==', 'pending'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        parseAccessRequestDoc(d.id, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      onUpdate(list);
    },
    () => {
      // Silently ignore if current user is not an approved owner
    }
  );
}

export function subscribeApprovedUsers(
  onUpdate: (users: ApprovedUserRecord[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'approved_users'),
    (snap) => {
      const list = snap.docs.map((d) =>
        parseApprovedUserDoc(d.id, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => {
        if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
        return b.approvedAt.localeCompare(a.approvedAt);
      });
      onUpdate(list);
    },
    () => {
      // Silently ignore if permissions are not yet active
    }
  );
}

export function subscribeBlockedUsers(
  onUpdate: (blocked: BlockedUserRecord[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'blocked_users'),
    (snap) => {
      const list = snap.docs.map((d) =>
        parseBlockedUserDoc(d.id, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => b.blockedAt.localeCompare(a.blockedAt));
      onUpdate(list);
    },
    () => {
      // Silently ignore if current user is not an approved owner
    }
  );
}

export async function approveAccessRequest(
  request: AccessRequestRecord,
  reviewerEmail: string,
  grantRole: ApprovalRole = 'member'
): Promise<void> {
  const reviewer = (reviewerEmail || auth.currentUser?.email || 'workspace-owner')
    .trim()
    .slice(0, 200);
  const approvedRef = doc(db, 'approved_users', request.uid);
  const existingApproved = await getDoc(approvedRef);
  const role: ApprovalRole =
    grantRole === 'owner' || existingApproved.data()?.role === 'owner' ? 'owner' : 'member';

  if (existingApproved.exists()) {
    await updateDoc(approvedRef, {
      email: request.email.slice(0, 200),
      displayName: request.displayName.slice(0, 120),
      role,
      approved: true,
      emailOtpVerified: true,
      approvedBy: reviewer,
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(approvedRef, {
      uid: request.uid,
      email: request.email.slice(0, 200),
      displayName: request.displayName.slice(0, 120),
      role,
      approved: true,
      emailOtpVerified: true,
      approvedBy: reviewer,
      approvedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Ensure any prior block record is cleared if re-approved explicitly by an owner
  try {
    await deleteDoc(doc(db, 'blocked_users', request.uid));
  } catch {
    // Non-fatal if doc does not exist
  }

  const reqRef = doc(db, 'access_requests', request.uid);
  await updateDoc(reqRef, {
    status: 'approved',
    blocked: false,
    reviewedBy: reviewer,
    reviewedAt: serverTimestamp(),
  });

  void recordWorkspaceAuditLog({
    action: 'user_approved',
    targetId: request.uid,
    targetLabel: request.email || request.displayName || request.uid,
    details: `Approved access request for ${request.displayName || request.email} as ${role}.`,
  });
}

/**
 * Declines a pending request, automatically blocks the account in `/blocked_users/{uid}`,
 * revokes any approved/pending access atomically, and purges any server-side OTP.
 */
export async function declineAccessRequest(
  request: AccessRequestRecord,
  reviewerEmail: string,
  reason = 'Access request declined by workspace owner'
): Promise<void> {
  const reviewer = (reviewerEmail || auth.currentUser?.email || 'workspace-owner')
    .trim()
    .slice(0, 200);
  const cleanReason = (reason || 'Access request declined by workspace owner')
    .trim()
    .slice(0, 240);
  const cleanSec = sanitizeSecurityDetailsForFirestore(request.securityDetails);

  const batch = writeBatch(db);
  batch.update(doc(db, 'access_requests', request.uid), {
    status: 'declined',
    blocked: true,
    declineReason: cleanReason,
    reviewedBy: reviewer,
    reviewedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'blocked_users', request.uid), {
    uid: request.uid,
    email: request.email.slice(0, 200),
    displayName: request.displayName.slice(0, 120),
    blockedBy: reviewer,
    blockedAt: serverTimestamp(),
    reason: cleanReason,
    ...(cleanSec ? { securityDetails: cleanSec } : {}),
  });
  await batch.commit();

  // Revoke any existing approved record if present
  try {
    await deleteDoc(doc(db, 'approved_users', request.uid));
  } catch {
    // Non-fatal if user was never approved
  }

  // Revoke any lingering server-side email OTP
  void authFetch('/api/auth/revoke-user-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetUid: request.uid }),
  }).catch(() => {});

  void recordWorkspaceAuditLog({
    action: 'user_declined',
    targetId: request.uid,
    targetLabel: request.email || request.displayName || request.uid,
    details: `Declined access request and blocked account. Reason: ${cleanReason}`,
  });
}

export async function updateApprovedUserRole(
  targetUser: ApprovedUserRecord,
  nextRole: ApprovalRole,
  reviewerEmail: string
): Promise<void> {
  const reviewer = (reviewerEmail || auth.currentUser?.email || 'workspace-owner')
    .trim()
    .slice(0, 200);
  await updateDoc(doc(db, 'approved_users', targetUser.uid), {
    role: nextRole,
    approvedBy: reviewer,
    updatedAt: serverTimestamp(),
  });

  void recordWorkspaceAuditLog({
    action: 'user_role_updated',
    targetId: targetUser.uid,
    targetLabel: targetUser.email || targetUser.displayName || targetUser.uid,
    details: `Updated workspace role for ${targetUser.displayName || targetUser.email} to ${nextRole}.`,
  });
}

export async function blockApprovedUserAccount(
  targetUser: ApprovedUserRecord,
  reviewerEmail: string,
  reason = 'Workspace access revoked and account blocked by owner'
): Promise<void> {
  const reviewer = (reviewerEmail || auth.currentUser?.email || 'workspace-owner')
    .trim()
    .slice(0, 200);
  const cleanReason = (reason || 'Workspace access revoked and account blocked by owner')
    .trim()
    .slice(0, 240);

  const batch = writeBatch(db);
  batch.set(doc(db, 'blocked_users', targetUser.uid), {
    uid: targetUser.uid,
    email: targetUser.email.slice(0, 200),
    displayName: targetUser.displayName.slice(0, 120),
    blockedBy: reviewer,
    blockedAt: serverTimestamp(),
    reason: cleanReason,
  });
  batch.delete(doc(db, 'approved_users', targetUser.uid));
  await batch.commit();

  void authFetch('/api/auth/revoke-user-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetUid: targetUser.uid }),
  }).catch(() => {});

  void recordWorkspaceAuditLog({
    action: 'user_blocked',
    targetId: targetUser.uid,
    targetLabel: targetUser.email || targetUser.displayName || targetUser.uid,
    details: `Revoked access and blocked account. Reason: ${cleanReason}`,
  });
}

/**
 * Removes an approved account from the workspace WITHOUT blocking it.
 * - Deletes `/approved_users/{uid}` so workspace access ends immediately.
 * - Does NOT create a `/blocked_users/{uid}` entry.
 * - Writes a non-blocked `status: 'removed'` marker in `/access_requests/{uid}` so a user who
 *   previously had `/users/{uid}` cannot silently auto-bootstrap back as owner, yet can cleanly
 *   verify their email and submit a new approval request later.
 */
export async function removeApprovedUserWithoutBlocking(
  targetUser: ApprovedUserRecord,
  reviewerEmail: string
): Promise<void> {
  const reviewer = (reviewerEmail || auth.currentUser?.email || 'workspace-owner')
    .trim()
    .slice(0, 200);

  const batch = writeBatch(db);
  batch.delete(doc(db, 'approved_users', targetUser.uid));
  batch.set(doc(db, 'access_requests', targetUser.uid), {
    uid: targetUser.uid,
    email: targetUser.email.slice(0, 200),
    displayName: targetUser.displayName.slice(0, 120),
    status: 'removed',
    emailOtpVerified: false,
    blocked: false,
    requestedAt: serverTimestamp(),
    reviewedBy: reviewer,
    reviewedAt: serverTimestamp(),
  });
  await batch.commit();

  void authFetch('/api/auth/revoke-user-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetUid: targetUser.uid }),
  }).catch(() => {});

  void recordWorkspaceAuditLog({
    action: 'user_removed',
    targetId: targetUser.uid,
    targetLabel: targetUser.email || targetUser.displayName || targetUser.uid,
    details: `Removed approved workspace access for ${targetUser.displayName || targetUser.email} without blocking.`,
  });
}

/**
 * Permanently removes a blocked account from `/blocked_users/{uid}` and resets any stale request
 * into a non-blocked `removed` state (so the user is unblocked and cleared from Blocked Accounts,
 * without silently auto-bootstrapping as owner if they previously had a `/users/{uid}` profile).
 */
export async function removeBlockedUserAccount(
  blockedUser: BlockedUserRecord,
  reviewerEmail?: string
): Promise<void> {
  const reviewer = (reviewerEmail || auth.currentUser?.email || 'workspace-owner')
    .trim()
    .slice(0, 200);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'blocked_users', blockedUser.uid));
  batch.set(doc(db, 'access_requests', blockedUser.uid), {
    uid: blockedUser.uid,
    email: blockedUser.email.slice(0, 200),
    displayName: blockedUser.displayName.slice(0, 120),
    status: 'removed',
    emailOtpVerified: false,
    blocked: false,
    requestedAt: serverTimestamp(),
    reviewedBy: reviewer,
    reviewedAt: serverTimestamp(),
  });
  await batch.commit();

  void recordWorkspaceAuditLog({
    action: 'user_unblocked',
    targetId: blockedUser.uid,
    targetLabel: blockedUser.email || blockedUser.displayName || blockedUser.uid,
    details: `Unblocked account ${blockedUser.displayName || blockedUser.email}.`,
  });
}

/**
 * Records an immutable security or business event into the owner-readable `/workspace_audit_logs` collection.
 */
export async function recordWorkspaceAuditLog(input: {
  action: WorkspaceAuditActionType;
  targetId: string;
  targetLabel: string;
  details: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid) return;
  const safeId = `alog_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  try {
    await setDoc(doc(db, 'workspace_audit_logs', safeId), {
      id: safeId,
      action: input.action,
      actorUid: user.uid,
      actorEmail: (user.email || 'workspace-user').trim().slice(0, 200),
      actorName: (user.displayName || user.email || 'Workspace User').trim().slice(0, 120),
      targetId: String(input.targetId || safeId).trim().slice(0, 128),
      targetLabel: String(input.targetLabel || 'Workspace Record').trim().slice(0, 180),
      details: String(input.details || '').trim().slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: audit log write should never disrupt user workflows
  }
}

/**
 * Subscribes strictly as an approved owner to recent workspace security & business audit logs.
 */
export function subscribeWorkspaceAuditLogs(
  onUpdate: (entries: WorkspaceAuditLogEntry[]) => void,
  maxEntries = 120
): () => void {
  const q = query(
    collection(db, 'workspace_audit_logs'),
    orderBy('createdAt', 'desc'),
    limit(Math.max(10, Math.min(200, maxEntries)))
  );
  return onSnapshot(
    q,
    (snap) => {
      const entries: WorkspaceAuditLogEntry[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          action: (d.action || 'quotation_converted') as WorkspaceAuditActionType,
          actorUid: String(d.actorUid || ''),
          actorEmail: String(d.actorEmail || ''),
          actorName: String(d.actorName || ''),
          targetId: String(d.targetId || ''),
          targetLabel: String(d.targetLabel || ''),
          details: String(d.details || ''),
          createdAt: timestampToIso(d.createdAt),
        };
      });
      onUpdate(entries);
    },
    (err) => {
      if (!isFirestoreOfflineError(err)) {
        // Non-owner accounts or offline devices silently yield empty list
        onUpdate([]);
      }
    }
  );
}

const AUDIT_RETENTION_DOC_PATH = 'workspace_settings/audit_log_retention';

/**
 * Subscribes (owner-only) to the shared customizable Owner Activity & Audit Log retention policy.
 * Defaults to a 1-month (30-day) automatic reset cycle if not yet customized.
 */
export function subscribeAuditLogRetentionPolicy(
  onUpdate: (policy: AuditLogRetentionPolicy, persisted: boolean) => void
): () => void {
  const ref = doc(db, 'workspace_settings', 'audit_log_retention');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(buildDefaultAuditLogRetentionPolicy(), false);
        return;
      }
      const raw = snap.data();
      const normalized = normalizeAuditLogRetentionPolicy({
        ...raw,
        updatedAt: timestampToIso(raw.updatedAt),
      });
      onUpdate(normalized, true);
    },
    (err) => {
      if (!isFirestoreOfflineError(err)) {
        onUpdate(buildDefaultAuditLogRetentionPolicy(), false);
      }
    }
  );
}

/**
 * Saves an owner-customized Owner Activity & Audit Log retention & auto-reset policy.
 */
export async function saveAuditLogRetentionPolicy(
  input: Pick<
    AuditLogRetentionPolicy,
    'autoResetEnabled' | 'preset' | 'retentionDays' | 'resetMode' | 'lastResetAt'
  >
): Promise<AuditLogRetentionPolicy> {
  const user = auth.currentUser;
  if (!user?.uid) {
    throw new Error('Owner authentication is required to save audit log retention settings.');
  }
  const nowIso = new Date().toISOString();
  const normalized = normalizeAuditLogRetentionPolicy(
    {
      ...input,
      id: 'audit_log_retention',
      retentionDays: clampRetentionDays(input.retentionDays),
      updatedBy: (user.email || user.displayName || 'Workspace Owner').trim().slice(0, 200),
      updatedAt: nowIso,
    },
    nowIso
  );

  try {
    await setDoc(doc(db, 'workspace_settings', 'audit_log_retention'), {
      id: 'audit_log_retention',
      autoResetEnabled: normalized.autoResetEnabled,
      preset: normalized.preset,
      retentionDays: normalized.retentionDays,
      resetMode: normalized.resetMode,
      lastResetAt: normalized.lastResetAt,
      updatedBy: normalized.updatedBy,
      updatedAt: serverTimestamp(),
    });
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, AUDIT_RETENTION_DOC_PATH);
  }
}

/**
 * Deletes Owner Activity & Audit Log entries in bounded Firestore batches (owner-only),
 * updates `lastResetAt` on the shared retention policy, and optionally records a single reset summary entry.
 */
export async function purgeWorkspaceAuditLogs(options: {
  mode: 'all' | 'older_than';
  cutoffIso?: string;
  policy: AuditLogRetentionPolicy;
  reason?: string;
  recordMarker?: boolean;
}): Promise<{ deletedCount: number; resetAtIso: string; updatedPolicy: AuditLogRetentionPolicy }> {
  const user = auth.currentUser;
  if (!user?.uid) {
    throw new Error('Owner authentication is required to reset the audit log.');
  }

  let deletedCount = 0;
  const maxPasses = 5;
  const cutoffDate =
    options.mode === 'older_than' && options.cutoffIso && Number.isFinite(Date.parse(options.cutoffIso))
      ? new Date(options.cutoffIso)
      : null;

  try {
    for (let pass = 0; pass < maxPasses; pass++) {
      const q =
        options.mode === 'older_than' && cutoffDate
          ? query(
              collection(db, 'workspace_audit_logs'),
              where('createdAt', '<', Timestamp.fromDate(cutoffDate)),
              limit(200)
            )
          : query(collection(db, 'workspace_audit_logs'), limit(200));

      const snap = await getDocs(q);
      if (snap.empty) break;

      const batch = writeBatch(db);
      snap.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
      deletedCount += snap.size;

      if (snap.size < 200) break;
    }

    const resetAtIso = new Date().toISOString();
    const updatedPolicy = await saveAuditLogRetentionPolicy({
      autoResetEnabled: options.policy.autoResetEnabled,
      preset: options.policy.preset,
      retentionDays: options.policy.retentionDays,
      resetMode: options.policy.resetMode,
      lastResetAt: resetAtIso,
    });

    if (options.recordMarker !== false && deletedCount > 0) {
      const windowLabel = formatRetentionWindowLabel(updatedPolicy);
      await recordWorkspaceAuditLog({
        action: 'audit_log_reset',
        targetId: 'audit_log_retention',
        targetLabel: options.reason || 'Audit Log Reset',
        details: `Cleared ${deletedCount} audit event${deletedCount === 1 ? '' : 's'} · Active schedule: ${windowLabel}.`,
      });
    }

    return { deletedCount, resetAtIso, updatedPolicy };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'workspace_audit_logs');
  }
}

export async function unblockUserAccount(
  blockedUser: BlockedUserRecord,
  reviewerEmail?: string
): Promise<void> {
  await removeBlockedUserAccount(blockedUser, reviewerEmail);
}

export interface AuthWorkspaceCallbacks {
  onSignedOut: (hadPreviousUser: boolean) => void;
  onApprovalGateRequired?: (
    user: User,
    step: 'email_otp' | 'waiting_approval' | 'declined' | 'blocked',
    existingRequest: AccessRequestRecord | null,
    blockedRecord?: BlockedUserRecord | null
  ) => void;
  onUserInitialized: (user: User, profile: UserProfile, initialPresets: TemplatePreset[]) => void;
  onProfile: (profile: UserProfile) => void;
  onItems: (items: CatalogItem[]) => void;
  onCustomers: (customers: Customer[]) => void;
  onPresets: (presets: TemplatePreset[]) => void;
  onAssets: (assets: BrandAsset[]) => void;
  onQuotations: (quotations: Quotation[]) => void;
  onEmailTemplates?: (templates: EmailTemplate[]) => void;
  onAuthResolved: () => void;
  onError: (friendlyMessage: string) => void;
}

/**
 * Centralized DataManager that listens to Firebase AuthStateChanged,
 * checks one-time email 2FA + owner approval (auto-bootstrapping existing users/owners),
 * hydrates the verified ID token, wipes local caches on sign-out / account switch,
 * and subscribes to private Firestore data.
 */
export class WorkspaceDataManager {
  private currentUid: string | null = null;
  private sessionSeq = 0;
  private unsubAuth: (() => void) | null = null;
  private unsubCollections: (() => void) | null = null;
  private activeCallbacks: AuthWorkspaceCallbacks | null = null;

  private teardownCollections() {
    if (this.unsubCollections) {
      this.unsubCollections();
      this.unsubCollections = null;
    }
  }

  private async initializeApprovedUserWorkspace(
    user: User,
    mySeq: number,
    callbacks: AuthWorkspaceCallbacks
  ) {
    try {
      const ensuredProfile = await ensureUserWorkspaceInFirestore(
        user.uid,
        user.email || '',
        user.displayName || 'Wings Account',
        user.photoURL || ''
      );
      if (mySeq !== this.sessionSeq) return;

      const initialPresets = buildDefaultPresets(user.uid);
      callbacks.onUserInitialized(user, ensuredProfile, initialPresets);

      this.teardownCollections();
      this.unsubCollections = subscribeUserCollections(user.uid, {
        onProfile: (p) => {
          if (mySeq === this.sessionSeq) callbacks.onProfile(p);
        },
        onItems: (list) => {
          if (mySeq === this.sessionSeq) callbacks.onItems(list);
        },
        onCustomers: (list) => {
          if (mySeq === this.sessionSeq) callbacks.onCustomers(list);
        },
        onPresets: (list) => {
          if (mySeq === this.sessionSeq && list.length > 0) callbacks.onPresets(list);
        },
        onAssets: (list) => {
          if (mySeq === this.sessionSeq) callbacks.onAssets(list);
        },
        onQuotations: (list) => {
          if (mySeq === this.sessionSeq) callbacks.onQuotations(list);
        },
        onEmailTemplates: (list) => {
          if (mySeq === this.sessionSeq && callbacks.onEmailTemplates) {
            callbacks.onEmailTemplates(list);
          }
        },
      });
    } catch (err) {
      if (mySeq !== this.sessionSeq) return;
      const localSaved = loadLocalWorkspace(user.uid);
      const fallbackProfile =
        localSaved?.profile ||
        buildDefaultUserProfile(
          user.uid,
          user.email || '',
          user.displayName || 'Wings Account',
          user.photoURL || ''
        );
      callbacks.onUserInitialized(user, fallbackProfile, buildDefaultPresets(user.uid));
      if (isFirestoreOfflineError(err)) {
        this.teardownCollections();
        this.unsubCollections = subscribeUserCollections(user.uid, {
          onProfile: (p) => {
            if (mySeq === this.sessionSeq) callbacks.onProfile(p);
          },
          onItems: (list) => {
            if (mySeq === this.sessionSeq) callbacks.onItems(list);
          },
          onCustomers: (list) => {
            if (mySeq === this.sessionSeq) callbacks.onCustomers(list);
          },
          onPresets: (list) => {
            if (mySeq === this.sessionSeq && list.length > 0) callbacks.onPresets(list);
          },
          onAssets: (list) => {
            if (mySeq === this.sessionSeq) callbacks.onAssets(list);
          },
          onQuotations: (list) => {
            if (mySeq === this.sessionSeq) callbacks.onQuotations(list);
          },
          onEmailTemplates: (list) => {
            if (mySeq === this.sessionSeq && callbacks.onEmailTemplates) {
              callbacks.onEmailTemplates(list);
            }
          },
        });
      } else {
        callbacks.onError(
          extractFriendlyErrorMessage(err, 'Unable to sync account workspace with Firestore.')
        );
      }
    }
  }

  public async completeApprovalAndEnter(user: User): Promise<void> {
    if (!this.activeCallbacks) return;
    if (this.currentUid !== user.uid) return;
    const mySeq = this.sessionSeq;
    await this.initializeApprovedUserWorkspace(user, mySeq, this.activeCallbacks);
  }

  public start(callbacks: AuthWorkspaceCallbacks): () => void {
    this.stop();
    this.activeCallbacks = callbacks;

    this.unsubAuth = subscribeAuth((user) => {
      const mySeq = ++this.sessionSeq;
      this.teardownCollections();

      if (!user) {
        const hadPrev = this.currentUid !== null;
        if (hadPrev) {
          clearPrivateLocalCaches();
          this.currentUid = null;
        }
        callbacks.onSignedOut(hadPrev);
        callbacks.onAuthResolved();
        return;
      }

      // Switching between two distinct accounts: immediately purge any prior local cache
      if (this.currentUid && this.currentUid !== user.uid) {
        clearPrivateLocalCaches();
      }
      this.currentUid = user.uid;

      void (async () => {
        try {
          // Hydrate the Firebase ID token first so Firestore rules see verified claims immediately
          await user.getIdToken(false).catch(() => {});
          if (mySeq !== this.sessionSeq) return;

          // Step 1: Check blocked status first, then approved status (fast path — never asks again!)
          let blockedRec: BlockedUserRecord | null = null;
          let approvedRec: ApprovedUserRecord | null = null;
          let hasExistingProfile = false;
          let existingReq: AccessRequestRecord | null = null;

          try {
            blockedRec = await getBlockedUserRecord(user.uid);
            if (!blockedRec) {
              approvedRec = await getApprovedUserRecord(user.uid);
              if (!approvedRec?.approved) {
                const [profileSnap, reqRec] = await Promise.all([
                  getDoc(doc(db, 'users', user.uid)),
                  getAccessRequest(user.uid),
                ]);
                hasExistingProfile = profileSnap.exists();
                existingReq = reqRec;
              }
            }
          } catch (gateErr) {
            // If offline and a local workspace cache already exists for this user, let them enter cleanly
            if (isFirestoreOfflineError(gateErr) && loadLocalWorkspace(user.uid)) {
              hasExistingProfile = true;
            }
          }

          if (mySeq !== this.sessionSeq) return;

          const decision = resolveApprovalGateStep({
            hasApprovedRecord: Boolean(approvedRec),
            isApproved: Boolean(approvedRec?.approved),
            isBlocked: Boolean(blockedRec),
            hasExistingUserProfile: hasExistingProfile,
            userEmail: user.email || '',
            emailVerified: Boolean(user.emailVerified),
            existingRequest: existingReq
              ? {
                  status: existingReq.status,
                  emailOtpVerified: existingReq.emailOtpVerified,
                  blocked: existingReq.blocked,
                }
              : null,
          });

          if (decision === 'blocked') {
            clearPrivateLocalCaches();
            if (callbacks.onApprovalGateRequired) {
              callbacks.onApprovalGateRequired(user, 'blocked', existingReq, blockedRec);
              return;
            }
          }

          if (decision === 'bootstrap_owner') {
            await bootstrapOwnerApproval(user);
            if (mySeq !== this.sessionSeq) return;
            await this.initializeApprovedUserWorkspace(user, mySeq, callbacks);
            return;
          }

          if (decision === 'allow') {
            await this.initializeApprovedUserWorkspace(user, mySeq, callbacks);
            return;
          }

          // Truly new unapproved user: require one-time Email Verification -> Owner Approval
          if (callbacks.onApprovalGateRequired) {
            callbacks.onApprovalGateRequired(user, decision, existingReq, blockedRec);
            return;
          }

          await this.initializeApprovedUserWorkspace(user, mySeq, callbacks);
        } finally {
          if (mySeq === this.sessionSeq) {
            callbacks.onAuthResolved();
          }
        }
      })();
    });

    return () => this.stop();
  }

  public stop() {
    this.sessionSeq += 1;
    this.activeCallbacks = null;
    this.teardownCollections();
    if (this.unsubAuth) {
      this.unsubAuth();
      this.unsubAuth = null;
    }
  }
}

export function subscribeUserCollections(
  uid: string,
  handlers: {
    onProfile: (profile: UserProfile) => void;
    onItems: (items: CatalogItem[]) => void;
    onCustomers: (customers: Customer[]) => void;
    onPresets: (presets: TemplatePreset[]) => void;
    onAssets: (assets: BrandAsset[]) => void;
    onQuotations: (quotations: Quotation[]) => void;
    onEmailTemplates?: (templates: EmailTemplate[]) => void;
  }
): () => void {
  const unsubs: (() => void)[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        handlers.onProfile({
          uid,
          displayName: String(d.displayName || ''),
          email: String(d.email || ''),
          photoUrl: String(d.photoUrl || ''),
          companyName: String(d.companyName || DEFAULT_PDF_BRANDING.companyName),
          companyAddress: String(d.companyAddress || ''),
          companyPhone: String(d.companyPhone || ''),
          verifiedPhones: Array.isArray(d.verifiedPhones)
            ? d.verifiedPhones.filter((p): p is string => typeof p === 'string').slice(0, 10)
            : undefined,
          companyEmail: String(d.companyEmail || ''),
          taxNumber: String(d.taxNumber || ''),
          defaultCurrency: (d.defaultCurrency || 'LKR') as UserProfile['defaultCurrency'],
          pdfBranding: { ...DEFAULT_PDF_BRANDING, ...(d.pdfBranding || {}) },
          qrVerificationConfig: { ...DEFAULT_QR_VERIFICATION, ...(d.qrVerificationConfig || {}) },
          documentDefaults: normalizeGlobalDocumentDefaults(d.documentDefaults),
          conflictStrategy: (d.conflictStrategy || 'smart-merge') as ConflictStrategy,
          onboardingCompleted: Boolean(d.onboardingCompleted ?? true),
          createdAt: timestampToIso(d.createdAt),
          updatedAt: timestampToIso(d.updatedAt),
        });
      },
      (err) => {
        if (!isFirestoreOfflineError(err) && auth.currentUser?.uid === uid) {
          // Guard against uncaught snapshot errors during sign-out or transient auth transitions
        }
      }
    )
  );

  const itemsPath = `users/${uid}/items`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'items'), where('ownerId', '==', uid)),
      (snap) => {
        const list: CatalogItem[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            ownerId: uid,
            name: String(d.name || ''),
            sku: String(d.sku || ''),
            category: String(d.category || 'General'),
            unitPrice: Number(d.unitPrice || 0),
            unit: String(d.unit || 'Pair'),
            weight: String(d.weight || ''),
            material: String(d.material || ''),
            stockLevel: Number(d.stockLevel ?? 0),
            reorderPoint: Number(d.reorderPoint ?? 50),
            description: String(d.description || ''),
            imageDataUrl: String(d.imageDataUrl || ''),
            deleted: Boolean(d.deleted),
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        handlers.onItems(list);
      },
      (err) => {
        if (!isFirestoreOfflineError(err) && auth.currentUser?.uid === uid) {
          // Non-fatal snapshot listener error
        }
      }
    )
  );

  const customersPath = `users/${uid}/customers`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'customers'), where('ownerId', '==', uid)),
      (snap) => {
        const list: Customer[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            ownerId: uid,
            businessName: String(d.businessName || ''),
            contactPerson: String(d.contactPerson || ''),
            email: String(d.email || ''),
            phone: String(d.phone || ''),
            address: String(d.address || ''),
            taxNumber: String(d.taxNumber || ''),
            notes: String(d.notes || ''),
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        handlers.onCustomers(list);
      },
      (err) => {
        if (!isFirestoreOfflineError(err) && auth.currentUser?.uid === uid) {
          // Non-fatal snapshot listener error
        }
      }
    )
  );

  const presetsPath = `users/${uid}/presets`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'presets'), where('ownerId', '==', uid)),
      (snap) => {
        const list: TemplatePreset[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const rawConfig = d.config || {};
          return {
            id: docSnap.id,
            ownerId: uid,
            name: String(d.name || 'Untitled Preset'),
            category: String(d.category || 'Custom'),
            tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
            isOfficial: Boolean(d.isOfficial),
            accentColor: String(d.accentColor || '#0284c7'),
            secondaryColor: String(d.secondaryColor || '#0c4a6e'),
            layoutStyle: (d.layoutStyle || 'official') as TemplatePreset['layoutStyle'],
            config: {
              ...rawConfig,
              bottomBorderImageUrl:
                rawConfig.bottomBorderImageUrl || OFFICIAL_WINGS_BOTTOM_BORDER_PATH,
              bottomBorderHeightPx: rawConfig.bottomBorderHeightPx || 68,
            },
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        });
        list.sort((a, b) => Number(Boolean(b.isOfficial)) - Number(Boolean(a.isOfficial)));
        handlers.onPresets(list);
      },
      (err) => {
        if (!isFirestoreOfflineError(err) && auth.currentUser?.uid === uid) {
          // Non-fatal snapshot listener error
        }
      }
    )
  );

  const assetsPath = `users/${uid}/assets`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'assets'), where('ownerId', '==', uid)),
      (snap) => {
        const list: BrandAsset[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            ownerId: uid,
            name: String(d.name || 'Asset'),
            assetType: d.assetType,
            dataUrl: String(d.dataUrl || ''),
            defaultOpacity: Number(d.defaultOpacity ?? 1),
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        handlers.onAssets(list);
      },
      (err) => {
        if (!isFirestoreOfflineError(err) && auth.currentUser?.uid === uid) {
          // Non-fatal snapshot listener error
        }
      }
    )
  );

  const quotesPath = `users/${uid}/quotations`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'quotations'), where('ownerId', '==', uid)),
      (snap) => {
        const list: Quotation[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            ownerId: uid,
            quoteNumber: String(d.quoteNumber || ''),
            status: (d.status || 'Draft') as Quotation['status'],
            currency: (d.currency || 'LKR') as Quotation['currency'],
            exchangeRate: Number(d.payload?.exchangeRate ?? 1),
            customerId: d.customerId || undefined,
            presetId: String(d.presetId || 'preset_wings_official'),
            publicShareId: d.publicShareId || undefined,
            payload: d.payload,
            grandTotal: Number(d.grandTotal ?? 0),
            grandTotalLkr: Number(d.payload?.grandTotalLkr ?? d.grandTotal ?? 0),
            ...(Number.isFinite(Number(d.revisionNumber)) && Number(d.revisionNumber) >= 1
              ? { revisionNumber: Math.floor(Number(d.revisionNumber)) }
              : {}),
            ...(Array.isArray(d.revisions)
              ? { revisions: d.revisions as QuotationRevision[] }
              : {}),
            ...(d.clientApproval && d.clientApproval.approved === true
              ? (() => {
                  const hydratedApproval = sanitizeClientApprovalRecord(d.clientApproval);
                  return hydratedApproval ? { clientApproval: hydratedApproval } : {};
                })()
              : {}),
            ...(typeof d.convertedFromQuoteNumber === 'string' && d.convertedFromQuoteNumber
              ? { convertedFromQuoteNumber: d.convertedFromQuoteNumber }
              : {}),
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        handlers.onQuotations(list);
      },
      (err) => {
        if (!isFirestoreOfflineError(err) && auth.currentUser?.uid === uid) {
          // Non-fatal snapshot listener error
        }
      }
    )
  );

  if (handlers.onEmailTemplates) {
    const emailTplsPath = `users/${uid}/emailTemplates`;
    unsubs.push(
      onSnapshot(
        query(collection(db, 'users', uid, 'emailTemplates'), where('ownerId', '==', uid)),
        (snap) => {
          const list: EmailTemplate[] = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              ownerId: uid,
              name: String(d.name || 'Template'),
              subject: String(d.subject || ''),
              body: String(d.body || ''),
              includeQuoteNumber: Boolean(d.includeQuoteNumber ?? true),
              createdAt: timestampToIso(d.createdAt),
              updatedAt: timestampToIso(d.updatedAt),
            };
          });
          list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          handlers.onEmailTemplates?.(list);
        },
        (err) => {
          if (!isFirestoreOfflineError(err) && auth.currentUser?.uid === uid) {
            // Non-fatal snapshot listener error
          }
        }
      )
    );
  }

  return () => unsubs.forEach((fn) => fn());
}

export async function saveProfileToFirestore(profile: UserProfile): Promise<void> {
  const activeUid = auth.currentUser?.uid || profile.uid;
  const path = `users/${activeUid}`;
  const ref = doc(db, 'users', activeUid);
  const fields = {
    displayName: profile.displayName.slice(0, 120),
    email: profile.email.slice(0, 200),
    photoUrl: (profile.photoUrl || '').slice(0, 200000),
    companyName: profile.companyName.slice(0, 160),
    companyAddress: profile.companyAddress.slice(0, 400),
    companyPhone: profile.companyPhone.slice(0, 60),
    companyEmail: profile.companyEmail.slice(0, 200),
    taxNumber: profile.taxNumber.slice(0, 80),
    defaultCurrency: profile.defaultCurrency,
    pdfBranding: stripUndefined(profile.pdfBranding),
    qrVerificationConfig: stripUndefined(profile.qrVerificationConfig),
    documentDefaults: stripUndefined(normalizeGlobalDocumentDefaults(profile.documentDefaults)),
    conflictStrategy: profile.conflictStrategy || 'smart-merge',
    onboardingCompleted: Boolean(profile.onboardingCompleted),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, fields);
    } else {
      await setDoc(ref, {
        uid: activeUid,
        ...fields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertItemToFirestore(
  uid: string,
  item: CatalogItem,
  _isNewHint?: boolean
): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/items/${item.id}`;
  const ref = doc(db, 'users', activeUid, 'items', item.id);
  const fields = {
    name: item.name.slice(0, 180),
    sku: item.sku.slice(0, 64),
    category: item.category.slice(0, 80),
    unitPrice: Math.max(0, Number(item.unitPrice) || 0),
    unit: item.unit.slice(0, 40),
    weight: (item.weight || '').slice(0, 60),
    material: (item.material || '').slice(0, 160),
    stockLevel: Number(item.stockLevel) || 0,
    reorderPoint: Number(item.reorderPoint) || 0,
    description: (item.description || '').slice(0, 800),
    imageDataUrl: (item.imageDataUrl || '').slice(0, 350000),
    deleted: Boolean(item.deleted),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        id: item.id,
        ownerId: activeUid,
        ...fields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, fields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertCustomerToFirestore(
  uid: string,
  customer: Customer,
  _isNewHint?: boolean
): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/customers/${customer.id}`;
  const ref = doc(db, 'users', activeUid, 'customers', customer.id);
  const fields = {
    businessName: customer.businessName.slice(0, 180),
    contactPerson: customer.contactPerson.slice(0, 120),
    email: (customer.email || '').slice(0, 200),
    phone: (customer.phone || '').slice(0, 60),
    address: (customer.address || '').slice(0, 400),
    taxNumber: (customer.taxNumber || '').slice(0, 80),
    notes: (customer.notes || '').slice(0, 600),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        id: customer.id,
        ownerId: activeUid,
        ...fields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, fields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCustomerFromFirestore(uid: string, customerId: string): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/customers/${customerId}`;
  try {
    await deleteDoc(doc(db, 'users', activeUid, 'customers', customerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertPresetToFirestore(
  uid: string,
  preset: TemplatePreset,
  _isNewHint?: boolean
): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/presets/${preset.id}`;
  const ref = doc(db, 'users', activeUid, 'presets', preset.id);
  const fields = {
    name: preset.name.slice(0, 120),
    category: preset.category.slice(0, 60),
    tags: (preset.tags || []).slice(0, 12).map((t) => String(t).slice(0, 40)),
    isOfficial: Boolean(preset.isOfficial),
    accentColor: preset.accentColor.slice(0, 32),
    secondaryColor: (preset.secondaryColor || '#0c4a6e').slice(0, 32),
    layoutStyle: preset.layoutStyle,
    config: stripUndefined(preset.config),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        id: preset.id,
        ownerId: activeUid,
        ...fields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, fields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePresetFromFirestore(uid: string, presetId: string): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/presets/${presetId}`;
  try {
    await deleteDoc(doc(db, 'users', activeUid, 'presets', presetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertAssetToFirestore(uid: string, asset: BrandAsset): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/assets/${asset.id}`;
  const ref = doc(db, 'users', activeUid, 'assets', asset.id);
  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        id: asset.id,
        ownerId: activeUid,
        name: asset.name.slice(0, 120),
        assetType: asset.assetType,
        dataUrl: asset.dataUrl.slice(0, 550000),
        defaultOpacity: Number(asset.defaultOpacity ?? 1),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: asset.name.slice(0, 120),
        assetType: asset.assetType,
        dataUrl: asset.dataUrl.slice(0, 550000),
        defaultOpacity: Number(asset.defaultOpacity ?? 1),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAssetFromFirestore(uid: string, assetId: string): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/assets/${assetId}`;
  try {
    await deleteDoc(doc(db, 'users', activeUid, 'assets', assetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertEmailTemplateToFirestore(
  uid: string,
  template: EmailTemplate
): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/emailTemplates/${template.id}`;
  const ref = doc(db, 'users', activeUid, 'emailTemplates', template.id);
  const fields = {
    name: template.name.slice(0, 120),
    subject: template.subject.slice(0, 240),
    body: template.body.slice(0, 4000),
    includeQuoteNumber: Boolean(template.includeQuoteNumber),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        id: template.id,
        ownerId: activeUid,
        ...fields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, fields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteEmailTemplateFromFirestore(
  uid: string,
  templateId: string
): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/emailTemplates/${templateId}`;
  try {
    await deleteDoc(doc(db, 'users', activeUid, 'emailTemplates', templateId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertQuotationToFirestore(
  uid: string,
  quotation: Quotation,
  _isNewHint?: boolean
): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/quotations/${quotation.id}`;
  const ref = doc(db, 'users', activeUid, 'quotations', quotation.id);
  const storedPayload = stripUndefined({
    ...quotation.payload,
    exchangeRate: quotation.exchangeRate,
    grandTotalLkr: quotation.grandTotalLkr,
  });
  const fields: Record<string, unknown> = {
    quoteNumber: quotation.quoteNumber.slice(0, 64),
    status: quotation.status,
    currency: quotation.currency.slice(0, 10),
    customerId: (quotation.customerId || '').slice(0, 128),
    presetId: quotation.presetId.slice(0, 128),
    publicShareId: (quotation.publicShareId || '').slice(0, 128),
    payload: storedPayload,
    grandTotal: Math.max(0, Number(quotation.grandTotal) || 0),
    ...(Number.isFinite(Number(quotation.revisionNumber)) && Number(quotation.revisionNumber) >= 1
      ? { revisionNumber: Math.floor(Number(quotation.revisionNumber)) }
      : {}),
    ...(Array.isArray(quotation.revisions)
      ? { revisions: stripUndefined(quotation.revisions.slice(0, 25)) }
      : {}),
    ...(quotation.clientApproval && quotation.clientApproval.approved === true
      ? (() => {
          const sanitizedApproval = sanitizeClientApprovalRecord(quotation.clientApproval);
          return sanitizedApproval ? { clientApproval: sanitizedApproval } : {};
        })()
      : {}),
    ...(quotation.convertedFromQuoteNumber
      ? { convertedFromQuoteNumber: quotation.convertedFromQuoteNumber.slice(0, 64) }
      : {}),
    updatedAt: serverTimestamp(),
  };

  try {
    // Always verify live existence in Firestore so stale React state never triggers
    // an invalid updateDoc on a missing doc or an immutable createdAt overwrite on an existing doc.
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        id: quotation.id,
        ownerId: activeUid,
        ...fields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, fields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteQuotationFromFirestore(uid: string, quotationId: string): Promise<void> {
  const activeUid = auth.currentUser?.uid || uid;
  const path = `users/${activeUid}/quotations/${quotationId}`;
  try {
    await deleteDoc(doc(db, 'users', activeUid, 'quotations', quotationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface PublishPublicQuoteResult {
  shareId: string;
  syncedToCloud: boolean;
  notice?: string;
}

/**
 * Public QR Live Quotation Snapshot publisher:
 * - Always resolves authoritative `auth.currentUser.uid`
 * - Hydrates Firebase ID token so Firestore security rules see verified claims
 * - Auto-mints a fresh shareId if an existing `public_quotes/{shareId}` belongs to a different account
 * - Strips undefined fields & caps serialized size safely under 820 KB
 * - Always caches locally so "Test Open Public View" works seamlessly online & in local guest mode
 */
function readStoredOwnerTokens(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(PUBLIC_OWNER_TOKENS_KEY) || '{}');
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, string>;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

function saveStoredOwnerToken(shareId: string, token: string): void {
  if (!shareId || !token) return;
  try {
    const map = readStoredOwnerTokens();
    map[shareId] = token;
    localStorage.setItem(PUBLIC_OWNER_TOKENS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

function removeStoredOwnerToken(shareId: string): void {
  if (!shareId) return;
  try {
    const map = readStoredOwnerTokens();
    if (shareId in map) {
      delete map[shareId];
      localStorage.setItem(PUBLIC_OWNER_TOKENS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage errors
  }
}

function buildPublicQuoteExtraHeaders(shareId?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (shareId) {
    const ownerToken = readStoredOwnerTokens()[shareId];
    if (ownerToken) {
      headers['X-Quote-Owner-Token'] = ownerToken;
    }
  }
  return headers;
}

export async function publishPublicQuoteSnapshot(
  snapshot: PublicQuoteSnapshot,
  isAuthenticated: boolean,
  preserveShareId = false
): Promise<PublishPublicQuoteResult> {
  const saveLocalCopy = (snapToSave: PublicQuoteSnapshot) => {
    try {
      const map = JSON.parse(localStorage.getItem(PUBLIC_LOCAL_KEY) || '{}') as Record<
        string,
        PublicQuoteSnapshot
      >;
      map[snapToSave.shareId] = snapToSave;
      localStorage.setItem(PUBLIC_LOCAL_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota issues
    }
  };

  const pushToServerMirror = async (snapToSave: PublicQuoteSnapshot): Promise<boolean> => {
    try {
      const headers = buildPublicQuoteExtraHeaders(snapToSave.shareId);
      const res = await authFetch('/api/public-quotes', {
        method: 'POST',
        headers,
        body: JSON.stringify(snapToSave),
      });
      if (!res.ok) return false;
      const json = (await res.json().catch(() => ({}))) as { ownerToken?: string };
      if (typeof json.ownerToken === 'string' && json.ownerToken) {
        saveStoredOwnerToken(snapToSave.shareId, json.ownerToken);
      }
      return true;
    } catch {
      return false;
    }
  };

  const sanitizedBase = trimPublicSnapshotForFirestore(snapshot);
  const safeInitialShareId = (sanitizedBase.shareId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128) || `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const baseSnapshot: PublicQuoteSnapshot = {
    ...sanitizedBase,
    shareId: safeInitialShareId,
    quoteData: {
      ...sanitizedBase.quoteData,
      publicShareId: safeInitialShareId,
    },
  };

  const currentUser = auth.currentUser;

  // Local guest mode stays cleanly in browser localStorage (no unauthenticated server writes)
  if (!isAuthenticated || !currentUser) {
    saveLocalCopy(baseSnapshot);
    return {
      shareId: baseSnapshot.shareId,
      syncedToCloud: false,
      notice: 'Saved to local preview cache. Sign in with your account to publish globally.',
    };
  }

  const activeUid = currentUser.uid;
  let finalShareId = safeInitialShareId;
  let finalSnapshot: PublicQuoteSnapshot = {
    ...baseSnapshot,
    ownerId: activeUid,
    quoteData: {
      ...baseSnapshot.quoteData,
      ownerId: activeUid,
      publicShareId: finalShareId,
    },
  };

  let firestoreSynced = false;

  const writePublicDocToFirestore = async (forceRefreshToken: boolean): Promise<boolean> => {
    await currentUser.getIdToken(forceRefreshToken).catch(() => {});

    let ref = doc(db, 'public_quotes', finalShareId);
    let existingSnap = await getDoc(ref);
    let foreignOwnership = existingSnap.exists() && existingSnap.data()?.ownerId !== activeUid;

    if (foreignOwnership && !preserveShareId) {
      finalShareId = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      ref = doc(db, 'public_quotes', finalShareId);
      existingSnap = await getDoc(ref);
      foreignOwnership = existingSnap.exists() && existingSnap.data()?.ownerId !== activeUid;
    }

    finalSnapshot = {
      ...baseSnapshot,
      shareId: finalShareId,
      ownerId: activeUid,
      quoteData: {
        ...baseSnapshot.quoteData,
        ownerId: activeUid,
        publicShareId: finalShareId,
      },
    };

    if (foreignOwnership) return false;

    if (existingSnap.exists()) {
      await updateDoc(ref, {
        quoteNumber: finalSnapshot.quoteNumber.slice(0, 64),
        quoteData: stripUndefined(finalSnapshot.quoteData),
        presetData: stripUndefined(finalSnapshot.presetData),
        verificationConfig: stripUndefined(finalSnapshot.verificationConfig),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        shareId: finalShareId,
        ownerId: activeUid,
        quoteNumber: finalSnapshot.quoteNumber.slice(0, 64),
        quoteData: stripUndefined(finalSnapshot.quoteData),
        presetData: stripUndefined(finalSnapshot.presetData),
        verificationConfig: stripUndefined(finalSnapshot.verificationConfig),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  };

  // Immediately persist local copy so same-device & offline verification is instant
  saveLocalCopy(finalSnapshot);

  // Mirror to Express server and sync to Firestore concurrently so slow Firestore never delays live QR links
  const serverMirrorPromise = pushToServerMirror(finalSnapshot);
  const firestoreSyncPromise = (async (): Promise<boolean> => {
    try {
      return await Promise.race([
        writePublicDocToFirestore(false),
        new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 3500)),
      ]);
    } catch {
      try {
        return await Promise.race([
          writePublicDocToFirestore(true),
          new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 3500)),
        ]);
      } catch {
        return false;
      }
    }
  })();

  const [serverMirrored, firestoreSyncedResult] = await Promise.all([
    serverMirrorPromise,
    firestoreSyncPromise,
  ]);
  firestoreSynced = firestoreSyncedResult;

  if (firestoreSynced || serverMirrored) {
    return {
      shareId: finalShareId,
      syncedToCloud: true,
    };
  }

  return {
    shareId: finalShareId,
    syncedToCloud: false,
    notice: 'Prepared local preview QR link. Retry anytime to sync to cloud.',
  };
}

export async function fetchPublicQuoteSnapshot(
  shareId: string
): Promise<PublicQuoteSnapshot | null> {
  const safeId = String(shareId || '').trim();
  if (!safeId) return null;

  const readLocalFallback = (): PublicQuoteSnapshot | null => {
    try {
      const map = JSON.parse(localStorage.getItem(PUBLIC_LOCAL_KEY) || '{}') as Record<
        string,
        PublicQuoteSnapshot
      >;
      const entry = map[safeId];
      if (!entry) return null;
      const { viewTelemetry: _omitLegacyTelemetry, ...publicSafeEntry } = entry;
      return normalizePublicQuoteSnapshot(publicSafeEntry);
    } catch {
      return null;
    }
  };

  const fetchServerMirror = async (): Promise<PublicQuoteSnapshot | null> => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`/api/public-quotes/${encodeURIComponent(safeId)}`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      window.clearTimeout(timer);
      if (!res.ok) return null;
      const json = (await res.json()) as Partial<PublicQuoteSnapshot>;
      return normalizePublicQuoteSnapshot(json);
    } catch {
      return null;
    }
  };

  const fetchFirestorePublic = async (): Promise<PublicQuoteSnapshot | null> => {
    try {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(safeId)) return null;
      const fetchPromise = getDoc(doc(db, 'public_quotes', safeId));
      const timeoutPromise = new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), 5000);
      });
      const snap = await Promise.race([fetchPromise, timeoutPromise]);

      if (snap && snap.exists()) {
        const d = snap.data();
        return normalizePublicQuoteSnapshot({
          shareId: String(d.shareId || safeId),
          ownerId: String(d.ownerId || ''),
          quoteNumber: String(d.quoteNumber || ''),
          quoteData: d.quoteData as Quotation,
          presetData: d.presetData as TemplatePreset,
          verificationConfig: {
            ...DEFAULT_QR_VERIFICATION,
            ...(d.verificationConfig || {}),
          },
          createdAt: timestampToIso(d.createdAt),
          updatedAt: timestampToIso(d.updatedAt),
        });
      }
      return null;
    } catch {
      return null;
    }
  };

  // Query server mirror and Firestore concurrently so ?quote= / ?invoice= / ?notice= renders instantaneously
  const serverPromise = fetchServerMirror();
  const firestorePromise = fetchFirestorePublic();

  const serverSnap = await serverPromise;
  const localSnap = readLocalFallback();
  if (serverSnap) {
    // Allow a brief 350ms window for Firestore in case it holds a newer revision
    const quickFirestore = await Promise.race([
      firestorePromise,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 350)),
    ]);
    let freshest = serverSnap;
    if (
      quickFirestore &&
      quickFirestore.updatedAt &&
      (!freshest.updatedAt || quickFirestore.updatedAt > freshest.updatedAt)
    ) {
      freshest = quickFirestore;
    }
    if (
      localSnap &&
      localSnap.updatedAt &&
      (!freshest.updatedAt || localSnap.updatedAt > freshest.updatedAt)
    ) {
      freshest = localSnap;
    }
    return freshest;
  }

  // If we already have a valid local snapshot, don't hang 5s waiting on slow Firestore
  if (localSnap) {
    const quickFirestore = await Promise.race([
      firestorePromise,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 450)),
    ]);
    if (
      quickFirestore &&
      quickFirestore.updatedAt &&
      (!localSnap.updatedAt || quickFirestore.updatedAt > localSnap.updatedAt)
    ) {
      return quickFirestore;
    }
    return localSnap;
  }

  const firestoreSnap = await firestorePromise;
  if (firestoreSnap) {
    return firestoreSnap;
  }

  return null;
}

/**
 * Fetches private viewer telemetry strictly for the signed-in Workspace owner.
 * Uses the authenticated owner-only server endpoint `/api/quotes/:shareId/telemetry`
 * with fallback to owner-only Firestore `users/{ownerId}/quote_telemetry/{shareId}`.
 * Never callable from unauthenticated Public QR Portal views.
 */
export async function fetchOwnerQuoteTelemetry(
  ownerId: string,
  shareId: string
): Promise<PublicViewTelemetry | null> {
  const safeId = String(shareId || '').trim();
  const safeOwnerId = String(ownerId || '').trim();
  if (!safeId || !/^[a-zA-Z0-9_-]{1,128}$/.test(safeId)) return null;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    const res = await authFetch(`/api/quotes/${encodeURIComponent(safeId)}/telemetry`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });
    window.clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        viewTelemetry?: Partial<PublicViewTelemetry> | null;
      };
      const normalized = normalizeViewTelemetry(json?.viewTelemetry ?? null);
      if (normalized) return normalized;
    }
  } catch {
    // Fallback to owner-only Firestore path below
  }

  if (!safeOwnerId || !/^[a-zA-Z0-9_-]{1,128}$/.test(safeOwnerId)) {
    return null;
  }

  try {
    const snap = await Promise.race([
      getDoc(doc(db, 'users', safeOwnerId, 'quote_telemetry', safeId)),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
    ]);
    if (snap && snap.exists()) {
      const d = snap.data();
      return normalizeViewTelemetry(d as Partial<PublicViewTelemetry>) ?? null;
    }
  } catch {
    // Non-fatal; owner telemetry simply unavailable offline
  }

  return null;
}

export interface PropagateQrConfigResult {
  updatedLocalCount: number;
  updatedServerCount: number;
  updatedCloudCount: number;
  totalTargetLinks: number;
}

/**
 * Propagates updated Public QR Portal `verificationConfig` live to ALL existing
 * published Quotations, Invoices, and Notices across localStorage, the server mirror,
 * and Firestore `public_quotes/{shareId}` — strictly preserving every existing shareId,
 * URL, and QR code with zero regeneration required.
 */
export async function propagateQrVerificationConfigToAllPublicDocs(
  ownerId: string,
  quotations: ReadonlyArray<Pick<Quotation, 'publicShareId' | 'ownerId'>>,
  nextConfig: QrVerificationConfig,
  isAuthenticated: boolean,
  extraShareIds: ReadonlyArray<string | undefined | null> = []
): Promise<PropagateQrConfigResult> {
  const normalizedConfig = normalizeQrVerificationConfig(nextConfig);
  const cleanConfig = stripUndefined(normalizedConfig);
  const nowIso = new Date().toISOString();
  const activeOwner = auth.currentUser?.uid || ownerId;

  // 1. Read & patch all same-browser cached public snapshots in-place (preserving shareId & createdAt)
  let localMap: Record<string, PublicQuoteSnapshot> = {};
  try {
    const raw = JSON.parse(localStorage.getItem(PUBLIC_LOCAL_KEY) || '{}');
    if (raw && typeof raw === 'object') {
      localMap = raw as Record<string, PublicQuoteSnapshot>;
    }
  } catch {
    localMap = {};
  }

  const targetShareIds = collectPropagatableShareIds(
    quotations,
    localMap,
    activeOwner,
    extraShareIds
  );

  let updatedLocalCount = 0;
  try {
    const { nextMap, updatedShareIds } = applyVerificationConfigToSnapshotMap(
      localMap,
      targetShareIds,
      normalizedConfig,
      nowIso
    );
    updatedLocalCount = updatedShareIds.length;
    if (updatedLocalCount > 0) {
      localStorage.setItem(PUBLIC_LOCAL_KEY, JSON.stringify(nextMap));
    }
  } catch {
    // Ignore local storage quota errors
  }

  // 2. Patch all matching snapshots in the Express server mirror in-place
  const serverSyncPromise = (async (): Promise<number> => {
    if (!isAuthenticated || !auth.currentUser) return 0;
    try {
      const headers = buildPublicQuoteExtraHeaders();
      const storedTokens = readStoredOwnerTokens();
      const ownerTokens: Record<string, string> = {};
      for (const sid of targetShareIds) {
        if (storedTokens[sid]) {
          ownerTokens[sid] = storedTokens[sid];
        }
      }
      const res = await authFetch('/api/public-quotes/sync-verification-config', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ownerId: activeOwner,
          shareIds: targetShareIds,
          ownerTokens,
          verificationConfig: cleanConfig,
        }),
      });
      if (!res.ok) return 0;
      const json = (await res.json()) as { updatedCount?: number };
      return Number(json.updatedCount) || 0;
    } catch {
      return 0;
    }
  })();

  // 3. Patch all existing Firestore `public_quotes/{shareId}` documents owned by this user in-place
  const firestoreSyncPromise = (async (): Promise<number> => {
    if (!isAuthenticated || !auth.currentUser || targetShareIds.length === 0) return 0;
    const currentUser = auth.currentUser;
    const uid = currentUser.uid;
    await currentUser.getIdToken(false).catch(() => {});

    let updatedCloud = 0;
    const chunkSize = 8;
    for (let i = 0; i < targetShareIds.length; i += chunkSize) {
      const chunk = targetShareIds.slice(i, i + chunkSize);
      const results = await Promise.all(
        chunk.map(async (shareId) => {
          try {
            const ref = doc(db, 'public_quotes', shareId);
            const snap = await getDoc(ref);
            if (!snap.exists() || snap.data()?.ownerId !== uid) return false;
            await updateDoc(ref, {
              verificationConfig: cleanConfig,
              updatedAt: serverTimestamp(),
            });
            return true;
          } catch {
            return false;
          }
        })
      );
      updatedCloud += results.filter(Boolean).length;
    }
    return updatedCloud;
  })();

  const [updatedServerCount, updatedCloudCount] = await Promise.all([
    serverSyncPromise,
    firestoreSyncPromise,
  ]);

  return {
    updatedLocalCount,
    updatedServerCount,
    updatedCloudCount,
    totalTargetLinks: targetShareIds.length,
  };
}

/**
 * Permanently revokes a published Quotation or Notice public verification link
 * across localStorage cache, the Express server mirror, and Firestore `public_quotes/{shareId}`.
 * Ensures deleted links immediately resolve to `Quotation Unavailable` or `Notice Unavailable`.
 */
export async function revokePublicQuoteSnapshot(
  shareId: string | undefined | null,
  isAuthenticated: boolean
): Promise<void> {
  const safeId = String(shareId || '').trim();
  if (!safeId || !/^[a-zA-Z0-9_-]{1,128}$/.test(safeId)) return;

  // 1. Remove from same-browser local cache immediately
  try {
    const map = JSON.parse(localStorage.getItem(PUBLIC_LOCAL_KEY) || '{}') as Record<
      string,
      PublicQuoteSnapshot
    >;
    if (safeId in map) {
      delete map[safeId];
      localStorage.setItem(PUBLIC_LOCAL_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage errors
  }

  // 2. Remove from server-side mirror (sending auth/owner token)
  const serverDelete = (async () => {
    if (!isAuthenticated && !readStoredOwnerTokens()[safeId]) return;
    try {
      const headers = buildPublicQuoteExtraHeaders(safeId);
      const res = await authFetch(`/api/public-quotes/${encodeURIComponent(safeId)}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        removeStoredOwnerToken(safeId);
      }
    } catch {
      // Non-fatal
    }
  })();

  // 3. Remove from Firestore public_quotes/{shareId} when authenticated
  const firestoreDelete = (async () => {
    if (!isAuthenticated || !auth.currentUser) return;
    try {
      const ref = doc(db, 'public_quotes', safeId);
      const snap = await getDoc(ref);
      if (snap.exists() && snap.data()?.ownerId === auth.currentUser.uid) {
        await deleteDoc(ref);
      }
    } catch {
      // Non-fatal if doc was never published to Firestore
    }
  })();

  await Promise.all([serverDelete, firestoreDelete]);
}




