import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesPath = fs.existsSync('firestore.rules') ? 'firestore.rules' : 'DRAFT_firestore.rules';
const rulesText = fs.readFileSync(rulesPath, 'utf8');

test('Firestore rules include global default-deny catch-all', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('Firestore rules enforce email_verified and strict owner isolation on private user data', () => {
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /request\.auth\.uid == userId/);
  assert.match(rulesText, /match \/users\/\{userId\}/);
  assert.match(rulesText, /match \/items\/\{itemId\}/);
  assert.match(rulesText, /match \/customers\/\{customerId\}/);
  assert.match(rulesText, /match \/presets\/\{presetId\}/);
  assert.match(rulesText, /match \/assets\/\{assetId\}/);
  assert.match(rulesText, /match \/emailTemplates\/\{templateId\}/);
  assert.match(rulesText, /match \/quotations\/\{quotationId\}/);
});

test('Firestore rules allow exact-ID public QR read while blocking public list scraping', () => {
  assert.match(rulesText, /match \/public_quotes\/\{shareId\}/);
  assert.match(rulesText, /allow get: if isValidId\(shareId\);/);
  assert.match(rulesText, /allow list: if false;/);
  assert.match(rulesText, /existing\(\)\.ownerId == request\.auth\.uid/);
});

test('Firestore rules enforce server timestamps, ID regex, and strict affectedKeys allowlists', () => {
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesText, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
});

test('Firestore rules remove /phone_directory and enforce strict email/authenticator verificationChannel allowlist', () => {
  assert.doesNotMatch(rulesText, /match \/phone_directory\//);
  assert.doesNotMatch(rulesText, /whatsapp_directory/);
  assert.match(rulesText, /data\.verificationChannel in \['email', 'authenticator'\]/);
  assert.match(rulesText, /isOptionalString\(data, 'maskedDestination', 120\)/);
  assert.match(rulesText, /allow list: if isApprovedOwner\(\);/);
  assert.match(rulesText, /'verifiedPhones'/);
});

test('Firestore rules strictly isolate quote_telemetry to active workspace owners and block viewTelemetry on public_quotes', () => {
  assert.match(rulesText, /match \/quote_telemetry\/\{shareId\}/);
  assert.match(
    rulesText,
    /allow get: if isValidId\(userId\) && isValidId\(shareId\) && isActiveWorkspaceOwner\(userId\);/
  );
  assert.match(
    rulesText,
    /allow list: if isValidId\(userId\) && isActiveWorkspaceOwner\(userId\) && resource\.data\.ownerId == request\.auth\.uid;/
  );
  assert.match(rulesText, /match \/quote_telemetry\/\{shareId\}\s*\{[\s\S]*?allow write: if false;/);
  assert.doesNotMatch(
    rulesText,
    /affectedKeys\(\)\.hasOnly\(\[\s*'viewTelemetry',\s*'updatedAt'\s*\]\)/
  );
  // Both create and update on public_quotes strictly forbid viewTelemetry
  const createUpdateBlock = rulesText.slice(rulesText.indexOf('match /public_quotes/{shareId}'));
  const forbidCount = (createUpdateBlock.match(/!\('viewTelemetry' in incoming\(\)\)/g) || []).length;
  assert.equal(forbidCount, 2);
});



