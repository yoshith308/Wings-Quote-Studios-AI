import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  signInWithPopup,
  reauthenticateWithPopup,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  applyActionCode,
  checkActionCode,
  updateProfile,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  multiFactor,
  PhoneAuthProvider,
  PhoneMultiFactorGenerator,
  RecaptchaVerifier,
  linkWithPhoneNumber,
  updatePhoneNumber,
  getMultiFactorResolver,
  type ConfirmationResult,
  type MultiFactorError,
  type MultiFactorInfo,
  type MultiFactorResolver,
  type PhoneMultiFactorInfo,
  type User,
  type UserCredential,
} from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
  computeCooldownRemainingSec,
} from '../utils/accessApproval';
import { formatFriendlyFirestoreError } from '../utils/firestoreErrors';
import {
  maskPhoneNumber,
  normalizeInternationalPhone,
  sanitizeSmsOtpCode,
  validateInternationalPhone,
  validateSmsOtpCode,
} from '../utils/mfaPhoneUtils';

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

function canUseIndexedDbSafely(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.indexedDB);
  } catch {
    return false;
  }
}

function createResilientFirestore(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  // Force HTTPS long-polling so proxied/sandboxed/iframe networks never stall on
  // buffered WebChannel streams for 10 seconds and drop into offline mode.
  if (canUseIndexedDbSafely()) {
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
      // Fall back cleanly to in-memory cache when persistent IndexedDB is blocked in iframes
    }
  }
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

export function formatFirebaseAuthError(
  error: unknown,
  context: 'auth' | 'mfa' = 'auth'
): string {
  const code = getFirebaseErrorCode(error);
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
      if (context === 'mfa') {
        return 'SMS Two-Step Verification is not enabled on this Firebase project yet. Enable SMS Multi-Factor Authentication under Firebase Console → Authentication → Settings → Multi-factor authentication (requires Identity Platform / Blaze plan).';
      }
      return 'This sign-in method is not enabled on the Firebase project yet. Enable it under Firebase Console → Authentication → Sign-in method.';
    case 'auth/requires-recent-login':
      return 'For your security, please confirm your recent sign-in before enrolling or updating SMS Two-Step Verification.';
    case 'auth/unverified-email':
      return 'Please verify your email address before enrolling in SMS Two-Step Verification.';
    case 'auth/invalid-phone-number':
    case 'auth/missing-phone-number':
      return 'Please enter a valid mobile number in international format (for example, +94 77 123 4567).';
    case 'auth/invalid-verification-code':
    case 'auth/missing-verification-code':
      return 'The 6-digit SMS verification code is incorrect. Double-check the message and try again.';
    case 'auth/code-expired':
    case 'auth/session-expired':
      return 'That SMS verification code has expired. Please request a new code and try again.';
    case 'auth/quota-exceeded':
      return 'The SMS verification quota for this Firebase project was reached temporarily. Please try again later.';
    case 'auth/maximum-second-factor-count-exceeded':
      return 'This account already has the maximum number of Two-Step Verification methods enrolled.';
    case 'auth/second-factor-already-in-use':
      return 'This mobile number is already enrolled for Two-Step Verification on your account.';
    case 'auth/captcha-check-failed':
      return 'Security verification failed. Please retry sending the SMS verification code.';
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
      return 'Too many verification attempts. Please wait a moment before trying again.';
    default:
      if (rawMessage.includes('access_denied')) {
        return 'Google sign-in permission was declined. Approve the Google account prompt to sign in.';
      }
      return rawMessage || 'Unable to complete authentication. Please try again.';
  }
}

export function getFirebaseErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code || '')
    : '';
}

export class FirebaseAuthActionError extends Error {
  public readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'FirebaseAuthActionError';
    this.code = code;
  }
}

export function isRequiresRecentLoginError(error: unknown): boolean {
  return getFirebaseErrorCode(error) === 'auth/requires-recent-login';
}

export interface MfaSignInChallengeResult {
  mfaRequired: true;
  resolver: MultiFactorResolver;
}

export type GoogleSignInResult =
  | {
      mfaRequired: false;
      user: User;
      accessToken: string | null;
    }
  | MfaSignInChallengeResult;

