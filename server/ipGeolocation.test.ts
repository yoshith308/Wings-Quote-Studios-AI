import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearIpGeolocationCacheForTests,
  extractClientIpAddress,
  extractProxyGeoHeaders,
  formatGeolocationString,
  isPublicRoutableIp,
  resolveExactDeviceLabel,
  resolveIpGeolocation,
} from './ipGeolocation.js';
import { parseUserAgentSummary } from '../src/utils/accessApproval.js';

test('isPublicRoutableIp rejects loopback, RFC1918 private, link-local, CGNAT, and ULA addresses', () => {
  assert.equal(isPublicRoutableIp('127.0.0.1'), false);
  assert.equal(isPublicRoutableIp('::1'), false);
  assert.equal(isPublicRoutableIp('10.0.0.5'), false);
  assert.equal(isPublicRoutableIp('192.168.1.42'), false);
  assert.equal(isPublicRoutableIp('172.16.0.1'), false);
  assert.equal(isPublicRoutableIp('172.31.255.254'), false);
  assert.equal(isPublicRoutableIp('169.254.169.254'), false);
  assert.equal(isPublicRoutableIp('100.64.12.9'), false);
  assert.equal(isPublicRoutableIp('fe80::1'), false);
  assert.equal(isPublicRoutableIp('fd00::1234'), false);
  assert.equal(isPublicRoutableIp('not-an-ip'), false);

  assert.equal(isPublicRoutableIp('172.32.0.1'), true);
  assert.equal(isPublicRoutableIp('112.134.210.45'), true);
  assert.equal(isPublicRoutableIp('::ffff:112.134.210.45'), true);
  assert.equal(isPublicRoutableIp('2402:d000:8110::1'), true);
});

test('extractProxyGeoHeaders URI-decodes city/region headers cleanly', () => {
  const geo = extractProxyGeoHeaders({
    'x-vercel-ip-city': 'Sri%20Jayawardenepura%20Kotte',
    'x-vercel-ip-country-region': 'Western%20Province',
    'x-vercel-ip-country': 'LK',
  });
  assert.equal(geo.city, 'Sri Jayawardenepura Kotte');
  assert.equal(geo.region, 'Western Province');
  assert.equal(geo.country, 'LK');
});

test('formatGeolocationString produces City-first formatting with optional ISP and clean fallback', () => {
  assert.equal(
    formatGeolocationString({
      city: 'Beliatta',
      region: 'Southern Province',
      country: 'Sri Lanka',
      isp: 'Dialog Axiata',
    }),
    'Beliatta, Southern Province, Sri Lanka · Dialog Axiata'
  );
  assert.equal(
    formatGeolocationString({
      city: 'Colombo',
      region: 'Colombo',
      country: 'Sri Lanka',
    }),
    'Colombo, Sri Lanka'
  );
  assert.equal(
    formatGeolocationString({ timezone: 'Asia/Colombo' }),
    'Timezone: Asia/Colombo'
  );
  assert.equal(formatGeolocationString({}), 'Unknown location');
});

test('resolveIpGeolocation queries ipwho.is for public IPs, caches for 1 hour, and skips private IPs', async () => {
  clearIpGeolocationCacheForTests();
  let fetchCalls = 0;
  const mockFetch = (async () => {
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({
        success: true,
        city: 'Beliatta',
        region: 'Southern Province',
        country: 'Sri Lanka',
        connection: { isp: 'Dialog Axiata' },
      }),
    } as unknown as Response;
  }) as typeof fetch;

  const first = await resolveIpGeolocation(
    { headers: { 'x-forwarded-for': '112.134.210.45' } },
    undefined,
    'Asia/Colombo',
    { fetchFn: mockFetch, nowMs: 1_000_000 }
  );
  assert.equal(first, 'Beliatta, Southern Province, Sri Lanka · Dialog Axiata');
  assert.equal(fetchCalls, 1);

  // Cached hit within 1 hour should NOT invoke fetch again
  const second = await resolveIpGeolocation(
    { headers: {} },
    '112.134.210.45',
    'Asia/Colombo',
    { fetchFn: mockFetch, nowMs: 1_000_000 + 30 * 60 * 1000 }
  );
  assert.equal(second, 'Beliatta, Southern Province, Sri Lanka · Dialog Axiata');
  assert.equal(fetchCalls, 1);

  // Private IP should NEVER call external fetch
  const priv = await resolveIpGeolocation(
    { ip: '192.168.1.10', headers: {} },
    undefined,
    'Asia/Colombo',
    { fetchFn: mockFetch, nowMs: 1_000_000 }
  );
  assert.equal(priv, 'Timezone: Asia/Colombo');
  assert.equal(fetchCalls, 1);
});

test('extractClientIpAddress prioritizes public X-Forwarded-For over internal proxies', () => {
  assert.equal(
    extractClientIpAddress({
      ip: '127.0.0.1',
      headers: { 'x-forwarded-for': '10.0.0.1, 112.134.210.45, 172.16.0.9' },
    }),
    '112.134.210.45'
  );
});

test('parseUserAgentSummary detects WhatsApp In-App Browser cleanly', () => {
  const ua =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/2.24.6';
  const parsed = parseUserAgentSummary(ua);
  assert.equal(parsed.browser, 'WhatsApp In-App Browser');
  assert.equal(parsed.device, 'Mobile (iOS 17)');
  assert.equal(parsed.os, 'iOS 17');
});

test('resolveExactDeviceLabel resolves Android marketing names, fallback raw models, Windows 11, macOS Apple Silicon, and iPhone tiers', () => {
  const s24 = resolveExactDeviceLabel(
    'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
    { model: 'SM-S928B', platform: 'Android', mobile: true }
  );
  assert.equal(s24, 'Samsung Galaxy S24 Ultra (SM-S928B) · Android 14');

  const unknownAndroid = resolveExactDeviceLabel(
    'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
    { model: 'CUSTOM-990X', platform: 'Android', mobile: true }
  );
  assert.equal(unknownAndroid, 'CUSTOM-990X · Android 14');

  const win11 = resolveExactDeviceLabel(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    {
      platform: 'Windows',
      platformVersion: '15.0.0',
      architecture: 'x86',
      bitness: '64',
      gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    }
  );
  assert.equal(win11, 'Windows 11 (x64) · NVIDIA RTX 4070');

  const macArm = resolveExactDeviceLabel(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    {
      platform: 'macOS',
      architecture: 'arm',
      bitness: '64',
      gpuRenderer: 'ANGLE (Apple, Apple M3 Pro, OpenGL 4.1)',
    }
  );
  assert.equal(macArm, 'macOS (Apple Silicon) · Apple M3 Pro');

  const iphone = resolveExactDeviceLabel(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    {
      screenWidth: 440,
      screenHeight: 956,
      devicePixelRatio: 3,
      gpuRenderer: 'Apple GPU',
    }
  );
  assert.equal(iphone, 'iPhone 16 Pro Max · Apple GPU');
});

