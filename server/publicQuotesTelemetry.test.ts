import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApiApp, stripInternalSnapshotFields } from './apiApp';

const PUBLIC_QUOTES_FILE = path.join(os.tmpdir(), 'wings-public-quotes.json');
const QUOTE_TELEMETRY_FILE = path.join(os.tmpdir(), 'wings-quote-telemetry.json');

test('stripInternalSnapshotFields always strips viewTelemetry, _ownerToken, and nested visitor fields', () => {
  const dirty = {
    shareId: 'sh_clean_01',
    ownerId: 'uid_owner_1',
    quoteNumber: 'WE-Q-9001',
    _ownerToken: 'secret-token-xyz',
    viewTelemetry: {
      totalViews: 14,
      lastViewedAt: '2026-06-01T10:00:00.000Z',
      lastLocation: 'Colombo, Sri Lanka',
      lastDevice: 'Desktop (Windows 11)',
      recentEvents: [
        {
          type: 'page_view',
          at: '2026-06-01T10:00:00.000Z',
          location: 'Colombo, Sri Lanka',
          device: 'Desktop (Windows 11)',
          browser: 'Chrome',
        },
      ],
    },
    lastLocation: 'Colombo, Sri Lanka',
    lastDevice: 'Desktop (Windows 11)',
    recentEvents: [{ type: 'page_view' }],
    quoteData: {
      id: 'q1',
      quoteNumber: 'WE-Q-9001',
      _ownerToken: 'nested-secret',
      viewTelemetry: { totalViews: 99 },
      lastLocation: 'Kandy',
      lastDevice: 'iPhone',
      recentEvents: [],
      payload: {
        customerName: 'Apex Industries',
        notes: 'Internal margin note',
        viewTelemetry: { totalViews: 5 },
        lastLocation: 'Galle',
        lastDevice: 'Android',
        recentEvents: [],
        lineItems: [],
      },
    },
  };

  const cleaned = stripInternalSnapshotFields(dirty);
  assert.equal('viewTelemetry' in cleaned, false);
  assert.equal('_ownerToken' in cleaned, false);
  assert.equal('lastLocation' in cleaned, false);
  assert.equal('lastDevice' in cleaned, false);
  assert.equal('recentEvents' in cleaned, false);
  assert.equal(cleaned.shareId, 'sh_clean_01');

  const qd = cleaned.quoteData as Record<string, unknown>;
  assert.equal('viewTelemetry' in qd, false);
  assert.equal('_ownerToken' in qd, false);
  assert.equal('lastLocation' in qd, false);
  assert.equal('lastDevice' in qd, false);
  assert.equal('recentEvents' in qd, false);

  const payload = qd.payload as Record<string, unknown>;
  assert.equal('viewTelemetry' in payload, false);
  assert.equal('lastLocation' in payload, false);
  assert.equal('lastDevice' in payload, false);
  assert.equal('recentEvents' in payload, false);
  assert.equal('notes' in payload, false);
  assert.equal(payload.customerName, 'Apex Industries');
});