export type EmailSignInResult =
  | {
      mfaRequired: false;
      user: User;
    }
  | MfaSignInChallengeResult;

export function isMfaChallengeResult(value: unknown): value is MfaSignInChallengeResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    'mfaRequired' in value &&
    (value as { mfaRequired?: unknown }).mfaRequired === true &&
    'resolver' in value &&
    Boolean((value as { resolver?: unknown }).resolver)
  );
}

if (!firebaseConfigStatus.valid) {
  console.error('Invalid Firebase config:', firebaseConfigStatus.issues.join(' '));
}

export function subscribeAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      clearCachedGmailAccessToken();
    }
    callback(user);
  });
}

export async function signInWithGoogleOneClick(): Promise<GoogleSignInResult> {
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
    return {
      mfaRequired: false,
      user: result.user,
      accessToken: credential?.accessToken ?? null,
    };
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    if (code === 'auth/multi-factor-auth-required') {
      const resolver = getMultiFactorResolver(auth, error as MultiFactorError);
      return { mfaRequired: true, resolver };
    }
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error), code);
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

export async function signInWithEmail(
  email: string,
  password: string
): Promise<EmailSignInResult> {
  if (!firebaseConfigStatus.valid) {
    throw new Error(`Firebase configuration issue: ${firebaseConfigStatus.issues.join(' ')}`);
  }
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    return { mfaRequired: false, user: cred.user };
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    if (code === 'auth/multi-factor-auth-required') {
      const resolver = getMultiFactorResolver(auth, error as MultiFactorError);
      return { mfaRequired: true, resolver };
    }
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error), code);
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

export async function reloadCurrentUserVerification(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) return false;
  await user.reload();
  await user.getIdToken(true);
  return Boolean(auth.currentUser?.emailVerified);
}

// ============================================================================
// Firebase Web v13 Multi-Factor Authentication (Required SMS 2-Step Verification)
// ============================================================================

export interface EnrolledSmsFactor {
  uid: string;
  displayName: string;
  phoneNumber: string;
  maskedPhoneNumber: string;
  enrollmentTime: string;
}

const activeRecaptchaVerifiers = new Map<string, RecaptchaVerifier>();

export function clearMfaRecaptcha(containerId?: string): void {
  if (containerId) {
    const existing = activeRecaptchaVerifiers.get(containerId);
    if (existing) {
      try {
        existing.clear();
      } catch {
        // Ignore cleanup errors if DOM element was already unmounted
      }
      activeRecaptchaVerifiers.delete(containerId);
    }
    if (typeof document !== 'undefined') {
      const el = document.getElementById(containerId);
      if (el) el.innerHTML = '';
    }
    return;
  }

  for (const [id, verifier] of activeRecaptchaVerifiers.entries()) {
    try {
      verifier.clear();
    } catch {
      // Ignore cleanup errors
    }
    if (typeof document !== 'undefined') {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '';
    }
    activeRecaptchaVerifiers.delete(id);
  }
}

export function clearRecaptchaVerifier(containerId?: string): void {
  clearMfaRecaptcha(containerId);
}

function createInvisibleRecaptchaVerifier(containerId: string): RecaptchaVerifier {
  clearMfaRecaptcha(containerId);
  if (typeof document !== 'undefined') {
    const el = document.getElementById(containerId);
    if (!el) {
      throw new Error('Security verification container is not ready. Please try again.');
    }
  }
  const verifier = new RecaptchaVerifier(auth, containerId, {
    size: 'invisible',
    'expired-callback': () => {
      clearMfaRecaptcha(containerId);
    },
  });
  activeRecaptchaVerifiers.set(containerId, verifier);
  return verifier;
}

export function getEnrolledSmsFactors(
  user: User | null = auth.currentUser
): PhoneMultiFactorInfo[] {
  if (!user) return [];
  try {
    const enrolled = multiFactor(user).enrolledFactors || [];
    return enrolled.filter(
      (f: MultiFactorInfo): f is PhoneMultiFactorInfo =>
        f.factorId === PhoneMultiFactorGenerator.FACTOR_ID
    );
  } catch {
    return [];
  }
}

