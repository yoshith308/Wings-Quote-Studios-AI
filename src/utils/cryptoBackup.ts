import type {
  BrandAsset,
  CatalogItem,
  Customer,
  Quotation,
  TemplatePreset,
  UserProfile,
} from '../types';

export interface BackupBundleData {
  profile: UserProfile;
  items: CatalogItem[];
  customers: Customer[];
  presets: TemplatePreset[];
  assets: BrandAsset[];
  quotations: Quotation[];
}

export interface BackupBundle {
  version: number;
  exportedAt: string;
  accountEmail: string;
  data: BackupBundleData;
}

export const MIN_BACKUP_PASSPHRASE_LENGTH = 12;
export const BACKUP_KDF_ITERATIONS_V1 = 120_000;
export const BACKUP_KDF_ITERATIONS_V2 = 600_000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function validateBackupBundle(raw: unknown): BackupBundle {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Decrypted backup payload is not a valid JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.version !== 'number' || !Number.isFinite(obj.version)) {
    throw new Error('Backup file is missing a valid version number.');
  }
  if (typeof obj.exportedAt !== 'string' || !obj.exportedAt.trim()) {
    throw new Error('Backup file is missing an export timestamp.');
  }
  if (obj.accountEmail !== undefined && typeof obj.accountEmail !== 'string') {
    throw new Error('Backup file has an invalid accountEmail field.');
  }
  if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) {
    throw new Error('Backup file is missing a valid "data" payload.');
  }
  const data = obj.data as Record<string, unknown>;
  if (!data.profile || typeof data.profile !== 'object' || Array.isArray(data.profile)) {
    throw new Error('Backup file is missing a valid workspace profile.');
  }
  const profile = data.profile as Record<string, unknown>;
  if (typeof profile.uid !== 'string' || typeof profile.companyName !== 'string') {
    throw new Error('Backup profile is malformed.');
  }
  const arrayKeys = ['items', 'customers', 'presets', 'assets', 'quotations'] as const;
  for (const key of arrayKeys) {
    if (!Array.isArray(data[key])) {
      throw new Error(`Backup file is missing a valid "${key}" list.`);
    }
  }
  return {
    version: obj.version,
    exportedAt: obj.exportedAt,
    accountEmail: typeof obj.accountEmail === 'string' ? obj.accountEmail : '',
    data: data as unknown as BackupBundleData,
  };
}

export async function encryptBackupBundle(
  bundle: BackupBundle,
  passphrase: string
): Promise<string> {
  if (!passphrase || passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
    throw new Error(
      `Encryption passphrase must be at least ${MIN_BACKUP_PASSPHRASE_LENGTH} characters.`
    );
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, BACKUP_KDF_ITERATIONS_V2);
  const plaintext = new TextEncoder().encode(JSON.stringify(bundle));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  );

  return JSON.stringify(
    {
      format: 'WINGS_ENC_V2',
      alg: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256',
      iterations: BACKUP_KDF_ITERATIONS_V2,
      salt: toBase64(salt),
      iv: toBase64(iv),
      payload: toBase64(ciphertext),
    },
    null,
    2
  );
}

export async function decryptBackupBundle(
  encryptedJson: string,
  passphrase: string
): Promise<BackupBundle> {
  let parsed: {
    format?: string;
    iterations?: number;
    salt?: string;
    iv?: string;
    payload?: string;
  };
  try {
    parsed = JSON.parse(encryptedJson) as typeof parsed;
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }

  const isV1 = parsed.format === 'WINGS_ENC_V1';
  const isV2 = parsed.format === 'WINGS_ENC_V2';
  if ((!isV1 && !isV2) || !parsed.salt || !parsed.iv || !parsed.payload) {
    throw new Error('Invalid Wings encrypted backup file format.');
  }

  const iterations = isV1
    ? BACKUP_KDF_ITERATIONS_V1
    : typeof parsed.iterations === 'number' &&
        parsed.iterations >= BACKUP_KDF_ITERATIONS_V1 &&
        parsed.iterations <= 2_000_000
      ? Math.floor(parsed.iterations)
      : BACKUP_KDF_ITERATIONS_V2;

  const salt = fromBase64(parsed.salt);
  const iv = fromBase64(parsed.iv);
  const payload = fromBase64(parsed.payload);
  const key = await deriveKey(passphrase, salt, iterations);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    payload as BufferSource
  );
  const jsonText = new TextDecoder().decode(decrypted);
  let rawBundle: unknown;
  try {
    rawBundle = JSON.parse(jsonText);
  } catch {
    throw new Error('Decrypted backup contents are corrupted.');
  }
  return validateBackupBundle(rawBundle);
}
