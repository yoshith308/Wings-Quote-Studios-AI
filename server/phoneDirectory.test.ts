import test from 'node:test';
import assert from 'node:assert/strict';
import { collectAndNormalizePhoneNumbers } from './phoneDirectory.js';

test('collectAndNormalizePhoneNumbers normalizes, deduplicates, masks, and preserves priority order', () => {
  const result = collectAndNormalizePhoneNumbers({
    firebaseAuthPhone: '+94 77 123 4567',
    profileCompanyPhone: '94771234567', // duplicate of firebaseAuthPhone
    profileVerifiedPhones: ['+94 71 987 6543', 'invalid-phone', ''],
    directoryPhones: ['+1 (415) 555-2671', '+94719876543'], // second is duplicate
  });

  assert.equal(result.length, 3);
  assert.deepEqual(
    result.map((r) => ({ e164: r.e164, source: r.source, id: r.id })),
    [
      { e164: '+94771234567', source: 'firebase_auth', id: 'phone_num_0' },
      { e164: '+94719876543', source: 'user_profile', id: 'phone_num_1' },
      { e164: '+14155552671', source: 'team_directory', id: 'phone_num_2' },
    ]
  );

  // Masked output never exposes full middle digits
  for (const entry of result) {
    assert.ok(entry.maskedNumber.includes('•'));
    assert.notEqual(entry.maskedNumber, entry.e164);
    assert.ok(entry.sourceLabel.length > 0);
  }
});

test('collectAndNormalizePhoneNumbers caps detected numbers at 10 and ignores invalid values', () => {
  const manyNumbers = Array.from({ length: 15 }, (_, idx) => `+947700000${String(idx + 10)}`);
  const result = collectAndNormalizePhoneNumbers({
    directoryPhones: ['not-a-phone', 12345 as unknown as string, ...manyNumbers],
  });

  assert.equal(result.length, 10);
  assert.equal(result[0].e164, '+94770000010');
  assert.equal(result[9].e164, '+94770000019');
});