export function hasEnrolledSmsMfa(user: User | null = auth.currentUser): boolean {
  return getEnrolledSmsFactors(user).length > 0;
}

export function getEnrolledMfaFactors(
  user: User | null = auth.currentUser
): EnrolledSmsFactor[] {
  return getEnrolledSmsFactors(user).map((phoneFactor) => {
    const phoneNumber = phoneFactor.phoneNumber || '';
    return {
      uid: phoneFactor.uid,
      displayName: phoneFactor.displayName || 'Primary Mobile',
      phoneNumber,
      maskedPhoneNumber: maskPhoneNumber(phoneNumber),
      enrollmentTime: phoneFactor.enrollmentTime || '',
    };
  });
}

export async function startSmsMfaEnrollment(
  phoneNumber: string,
  recaptchaContainerId: string
): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to your account before enabling SMS Two-Step Verification.');
  }
  if (!user.emailVerified) {
    throw new FirebaseAuthActionError(
      'Please verify your email address before enrolling in SMS Two-Step Verification.',
      'auth/unverified-email'
    );
  }
  const phoneErr = validateInternationalPhone(phoneNumber);
  if (phoneErr) {
    throw new FirebaseAuthActionError(phoneErr, 'auth/invalid-phone-number');
  }
  const normalizedPhone = normalizeInternationalPhone(phoneNumber);

  try {
    const verifier = createInvisibleRecaptchaVerifier(recaptchaContainerId);
    const session = await multiFactor(user).getSession();
    const provider = new PhoneAuthProvider(auth);
    const verificationId = await provider.verifyPhoneNumber(
      { phoneNumber: normalizedPhone, session },
      verifier
    );
    return verificationId;
  } catch (error) {
    clearMfaRecaptcha(recaptchaContainerId);
    const code = getFirebaseErrorCode(error);
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'mfa'), code);
  }
}

export async function completeSmsMfaEnrollment(
  verificationId: string,
  verificationCode: string,
  displayName = 'Primary Mobile'
): Promise<EnrolledSmsFactor[]> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Your session expired. Please sign in again to finish 2FA setup.');
  }
  const codeErr = validateSmsOtpCode(verificationCode);
  if (codeErr) {
    throw new FirebaseAuthActionError(codeErr, 'auth/invalid-verification-code');
  }
  const cleanedCode = sanitizeSmsOtpCode(verificationCode);

  try {
    const cred = PhoneAuthProvider.credential(verificationId, cleanedCode);
    const assertion = PhoneMultiFactorGenerator.assertion(cred);
    await multiFactor(user).enroll(assertion, displayName.trim().slice(0, 60) || 'Primary Mobile');
    await user.getIdToken(true);
    await user.reload().catch(() => {});
    clearMfaRecaptcha();
    return getEnrolledMfaFactors(auth.currentUser);
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'mfa'), code);
  }
}

export async function startSmsMfaSignIn(
  resolver: MultiFactorResolver,
  hintIndex: number,
  recaptchaContainerId: string
): Promise<string> {
  const selectedHint = resolver.hints[hintIndex];
  if (!selectedHint || selectedHint.factorId !== PhoneMultiFactorGenerator.FACTOR_ID) {
    throw new Error('Selected Two-Step Verification factor is not an SMS phone factor.');
  }

  try {
    const verifier = createInvisibleRecaptchaVerifier(recaptchaContainerId);
    const provider = new PhoneAuthProvider(auth);
    const verificationId = await provider.verifyPhoneNumber(
      {
        multiFactorHint: selectedHint,
        session: resolver.session,
      },
      verifier
    );
    return verificationId;
  } catch (error) {
    clearMfaRecaptcha(recaptchaContainerId);
    const code = getFirebaseErrorCode(error);
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'mfa'), code);
  }
}

