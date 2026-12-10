import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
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
  BrandAsset,
  CatalogItem,
  ConflictStrategy,
  Customer,
  EmailTemplate,
  OfflineMutation,
  PublicQuoteSnapshot,
  QrVerificationConfig,
  Quotation,
  TemplatePreset,
  UserProfile,
} from '../types';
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
} from '../utils/publicQuoteNormalizer';
import {
  applyVerificationConfigToSnapshotMap,
  collectPropagatableShareIds,
} from '../utils/qrPortalSync';
import { normalizeGlobalDocumentDefaults } from '../utils/documentSettings';

const LOCAL_PREFIX = 'wings_erp_cache_v1_';
const PUBLIC_LOCAL_KEY = 'wings_public_quotes_v1';
const OFFLINE_QUEUE_PREFIX = 'wings_offline_queue_v1_';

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
      if (k && k.startsWith(LOCAL_PREFIX)) {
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

export interface AuthWorkspaceCallbacks {
  onSignedOut: (hadPreviousUser: boolean) => void;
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
 * hydrates the verified ID token, prevents overlapping session race conditions,
 * wipes local caches on sign-out / account switch, and subscribes to private Firestore data.
 */
export class WorkspaceDataManager {
  private currentUid: string | null = null;
  private sessionSeq = 0;
  private unsubAuth: (() => void) | null = null;
  private unsubCollections: (() => void) | null = null;

  private teardownCollections() {
    if (this.unsubCollections) {
      this.unsubCollections();
      this.unsubCollections = null;
    }
  }

  public start(callbacks: AuthWorkspaceCallbacks): () => void {
    this.stop();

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
          // Hydrate the Firebase ID token first so Firestore rules see email_verified=true immediately
          await user.getIdToken(false).catch(() => {});
          if (mySeq !== this.sessionSeq) return;

          const ensuredProfile = await ensureUserWorkspaceInFirestore(
            user.uid,
            user.email || '',
            user.displayName || 'Wings Account',
            user.photoURL || ''
          );
          if (mySeq !== this.sessionSeq) return;

          const initialPresets = buildDefaultPresets(user.uid);
          callbacks.onUserInitialized(user, ensuredProfile, initialPresets);

          const attachLiveSubscriptions = () => {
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
          };
          attachLiveSubscriptions();
        } catch (err) {
          if (mySeq !== this.sessionSeq) return;
          // Ensure the user can still enter their clean profile even if transient Firestore sync failed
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
          // Still subscribe to live collections when offline so cloud data hydrates automatically on reconnect
          if (isFirestoreOfflineError(err)) {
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
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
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
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, itemsPath);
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
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, customersPath);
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
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, presetsPath);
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
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, assetsPath);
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
            createdAt: timestampToIso(d.createdAt),
            updatedAt: timestampToIso(d.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        handlers.onQuotations(list);
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, quotesPath);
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
          if (!isFirestoreOfflineError(err)) {
            handleFirestoreError(err, OperationType.LIST, emailTplsPath);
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
const PUBLIC_OWNER_TOKENS_KEY = 'wings_public_quote_owner_tokens_v1';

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

async function buildPublicQuoteAuthHeaders(
  shareId?: string
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken(false).catch(() => '');
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    }
  } catch {
    // Proceed without Bearer token in guest/offline mode
  }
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
      const headers = await buildPublicQuoteAuthHeaders(snapToSave.shareId);
      const res = await fetch('/api/public-quotes', {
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

  if (!isAuthenticated || !currentUser) {
    saveLocalCopy(baseSnapshot);
    const mirrored = await pushToServerMirror(baseSnapshot);
    return {
      shareId: baseSnapshot.shareId,
      syncedToCloud: mirrored,
      notice: mirrored
        ? undefined
        : 'Saved to local preview cache. Sign in with your account to sync globally.',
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
      return normalizePublicQuoteSnapshot(map[safeId]);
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
    try {
      const headers = await buildPublicQuoteAuthHeaders();
      const storedTokens = readStoredOwnerTokens();
      const ownerTokens: Record<string, string> = {};
      for (const sid of targetShareIds) {
        if (storedTokens[sid]) {
          ownerTokens[sid] = storedTokens[sid];
        }
      }
      const res = await fetch('/api/public-quotes/sync-verification-config', {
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
    try {
      const headers = await buildPublicQuoteAuthHeaders(safeId);
      const res = await fetch(`/api/public-quotes/${encodeURIComponent(safeId)}`, {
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


