/**
 * Pure helpers for classifying Cloud Firestore connectivity/offline errors
 * vs. permission/validation errors so transient network drops never break
 * the workspace while security rule denials still surface structured diagnostics.
 */
export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;

  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';

  if (code === 'unavailable' || code === 'failed-precondition') {
    if (code === 'unavailable') return true;
  }

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error);
  const lower = rawMessage.toLowerCase();

  // Never misclassify explicit permission denials as offline errors
  if (
    code === 'permission-denied' ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied')
  ) {
    return false;
  }

  return (
    lower.includes('the client is offline') ||
    lower.includes('client is offline') ||
    lower.includes('could not reach cloud firestore backend') ||
    lower.includes('backend didn\'t respond') ||
    lower.includes('network-request-failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('offline mode')
  );
}

export function formatFriendlyFirestoreError(
  error: unknown,
  fallback = 'Unable to sync workspace with Cloud Firestore.'
): string {
  if (isFirestoreOfflineError(error)) {
    return 'Cloud Firestore is temporarily unreachable — your changes are saved locally and will sync automatically once connected.';
  }

  const raw = error instanceof Error ? error.message : String(error || '');
  if (!raw) return fallback;

  try {
    const parsed = JSON.parse(raw) as { error?: string; path?: string };
    if (parsed?.error) {
      if (isFirestoreOfflineError(parsed.error)) {
        return 'Cloud Firestore is temporarily unreachable — your changes are saved locally and will sync automatically once connected.';
      }
      if (parsed.error.toLowerCase().includes('permission')) {
        return `Permission denied while syncing ${parsed.path || 'workspace'}. Please sign out and sign in with Google again.`;
      }
      return parsed.error;
    }
  } catch {
    // Plain error string
  }

  return raw;
}