export async function completeSmsMfaSignIn(
  resolver: MultiFactorResolver,
  verificationId: string,
  verificationCode: string
): Promise<UserCredential> {
  const codeErr = validateSmsOtpCode(verificationCode);
  if (codeErr) {
    throw new FirebaseAuthActionError(codeErr, 'auth/invalid-verification-code');
  }
  const cleanedCode = sanitizeSmsOtpCode(verificationCode);

  try {
    const cred = PhoneAuthProvider.credential(verificationId, cleanedCode);
    const assertion = PhoneMultiFactorGenerator.assertion(cred);
    const userCredential = await resolver.resolveSignIn(assertion);
    clearMfaRecaptcha();
    return userCredential;
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'mfa'), code);
  }
}

export async function unenrollSmsMfaFactor(factorUid: string): Promise<EnrolledSmsFactor[]> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to manage Two-Step Verification.');
  }
  const smsFactors = getEnrolledSmsFactors(user);
  if (smsFactors.length <= 1) {
    throw new Error(
      'SMS Two-Step Verification is required for all accounts. Add a backup phone number before removing this one.'
    );
  }
  try {
    await multiFactor(user).unenroll(factorUid);
    await user.getIdToken(true).catch(() => {});
    await user.reload().catch(() => {});
    return getEnrolledMfaFactors(auth.currentUser);
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'mfa'), code);
  }
}

export async function reauthenticateCurrentUserWithGoogle(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No signed-in user to re-authenticate.');
  }
  try {
    await reauthenticateWithPopup(user, googleSignInProvider);
    await user.getIdToken(true).catch(() => {});
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'auth'), code);
  }
}

export async function reauthenticateCurrentUserWithPassword(password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('No email account is currently signed in.');
  }
  if (!password) {
    throw new Error('Please enter your account password to re-authenticate.');
  }
  try {
    const cred = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, cred);
    await user.getIdToken(true).catch(() => {});
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'auth'), code);
  }
}

export function getResolverSmsHints(resolver: MultiFactorResolver): Array<{
  hintIndex: number;
  uid: string;
  displayName: string;
  phoneNumber: string;
  maskedPhoneNumber: string;
}> {
  const results: Array<{
    hintIndex: number;
    uid: string;
    displayName: string;
    phoneNumber: string;
    maskedPhoneNumber: string;
  }> = [];
  resolver.hints.forEach((hint, index) => {
    if (hint.factorId === PhoneMultiFactorGenerator.FACTOR_ID) {
      const phoneHint = hint as PhoneMultiFactorInfo;
      const phoneNumber = phoneHint.phoneNumber || '';
      results.push({
        hintIndex: index,
        uid: phoneHint.uid,
        displayName: phoneHint.displayName || 'Enrolled Mobile',
        phoneNumber,
        maskedPhoneNumber: maskPhoneNumber(phoneNumber),
      });
    }
  });
  return results;
}

export type { MultiFactorResolver, MultiFactorInfo, PhoneMultiFactorInfo, UserCredential };

const VERIFICATION_LINK_SENT_KEY_PREFIX = 'wings_verify_link_sent_at_v1:';

function getVerificationCooldownStorageKey(identifier?: string | null): string | null {
  const user = auth.currentUser;
  const raw = String(identifier || user?.uid || user?.email || '')
    .trim()
    .toLowerCase();
  return raw ? `${VERIFICATION_LINK_SENT_KEY_PREFIX}${raw}` : null;
}

export function recordVerificationLinkSent(
  identifier?: string | null,
  sentAtMs: number = Date.now()
): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  const key = getVerificationCooldownStorageKey(identifier);
  if (!key) return;
  try {
    window.sessionStorage.setItem(key, String(sentAtMs));
    // Also mirror by email so lookups by either uid or email match cleanly
    const email = auth.currentUser?.email?.trim().toLowerCase();
    if (email) {
      window.sessionStorage.setItem(`${VERIFICATION_LINK_SENT_KEY_PREFIX}${email}`, String(sentAtMs));
    }
  } catch {
    // Ignore storage quota / privacy restrictions
  }
}

