import {
  maskPhoneNumber,
  normalizeInternationalPhone,
  validateInternationalPhone,
} from '../src/utils/mfaPhoneUtils.js';

export type DetectedPhoneNumberSource =
  | 'firebase_auth'
  | 'user_profile'
  | 'team_directory';

export interface CollectedPhoneNumber {
  id: string;
  e164: string;
  maskedNumber: string;
  source: DetectedPhoneNumberSource;
  sourceLabel: string;
}

const SOURCE_LABELS: Record<DetectedPhoneNumberSource, string> = {
  firebase_auth: 'Linked Account Mobile',
  user_profile: 'Workspace Profile Mobile',
  team_directory: 'Company Directory Mobile',
};

/**
 * Deduplicates and normalizes all valid E.164 mobile numbers detected for a signed-in email/UID
 * across Firebase Auth, `/users/{uid}`, and owner-managed `/phone_directory/{normalizedEmail}`.
 */
export function collectAndNormalizePhoneNumbers(sources: {
  firebaseAuthPhone?: string | null;
  profileCompanyPhone?: string | null;
  profileVerifiedPhones?: unknown[];
  directoryPhones?: unknown[];
}): CollectedPhoneNumber[] {
  const candidates: Array<{ raw: string; source: DetectedPhoneNumberSource }> = [];

  if (typeof sources.firebaseAuthPhone === 'string' && sources.firebaseAuthPhone.trim()) {
    candidates.push({ raw: sources.firebaseAuthPhone, source: 'firebase_auth' });
  }
  if (typeof sources.profileCompanyPhone === 'string' && sources.profileCompanyPhone.trim()) {
    candidates.push({ raw: sources.profileCompanyPhone, source: 'user_profile' });
  }
  if (Array.isArray(sources.profileVerifiedPhones)) {
    for (const item of sources.profileVerifiedPhones) {
      if (typeof item === 'string' && item.trim()) {
        candidates.push({ raw: item, source: 'user_profile' });
      }
    }
  }
  if (Array.isArray(sources.directoryPhones)) {
    for (const item of sources.directoryPhones) {
      if (typeof item === 'string' && item.trim()) {
        candidates.push({ raw: item, source: 'team_directory' });
      }
    }
  }

  const seen = new Set<string>();
  const results: CollectedPhoneNumber[] = [];

  for (const item of candidates) {
    const trimmed = item.raw.trim();
    if (!trimmed) continue;
    const candidateStr = trimmed.startsWith('+') ? trimmed : `+${trimmed.replace(/\D/g, '')}`;
    const e164 = normalizeInternationalPhone(candidateStr);
    if (validateInternationalPhone(e164) !== null) continue;
    if (seen.has(e164)) continue;
    seen.add(e164);

    results.push({
      id: `phone_num_${results.length}`,
      e164,
      maskedNumber: maskPhoneNumber(e164),
      source: item.source,
      sourceLabel: SOURCE_LABELS[item.source],
    });
    if (results.length >= 10) break;
  }

  return results;
}
