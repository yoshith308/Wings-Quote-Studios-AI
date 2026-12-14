import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_KDF_ITERATIONS_V1,
  BACKUP_KDF_ITERATIONS_V2,
  MIN_BACKUP_PASSPHRASE_LENGTH,
  decryptBackupBundle,
  encryptBackupBundle,
  validateBackupBundle,
  type BackupBundle,
} from './cryptoBackup';
import type { UserProfile } from '../types';

function makeSampleBundle(): BackupBundle {
  const profile = {
    uid: 'user_test_1',
    displayName: 'Test Operator',
    email: 'test@example.com',
    photoUrl: '',
    companyName: 'Wings Enterprises',
    companyAddress: 'Colombo',
    companyPhone: '+94 11 000 0000',
    companyEmail: 'sales@wings.lk',
    taxNumber: 'VAT-123',
    defaultCurrency: 'LKR',
    pdfBranding: {
      companyName: 'Wings Enterprises',
      companyTagline: '',
      companyAddress: 'Colombo',
      companyPhone: '',
      companyEmail: '',
      taxNumber: '',
      customHeaderText: '',
      customFooterText: '',
      defaultLogoUrl: '',
    },
    qrVerificationConfig: {
      portalTitle: 'Wings',
      verifiedBadgeText: 'Verified',
      accentColor: '#0284c7',
      supportNote: '',
      allowClientPdfDownload: true,
      enablePublicAiAgent: true,
      aiGreeting: 'Hello',
    },
    onboardingCompleted: true,
  } as UserProfile;

  return {
    version: 1,
    exportedAt: '2026-12-13T00:00:00.000Z',
    accountEmail: 'test@example.com',
    data: {
      profile,
      items: [],
      customers: [],
      presets: [],
      assets: [],
      quotations: [],
    },
  };
}

test('encryptBackupBundle requires 12+ char passphrase and emits WINGS_ENC_V2 with 600,000 iterations', async () => {
  const bundle = makeSampleBundle();
  await assert.rejects(
    () => encryptBackupBundle(bundle, 'short123'),
    new RegExp(`${MIN_BACKUP_PASSPHRASE_LENGTH} characters`)
  );

  const encrypted = await encryptBackupBundle(bundle, 'Strong-Wings-Passphrase-2026!');
  const envelope = JSON.parse(encrypted) as { format: string; iterations: number };
  assert.equal(envelope.format, 'WINGS_ENC_V2');
  assert.equal(envelope.iterations, BACKUP_KDF_ITERATIONS_V2);

  const decrypted = await decryptBackupBundle(encrypted, 'Strong-Wings-Passphrase-2026!');
  assert.equal(decrypted.data.profile.companyName, 'Wings Enterprises');
  assert.equal(decrypted.accountEmail, 'test@example.com');
  assert.equal(decrypted.version, 1);

  await assert.rejects(() => decryptBackupBundle(encrypted, 'Wrong-Passphrase-2026!'));
});

test('decryptBackupBundle stays backward compatible with legacy WINGS_ENC_V1 archives', async () => {
  const bundle = makeSampleBundle();
  const passphrase = 'oldpass';
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: BACKUP_KDF_ITERATIONS_V1, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(JSON.stringify(bundle))
    )
  );
  const toB64 = (arr: Uint8Array) => Buffer.from(arr).toString('base64');
  const v1Envelope = JSON.stringify({
    format: 'WINGS_ENC_V1',
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    salt: toB64(salt),
    iv: toB64(iv),
    payload: toB64(ct),
  });

  const restored = await decryptBackupBundle(v1Envelope, passphrase);
  assert.equal(restored.data.profile.uid, 'user_test_1');
});

test('validateBackupBundle rejects malformed backup schemas', () => {
  assert.throws(() => validateBackupBundle(null));
  assert.throws(() => validateBackupBundle({ version: 1, exportedAt: 'now', data: { profile: {} } }));
  assert.throws(() =>
    validateBackupBundle({
      version: 1,
      exportedAt: 'now',
      accountEmail: 'test@example.com',
      data: {
        profile: { uid: 'u1', companyName: 'Wings' },
        items: 'not-an-array',
        customers: [],
        presets: [],
        assets: [],
        quotations: [],
      },
    })
  );
});