export function getVerificationLinkCooldownRemaining(
  identifier?: string | null,
  cooldownSec: number = DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC
): number {
  if (typeof window === 'undefined' || !window.sessionStorage) return 0;
  const candidates = new Set<string>();
  const primary = getVerificationCooldownStorageKey(identifier);
  if (primary) candidates.add(primary);
  const uid = auth.currentUser?.uid?.trim().toLowerCase();
  const email = auth.currentUser?.email?.trim().toLowerCase();
  if (uid) candidates.add(`${VERIFICATION_LINK_SENT_KEY_PREFIX}${uid}`);
  if (email) candidates.add(`${VERIFICATION_LINK_SENT_KEY_PREFIX}${email}`);

  let maxRemaining = 0;
  for (const key of candidates) {
    try {
      const raw = window.sessionStorage.getItem(key);
      if (!raw) continue;
      const sentAt = Number(raw);
      const rem = computeCooldownRemainingSec(sentAt, Date.now(), cooldownSec);
      if (rem > maxRemaining) {
        maxRemaining = rem;
      } else if (rem === 0) {
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // Ignore storage read errors
    }
  }
  return maxRemaining;
}

export function clearVerificationLinkCooldown(identifier?: string | null): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  const candidates = new Set<string>();
  const primary = getVerificationCooldownStorageKey(identifier);
  if (primary) candidates.add(primary);
  const uid = auth.currentUser?.uid?.trim().toLowerCase();
  const email = auth.currentUser?.email?.trim().toLowerCase();
  if (uid) candidates.add(`${VERIFICATION_LINK_SENT_KEY_PREFIX}${uid}`);
  if (email) candidates.add(`${VERIFICATION_LINK_SENT_KEY_PREFIX}${email}`);
  for (const key of candidates) {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }
}

