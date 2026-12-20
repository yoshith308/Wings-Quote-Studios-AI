import test from 'node:test';
import assert from 'node:assert/strict';
import type { PublicViewTelemetry } from '../types';
import {
  classifyVisitorDeviceType,
  computePublicVisitorAnalytics,
  formatRelativeScanTime,
} from './publicVisitorAnalytics';

test('classifyVisitorDeviceType maps raw device strings into clean anonymized categories', () => {
  assert.equal(classifyVisitorDeviceType('Desktop (Windows 11)'), 'Desktop');
  assert.equal(classifyVisitorDeviceType('macOS 15 Safari'), 'Desktop');
  assert.equal(classifyVisitorDeviceType('Mobile (iOS 18)'), 'Mobile');
  assert.equal(classifyVisitorDeviceType('Android 14 Pixel'), 'Mobile');
  assert.equal(classifyVisitorDeviceType('Tablet (iPadOS 18)'), 'Tablet');
  assert.equal(classifyVisitorDeviceType('Unknown Scanner'), 'Other');
  assert.equal(classifyVisitorDeviceType(''), 'Other');
  assert.equal(classifyVisitorDeviceType(null), 'Other');
});

test('formatRelativeScanTime formats timestamps into concise human labels', () => {
  const now = Date.parse('2026-12-20T12:00:00.000Z');
  assert.equal(formatRelativeScanTime(null, now), 'No scans yet');
  assert.equal(formatRelativeScanTime('2026-12-20T11:59:40.000Z', now), 'Just now');
  assert.equal(formatRelativeScanTime('2026-12-20T11:45:00.000Z', now), '15m ago');
  assert.equal(formatRelativeScanTime('2026-12-20T09:00:00.000Z', now), '3h ago');
  assert.equal(formatRelativeScanTime('2026-12-17T12:00:00.000Z', now), '3d ago');
});

test('computePublicVisitorAnalytics aggregates scan windows, downloads, exact 100% device percentages, and strips PII', () => {
  const now = Date.parse('2026-12-20T12:00:00.000Z');
  const telemetry: PublicViewTelemetry = {
    totalViews: 5,
    lastViewedAt: '2026-12-20T11:55:00.000Z',
    lastLocation: 'Colombo, Sri Lanka (192.168.1.44)',
    lastDevice: 'Mobile (iOS 18)',
    recentEvents: [
      {
        type: 'page_view',
        at: '2026-12-20T11:55:00.000Z',
        location: 'Colombo, Sri Lanka',
        device: 'Mobile (iOS 18)',
        browser: 'Safari 18',
      },
      {
        type: 'pdf_downloaded',
        at: '2026-12-20T11:50:00.000Z',
        location: 'Colombo, Sri Lanka',
        device: 'Mobile (iOS 18)',
        browser: 'Safari 18',
        detail: 'QT-1042.pdf',
      },
      {
        type: 'page_view',
        at: '2026-12-20T08:00:00.000Z',
        location: 'Kandy, Sri Lanka',
        device: 'Desktop (Windows 11)',
        browser: 'Chrome 131',
      },
      {
        type: 'page_view',
        at: '2026-12-18T10:00:00.000Z',
        location: 'Galle, Sri Lanka',
        device: 'Tablet (iPad)',
        browser: 'Safari 17',
      },
      {
        type: 'png_downloaded',
        at: '2026-12-18T09:50:00.000Z',
        location: 'Galle, Sri Lanka',
        device: 'Tablet (iPad)',
        browser: 'Safari 17',
      },
    ],
  };

  const summary = computePublicVisitorAnalytics(telemetry, now);
  assert.equal(summary.hasData, true);
  assert.equal(summary.totalScans, 5);
  assert.equal(summary.scansLast24h, 2);
  assert.equal(summary.scansLast7d, 3);
  assert.equal(summary.downloadsCount, 2);
  assert.equal(summary.lastScanRelative, '5m ago');

  // 3 equal device samples (1 Mobile, 1 Desktop, 1 Tablet) => largest-remainder sums strictly to 100%
  assert.equal(summary.deviceBreakdown.length, 3);
  const percentSum = summary.deviceBreakdown.reduce((acc, e) => acc + e.percent, 0);
  assert.equal(percentSum, 100);

  // Strict Zero-Leak privacy check: no location, browser, IP, or detail leaks in recentActivity
  assert.equal(summary.recentActivity.length, 5);
  const serialized = JSON.stringify(summary);
  assert.equal(serialized.includes('Colombo'), false);
  assert.equal(serialized.includes('Kandy'), false);
  assert.equal(serialized.includes('192.168'), false);
  assert.equal(serialized.includes('Chrome 131'), false);
  assert.equal(serialized.includes('QT-1042.pdf'), false);
});

test('computePublicVisitorAnalytics handles legacy snapshots without recentEvents and empty telemetry', () => {
  const now = Date.parse('2026-12-20T12:00:00.000Z');

  const empty = computePublicVisitorAnalytics(null, now);
  assert.equal(empty.hasData, false);
  assert.equal(empty.totalScans, 0);
  assert.equal(empty.deviceBreakdown.length, 0);
  assert.equal(empty.lastScanRelative, 'No scans yet');

  const legacy = computePublicVisitorAnalytics(
    {
      totalViews: 4,
      lastViewedAt: '2026-12-20T10:00:00.000Z',
      lastLocation: 'Colombo',
      lastDevice: 'Desktop (macOS)',
      recentEvents: [],
    },
    now
  );
  assert.equal(legacy.hasData, true);
  assert.equal(legacy.totalScans, 4);
  assert.equal(legacy.scansLast24h, 1);
  assert.equal(legacy.deviceBreakdown.length, 1);
  assert.equal(legacy.deviceBreakdown[0].type, 'Desktop');
  assert.equal(legacy.deviceBreakdown[0].percent, 100);
});
