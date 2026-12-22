import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFriendlyFirestoreError,
  isFirestoreOfflineError,
  isIndexedDbQuotaError,
} from './firestoreErrors';

describe('firestoreErrors helpers', () => {
  it('identifies transient Firestore offline and backend-unreachable errors', () => {
    assert.equal(
      isFirestoreOfflineError(new Error('Failed to get document because the client is offline.')),
      true
    );
    assert.equal(
      isFirestoreOfflineError({ code: 'unavailable', message: 'The service is currently unavailable.' }),
      true
    );
    assert.equal(
      isFirestoreOfflineError(
        new Error('Could not reach Cloud Firestore backend. Backend didn\'t respond within 10 seconds.')
      ),
      true
    );
  });

  it('never misclassifies permission-denied or validation errors as offline', () => {
    assert.equal(
      isFirestoreOfflineError({
        code: 'permission-denied',
        message: 'Missing or insufficient permissions.',
      }),
      false
    );
    assert.equal(
      isFirestoreOfflineError(new Error('Missing or insufficient permissions.')),
      false
    );
    assert.equal(isFirestoreOfflineError(new Error('Invalid document reference')), false);
  });

  it('detects IndexedDbTransactionError QuotaExceededError and formats friendly copy', () => {
    const quotaErr = new Error(
      "IndexedDbTransactionError: IndexedDB transaction 'createOrUpgrade' failed: QuotaExceededError"
    );
    assert.equal(isIndexedDbQuotaError(quotaErr), true);
    assert.equal(isIndexedDbQuotaError(new Error('Missing or insufficient permissions.')), false);
    assert.match(formatFriendlyFirestoreError(quotaErr), /live cloud memory sync/i);
  });

  it('formats offline and permission JSON errors into clear user-facing copy', () => {
    const offlineMsg = formatFriendlyFirestoreError(
      new Error('Failed to get document because the client is offline.')
    );
    assert.match(offlineMsg, /saved locally/i);

    const permMsg = formatFriendlyFirestoreError(
      new Error(
        JSON.stringify({
          error: 'Missing or insufficient permissions.',
          path: 'users/abc',
        })
      )
    );
    assert.match(permMsg, /Permission denied while syncing users\/abc/i);
  });
});
