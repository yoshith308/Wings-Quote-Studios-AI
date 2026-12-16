import test from 'node:test';
import assert from 'node:assert/strict';
import { copyTextSafely } from './safeClipboard';

test('copyTextSafely uses navigator.clipboard.writeText when available and resolves cleanly', async () => {
  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let written = '';
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (txt: string) => {
          written = txt;
        },
      },
    },
  });

  try {
    const ok = await copyTextSafely('SHA256-ABCD-1234');
    assert.equal(ok, true);
    assert.equal(written, 'SHA256-ABCD-1234');
  } finally {
    if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
  }
});

test('copyTextSafely never throws when navigator.clipboard is missing or rejects in WebViews', async () => {
  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const origDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async () => {
          throw new Error('NotAllowedError');
        },
      },
    },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: undefined,
  });

  try {
    const okRejected = await copyTextSafely('SHA256-TEST');
    assert.equal(okRejected, false);

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {},
    });
    const okMissing = await copyTextSafely('SHA256-TEST');
    assert.equal(okMissing, false);
  } finally {
    if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
    if (origDoc) Object.defineProperty(globalThis, 'document', origDoc);
  }
});