test('public QR endpoints never leak viewTelemetry and owner telemetry route rejects unauthenticated callers', async () => {
  const testShareId = `sh_priv_test_${Date.now()}`;
  const hadPublicFile = fs.existsSync(PUBLIC_QUOTES_FILE);
  const prevPublicContent = hadPublicFile ? fs.readFileSync(PUBLIC_QUOTES_FILE, 'utf8') : null;
  const hadTelemetryFile = fs.existsSync(QUOTE_TELEMETRY_FILE);
  const prevTelemetryContent = hadTelemetryFile
    ? fs.readFileSync(QUOTE_TELEMETRY_FILE, 'utf8')
    : null;

  // Seed a mirror entry with legacy viewTelemetry to also verify boot migration scrubs it
  let existingPublic: Record<string, unknown> = {};
  if (prevPublicContent) {
    try {
      existingPublic = JSON.parse(prevPublicContent) as Record<string, unknown>;
    } catch {
      existingPublic = {};
    }
  }
  existingPublic[testShareId] = {
    shareId: testShareId,
    ownerId: 'owner_uid_test_123',
    quoteNumber: 'WE-Q-SEC-01',
    _ownerToken: 'owner-secret-abc',
    viewTelemetry: {
      totalViews: 3,
      lastViewedAt: '2026-06-01T08:00:00.000Z',
      lastLocation: 'Colombo, Sri Lanka',
      lastDevice: 'Desktop (macOS)',
      recentEvents: [],
    },
    quoteData: {
      id: 'qt_sec_1',
      ownerId: 'owner_uid_test_123',
      quoteNumber: 'WE-Q-SEC-01',
      currency: 'LKR',
      exchangeRate: 1,
      payload: {
        customerName: 'Lanka Industrial Corp',
        lineItems: [],
      },
    },
    createdAt: '2026-06-01T08:00:00.000Z',
    updatedAt: '2026-06-01T08:00:00.000Z',
  };
  fs.writeFileSync(PUBLIC_QUOTES_FILE, JSON.stringify(existingPublic), 'utf8');

  const app = createApiApp();
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Track public activity: must succeed silently and NEVER return telemetry fields
    const trackResp = await fetch(
      `${baseUrl}/api/public-quotes/${encodeURIComponent(testShareId)}/track-activity`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0',
        },
        body: JSON.stringify({ eventType: 'page_view', timezone: 'Asia/Colombo' }),
      }
    );
    assert.equal(trackResp.status, 200);
    const trackJson = (await trackResp.json()) as Record<string, unknown>;
    assert.deepEqual(trackJson, { ok: true, shareId: testShareId });
    assert.equal('viewTelemetry' in trackJson, false);
    assert.equal('totalViews' in trackJson, false);
    assert.equal('lastLocation' in trackJson, false);
    assert.equal('lastDevice' in trackJson, false);
    assert.equal('recentEvents' in trackJson, false);

    // 2. Public GET snapshot must NEVER return viewTelemetry, _ownerToken, or visitor metadata
    const publicResp = await fetch(
      `${baseUrl}/api/public-quotes/${encodeURIComponent(testShareId)}`
    );
    assert.equal(publicResp.status, 200);
    const publicJson = (await publicResp.json()) as Record<string, unknown>;
    assert.equal(publicJson.shareId, testShareId);
    assert.equal('viewTelemetry' in publicJson, false);
    assert.equal('_ownerToken' in publicJson, false);
    assert.equal('lastLocation' in publicJson, false);
    assert.equal('lastDevice' in publicJson, false);
    assert.equal('recentEvents' in publicJson, false);

    // 3. Private telemetry mirror stores the recorded view while public mirror has zero telemetry
    const publicDisk = JSON.parse(fs.readFileSync(PUBLIC_QUOTES_FILE, 'utf8')) as Record<
      string,
      Record<string, unknown>
    >;
    assert.equal('viewTelemetry' in (publicDisk[testShareId] || {}), false);

    const telemetryDisk = JSON.parse(fs.readFileSync(QUOTE_TELEMETRY_FILE, 'utf8')) as Record<
      string,
      { ownerId?: string; telemetry?: { totalViews?: number } }
    >;
    assert.equal(telemetryDisk[testShareId]?.ownerId, 'owner_uid_test_123');
    assert.equal(telemetryDisk[testShareId]?.telemetry?.totalViews, 4);

    // 4. Owner-only telemetry endpoint MUST reject unauthenticated callers with 401
    const unauthResp = await fetch(
      `${baseUrl}/api/quotes/${encodeURIComponent(testShareId)}/telemetry`
    );
    assert.equal(unauthResp.status, 401);

    // 5. Invalid bearer token MUST also be rejected with 401
    const badAuthResp = await fetch(
      `${baseUrl}/api/quotes/${encodeURIComponent(testShareId)}/telemetry`,
      {
        headers: { Authorization: 'Bearer invalid.token.value' },
      }
    );
    assert.equal(badAuthResp.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (hadPublicFile && prevPublicContent !== null) {
      fs.writeFileSync(PUBLIC_QUOTES_FILE, prevPublicContent, 'utf8');
    } else if (fs.existsSync(PUBLIC_QUOTES_FILE)) {
      fs.unlinkSync(PUBLIC_QUOTES_FILE);
    }
    if (hadTelemetryFile && prevTelemetryContent !== null) {
      fs.writeFileSync(QUOTE_TELEMETRY_FILE, prevTelemetryContent, 'utf8');
    } else if (fs.existsSync(QUOTE_TELEMETRY_FILE)) {
      fs.unlinkSync(QUOTE_TELEMETRY_FILE);
    }
  }
});
