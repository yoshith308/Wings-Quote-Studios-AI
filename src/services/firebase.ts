import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  reauthenticateWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  updateProfile,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  type User,
} from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { formatFriendlyFirestoreError } from '../utils/firestoreErrors';

export interface FirebaseConfigValidation {
  valid: boolean;
  projectId: string;
  firestoreDatabaseId: string;
  oAuthClientId: string;
  issues: string[];
}

export function validateFirebaseConfig(
  cfg: Record<string, unknown> = firebaseConfig as Record<string, unknown>
): FirebaseConfigValidation {
  const issues: string[] = [];
  const projectId = String(cfg.projectId || '').trim();
  const apiKey = String(cfg.apiKey || '').trim();
  const authDomain = String(cfg.authDomain || '').trim();
  const firestoreDatabaseId = String(cfg.firestoreDatabaseId || '').trim();
  const messagingSenderId = String(cfg.messagingSenderId || '').trim();
  const oAuthClientId = String(cfg.oAuthClientId || '').trim();

  if (!projectId || projectId === 'remixed-project-id') {
    issues.push('Missing or placeholder Firebase projectId in firebase-applet-config.json.');
  }
  if (!apiKey) {
    issues.push('Missing Firebase apiKey in firebase-applet-config.json.');
  }
  if (!authDomain || !authDomain.includes('.')) {
    issues.push('Invalid Firebase authDomain in firebase-applet-config.json.');
  }
  if (!firestoreDatabaseId) {
    issues.push('Missing firestoreDatabaseId in firebase-applet-config.json.');
  }
  if (!oAuthClientId) {
    issues.push('Missing oAuthClientId in firebase-applet-config.json.');
  } else if (!oAuthClientId.endsWith('.apps.googleusercontent.com')) {
    issues.push('oAuthClientId must end with .apps.googleusercontent.com.');
  } else if (messagingSenderId && !oAuthClientId.startsWith(`${messagingSenderId}-`)) {
    issues.push(
      `oAuthClientId project prefix does not match Firebase messagingSenderId (${messagingSenderId}).`
    );
  }

  return {
    valid: issues.length === 0,
    projectId,
    firestoreDatabaseId,
    oAuthClientId,
    issues,
  };
}

export const firebaseConfigStatus = validateFirebaseConfig();

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

function createResilientFirestore(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  // Force HTTPS long-polling so proxied/sandboxed/iframe networks never stall on
  // buffered WebChannel streams for 10 seconds and drop into offline mode.
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      databaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          ignoreUndefinedProperties: true,
          localCache: memoryLocalCache(),
        },
        databaseId
      );
    } catch {
      return getFirestore(app, databaseId);
    }
  }
}

export const db = createResilientFirestore();
export const auth = getAuth(app);

// Reinforce browserLocalPersistence non-blockingly so signed-in sessions survive reloads
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore persistence errors in restricted third-party iframe / private browsing modes
});

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

// Standard OpenID Google Sign-In/Sign-Up provider (never attach restricted Gmail scopes on login)
const googleSignInProvider = new GoogleAuthProvider();
googleSignInProvider.addScope('openid');
googleSignInProvider.addScope('email');
googleSignInProvider.addScope('profile');
googleSignInProvider.setCustomParameters({ prompt: 'select_account' });

// Dedicated on-demand Gmail send provider — only invoked when user explicitly clicks "Email via Gmail"
const gmailConsentProvider = new GoogleAuthProvider();
gmailConsentProvider.addScope(GMAIL_SEND_SCOPE);
gmailConsentProvider.setCustomParameters({ prompt: 'consent' });

// In-memory OAuth access token cache only (never stored in localStorage/sessionStorage)
const GMAIL_TOKEN_TTL_MS = 50 * 60 * 1000;
let cachedGmailAccessToken: string | null = null;
let cachedGmailAccessTokenExpiresAt = 0;
let isSigningIn = false;

