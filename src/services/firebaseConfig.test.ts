import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

interface ValidationResult {
  valid: boolean;
  issues: string[];
}

function validateConfigShape(cfg: Record<string, unknown>): ValidationResult {
  const issues: string[] = [];
  const projectId = String(cfg.projectId || '').trim();
  const apiKey = String(cfg.apiKey || '').trim();
  const authDomain = String(cfg.authDomain || '').trim();
  const firestoreDatabaseId = String(cfg.firestoreDatabaseId || '').trim();
  const messagingSenderId = String(cfg.messagingSenderId || '').trim();
  const oAuthClientId = String(cfg.oAuthClientId || '').trim();

  if (!projectId || projectId === 'remixed-project-id') issues.push('projectId');
  if (!apiKey) issues.push('apiKey');
  if (!authDomain || !authDomain.includes('.')) issues.push('authDomain');
  if (!firestoreDatabaseId) issues.push('firestoreDatabaseId');
  if (!oAuthClientId || !oAuthClientId.endsWith('.apps.googleusercontent.com')) {
    issues.push('oAuthClientId');
  } else if (messagingSenderId && !oAuthClientId.startsWith(`${messagingSenderId}-`)) {
    issues.push('oAuthClientId_project_mismatch');
  }

  return { valid: issues.length === 0, issues };
}

test('firebase-applet-config.json has a valid OAuth client ID matching the Firebase project number', () => {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<string, unknown>;
  const result = validateConfigShape(raw);
  assert.equal(result.valid, true, `Unexpected config issues: ${result.issues.join(', ')}`);
  assert.ok(String(raw.oAuthClientId).startsWith(`${String(raw.messagingSenderId)}-`));
  assert.ok(String(raw.appId).includes(`:${String(raw.messagingSenderId)}:`));
});

test('validateConfigShape catches mismatched or malformed OAuth client IDs', () => {
  const bad = validateConfigShape({
    projectId: 'demo-proj',
    apiKey: 'AIzaTest',
    authDomain: 'demo-proj.firebaseapp.com',
    firestoreDatabaseId: 'db-1',
    messagingSenderId: '123456',
    oAuthClientId: '999999-abc.apps.googleusercontent.com',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.issues.includes('oAuthClientId_project_mismatch'));
});
