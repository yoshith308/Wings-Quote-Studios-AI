import test from 'node:test';
import assert from 'node:assert/strict';
import type { WorkspaceAuditLogEntry } from '../types';
import {
  MS_PER_DAY,
  buildAuditLogsCsv,
  buildDefaultAuditLogRetentionPolicy,
  clampRetentionDays,
  convertDurationToDays,
  evaluateAuditLogReset,
  formatRetentionWindowLabel,
  normalizeAuditLogRetentionPolicy,
} from './auditLogRetention';

function makeLog(id: string, createdAtIso: string): WorkspaceAuditLogEntry {
  return {
    id,
    action: 'quotation_converted',
    actorUid: 'owner-1',
    actorEmail: 'owner@wingsenterprises.lk',
    actorName: 'Owner',
    targetId: `q-${id}`,
    targetLabel: `Quote #${id}`,
    details: 'Converted quotation to invoice',
    createdAt: createdAtIso,
  };
}

test('default audit log retention policy resets every 1 month (30 days)', () => {
  const nowIso = '2026-12-01T00:00:00.000Z';
  const policy = buildDefaultAuditLogRetentionPolicy(nowIso);
  assert.equal(policy.autoResetEnabled, true);
  assert.equal(policy.preset, '30_days');
  assert.equal(policy.retentionDays, 30);
  assert.equal(policy.resetMode, 'full_cycle_reset');
  assert.equal(formatRetentionWindowLabel(policy), '1 Month (30 days)');
});

test('convertDurationToDays and clampRetentionDays support custom days, weeks, and months safely', () => {
  assert.equal(convertDurationToDays(1, 'months'), 30);
  assert.equal(convertDurationToDays(2, 'months'), 60);
  assert.equal(convertDurationToDays(3, 'weeks'), 21);
  assert.equal(convertDurationToDays(45, 'days'), 45);
  assert.equal(clampRetentionDays(0), 1);
  assert.equal(clampRetentionDays(-10), 1);
  assert.equal(clampRetentionDays(99999), 3650);
});

test('full_cycle_reset triggers full audit log reset once 1 month (30 days) has elapsed', () => {
  const baseMs = Date.parse('2026-11-01T00:00:00.000Z');
  const policy = buildDefaultAuditLogRetentionPolicy(new Date(baseMs).toISOString());
  const logs = [
    makeLog('1', new Date(baseMs + 2 * MS_PER_DAY).toISOString()),
    makeLog('2', new Date(baseMs + 20 * MS_PER_DAY).toISOString()),
  ];

  // Day 29: not due yet
  const before = evaluateAuditLogReset(logs, policy, baseMs + 29 * MS_PER_DAY);
  assert.equal(before.shouldReset, false);
  assert.deepEqual(before.entryIdsToDelete, []);
  assert.equal(before.remainingLabel, 'Resets in 1d');

  // Day 30+: due now -> resets all entries
  const after = evaluateAuditLogReset(logs, policy, baseMs + 30 * MS_PER_DAY + 1000);
  assert.equal(after.shouldReset, true);
  assert.deepEqual(after.entryIdsToDelete, ['1', '2']);
  assert.equal(after.remainingLabel, 'Reset due now');
});

test('rolling_expiry selectively prunes only entries older than customizable retention window', () => {
  const nowMs = Date.parse('2026-12-16T00:00:00.000Z');
  const policy = normalizeAuditLogRetentionPolicy({
    autoResetEnabled: true,
    preset: '14_days',
    retentionDays: 14,
    resetMode: 'rolling_expiry',
    lastResetAt: '2026-11-01T00:00:00.000Z',
  });

  const logs = [
    makeLog('old-1', new Date(nowMs - 20 * MS_PER_DAY).toISOString()),
    makeLog('old-2', new Date(nowMs - 15 * MS_PER_DAY).toISOString()),
    makeLog('fresh-1', new Date(nowMs - 5 * MS_PER_DAY).toISOString()),
    makeLog('fresh-2', new Date(nowMs - 1 * MS_PER_DAY).toISOString()),
  ];

  const evalResult = evaluateAuditLogReset(logs, policy, nowMs);
  assert.equal(evalResult.shouldReset, true);
  assert.deepEqual(evalResult.entryIdsToDelete, ['old-1', 'old-2']);
});

test('disabled / never retention policy never triggers automatic deletion', () => {
  const nowMs = Date.parse('2027-06-01T00:00:00.000Z');
  const policy = normalizeAuditLogRetentionPolicy({
    autoResetEnabled: false,
    preset: 'never',
    retentionDays: 30,
    resetMode: 'full_cycle_reset',
    lastResetAt: '2026-01-01T00:00:00.000Z',
  });
  const logs = [makeLog('ancient', '2026-01-02T00:00:00.000Z')];

  const evalResult = evaluateAuditLogReset(logs, policy, nowMs);
  assert.equal(evalResult.shouldReset, false);
  assert.deepEqual(evalResult.entryIdsToDelete, []);
  assert.equal(evalResult.nextResetAtIso, null);
});

test('buildAuditLogsCsv escapes quotes and newlines cleanly', () => {
  const csv = buildAuditLogsCsv([
    {
      ...makeLog('csv1', '2026-12-16T10:00:00.000Z'),
      details: 'Approved "VIP" client\nwith custom pricing',
    },
  ]);
  assert.ok(csv.includes('"Approved ""VIP"" client with custom pricing"'));
});