export function clearCachedGmailAccessToken(): void {
  cachedGmailAccessToken = null;
  cachedGmailAccessTokenExpiresAt = 0;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function extractFriendlyErrorMessage(error: unknown, fallback: string): string {
  return formatFriendlyFirestoreError(error, fallback);
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error || '');

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'The Google sign-in window was closed before completing sign-in. Click the button again to continue.';
    case 'auth/cancelled-popup-request':
      return 'Another Google sign-in window is already open. Complete or close it, then try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Allow popups for this site and click Sign in with Google again.';
    case 'auth/unauthorized-domain':
      return `This domain (${typeof window !== 'undefined' ? window.location.hostname : 'preview'}) is not authorized in Firebase Authentication. You can use Open Clean Local Workspace now, or add this domain under Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/network-request-failed':
      return 'Network error while reaching Google Authentication. Check your connection and retry.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled on the Firebase project yet. Enable Google under Firebase Console → Authentication → Sign-in method.';
    case 'auth/invalid-api-key':
      return 'The Firebase API key in firebase-applet-config.json is invalid.';
    case 'auth/internal-error':
      return 'Google authentication encountered a temporary internal error. Ensure popups and third-party cookies for accounts.google.com are allowed, then retry.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email address or password. Double-check your credentials or create a new account.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign In or use One-Click Google Sign-In.';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 6 characters).';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many login attempts. Please wait a moment before trying again.';
    default:
      if (rawMessage.includes('access_denied')) {
        return 'Google sign-in permission was declined. Approve the Google account prompt to sign in.';
      }
      return rawMessage || 'Unable to complete sign-in. Please try again.';
  }
}

// Mandatory startup connectivity check
async function testConnection() {
  if (!firebaseConfigStatus.valid) {
    console.error('Invalid Firebase config:', firebaseConfigStatus.issues.join(' '));
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      clearCachedGmailAccessToken();
    }
    callback(user);
  });
}

export async function signInWithGoogleOneClick(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  if (!firebaseConfigStatus.valid) {
    throw new Error(
      `Firebase OAuth configuration issue: ${firebaseConfigStatus.issues.join(' ')}`
    );
  }
  if (isSigningIn) {
    throw new Error('Google sign-in is already in progress. Check the popup window.');
  }
  isSigningIn = true;
  try {
    // Invoke signInWithPopup synchronously on the click gesture so browsers never block the popup
    const result = await signInWithPopup(auth, googleSignInProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    return { user: result.user, accessToken: credential?.accessToken ?? null };
  } catch (error) {
    throw new Error(formatFirebaseAuthError(error));
  } finally {
    isSigningIn = false;
  }
}

export async function requestGmailAccessToken(): Promise<string | null> {
  const existing = getCachedGmailAccessToken();
  if (existing) return existing;
  isSigningIn = true;
  try {
    const currentUser = auth.currentUser;
    const hasGoogleProvider = Boolean(
      currentUser?.providerData?.some((p) => p.providerId === 'google.com')
    );

    let result;
    if (currentUser && hasGoogleProvider) {
      try {
        result = await reauthenticateWithPopup(currentUser, gmailConsentProvider);
      } catch (reauthErr) {
        const code =
          typeof reauthErr === 'object' && reauthErr !== null && 'code' in reauthErr
            ? String((reauthErr as { code?: unknown }).code || '')
            : '';
        if (
          code === 'auth/user-mismatch' ||
          code === 'auth/credential-already-in-use' ||
          code === 'auth/provider-already-linked' ||
          code === 'auth/operation-not-allowed'
        ) {
          throw new Error(
            'Please select the same Google account you signed in with to authorize direct Gmail sending.'
          );
        }
        throw reauthErr;
      }
    } else {
      // Guest or Email/Password user: avoid provider-mismatch failure in reauthenticateWithPopup
      result = await signInWithPopup(auth, gmailConsentProvider);
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    if (token) {
      cachedGmailAccessToken = token;
      cachedGmailAccessTokenExpiresAt = Date.now() + GMAIL_TOKEN_TTL_MS;
    } else {
      clearCachedGmailAccessToken();
    }
    return token;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Please select the same Google')) {
      throw error;
    }
    throw new Error(formatFirebaseAuthError(error));
  } finally {
    isSigningIn = false;
  }
}

export function getCachedGmailAccessToken(): string | null {
  if (!cachedGmailAccessToken) return null;
  if (Date.now() >= cachedGmailAccessTokenExpiresAt) {
    clearCachedGmailAccessToken();
    return null;
  }
  return cachedGmailAccessToken;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  if (!firebaseConfigStatus.valid) {
    throw new Error(`Firebase configuration issue: ${firebaseConfigStatus.issues.join(' ')}`);
  }
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    return cred.user;
  } catch (error) {
    throw new Error(formatFirebaseAuthError(error));
  }
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  if (!firebaseConfigStatus.valid) {
    throw new Error(`Firebase configuration issue: ${firebaseConfigStatus.issues.join(' ')}`);
  }
  try {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 120) }).catch(
        () => {}
      );
    }
    await sendEmailVerification(cred.user).catch(() => {});
    return cred.user;
  } catch (error) {
    throw new Error(formatFirebaseAuthError(error));
  }
}

export async function resendVerificationEmail(): Promise<void> {
  if (auth.currentUser && !auth.currentUser.emailVerified) {
    await sendEmailVerification(auth.currentUser);
  }
}

export async function signOutAccount(): Promise<void> {
  clearCachedGmailAccessToken();
  await firebaseSignOut(auth);
}