export async function sendFirebaseVerificationEmail(): Promise<{
  alreadySentRecently: boolean;
  cooldownRemainingSec: number;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in before requesting a verification email.');
  }
  const existingRemaining = getVerificationLinkCooldownRemaining(user.uid);
  if (existingRemaining > 0) {
    return {
      alreadySentRecently: true,
      cooldownRemainingSec: existingRemaining,
    };
  }
  const continueUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/?approval_portal=1`
      : undefined;
  try {
    if (continueUrl) {
      try {
        await sendEmailVerification(user, {
          url: continueUrl,
          handleCodeInApp: false,
        });
        recordVerificationLinkSent(user.uid);
        return {
          alreadySentRecently: false,
          cooldownRemainingSec: DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
        };
      } catch (redirectErr) {
        const redirectCode = getFirebaseErrorCode(redirectErr);
        // If Firebase rejects a non-allowlisted preview continueUrl, fall back cleanly to default verification email
        if (
          redirectCode === 'auth/unauthorized-continue-uri' ||
          redirectCode === 'auth/invalid-continue-uri'
        ) {
          await sendEmailVerification(user);
          recordVerificationLinkSent(user.uid);
          return {
            alreadySentRecently: false,
            cooldownRemainingSec: DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
          };
        }
        throw redirectErr;
      }
    }
    await sendEmailVerification(user);
    recordVerificationLinkSent(user.uid);
    return {
      alreadySentRecently: false,
      cooldownRemainingSec: DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
    };
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    if (code === 'auth/too-many-requests') {
      recordVerificationLinkSent(user.uid);
      throw new FirebaseAuthActionError(
        'A verification email was already sent recently. Check your inbox or spam folder, or wait for the timer below to finish before resending.',
        code
      );
    }
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'auth'), code);
  }
}

export async function reloadCurrentUserEmailVerified(): Promise<{
  emailVerified: boolean;
  freshIdToken: string | null;
}> {
  const user = auth.currentUser;
  if (!user) {
    return { emailVerified: false, freshIdToken: null };
  }
  await user.reload();
  const refreshedUser = auth.currentUser || user;
  const freshIdToken = await refreshedUser.getIdToken(true).catch(() => null);
  return {
    emailVerified: Boolean(refreshedUser.emailVerified),
    freshIdToken,
  };
}

/**
 * Verifies a Firebase Auth `oobCode` from an email verification action link (`?mode=verifyEmail&oobCode=...`)
 * directly inside the Liquid Glass verification page using Firebase Web SDK v13.
 */
export async function verifyFirebaseEmailActionCode(oobCode: string): Promise<{
  email: string | null;
}> {
  const cleanCode = String(oobCode || '').trim();
  if (!cleanCode) {
    throw new Error('This verification link is missing its security code.');
  }

  let verifiedEmail: string | null = null;
  try {
    const info = await checkActionCode(auth, cleanCode);
    if (typeof info.data?.email === 'string' && info.data.email.trim()) {
      verifiedEmail = info.data.email.trim();
    }
    await applyActionCode(auth, cleanCode);
    if (auth.currentUser) {
      await auth.currentUser.reload().catch(() => {});
      await auth.currentUser.getIdToken(true).catch(() => {});
      if (!verifiedEmail && auth.currentUser.email) {
        verifiedEmail = auth.currentUser.email;
      }
    }
    return { email: verifiedEmail };
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    if (code === 'auth/expired-action-code') {
      throw new FirebaseAuthActionError(
        'This email verification link has expired. Return to Wings Sign-In to send a fresh verification link.',
        code
      );
    }
    if (code === 'auth/invalid-action-code') {
      throw new FirebaseAuthActionError(
        'This verification link is invalid or has already been used. If you already verified your email, continue directly to the Approval Portal.',
        code
      );
    }
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'auth'), code);
  }
}

export interface StandaloneSmsSession {
  mode: 'link' | 'update';
  phoneNumber: string;
  maskedPhone: string;
  confirmationResult?: ConfirmationResult;
  verificationId?: string;
}

/**
 * Starts Step 1 SMS 2-Step Verification using the existing Firebase project config (zero new secrets).
 * Uses invisible reCAPTCHA + Firebase Phone Auth (`linkWithPhoneNumber`, or `PhoneAuthProvider.verifyPhoneNumber`
 * if a phone number is already linked to the account).
 */
export async function startStandaloneSmsVerification(
  rawPhoneNumber: string,
  recaptchaContainerId: string
): Promise<StandaloneSmsSession> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in before verifying your mobile number.');
  }
  const normalizedPhone = normalizeInternationalPhone(rawPhoneNumber);
  const validationError = validateInternationalPhone(normalizedPhone);
  if (validationError) {
    throw new Error(validationError);
  }

  clearMfaRecaptcha();
  const verifier = createInvisibleRecaptchaVerifier(recaptchaContainerId);
  try {
    await verifier.render();
    const alreadyHasPhone = Boolean(user.phoneNumber);
    if (!alreadyHasPhone) {
      const confirmationResult = await linkWithPhoneNumber(user, normalizedPhone, verifier);
      return {
        mode: 'link',
        phoneNumber: normalizedPhone,
        maskedPhone: maskPhoneNumber(normalizedPhone),
        confirmationResult,
      };
    }
    const provider = new PhoneAuthProvider(auth);
    const verificationId = await provider.verifyPhoneNumber(normalizedPhone, verifier);
    return {
      mode: 'update',
      phoneNumber: normalizedPhone,
      maskedPhone: maskPhoneNumber(normalizedPhone),
      verificationId,
    };
  } catch (error) {
    clearMfaRecaptcha();
    const code = getFirebaseErrorCode(error);
    if (code === 'auth/provider-already-linked') {
      const retryVerifier = createInvisibleRecaptchaVerifier(recaptchaContainerId);
      try {
        await retryVerifier.render();
        const provider = new PhoneAuthProvider(auth);
        const verificationId = await provider.verifyPhoneNumber(normalizedPhone, retryVerifier);
        return {
          mode: 'update',
          phoneNumber: normalizedPhone,
          maskedPhone: maskPhoneNumber(normalizedPhone),
          verificationId,
        };
      } catch (retryErr) {
        clearMfaRecaptcha();
        const retryCode = getFirebaseErrorCode(retryErr);
        if (retryCode === 'auth/requires-recent-login') {
          throw new FirebaseAuthActionError(
            'For security, SMS verification requires a recent sign-in. Sign out and sign back in to use SMS, or switch immediately to Email, Phone Call, or WhatsApp verification.',
            retryCode
          );
        }
        if (retryCode === 'auth/too-many-requests') {
          throw new FirebaseAuthActionError(
            'Too many SMS verification requests were sent recently. Wait 60 seconds before retrying SMS, or switch immediately to Email, Phone Call, or WhatsApp verification.',
            retryCode
          );
        }
        throw new FirebaseAuthActionError(formatFirebaseAuthError(retryErr, 'mfa'), retryCode);
      }
    }
    if (code === 'auth/requires-recent-login') {
      throw new FirebaseAuthActionError(
        'For security, SMS verification requires a recent sign-in. Sign out and sign back in to use SMS, or switch immediately to Email, Phone Call, or WhatsApp verification.',
        code
      );
    }
    if (code === 'auth/too-many-requests') {
      throw new FirebaseAuthActionError(
        'Too many SMS verification requests were sent recently. Wait 60 seconds before retrying SMS, or switch immediately to Email, Phone Call, or WhatsApp verification.',
        code
      );
    }
    if (code === 'auth/operation-not-allowed') {
      throw new FirebaseAuthActionError(
        'SMS Phone Sign-In is not enabled in Firebase Console yet. Switch to Email, Phone Call, or WhatsApp verification below, or enable Phone sign-in in Firebase Console.',
        code
      );
    }
    if (code === 'auth/credential-already-in-use' || code === 'auth/account-exists-with-different-credential') {
      throw new FirebaseAuthActionError(
        'This phone number is already linked to another account. Use a different mobile number or switch to Email, Phone Call, or WhatsApp verification.',
        code
      );
    }
    if (code === 'auth/unauthorized-domain' || code === 'auth/captcha-check-failed') {
      throw new FirebaseAuthActionError(
        'Firebase SMS reCAPTCHA is not authorized on this preview domain yet. Use Email, Phone Call, or WhatsApp verification instead.',
        code
      );
    }
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'mfa'), code);
  }
}

/**
 * Confirms the 6-digit SMS verification code and refreshes the Firebase ID token so the backend
 * sees the verified `phoneNumber` authoritatively on Firebase `accounts:lookup`.
 */
export async function confirmStandaloneSmsVerification(
  session: StandaloneSmsSession,
  rawCode: string
): Promise<{ phoneNumber: string; freshIdToken: string | null }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Session expired. Please sign in again.');
  }
  const cleanCode = sanitizeSmsOtpCode(rawCode);
  const codeError = validateSmsOtpCode(cleanCode);
  if (codeError) {
    throw new Error(codeError);
  }

  try {
    if (session.mode === 'link' && session.confirmationResult) {
      await session.confirmationResult.confirm(cleanCode);
    } else if (session.verificationId) {
      const cred = PhoneAuthProvider.credential(session.verificationId, cleanCode);
      await updatePhoneNumber(user, cred);
    } else {
      throw new Error('SMS verification session expired. Please request a fresh SMS code.');
    }
    clearMfaRecaptcha();
    await user.reload().catch(() => {});
    const freshUser = auth.currentUser || user;
    const freshIdToken = await freshUser.getIdToken(true).catch(() => null);
    return {
      phoneNumber: freshUser.phoneNumber || session.phoneNumber,
      freshIdToken,
    };
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    if (code === 'auth/requires-recent-login') {
      throw new FirebaseAuthActionError(
        'For security, confirming SMS verification requires a recent sign-in. Sign out and sign back in to use SMS, or switch immediately to Email, Phone Call, or WhatsApp verification.',
        code
      );
    }
    if (code === 'auth/too-many-requests') {
      throw new FirebaseAuthActionError(
        'Too many SMS verification attempts right now. Wait 60 seconds before retrying SMS, or switch immediately to Email, Phone Call, or WhatsApp verification.',
        code
      );
    }
    if (code === 'auth/invalid-verification-code') {
      throw new FirebaseAuthActionError(
        'Incorrect 6-digit SMS code. Check your messages and try again.',
        code
      );
    }
    if (code === 'auth/code-expired' || code === 'auth/session-expired') {
      throw new FirebaseAuthActionError(
        'This SMS code has expired. Request a new 6-digit SMS code.',
        code
      );
    }
    throw new FirebaseAuthActionError(formatFirebaseAuthError(error, 'mfa'), code);
  }
}

export async function signOutAccount(): Promise<void> {
  clearMfaRecaptcha();
  clearCachedGmailAccessToken();
  await firebaseSignOut(auth);
}
